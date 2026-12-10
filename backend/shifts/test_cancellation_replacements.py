"""Protected remaining work, one-use credits, refund races and referral truth."""
from copy import deepcopy
from datetime import datetime, time, timedelta
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch
from unittest import skipUnless
from uuid import uuid4
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from zoneinfo import ZoneInfo

from django.db import close_old_connections, connection, transaction, DatabaseError
from django.db.models.deletion import ProtectedError
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from billing.cancellation_finance import retry_cancellation_refund, settle_due_repost
from billing.models import FulfillmentCheckout, ShiftPayment
from billing.payment_events import handle_charge_refunded
from billing.posted_trial import _replacement_credits
from billing.utils import user_can_pay_shift_charge_for_pharmacy
from client_profile.characterization_support import client_for, make_user
from memberships.models import Membership
from onboarding.models import PharmacistOnboarding
from organizations.models import PharmacyAdmin
from organizations.proprietor_test_support import verified_publication_proprietor
from shifts.booking_cancellation import choose_platform_remedy
from shifts.cancellation_models import BookingCancellation, CancellationReplacementOccurrence
from shifts.cancellation_replacements import prepare_remaining_work, replacement_mapping, remaining_work_context
from shifts.cancellation_referrals import decide_replacement
from shifts.cancellation_notifications import replacement_match_scope, authorize_match_alert, emit_replacement_matches
from shifts.engagement import build_shift_engagement_terms, shift_engagement_terms_version
from shifts.models import Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment, SuspensionRepostCredit
from shifts.test_booking_cancellation import CancellationFixture


class RemainingFixture(CancellationFixture):
    def setUp(self):
        super().setUp()
        verified_publication_proprietor(self.pharmacy, self.owner)
        for target in ('notifications.alerts.queue_alert_email', 'notifications.alerts.deliver_created_notification'):
            mocker = patch(target)
            mocker.start()
            self.addCleanup(mocker.stop)
        # Keep the fixture's unrelated future booking on its original posting.
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, visibility='PLATFORM',
            role_needed='PHARMACIST', employment_type='LOCUM', single_user_only=True)
        self.assignment = self.book(self.now - timedelta(hours=1))
        self.assignment.engagement_terms_snapshot['occurrences'][0]['unpaid_break_minutes'] = 30
        self.assignment.save(update_fields=['engagement_terms_snapshot'])
        self.assignment.source_offer.engagement_terms_snapshot = self.assignment.engagement_terms_snapshot
        self.assignment.source_offer.save(update_fields=['engagement_terms_snapshot'])
        self.original = deepcopy(self.assignment.engagement_terms_snapshot)
        self.payment = ShiftPayment.objects.create(owner=self.owner, shift=self.shift, payment_type='fulfillment',
            payment_method='card', status='paid', amount_aud='45.00', stripe_payment_intent_id=f'pi_remaining_{uuid4().hex}')
        self.checkout = FulfillmentCheckout.objects.create(shift=self.shift, original_shift_id=self.shift.pk,
            actor=self.owner, offer_ids=[self.assignment.source_offer_id], parameter_hash='synthetic',
            expected_amount_cents=4500, state='complete', payment=self.payment)
        self.case = self.cancel(now=self.now)
        self.start = (self.now + timedelta(minutes=30)).replace(second=0, microsecond=0)

    def prepare(self, **changes):
        return prepare_remaining_work(changes.pop('actor', self.owner), case_id=self.case.pk,
            **{'remaining_start_at': self.start, 'remaining_unpaid_break_minutes': 0,
               'attested': True, 'request_key': uuid4(), 'now': self.now, **changes})

    def repost(self):
        self.prepare()
        return choose_platform_remedy(self.owner, case_id=self.case.pk, remedy='repost', request_key=uuid4())

    def replacement_offer(self):
        mapping = replacement_mapping(self.case)
        candidate = make_user('PHARMACIST')
        PharmacistOnboarding.objects.create(user=candidate, verified=True, payment_preference='ABN',
            abn='53004085616', abn_verified=True, abn_entity_confirmed=True)
        offer = ShiftOffer.objects.create(shift=self.shift, user=candidate, slot=mapping.slot)
        terms = build_shift_engagement_terms(shift=self.shift, user=candidate, offer=offer)
        result = client_for(candidate).post(f'/api/v1/shift-offers/{offer.pk}/accept/', {
            'engagement_terms_accepted': True, 'independent_contractor_status_confirmed': True,
            'terms_version': shift_engagement_terms_version(terms)}, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        offer.refresh_from_db()
        return candidate, offer

    def confirm(self, offer):
        return client_for(self.owner).post(f'/api/v1/billing/charge-fulfillment/{self.shift.pk}/',
            {'offer_ids': [offer.pk], 'confirmation_method': 'suspension_repost'},
            format='json')

    def refund_event(self, cents=4500):
        return SimpleNamespace(data=SimpleNamespace(object={
            'payment_intent': self.payment.stripe_payment_intent_id, 'amount_refunded': cents}))


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class RemainingWorkTests(RemainingFixture, TestCase):
    def test_repost_opt_out_does_not_send_generic_member_widening(self):
        case = self.prepare()
        Shift.objects.filter(pk=self.shift.pk).update(
            visibility='FULL_PART_TIME', escalation_level=0,
            widening_notice_choices={'notify_favorite_staff': True},
        )
        with patch('shifts.escalation.queue_widening_notices') as generic_member, \
                patch('shifts.cancellation_notifications.emit_replacement_matches') as replacement:
            case = choose_platform_remedy(self.owner, case_id=case.pk, remedy='repost', request_key=uuid4(),
                                        target_visibility='LOCUM_CASUAL', notify_matches=False)
        self.assertEqual(case.shift.visibility, 'LOCUM_CASUAL')
        generic_member.assert_not_called()
        replacement.assert_not_called()

    def test_prepare_preserves_original_history_and_defers_publication_until_repost(self):
        self.assertIsNone(remaining_work_context(self.case, now=self.now)['reason'])
        case = self.prepare(remaining_unpaid_break_minutes=15)
        mapping = replacement_mapping(case)
        self.assertIsNotNone(mapping.slot.unpublished_at)
        self.assertNotEqual(mapping.slot_id, self.assignment.slot_id)
        self.assertEqual(mapping.snapshot['end_at'], self.case.snapshot['occurrences'][0]['end_at'])
        self.assertEqual(mapping.snapshot['agreed_rate'], '60.00')
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.engagement_terms_snapshot, self.original)
        self.assertIsNotNone(self.assignment.cover_released_at)
        self.assertFalse(SuspensionRepostCredit.objects.exists())
        case = choose_platform_remedy(self.owner, case_id=case.pk, remedy='repost', request_key=uuid4())
        mapping.slot.refresh_from_db()
        self.assertIsNone(mapping.slot.unpublished_at)
        credit = SuspensionRepostCredit.objects.get(cancelled_assignment_id=self.assignment.pk)
        self.assertEqual((credit.slot_id, str(credit.work_date)), (mapping.slot_id, mapping.snapshot['date']))
        self.assertEqual(case.platform_remedy, 'repost_credit')
        self.assertEqual(case.fee_amount, 0)

    def test_exact_retry_survives_past_start_without_creating_another_window(self):
        key = uuid4()
        first = self.prepare(request_key=key)
        self.prepare(request_key=key, now=self.start + timedelta(minutes=5))
        self.assertEqual(CancellationReplacementOccurrence.objects.count(), 1)
        self.assertEqual(first.actions.filter(kind='remaining_prepared').count(), 1)
        with self.assertRaises(ValidationError):
            self.prepare(request_key=key, remaining_unpaid_break_minutes=5)
        with self.assertRaises(ValidationError):
            self.prepare()

    def test_current_manager_required_and_worker_cannot_prepare_own_replacement(self):
        for actor, exception in ((self.worker, PermissionDenied), (self.other_owner, NotFound)):
            with self.subTest(actor=actor.pk), self.assertRaises(exception):
                self.prepare(actor=actor)
        stale = self.owner
        type(stale).objects.filter(pk=stale.pk).update(is_active=False)
        with self.assertRaises(NotFound):
            self.prepare(actor=stale)
        self.assertFalse(CancellationReplacementOccurrence.objects.exists())

    def test_preparation_rejects_missing_consent_invalid_or_past_minutes_and_consuming_break(self):
        for overrides in ({'attested': False}, {'remaining_start_at': self.now},
                          {'remaining_start_at': self.start.replace(tzinfo=None)},
                          {'remaining_start_at': self.start + timedelta(seconds=1)},
                          {'remaining_unpaid_break_minutes': True}, {'remaining_unpaid_break_minutes': 999}):
            with self.subTest(overrides=overrides), self.assertRaises(ValidationError):
                self.prepare(**overrides)
        self.assertFalse(CancellationReplacementOccurrence.objects.exists())

    def test_mapping_and_both_slot_relationships_cannot_be_deleted_or_rewritten(self):
        self.prepare()
        mapping = replacement_mapping(self.case)
        for change in (lambda: mapping.delete(), lambda: mapping.save(),
                       lambda: CancellationReplacementOccurrence.objects.filter(pk=mapping.pk).update(snapshot={}),
                       lambda: CancellationReplacementOccurrence.objects.filter(pk=mapping.pk).delete()):
            with self.assertRaises(Exception):
                change()
        with self.assertRaises(ProtectedError):
            mapping.slot.delete()

    def test_http_replay_receipt_matches_request_and_rejects_unrelated_fields(self):
        key = str(uuid4())
        endpoint = f'/api/v1/booking-cancellations/{self.case.pk}/'
        payload = {'action': 'prepare_remaining', 'request_key': key,
                   'remaining_start_at': self.start.isoformat(), 'remaining_unpaid_break_minutes': 0, 'attested': True}
        response = client_for(self.owner).post(endpoint, payload, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['replacement_occurrences'][0]['request_key'], key)
        self.assertFalse(response.data['can_prepare_remaining'])
        repeat = client_for(self.owner).post(endpoint, payload, format='json')
        self.assertEqual(repeat.status_code, 200, repeat.data)
        malformed = client_for(self.owner).post(endpoint, {**payload, 'action': 'repost'}, format='json')
        self.assertEqual(malformed.status_code, 400)

    def test_http_requires_an_explicit_timezone_and_both_remaining_fields(self):
        endpoint = f'/api/v1/booking-cancellations/{self.case.pk}/'
        payload = {'action': 'prepare_remaining', 'request_key': str(uuid4()),
            'remaining_start_at': self.start.replace(tzinfo=None).isoformat(),
            'remaining_unpaid_break_minutes': 0, 'attested': True}
        response = client_for(self.owner).post(endpoint, payload, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('remaining_start_at', response.data)
        del payload['remaining_unpaid_break_minutes']
        payload['remaining_start_at'] = self.start.isoformat()
        response = client_for(self.owner).post(endpoint, payload, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(CancellationReplacementOccurrence.objects.exists())

    def test_preparation_refuses_changed_frozen_terms_or_current_pharmacy_timezone(self):
        self.assignment.engagement_terms_snapshot['occurrences'][0]['agreed_rate'] = '75.00'
        # Normal assignment saves already protect released history. Simulate
        # historical out-of-band corruption to prove the financial read fails closed.
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(
            engagement_terms_snapshot=self.assignment.engagement_terms_snapshot)
        with self.assertRaisesMessage(ValidationError, 'accepted terms changed'):
            self.prepare()
        self.assignment.engagement_terms_snapshot = self.original
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(engagement_terms_snapshot=self.original)
        self.pharmacy.timezone = 'Australia/Perth'
        self.pharmacy.save(update_fields=['timezone'])
        with self.assertRaisesMessage(ValidationError, 'timezone changed'):
            self.prepare()
        self.assertFalse(CancellationReplacementOccurrence.objects.exists())

    def test_larger_unpaid_deduction_enters_review_without_new_credit(self):
        self.prepare(remaining_unpaid_break_minutes=31)
        case = choose_platform_remedy(self.owner, case_id=self.case.pk, remedy='repost', request_key=uuid4())
        self.assertEqual(case.platform_remedy, 'repost_review')
        self.assertFalse(SuspensionRepostCredit.objects.exists())
        self.assertIsNone(replacement_mapping(case).slot.unpublished_at)

    def test_no_show_requires_explicit_release_and_never_grants_automatic_money(self):
        from shifts.booking_cancellation import release_no_show_for_cover
        self.assignment = self.book(self.now - timedelta(hours=1))
        self.case = self.cancel(actor=self.owner, kind='no_show', now=self.now)
        with self.assertRaisesMessage(ValidationError, 'first approve release'):
            self.prepare()
        self.case = release_no_show_for_cover(self.owner, case_id=self.case.pk,
            request_key=uuid4(), attested=True, now=self.now)
        case = self.repost()
        self.assertEqual(case.platform_remedy, 'no_show_repost')
        self.assertEqual(case.incident_state, 'pending')
        self.assertEqual(case.fee_state, 'review')
        self.assertFalse(SuspensionRepostCredit.objects.exists())
        self.assertIsNone(replacement_mapping(case).slot.unpublished_at)

    def test_multiple_cancelled_occurrences_require_review_without_preparing_a_window(self):
        from shifts.booking_cancellation import cancellation_preview, request_cancellation, review_worker_cancellation
        self.assignment = self.book(self.now - timedelta(hours=1))
        other = self.book(self.now + timedelta(days=1))
        ids = [self.assignment.pk, other.pk]
        preview = cancellation_preview(self.worker, shift_id=self.shift.pk, assignment_ids=ids, now=self.now)
        self.case = request_cancellation(self.worker, shift_id=self.shift.pk, assignment_ids=ids,
            preview_token=preview['preview_token'], reason='Both dates', request_key=uuid4(), now=self.now)
        self.case = review_worker_cancellation(self.owner, case_id=self.case.pk, decision='approve',
            message='Release these two dates', attested=True, request_key=uuid4(), now=self.now)
        with self.assertRaisesMessage(ValidationError, 'multiple booked dates'):
            self.prepare()
        self.assertFalse(CancellationReplacementOccurrence.objects.exists())

    def test_overnight_remaining_work_uses_its_new_local_date_and_original_end(self):
        self.now = datetime(2027, 1, 3, 23, 30, tzinfo=ZoneInfo('Australia/Brisbane'))
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, visibility='PLATFORM',
            role_needed='PHARMACIST', employment_type='LOCUM', single_user_only=True)
        self.assignment = self.book(self.now - timedelta(hours=1, minutes=30))
        original = deepcopy(self.assignment.engagement_terms_snapshot)
        self.case = self.cancel(now=self.now)
        self.start = datetime(2027, 1, 4, 0, 15, tzinfo=ZoneInfo('Australia/Brisbane'))
        self.prepare()
        mapping = replacement_mapping(self.case)
        self.assertEqual(mapping.snapshot['date'], '2027-01-04')
        self.assertEqual(mapping.snapshot['end_at'], self.case.snapshot['occurrences'][0]['end_at'])
        self.assertEqual(mapping.snapshot['end_time'], '06:00:00')
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.engagement_terms_snapshot, original)
        self.assertEqual(str(self.assignment.slot_date), '2027-01-03')

    def test_fold_and_offset_transition_need_review_even_with_explicit_instants(self):
        self.pharmacy.timezone = 'Australia/Sydney'
        self.pharmacy.save(update_fields=['timezone'])
        zone = ZoneInfo(self.pharmacy.timezone)
        self.now = datetime(2027, 4, 4, 0, 30, tzinfo=zone)
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, visibility='PLATFORM',
            role_needed='PHARMACIST', employment_type='LOCUM', single_user_only=True)
        self.assignment = self.book(self.now - timedelta(minutes=30), duration=4)
        self.case = self.cancel(now=self.now)
        for start in (datetime(2027, 4, 4, 2, 15, tzinfo=zone, fold=1),
                      datetime(2027, 4, 4, 1, 30, tzinfo=zone)):
            with self.subTest(start=start), self.assertRaisesMessage(ValidationError, 'daylight-saving'):
                self.prepare(remaining_start_at=start)
        self.assertFalse(CancellationReplacementOccurrence.objects.exists())

    def test_partial_checkout_reposts_operationally_without_inventing_a_free_allocation(self):
        other = self.book(self.now + timedelta(days=2))
        self.checkout.offer_ids.append(other.source_offer_id)
        self.checkout.save(update_fields=['offer_ids'])
        case = self.repost()
        self.assertEqual(case.platform_remedy, 'repost_review')
        self.assertIsNotNone(case.support_due_at)
        self.assertFalse(SuspensionRepostCredit.objects.exists())

    def test_changed_prepared_terms_cannot_activate_or_consume_original_credit(self):
        self.prepare()
        mapping = replacement_mapping(self.case)
        type(mapping.slot).objects.filter(pk=mapping.slot_id).update(rate='75.00')
        with self.assertRaises(ValidationError):
            choose_platform_remedy(self.owner, case_id=self.case.pk, remedy='repost', request_key=uuid4())
        self.assertFalse(SuspensionRepostCredit.objects.exists())

    def test_actual_acceptance_and_confirmation_consume_only_the_original_single_use_credit(self):
        self.repost()
        _, offer = self.replacement_offer()
        confirmed = self.confirm(offer)
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        self.assertEqual(offer.slot_assignments.filter(cover_released_at__isnull=True).count(), 1)
        credit = SuspensionRepostCredit.objects.get()
        self.assertIsNotNone(credit.used_at)
        self.assertEqual(credit.cancelled_assignment_id, self.assignment.pk)
        self.assertEqual(ShiftPayment.objects.filter(shift=self.shift).count(), 1)
        after = timezone.now() + timedelta(days=2)
        self.assertEqual(settle_due_repost(self.case.pk, now=after), 'repost_completed')

    def test_refund_before_credit_consumption_disables_the_benefit(self):
        self.repost()
        _, offer = self.replacement_offer()
        with transaction.atomic():
            handle_charge_refunded(self.refund_event())
        self.assertEqual(_replacement_credits(self.shift, [offer])[0], [])
        self.case.refresh_from_db()
        self.assertEqual(self.case.platform_remedy, 'refund_confirmed')

    def test_pharmacy_payment_authority_controls_refund_billing_details_in_the_cancellation_api(self):
        with transaction.atomic():
            handle_charge_refunded(self.refund_event(1000))
            handle_charge_refunded(self.refund_event())
        manager = make_user('PHARMACY_MANAGER')
        PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, admin_level=PharmacyAdmin.AdminLevel.MANAGER)
        # A worker with a second pharmacy role still reads this case as the booked worker.
        PharmacyAdmin.objects.create(user=self.worker, pharmacy=self.pharmacy, admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        member = make_user('PHARMACIST')
        Membership.objects.create(user=member, pharmacy=self.pharmacy, role='PHARMACIST',
                                  employment_type='FULL_TIME', status=Membership.Status.ACCEPTED, is_active=True)
        self.assertTrue(user_can_pay_shift_charge_for_pharmacy(manager, self.pharmacy))
        self.assertTrue(user_can_pay_shift_charge_for_pharmacy(self.worker, self.pharmacy))
        self.assertFalse(user_can_pay_shift_charge_for_pharmacy(member, self.pharmacy))

        endpoint = f'/api/v1/booking-cancellations/{self.case.pk}/'
        self.assertEqual(client_for(member).get(endpoint).status_code, 404)
        refund = {
            'payment_id': self.payment.pk, 'refunded_amount_aud': '45.00', 'payment_status': 'refunded',
        }
        self.case.refresh_from_db()
        self.assertEqual(self.case.state, 'disputed')
        for actor, can_read in ((self.owner, True), (manager, True), (self.worker, False)):
            with self.subTest(actor=actor.pk):
                response = client_for(actor).get(endpoint)
                self.assertEqual(response.status_code, 200, response.data)
                actions = [row for row in response.data['actions'] if row['kind'] == 'provider_refund_recorded']
                if can_read:
                    self.assertEqual(response.data['state'], 'disputed')
                    self.assertEqual(response.data['platform_remedy'], 'refund_confirmed')
                    self.assertEqual(len(actions), 2)
                    self.assertEqual(response.data['snapshot'].get('platform_refund'), refund)
                    self.assertTrue(all('platform_refund' in action['after'] for action in actions))
                    self.assertTrue(any('platform_refund' in action['before'] for action in actions))
                else:
                    self.assertEqual(response.data['state'], 'cancelled')
                    self.assertEqual(response.data['platform_remedy'], '')
                    self.assertEqual(actions, [])
                    self.assertNotIn('platform_refund', response.data['snapshot'])
                    for action in response.data['actions']:
                        for entry in (action['before'], action['after']):
                            self.assertNotIn('platform_refund', entry)
                            self.assertFalse(str(entry.get('platform_remedy') or '').startswith('refund_'), action)
                        self.assertNotIn('refund', action['summary'].lower(), action)

    def test_worker_can_read_refund_as_payer_for_another_booking(self):
        payer = make_user('PHARMACIST')
        other_shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            role_needed='PHARMACIST', employment_type='LOCUM', visibility='PLATFORM')
        with patch.multiple(self, shift=other_shift, worker=payer):
            own_case = self.cancel(assignment=self.book(self.now + timedelta(days=2)))
        PharmacyAdmin.objects.create(user=payer, pharmacy=self.pharmacy, admin_level=PharmacyAdmin.AdminLevel.MANAGER)
        self.checkout.actor = payer
        self.checkout.save(update_fields=['actor'])
        with transaction.atomic():
            handle_charge_refunded(self.refund_event())

        client = client_for(payer)
        own = client.get(f'/api/v1/booking-cancellations/{own_case.pk}/')
        self.assertEqual(own.status_code, 200, own.data)
        self.assertEqual(own.data['worker_id'], payer.pk)
        self.assertEqual(own.data['platform_remedy'], '')
        managed = client.get(f'/api/v1/booking-cancellations/{self.case.pk}/')
        self.assertEqual(managed.status_code, 200, managed.data)
        self.assertEqual(managed.data['platform_remedy'], 'refund_confirmed')
        self.assertEqual(managed.data['snapshot']['platform_refund']['refunded_amount_aud'], '45.00')
        self.assertIn('provider_refund_recorded', [row['kind'] for row in managed.data['actions']])

    def test_manual_refund_request_stays_between_the_platform_and_the_payer(self):
        from notifications.models import AlertEvent
        from shifts.cancellation_models import CancellationAction
        from shifts.support_history import cancellation_case_history
        # The booked worker also manages the roster here; the refund is still not theirs to see.
        PharmacyAdmin.objects.create(user=self.worker, pharmacy=self.pharmacy, admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        choose_platform_remedy(self.owner, case_id=self.case.pk, remedy='refund', request_key=uuid4())
        action = CancellationAction.objects.get(case=self.case, kind='remedy_refund')
        key = f'cancellation:{self.case.pk}:action:{action.pk}'
        self.assertFalse(AlertEvent.objects.filter(event_key=key, user=self.worker).exists())
        self.assertTrue(AlertEvent.objects.filter(event_key=key, user=self.owner).exists())
        endpoint = f'/api/v1/booking-cancellations/{self.case.pk}/'
        worker_view = client_for(self.worker).get(endpoint).data
        self.assertEqual(worker_view['platform_remedy'], '')
        self.assertNotIn('remedy_refund', [row['kind'] for row in worker_view['actions']])
        self.assertTrue(all(entry.get('platform_remedy', '') == '' for row in worker_view['actions']
                            for entry in (row['before'], row['after'])))
        owner_view = client_for(self.owner).get(endpoint).data
        self.assertTrue(owner_view['platform_remedy'].startswith('refund_'))
        self.assertIn('remedy_refund', [row['kind'] for row in owner_view['actions']])
        # Support's affected-account export follows the same rule.
        worker_export = cancellation_case_history(str(self.case.pk), str(self.worker.pk), 100)
        self.assertNotIn('remedy_refund', [row['operation'] for row in worker_export])
        self.assertTrue(all('platform_remedy' not in row[side] for row in worker_export for side in ('before', 'after')))
        owner_export = cancellation_case_history(str(self.case.pk), str(self.owner.pk), 100)
        self.assertIn('remedy_refund', [row['operation'] for row in owner_export])

    def test_refund_updates_do_not_alert_the_booked_worker(self):
        from notifications.models import AlertEvent
        from shifts.booking_cancellation import authorize_cancellation_alert
        from shifts.cancellation_models import CancellationAction
        with transaction.atomic():
            handle_charge_refunded(self.refund_event())
        refund_actions = CancellationAction.objects.filter(case=self.case, kind='provider_refund_recorded')
        self.assertTrue(refund_actions.exists())
        for action in refund_actions:
            key = f'cancellation:{self.case.pk}:action:{action.pk}'
            self.assertFalse(AlertEvent.objects.filter(event_key=key, user=self.worker).exists())
            self.assertTrue(AlertEvent.objects.filter(event_key=key, user=self.owner).exists())
            url = f'/dashboard/booking-cancellations/{self.case.pk}'
            # Delivery-time guard also refuses an already queued refund alert for the worker.
            self.assertFalse(authorize_cancellation_alert(SimpleNamespace(event_key=key, user=self.worker, action_url=url)))
            self.assertTrue(authorize_cancellation_alert(SimpleNamespace(event_key=key, user=self.owner, action_url=url)))

    def test_refund_after_confirmation_keeps_replacement_and_records_review(self):
        self.repost()
        _, offer = self.replacement_offer()
        result = self.confirm(offer)
        self.assertEqual(result.status_code, 200, result.data)
        with transaction.atomic():
            handle_charge_refunded(self.refund_event())
        self.case.refresh_from_db()
        self.assertEqual(self.case.state, 'disputed')
        self.assertEqual(self.case.platform_remedy, 'repost_review')
        self.assertEqual(self.case.snapshot['platform_refund']['payment_status'], 'refunded')
        self.assertEqual(offer.slot_assignments.filter(cover_released_at__isnull=True).count(), 1)
        self.assertEqual(settle_due_repost(self.case.pk, now=self.now + timedelta(days=2)), 'repost_review')
        action = self.case.actions.get(kind='provider_refund_recorded')
        self.assertEqual(action.after['platform_refund']['refunded_amount_aud'], '45.00')
        manager = make_user('PHARMACY_MANAGER')
        PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, admin_level=PharmacyAdmin.AdminLevel.MANAGER)
        endpoint = f'/api/v1/booking-cancellations/{self.case.pk}/'
        for actor in (self.owner, manager, self.worker):
            response = client_for(actor).get(endpoint)
            self.assertEqual(response.status_code, 200, response.data)
            self.assertTrue(response.data['replacement_occurrences'])
            if actor == self.worker:
                self.assertEqual(response.data['state'], 'cancelled')
                self.assertEqual(response.data['platform_remedy'], '')
                self.assertNotIn('platform_refund', response.data['snapshot'])
                self.assertNotIn('provider_refund_recorded', [row['kind'] for row in response.data['actions']])
            else:
                self.assertEqual(response.data['state'], 'disputed')
                self.assertEqual(response.data['platform_remedy'], 'repost_review')
                self.assertEqual(response.data['snapshot']['platform_refund']['refunded_amount_aud'], '45.00')
                self.assertIn('provider_refund_recorded', [row['kind'] for row in response.data['actions']])
        with transaction.atomic():
            handle_charge_refunded(self.refund_event())
        self.assertEqual(self.case.actions.filter(kind='provider_refund_recorded').count(), 1)

    def test_party_dispute_or_appeal_stays_disputed_during_refund_review(self):
        with transaction.atomic():
            handle_charge_refunded(self.refund_event(1000))
        self.case.refresh_from_db()
        self.assertEqual(self.case.platform_remedy, 'refund_review')
        self.assertEqual(self.case.state, 'disputed')
        endpoint = f'/api/v1/booking-cancellations/{self.case.pk}/'
        worker = client_for(self.worker)
        self.assertEqual(worker.get(endpoint).data['state'], 'cancelled')
        for actor in (self.owner, self.worker):
            for kind in ('dispute', 'appeal'):
                with self.subTest(actor=actor.pk, kind=kind), transaction.atomic():
                    result = client_for(actor).post(endpoint, {
                        'action': kind, 'message': 'Review the cancellation', 'request_key': str(uuid4()),
                    }, format='json')
                    self.assertEqual(result.status_code, 200, result.data)
                    self.assertEqual(result.data['state'], 'disputed')
                    projection = worker.get(endpoint).data
                    self.assertEqual(projection['state'], 'disputed')
                    self.assertEqual(projection['platform_remedy'], '')
                    self.assertIn(kind, [row['kind'] for row in projection['actions']])
                    transaction.set_rollback(True)

    @staticmethod
    def worker_actions(projection):
        # can_invoice is the exception: any open dispute holds the pay invoice (owner, 2026-12-10).
        return {key: value for key, value in projection.items()
                if (key.startswith('can_') and key != 'can_invoice') or key in ('available_remedies', 'support_due_at')}

    def test_payer_refund_review_keeps_the_workers_settled_status_and_actions(self):
        endpoint = f'/api/v1/booking-cancellations/{self.case.pk}/'
        worker = client_for(self.worker)
        settled = worker.get(endpoint).data
        self.assertEqual(settled['state'], 'cancelled')
        with transaction.atomic():
            handle_charge_refunded(self.refund_event(1000))
        self.case.refresh_from_db()
        self.assertEqual((self.case.state, self.case.platform_remedy), ('disputed', 'refund_review'))
        during = worker.get(endpoint).data
        self.assertEqual(during['state'], 'cancelled')
        self.assertEqual(self.worker_actions(during), self.worker_actions(settled))
        self.assertEqual(client_for(self.owner).get(endpoint).data['state'], 'disputed')
        result = worker.post(endpoint, {'action': 'dispute', 'message': 'I was unwell', 'request_key': str(uuid4())},
                             format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.data['state'], 'disputed')
        self.assertEqual(worker.get(endpoint).data['state'], 'disputed')

    def test_payer_review_after_a_resolved_dispute_keeps_the_workers_resolved_status_and_actions(self):
        from shifts.booking_cancellation import resolve_cancellation_case, submit_case_response
        submit_case_response(self.worker, case_id=self.case.pk, kind='dispute', message='I was unwell',
                             request_key=uuid4())
        resolve_cancellation_case(self.support, case_id=self.case.pk, outcome='uphold', summary='Reviewed',
                                  request_key=uuid4())
        endpoint = f'/api/v1/booking-cancellations/{self.case.pk}/'
        worker = client_for(self.worker)
        resolved = worker.get(endpoint).data
        self.assertEqual(resolved['state'], 'resolved')
        self.assertFalse(resolved['can_dispute'])
        with transaction.atomic():
            handle_charge_refunded(self.refund_event(1000))
        self.case.refresh_from_db()
        self.assertEqual((self.case.state, self.case.platform_remedy), ('disputed', 'refund_review'))
        during = worker.get(endpoint).data
        self.assertEqual(during['state'], 'resolved')
        self.assertEqual(self.worker_actions(during), self.worker_actions(resolved))
        self.assertEqual(client_for(self.owner).get(endpoint).data['state'], 'disputed')
        # The payer's review does not reopen the worker's dispute route; the appeal stays theirs.
        refused = worker.post(endpoint, {'action': 'dispute', 'message': 'Again', 'request_key': str(uuid4())},
                              format='json')
        self.assertEqual(refused.status_code, 400, refused.data)
        appeal = worker.post(endpoint, {'action': 'appeal', 'message': 'Please review', 'request_key': str(uuid4())},
                             format='json')
        self.assertEqual(appeal.status_code, 200, appeal.data)
        self.assertEqual(worker.get(endpoint).data['state'], 'disputed')

    def test_payer_review_holds_the_workers_cancellation_pay_invoice_until_it_closes(self):
        assignment = self.book(self.now + timedelta(hours=20))
        self.checkout.offer_ids.append(assignment.source_offer_id)
        self.checkout.save(update_fields=['offer_ids'])
        case = self.cancel(actor=self.owner, assignment=assignment)
        endpoint = f'/api/v1/booking-cancellations/{case.pk}/'
        worker = client_for(self.worker)
        settled = worker.get(endpoint).data
        self.assertTrue(settled['can_invoice'], settled)
        with transaction.atomic():
            handle_charge_refunded(self.refund_event(1000))
        case.refresh_from_db()
        self.assertEqual(case.state, 'disputed')
        during = worker.get(endpoint).data
        self.assertEqual(during['state'], settled['state'])
        self.assertEqual(self.worker_actions(during), self.worker_actions(settled))
        self.assertFalse(during['can_invoice'], during)
        result = worker.post(endpoint, {'action': 'invoice', 'request_key': str(uuid4())}, format='json')
        self.assertEqual(result.status_code, 400, result.data)
        self.assertNotIn('disput', str(result.data).lower())  # the worker is not told about the payer's review
        case.refresh_from_db()
        self.assertIsNone(case.invoice_id)
        self.assertEqual(case.state, 'disputed')
        # Once support closes the review with the fee upheld, the worker can invoice again.
        from shifts.booking_cancellation import resolve_cancellation_case
        support = make_user('OWNER', is_staff=True, is_superuser=True)
        resolve_cancellation_case(support, case_id=case.pk, outcome='uphold', summary='Reviewed',
                                  request_key=uuid4())
        self.assertTrue(worker.get(endpoint).data['can_invoice'])
        result = worker.post(endpoint, {'action': 'invoice', 'request_key': str(uuid4())}, format='json')
        self.assertEqual(result.status_code, 200, result.data)

    def test_remedy_choice_refund_review_keeps_the_workers_status(self):
        other = self.book(self.now + timedelta(days=2))
        self.checkout.offer_ids.append(other.source_offer_id)
        self.checkout.save(update_fields=['offer_ids'])
        endpoint = f'/api/v1/booking-cancellations/{self.case.pk}/'
        settled = client_for(self.worker).get(endpoint).data
        case = choose_platform_remedy(self.owner, case_id=self.case.pk, remedy='refund', request_key=uuid4())
        self.assertEqual((case.state, case.platform_remedy), ('disputed', 'refund_review'))
        during = client_for(self.worker).get(endpoint).data
        self.assertEqual(during['state'], 'cancelled')
        self.assertEqual(self.worker_actions(during), self.worker_actions(settled))
        self.assertEqual(client_for(self.owner).get(endpoint).data['state'], 'disputed')

    def test_worker_no_show_response_after_a_payer_review_shows_disputed(self):
        from shifts.booking_cancellation import release_no_show_for_cover
        self.assignment = self.book(self.now - timedelta(hours=1))
        self.case = self.cancel(actor=self.owner, kind='no_show', now=self.now)
        self.checkout.offer_ids.append(self.assignment.source_offer_id)
        self.checkout.save(update_fields=['offer_ids'])
        release_no_show_for_cover(self.owner, case_id=self.case.pk, request_key=uuid4(), attested=True, now=self.now)
        with transaction.atomic():
            handle_charge_refunded(self.refund_event(1000))
        self.case.refresh_from_db()
        self.assertEqual((self.case.state, self.case.platform_remedy), ('disputed', 'refund_review'))
        endpoint = f'/api/v1/booking-cancellations/{self.case.pk}/'
        worker = client_for(self.worker)
        during = worker.get(endpoint).data
        self.assertEqual(during['state'], 'response_due')
        self.assertTrue(during['can_respond'])
        result = worker.post(endpoint, {'action': 'response', 'message': 'I attended', 'request_key': str(uuid4())},
                             format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(worker.get(endpoint).data['state'], 'disputed')

    def test_partial_and_bundled_provider_refunds_remain_reviewable(self):
        other = self.book(self.now + timedelta(days=2))
        self.checkout.offer_ids.append(other.source_offer_id)
        self.checkout.save(update_fields=['offer_ids'])
        self.repost()
        for cents in (1000, 4500):
            with self.subTest(cents=cents), transaction.atomic():
                handle_charge_refunded(self.refund_event(cents))
                self.case.refresh_from_db()
                self.assertEqual(self.case.platform_remedy, 'refund_review')
                self.assertEqual(self.case.snapshot['platform_refund']['refunded_amount_aud'], format(Decimal(cents) / 100, '.2f'))
        other.refresh_from_db()
        self.assertIsNone(other.cover_released_at)

    def test_changed_original_terms_after_preparation_cannot_consume_the_credit(self):
        self.repost()
        _, offer = self.replacement_offer()
        self.assignment.engagement_terms_snapshot['occurrences'][0]['unpaid_break_minutes'] = 60
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(
            engagement_terms_snapshot=self.assignment.engagement_terms_snapshot)
        self.assertEqual(_replacement_credits(self.shift, [offer])[0], [])
        self.assertEqual(settle_due_repost(self.case.pk, now=self.now + timedelta(days=2)), 'repost_review')

    def test_completed_replacement_without_original_credit_does_not_retain_an_extra_fee(self):
        self.repost()
        _, offer = self.replacement_offer()
        # A replacement paid through a separate route must not also justify
        # retaining the original fee. Completion alone is insufficient.
        offer.status = ShiftOffer.Status.ACCEPTED
        offer.save(update_fields=['status'])
        ShiftSlotAssignment.objects.create(shift=self.shift, slot=offer.slot, slot_date=offer.slot.date,
            user=offer.user, source_offer=offer, unit_rate=offer.offered_rate or offer.slot.rate,
            engagement_terms_snapshot=offer.engagement_terms_snapshot, engagement_terms_accepted_at=self.now)
        self.assertEqual(settle_due_repost(self.case.pk, now=self.now + timedelta(days=2)), 'repost_review')
        self.case.refresh_from_db()
        self.assertEqual(self.case.state, 'disputed')
        manager = make_user('PHARMACY_MANAGER')
        PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, admin_level=PharmacyAdmin.AdminLevel.MANAGER)
        endpoint = f'/api/v1/booking-cancellations/{self.case.pk}/'
        for actor in (self.owner, manager, self.worker):
            response = client_for(actor).get(endpoint)
            self.assertEqual(response.status_code, 200, response.data)
            self.assertTrue(response.data['replacement_occurrences'])
            if actor == self.worker:
                self.assertEqual(response.data['state'], 'cancelled')
                self.assertEqual(response.data['platform_remedy'], '')
                summaries = [row['summary'] for row in response.data['actions'] if row['kind'] == 'replacement_review']
                self.assertEqual(summaries, ['Replacement completion needs support review.'])
                self.assertNotIn('repost_review', repr(response.data['actions']))
                self.assertNotIn('repost_settled', [row['kind'] for row in response.data['actions']])
            else:
                self.assertEqual(response.data['state'], 'disputed')
                self.assertEqual(response.data['platform_remedy'], 'repost_review')
                summaries = [row['summary'] for row in response.data['actions'] if row['kind'] == 'repost_settled']
                self.assertEqual(summaries, ['Replacement completion needs support review. No partial refund amount was assumed.'])

    def test_another_booking_after_credit_funded_replacement_cancels_needs_financial_review(self):
        from shifts.test_shift_actions_contract import confirm_free_booking
        self.repost()
        first, offer = self.replacement_offer()
        response = self.confirm(offer)
        self.assertEqual(response.status_code, 200, response.data)
        self.cancel(actor=first, assignment=offer.slot_assignments.get(), now=self.now)
        _, later_offer = self.replacement_offer()
        response = confirm_free_booking(self.owner, later_offer)
        self.assertEqual(response.status_code, 200, response.data)
        # The old used_at cannot prove that this later booking used that
        # original benefit. Keep the chain's allocation in support review.
        self.assertEqual(settle_due_repost(self.case.pk, now=self.now + timedelta(days=2)), 'repost_review')

    def test_unfilled_replacement_requests_only_the_original_whole_checkout_refund(self):
        self.repost()
        self.assertEqual(settle_due_repost(self.case.pk, now=self.now + timedelta(days=2)), 'refund_pending')
        self.assertIsNone(SuspensionRepostCredit.objects.get().used_at)
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.refunded_amount_aud, 0)

    def test_suggested_colleague_must_fill_the_new_window_before_waiver(self):
        self.repost()
        candidate, offer = self.replacement_offer()
        self.case.replacement_worker = candidate
        self.case.save(update_fields=['replacement_worker'])
        with self.assertRaises(ValidationError):
            decide_replacement(self.owner, case_id=self.case.pk, waive=True, request_key=uuid4())
        result = self.confirm(offer)
        self.assertEqual(result.status_code, 200, result.data)
        case = decide_replacement(self.owner, case_id=self.case.pk, waive=True, request_key=uuid4())
        self.assertEqual(case.incident_state, 'waived')

    def test_match_identity_and_scope_bind_the_immutable_new_window(self):
        old_key, _ = replacement_match_scope(self.case)
        self.prepare()
        new_key, ids = replacement_match_scope(self.case)
        mapping = replacement_mapping(self.case)
        self.assertNotEqual(new_key, old_key)
        self.assertEqual(ids, {f'{mapping.slot_id}:{mapping.snapshot["date"]}'})

    def test_matching_uses_pharmacy_local_future_window_and_rechecks_scope_and_opt_in(self):
        from notifications.models import AlertEvent
        from shifts.announcements import find_availability_matched_shifts
        from talent.models import UserAvailability
        self.pharmacy.state = 'QLD'
        self.pharmacy.save(update_fields=['state'])
        self.now = datetime(2027, 1, 3, 13, 15, tzinfo=ZoneInfo('UTC'))
        # Brisbane is still on January 3 while Sydney's default app timezone
        # is on January 4. The remaining work is future pharmacy-local work.
        with timezone.override('Australia/Sydney'), patch('django.utils.timezone.now', return_value=self.now):
            self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, visibility='PLATFORM',
                role_needed='PHARMACIST', employment_type='LOCUM', single_user_only=True)
            self.assignment = self.book(self.now - timedelta(hours=1), duration=1.5)
            self.case = self.cancel(now=self.now)
            self.start = self.now + timedelta(minutes=15)
            self.repost()
            mapping = replacement_mapping(self.case)
            other_slot = ShiftSlot.objects.create(shift=self.shift, date='2027-01-04',
                start_time=time(9), end_time=time(17), rate='60.00')
            available, other_date = make_user('PHARMACIST'), make_user('PHARMACIST')
            for worker in (available, other_date):
                PharmacistOnboarding.objects.create(user=worker, verified=True, open_to_travel=True, travel_states=['QLD'])
            availability = UserAvailability.objects.create(user=available, date=mapping.slot.date,
                start_time=time(23), end_time=time(23, 59), notify_new_shifts=True)
            UserAvailability.objects.create(user=other_date, date=other_slot.date,
                start_time=time(8), end_time=time(18), notify_new_shifts=True)
            key, ids = replacement_match_scope(self.case)
            self.assertEqual(find_availability_matched_shifts(other_date, Shift.objects.filter(pk=self.shift.pk)), [self.shift])
            self.assertEqual(find_availability_matched_shifts(other_date, Shift.objects.filter(pk=self.shift.pk),
                occurrence_ids=ids), [])
            self.assertEqual(emit_replacement_matches(self.case), 1)
            event = AlertEvent.objects.get(event_key=key, kind='urgent_replacement_match')
            self.assertEqual(event.user_id, available.pk)
            self.assertTrue(authorize_match_alert(event))
            event.event_key = f'cancellation-match:{self.case.pk}'
            self.assertFalse(authorize_match_alert(event))
            event.event_key = key
            availability.notify_new_shifts = False
            availability.save(update_fields=['notify_new_shifts'])
            self.assertFalse(authorize_match_alert(event))


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL remaining-work contention and schema proof')
class RemainingWindowConcurrencyTests(RemainingFixture, TransactionTestCase):
    def test_historical_initial_refund_choice_does_not_wait_for_a_held_payment_lock(self):
        BookingCancellation.objects.filter(pk=self.case.pk).update(shift=None)
        ShiftPayment.objects.filter(pk=self.payment.pk).update(shift=None)
        def choose():
            close_old_connections()
            try:
                actor = type(self.owner).objects.get(pk=self.owner.pk)
                return choose_platform_remedy(actor, case_id=self.case.pk,
                    remedy='refund', request_key=uuid4()).platform_remedy
            finally:
                close_old_connections()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                ShiftPayment.objects.select_for_update().get(pk=self.payment.pk)
                self.assertEqual(pool.submit(choose).result(timeout=15), 'refund_pending')
                handle_charge_refunded(self.refund_event())
        self.case.refresh_from_db()
        self.assertEqual(self.case.platform_remedy, 'refund_confirmed')

    def test_database_mapping_is_immutable_and_actor_anonymization_preserves_original_identity(self):
        self.prepare()
        mapping = replacement_mapping(self.case)
        for statement, values in (
            ('UPDATE shifts_cancellationreplacementoccurrence SET snapshot = %s WHERE id = %s', ['{}', mapping.pk]),
            ('DELETE FROM shifts_cancellationreplacementoccurrence WHERE id = %s', [mapping.pk]),
        ):
            with self.assertRaises(DatabaseError), transaction.atomic(), connection.cursor() as cursor:
                cursor.execute(statement, values)
        with connection.cursor() as cursor:
            cursor.execute('UPDATE shifts_cancellationreplacementoccurrence SET actor_id = NULL WHERE id = %s', [mapping.pk])
        mapping.refresh_from_db()
        self.assertIsNone(mapping.actor_id)
        self.assertEqual(mapping.original_actor_id, self.owner.pk)
        self.assertEqual(mapping.snapshot['unpaid_break_minutes'], 0)

    def test_migration_reverse_and_reapply_preserves_original_history_and_restores_trigger(self):
        assignment_id, original, case_id = self.assignment.pk, deepcopy(self.original), self.case.pk
        actions = list(self.case.actions.values('id', 'before', 'after'))
        executor = MigrationExecutor(connection)
        leaves = executor.loader.graph.leaf_nodes()
        try:
            state = executor.migrate([('shifts', '0005_join_account_intents_worker_approval')])
            # Read the rolled-back schema with its own models, not current fields
            # such as the support clocks introduced by a later migration.
            historical_assignment = state.apps.get_model('client_profile', 'ShiftSlotAssignment')
            historical_case = state.apps.get_model('shifts', 'BookingCancellation')
            self.assertEqual(historical_assignment.objects.get(pk=assignment_id).engagement_terms_snapshot, original)
            self.assertEqual(list(historical_case.objects.get(pk=case_id).actions.values('id', 'before', 'after')), actions)
        finally:
            executor = MigrationExecutor(connection)
            executor.migrate(leaves)
        self.prepare()
        self.assertEqual(CancellationReplacementOccurrence.objects.count(), 1)
        with connection.cursor() as cursor:
            cursor.execute("SELECT count(*) FROM pg_trigger WHERE tgname = 'shifts_cancellation_replacement_immutable'")
            self.assertEqual(cursor.fetchone()[0], 1)

    @override_settings(BILLING_CANCELLATION_REFUNDS_ENABLED=True)
    def test_historical_refund_retry_waits_for_payment_without_holding_the_case_lock(self):
        # SET_NULL history is valid after an old posting is removed. With no
        # live Shift both money paths still order Payment before Case.
        BookingCancellation.objects.filter(pk=self.case.pk).update(shift=None, platform_remedy='refund_pending')
        ShiftPayment.objects.filter(pk=self.payment.pk).update(shift=None)
        entered = Event()
        def retry():
            close_old_connections()
            def observe(execute, sql, params, many, context):
                if 'billing_shiftpayment' in sql and 'FOR UPDATE' in sql:
                    entered.set()
                return execute(sql, params, many, context)
            try:
                with connection.execute_wrapper(observe):
                    return retry_cancellation_refund(self.case.pk)
            finally:
                close_old_connections()
        with patch('billing.payment_events.stripe.Refund.create') as provider, ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                ShiftPayment.objects.select_for_update().get(pk=self.payment.pk)
                future = pool.submit(retry)
                self.assertTrue(entered.wait(10))
                self.assertFalse(future.done())
                BookingCancellation.objects.select_for_update(nowait=True).get(pk=self.case.pk)
                handle_charge_refunded(self.refund_event())
            self.assertEqual(future.result(timeout=20), 'refund_confirmed')
            provider.assert_not_called()

    def test_two_distinct_manager_requests_cannot_prepare_competing_windows(self):
        barrier = Barrier(2)
        def attempt(offset):
            close_old_connections()
            try:
                actor = type(self.owner).objects.get(pk=self.owner.pk)
                barrier.wait(timeout=15)
                try:
                    prepare_remaining_work(actor, case_id=self.case.pk,
                        remaining_start_at=self.start + timedelta(minutes=offset),
                        remaining_unpaid_break_minutes=0, attested=True, request_key=uuid4(), now=self.now)
                    return 'prepared'
                except ValidationError:
                    return 'refused'
            finally:
                close_old_connections()
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(attempt, (0, 5)))
        self.assertCountEqual(results, ['prepared', 'refused'])
        self.assertEqual(CancellationReplacementOccurrence.objects.count(), 1)

    def test_credit_confirmation_and_provider_reversal_serialize_without_deleting_confirmed_work(self):
        self.repost()
        _, offer = self.replacement_offer()
        barrier = Barrier(2)
        def confirm():
            close_old_connections()
            try:
                barrier.wait(timeout=15)
                return self.confirm(offer).status_code
            finally:
                close_old_connections()
        def reverse():
            close_old_connections()
            try:
                barrier.wait(timeout=15)
                with transaction.atomic():
                    handle_charge_refunded(self.refund_event())
                return 'refunded'
            finally:
                close_old_connections()
        with ThreadPoolExecutor(max_workers=2) as pool:
            confirmation, reversal = pool.submit(confirm), pool.submit(reverse)
            result, refunded = confirmation.result(timeout=30), reversal.result(timeout=30)
        self.assertIn(result, (200, 400))
        self.assertEqual(refunded, 'refunded')
        self.payment.refresh_from_db()
        self.case.refresh_from_db()
        credit = SuspensionRepostCredit.objects.get()
        assignments = offer.slot_assignments.filter(cover_released_at__isnull=True).count()
        self.assertEqual(self.payment.status, 'refunded')
        self.assertEqual(assignments, int(credit.used_at is not None))
        self.assertEqual(self.case.platform_remedy, 'repost_review' if assignments else 'refund_confirmed')
