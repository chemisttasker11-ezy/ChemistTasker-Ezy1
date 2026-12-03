from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, override_settings
from django.utils import timezone

from client_profile.characterization_support import client_for, make_user
from organizations.models import PharmacyAdmin
from shifts.booking_cancellation import resolve_cancellation_case, submit_case_response
from shifts.cancellation_models import BookingCancellation, CancellationAction
from shifts.models import Shift, ShiftOffer, ShiftSlotAssignment
from shifts.test_booking_cancellation import CancellationFixture


PATH = '/api/v1/booking-history-outcomes/'


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class BookingHistoryOutcomeTests(CancellationFixture, TestCase):
    def get(self, user, side='worker', **query):
        return client_for(user).get(PATH, {'side': side, **query})

    def offer(self, *, shift=None, worker=None, status='EXPIRED', **kwargs):
        return ShiftOffer.objects.create(shift=shift or self.shift, user=worker or self.worker,
                                         status=status, **kwargs)

    def accepted_terms(self, worker=None):
        return {'version': 1, 'pharmacy_id': self.pharmacy.pk, 'worker_id': (worker or self.worker).pk}

    def test_both_parties_see_cancelled_and_expired_without_finance_or_reasons(self):
        cancelled = self.cancel(actor=self.owner)
        expired = self.offer(offered_slot_date=self.assignment.slot_date,
                             engagement_terms_snapshot=self.accepted_terms())
        other_worker = make_user('PHARMACIST')
        other_offer = self.offer(worker=other_worker, engagement_terms_snapshot=self.accepted_terms(other_worker))
        for actor, side, expected in (
            (self.worker, 'worker', {f'case:{cancelled.pk}', f'offer:{expired.pk}'}),
            (self.owner, 'pharmacy', {f'case:{cancelled.pk}', f'offer:{expired.pk}', f'offer:{other_offer.pk}'}),
            (self.other_owner, 'pharmacy', set()),
        ):
            with self.subTest(side=side, actor=actor.pk):
                response = self.get(actor, side)
                self.assertEqual(response.status_code, 200, response.data)
                self.assertEqual(response['Cache-Control'], 'private, no-store')
                rows = {item['key']: item for item in response.data['results']}
                self.assertEqual(set(rows), expected)
                if rows:
                    self.assertEqual(rows[f'case:{cancelled.pk}']['outcome'], 'cancelled')
                    self.assertEqual(rows[f'case:{cancelled.pk}']['case_id'], str(cancelled.pk))
                    self.assertEqual(rows[f'case:{cancelled.pk}']['work_dates'], [str(self.assignment.slot_date)])
                    self.assertEqual(rows[f'offer:{expired.pk}']['outcome'], 'offer_expired')
                    self.assertEqual(rows[f'offer:{expired.pk}']['case_id'], None)
                    self.assertEqual(rows[f'offer:{expired.pk}']['work_dates'], [str(self.assignment.slot_date)])
                    for row in rows.values():
                        self.assertEqual(set(row), {'key', 'outcome', 'state', 'work_dates', 'pharmacy_name',
                                                    'worker_name', 'case_id'})
                self.assertNotContains(response, 'Unable to attend')

    def test_current_manager_site_only_and_no_old_creator_or_cross_persona_fallback(self):
        manager = make_user('PHARMACIST')
        assignment = PharmacyAdmin.objects.create(
            user=manager, pharmacy=self.pharmacy, admin_level=PharmacyAdmin.AdminLevel.MANAGER,
        )
        Shift.objects.filter(pk=self.shift.pk).update(created_by=manager)
        case = self.cancel(actor=self.owner)
        self.offer(worker=manager)
        self.offer(shift=Shift.objects.create(pharmacy=self.other_pharmacy, created_by=self.other_owner,
                                             role_needed='PHARMACIST', employment_type='LOCUM'))
        self.assertEqual(self.get(manager, 'pharmacy', pharmacy_id=self.pharmacy.pk).status_code, 200)
        self.assertIn(f'case:{case.pk}', {row['key'] for row in self.get(manager, 'pharmacy').data['results']})
        self.assertEqual(self.get(manager, 'pharmacy', pharmacy_id=self.other_pharmacy.pk).status_code, 404)
        self.assertEqual(self.get(manager, 'worker', pharmacy_id=self.pharmacy.pk).status_code, 400)
        assignment.is_active = False
        assignment.save(update_fields=['is_active'])
        self.assertEqual(self.get(manager, 'pharmacy', pharmacy_id=self.pharmacy.pk).status_code, 404)
        self.assertEqual(self.get(manager, 'pharmacy').data['results'], [])
        self.assertEqual(len(self.get(manager).data['results']), 1)  # still their own offer

    def test_anonymous_expiry_has_no_identity_even_after_another_booked_occurrence(self):
        self.shift.post_anonymously = True
        self.shift.save(update_fields=['post_anonymously'])
        offer = self.offer(engagement_terms_snapshot=self.accepted_terms())
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).exists())
        response = self.get(self.worker)
        self.assertNotContains(response, self.pharmacy.name)
        self.assertEqual(response.data['results'][0]['key'], f'offer:{offer.pk}')
        self.assertIsNone(response.data['results'][0]['pharmacy_name'])
        self.assertIsNone(self.get(self.owner, 'pharmacy').data['results'][0]['pharmacy_name'])

    def test_expired_receipt_uses_proven_original_site_never_current_edited_site_or_name(self):
        moved = Shift.objects.create(pharmacy=self.other_pharmacy, created_by=self.owner,
                                     role_needed='PHARMACIST', employment_type='LOCUM', post_anonymously=False)
        accepted = self.offer(shift=moved, engagement_terms_snapshot=self.accepted_terms())
        pending_history = self.offer(shift=moved)
        self.offer(shift=moved, engagement_terms_snapshot=self.accepted_terms(self.other_owner))
        self.assertEqual(self.get(self.other_owner, 'pharmacy').data['results'], [])
        original = self.get(self.owner, 'pharmacy', pharmacy_id=self.pharmacy.pk).data['results']
        self.assertEqual([row['key'] for row in original], [f'offer:{accepted.pk}'])
        worker_rows = self.get(self.worker).data['results']
        self.assertEqual({row['key'] for row in worker_rows}, {f'offer:{accepted.pk}', f'offer:{pending_history.pk}'})
        self.assertTrue(all(row['pharmacy_name'] is None for row in original + worker_rows))

    def test_no_show_pending_upheld_dismissed_are_not_the_same_outcome(self):
        reported = self.cancel(actor=self.owner, assignment=self.book(self.now - timedelta(hours=1)),
                               kind='no_show')
        upheld = self.cancel(actor=self.owner, assignment=self.book(self.now - timedelta(hours=2)),
                             kind='no_show')
        dismissed = self.cancel(actor=self.owner, assignment=self.book(self.now - timedelta(hours=3)),
                                kind='no_show')
        waived = self.cancel(actor=self.owner, assignment=self.book(self.now - timedelta(hours=4)),
                             kind='no_show')
        submit_case_response(self.worker, case_id=waived.pk, kind='dispute', message='Review requested',
                             evidence='Private evidence', request_key=uuid4(), now=self.now)
        for case, decision in ((upheld, 'uphold'), (dismissed, 'reject_no_show'), (waived, 'waive')):
            resolve_cancellation_case(self.support, case_id=case.pk, outcome=decision,
                                      summary='Synthetic independent decision', request_key=uuid4(),
                                      now=self.now + timedelta(hours=49))
        for actor, side in ((self.owner, 'pharmacy'), (self.worker, 'worker')):
            response = self.get(actor, side)
            self.assertNotContains(response, 'Synthetic independent decision')
            self.assertEqual({item['case_id']: item['outcome'] for item in response.data['results']}, {
                str(reported.pk): 'no_show_reported', str(upheld.pk): 'no_show_confirmed',
                str(dismissed.pk): 'no_show_dismissed', str(waived.pk): 'no_show_reviewed',
            })

    def test_read_never_expires_or_creates_bookings_or_case_history(self):
        pending = self.offer(status='PENDING', expires_at=self.now - timedelta(hours=1))
        payment = self.offer(status='ACCEPTED_AWAITING_PAYMENT', pay_by_at=self.now - timedelta(hours=1))
        self.cancel(approve=False)  # not an actual release
        before = (ShiftOffer.objects.count(), ShiftSlotAssignment.objects.count(),
                  BookingCancellation.objects.count(), CancellationAction.objects.count())
        with patch('shifts.events.publish_offer_expired') as notify:
            self.assertEqual(self.get(self.worker).data, {'results': [], 'next': None})
            notify.assert_not_called()
        self.assertEqual((ShiftOffer.objects.count(), ShiftSlotAssignment.objects.count(),
                          BookingCancellation.objects.count(), CancellationAction.objects.count()), before)
        pending.refresh_from_db()
        payment.refresh_from_db()
        self.assertEqual((pending.status, payment.status), ('PENDING', 'ACCEPTED_AWAITING_PAYMENT'))

    def test_bounded_receipts_have_deterministic_scope_bound_cursor(self):
        first = self.offer()
        case = self.cancel(actor=self.owner)
        last = self.offer()
        # Exact timestamp ties across UUID/integer sources and within offers.
        stamp = timezone.now()
        BookingCancellation.objects.filter(pk=case.pk).update(created_at=stamp)
        ShiftOffer.objects.filter(pk__in=[first.pk, last.pk]).update(created_at=stamp)
        with patch('shifts.history_outcomes.PAGE_SIZE', 1):
            page_one = self.get(self.worker).data
            self.assertEqual(page_one['results'][0]['key'], f'case:{case.pk}')
            page_two = self.get(self.worker, cursor=page_one['next']).data
            self.assertEqual(page_two['results'][0]['key'], f'offer:{last.pk}')
            page_three = self.get(self.worker, cursor=page_two['next']).data
            self.assertEqual(page_three['results'][0]['key'], f'offer:{first.pk}')
            self.assertIsNone(page_three['next'])
            self.assertEqual(self.get(self.other_owner, cursor=page_one['next']).status_code, 400)
