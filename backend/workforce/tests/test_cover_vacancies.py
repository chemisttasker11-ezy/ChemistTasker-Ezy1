from datetime import datetime, time, timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import IntegrityError, transaction
from django.test import TestCase
from django.utils import timezone
from rest_framework.exceptions import ValidationError as ApiValidationError

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from onboarding.models import PharmacistOnboarding
from organizations.proprietor_publication import ProprietorPublicationRequired
from organizations.proprietor_test_support import verified_publication_proprietor
from shifts.engagement import open_posted_occurrences
from shifts.models import Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment, WorkerShiftRequest
from shifts.pricing import expand_shift_slots
from shifts.test_shift_actions_contract import confirm_free_booking
from workforce.leave_staffing import assignment_interval
from workforce.models import RosterActionAudit, RosterCoverVacancy, RosterPeriod, WorkforceLeaveRequest
from workforce.roster.cover_vacancies import fill_internal_roster_cover, open_roster_cover
from workforce.roster.publication import publish_roster_period


class RosterCoverVacancyTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Linked cover')
        self.pharmacy.abn_verified = True
        self.pharmacy.timezone = 'Australia/Brisbane'
        self.pharmacy.save(update_fields=['abn_verified', 'timezone'])
        self.proprietor = verified_publication_proprietor(self.pharmacy, self.owner)
        self.worker = make_user('PHARMACIST')
        self.membership = Membership.objects.create(
            user=self.worker, pharmacy=self.pharmacy, role='PHARMACIST', employment_type='FULL_TIME',
            status=Membership.Status.ACCEPTED, is_active=True,
        )
        self.day = timezone.localdate() + timedelta(days=10)
        self.period = RosterPeriod.objects.create(pharmacy=self.pharmacy,
            week_start=self.day - timedelta(days=self.day.weekday()), created_by=self.owner)
        self.shift = Shift.objects.create(
            pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST',
            employment_type='FULL_TIME', is_roster_container=True, visibility='FULL_PART_TIME',
        )
        self.slot = ShiftSlot.objects.create(shift=self.shift, date=self.day, start_time=time(9), end_time=time(17),
                                            roster_period=self.period)
        self.original = ShiftSlotAssignment.objects.create(
            shift=self.shift, slot=self.slot, slot_date=self.day, user=self.worker, is_rostered=True,
            unit_rate=Decimal('47'), rate_reason={'source': 'staff fixture'},
            engagement_kind='STAFF_EMPLOYMENT', engagement_terms_snapshot={'original': 'terms'},
        )
        start, end = assignment_interval(self.original)
        self.leave = WorkforceLeaveRequest.objects.create(
            pharmacy=self.pharmacy, membership=self.membership, slot_assignment=self.original, user=self.worker,
            leave_type='ANNUAL', status='APPROVED', start_at=start, end_at=end,
        )
        self.options = {'visibility': 'PLATFORM', 'fixed_rate': '70.00',
                        'expected_start_at': start.isoformat(), 'expected_end_at': end.isoformat()}

    def open(self):
        return open_roster_cover(self.owner, self.original.pk, **self.options)

    def publish(self):
        publish_roster_period(self.period, self.owner)
        self.shift.refresh_from_db()
        self.slot.refresh_from_db()

    def candidate(self):
        worker = make_user('PHARMACIST', mobile_number='0411111111')
        PharmacistOnboarding.objects.create(
            user=worker, verified=True, payment_preference='ABN', abn='53004085616', abn_verified=True,
            abn_entity_confirmed=True, gov_id_verified=True, indemnity_certificate='fixture.pdf',
            indemnity_expiry=self.day + timedelta(days=30), short_bio='Bio', rate_preference={},
        )
        return worker

    def test_outside_cover_reuses_shift_and_slot_retains_terms_and_waits_for_publish(self):
        before = ShiftSlotAssignment.objects.values().get(pk=self.original.pk)
        vacancy = self.open()
        after = ShiftSlotAssignment.objects.values().get(pk=self.original.pk)
        self.assertIsNotNone(after.pop('cover_released_at'))
        before.pop('cover_released_at')
        self.assertEqual(after, before)
        self.assertEqual((vacancy.shift_id, vacancy.slot_id, vacancy.original_assignment_id),
                         (self.shift.pk, self.slot.pk, self.original.pk))
        self.assertEqual(vacancy.leave_id, self.leave.pk)
        self.assertEqual(vacancy.original_terms['unit_rate'], '47.00')
        self.assertEqual(Shift.objects.count(), 1)
        self.assertEqual(ShiftSlot.objects.count(), 1)
        self.slot.refresh_from_db()
        self.assertEqual(self.slot.roster_period_id, self.period.pk)
        self.shift.refresh_from_db()
        self.assertFalse(self.shift.is_roster_container)
        self.assertEqual(open_posted_occurrences(self.shift, expand_shift_slots(self.shift)), [])
        from shifts.public_sitemap import active_public_shifts
        self.assertFalse(active_public_shifts().filter(pk=self.shift.pk).exists())
        self.assertEqual(client_for(None).get('/api/v1/view-shared-shift/', {'token': self.shift.share_token}).status_code, 404)
        self.publish()
        self.assertEqual(len(open_posted_occurrences(self.shift, expand_shift_slots(self.shift))), 1)
        self.assertTrue(active_public_shifts().filter(pk=self.shift.pk).exists())
        self.assertEqual(client_for(None).get('/api/v1/view-shared-shift/', {'token': self.shift.share_token}).status_code, 200)
        again = self.open()
        self.assertEqual(again.pk, vacancy.pk)
        self.assertEqual(RosterCoverVacancy.objects.count(), 1)
        self.assertEqual(RosterActionAudit.objects.filter(action_type='WORKER_RELEASED').count(), 1)

    def test_foreign_scope_published_stale_and_booked_sources_are_atomic_refusals(self):
        foreign, _ = make_owner_with_pharmacy('Other pharmacy')
        with self.assertRaises(PermissionDenied):
            open_roster_cover(foreign, self.original.pk, **self.options)
        with self.assertRaisesMessage(ValidationError, 'changed since review'):
            open_roster_cover(self.owner, self.original.pk, **{**self.options, 'expected_start_at': 'stale'})
        self.period.status = 'PUBLISHED'
        self.period.save(update_fields=['status'])
        with self.assertRaisesMessage(ValidationError, 'Unpublish'):
            self.open()
        self.period.status = 'DRAFT'
        self.period.save(update_fields=['status'])
        offer = ShiftOffer.objects.create(shift=self.shift, slot=self.slot, user=self.worker, status='ACCEPTED')
        self.original.source_offer = offer
        self.original.save(update_fields=['source_offer'])
        with self.assertRaisesMessage(ValidationError, 'already assigned or awaiting payment'):
            self.open()
        self.original.refresh_from_db()
        self.assertIsNone(self.original.cover_released_at)
        self.assertFalse(RosterCoverVacancy.objects.exists())
        self.assertEqual(self.original.source_offer_id, offer.pk)

    def test_public_cover_rechecks_current_proprietor_and_refuses_atomically(self):
        vacancy = self.open()
        self.proprietor.ahpra_registration_status = 'Suspended'
        self.proprietor.save(update_fields=['ahpra_registration_status'])
        with self.assertRaises(ProprietorPublicationRequired) as refused:
            self.publish()
        self.assertEqual(refused.exception.detail['proprietor_state'], 'REVOKED')
        self.period.refresh_from_db()
        self.slot.refresh_from_db()
        self.shift.refresh_from_db()
        vacancy.refresh_from_db()
        self.assertEqual(self.period.status, 'DRAFT')
        self.assertIsNotNone(self.slot.unpublished_at)
        self.assertIsNone(self.shift.marketplace_posted_at)
        self.assertEqual(vacancy.status, 'OPEN')
        self.assertEqual(self.slot.assignments.count(), 1)

    def test_cover_announces_only_after_publication_and_trial_uses_actual_posted_date(self):
        from billing.posted_trial import qualifies_by_publication
        from workforce.roster.publication import unpublish_roster_shift, republish_roster_shift
        now = timezone.now()
        original_created = now - timedelta(days=30)
        Shift.objects.filter(pk=self.shift.pk).update(created_at=original_created)
        with patch('shifts.roster_cover.announce_posted_shift') as announced, \
                patch('shifts.roster_cover.announce_availability_matches') as matches:
            with self.captureOnCommitCallbacks(execute=True):
                self.open()
            announced.assert_not_called()
            matches.assert_not_called()
            self.shift.refresh_from_db()
            self.assertIsNone(self.shift.marketplace_posted_at)
            with self.captureOnCommitCallbacks(execute=True):
                self.publish()
            announced.assert_called_once()
            matches.assert_called_once()
            first_posted = self.shift.marketplace_posted_at
            self.assertIsNotNone(first_posted)
            self.assertEqual(self.shift.created_at, original_created)
            with patch('billing.posted_trial.posted_trial_cutoff', return_value=now - timedelta(days=1)):
                self.assertFalse(qualifies_by_publication(self.shift))
            with patch('billing.posted_trial.posted_trial_cutoff', return_value=now + timedelta(days=1)):
                self.assertTrue(qualifies_by_publication(self.shift))
            with self.captureOnCommitCallbacks(execute=True):
                unpublish_roster_shift(self.slot, self.owner)
                self.slot.refresh_from_db()
                republish_roster_shift(self.slot, self.owner, notify='none')
            self.shift.refresh_from_db()
            self.assertEqual(self.shift.marketplace_posted_at, first_posted)
            announced.assert_called_once()
            matches.assert_called_once()

    def test_legacy_escalation_routes_to_same_retained_vacancy(self):
        response = client_for(self.owner).post(f'/api/v1/roster-shifts/{self.shift.pk}/escalate/',
            {'target_visibility': 'PLATFORM', 'fixed_rate': '72.00'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.original.refresh_from_db()
        self.assertIsNotNone(self.original.cover_released_at)
        self.assertEqual(self.original.user_id, self.worker.pk)
        self.assertEqual(self.original.unit_rate, Decimal('47'))
        self.assertEqual(response.data['cover_vacancy']['shift_id'], self.shift.pk)
        self.assertEqual(response.data['cover_vacancy']['slot_id'], self.slot.pk)

    def test_source_assignment_and_occurrence_history_cannot_be_rewritten(self):
        self.open()
        self.original.refresh_from_db()
        self.original.unit_rate = Decimal('90')
        with self.assertRaisesMessage(ValidationError, 'cover history'):
            self.original.save(update_fields=['unit_rate'])
        with self.assertRaises(ValidationError):
            self.original.delete()
        self.slot.refresh_from_db()
        self.slot.end_time = time(20)
        with self.assertRaisesMessage(ValidationError, 'original date and times'):
            self.slot.save(update_fields=['end_time'])
        self.shift.refresh_from_db()
        self.shift.role_needed = 'ASSISTANT'
        with self.assertRaisesMessage(ValidationError, 'role'):
            self.shift.save(update_fields=['role_needed'])

    def test_direct_outside_assignment_is_refused_without_m1_source_offer(self):
        vacancy = self.open()
        with self.assertRaisesMessage(ValidationError, 'canonical offer/payment'):
            with transaction.atomic():
                ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.slot, slot_date=self.day,
                                                   user=self.candidate(), is_rostered=True)
        vacancy.refresh_from_db()
        self.assertEqual(vacancy.status, 'OPEN')
        self.assertEqual(self.slot.assignments.count(), 1)

    def test_m1_acceptance_remains_open_until_manager_confirmation_then_links_one_winner(self):
        vacancy = self.open()
        self.publish()
        candidate = self.candidate()
        offer = ShiftOffer.objects.create(shift=self.shift, slot=self.slot, offered_slot_date=self.day,
                                          user=candidate, offered_rate=Decimal('70'),
                                          offered_start_time=time(10), offered_end_time=time(16))
        client = client_for(candidate)
        url = f'/api/v1/shift-offers/{offer.pk}/'
        preview_response = client.get(url)
        self.assertEqual(preview_response.status_code, 200, preview_response.data)
        preview = preview_response.data['engagement_terms_preview']
        accepted = client.post(url + 'accept/', {'terms_version': preview['terms_version'],
            'engagement_terms_accepted': True, 'independent_contractor_status_confirmed': True}, format='json')
        self.assertEqual(accepted.status_code, 200, accepted.data)
        offer.refresh_from_db()
        self.assertEqual(offer.status, 'ACCEPTED_AWAITING_PAYMENT')
        self.assertEqual(self.slot.assignments.filter(cover_released_at__isnull=True).count(), 0)
        self.assertEqual(len(open_posted_occurrences(self.shift, expand_shift_slots(self.shift))), 1)
        confirmation = confirm_free_booking(self.owner, offer)
        self.assertEqual(confirmation.status_code, 200, confirmation.data)
        vacancy.refresh_from_db()
        self.assertEqual(vacancy.status, 'FILLED')
        winner = vacancy.filled_assignment
        self.assertEqual((winner.source_offer_id, winner.user_id, winner.slot_id), (offer.pk, candidate.pk, self.slot.pk))
        self.assertEqual(self.slot.assignments.count(), 2)
        self.original.refresh_from_db()
        self.assertEqual(self.original.user_id, self.worker.pk)
        self.assertEqual(self.original.unit_rate, Decimal('47'))
        from workforce.roster.periods import get_roster_period_grid
        rows = get_roster_period_grid(self.pharmacy, self.period.week_start, self.period.week_end)['assignments']
        by_id = {row['id']: row for row in rows}
        self.assertEqual(by_id[winner.pk]['start_time'], '10:00:00')
        self.assertEqual(by_id[winner.pk]['end_time'], '16:00:00')
        self.assertEqual(by_id[self.original.pk]['start_time'], '09:00:00')
        worker_roster = client_for(candidate).get('/api/v1/attendance/roster/worker/')
        self.assertEqual(worker_roster.status_code, 200, worker_roster.data)
        worker_row = next(row for row in worker_roster.data['shifts'] if row['assignment_id'] == winner.pk)
        self.assertEqual((worker_row['start_time'], worker_row['end_time']), ('10:00:00', '16:00:00'))
        self.assertEqual(open_posted_occurrences(self.shift, expand_shift_slots(self.shift)), [])
        from shifts.finalize import finalize_shift_offer
        self.assertEqual(finalize_shift_offer(offer)[0], [])
        loser = ShiftOffer.objects.create(shift=self.shift, slot=self.slot, offered_slot_date=self.day,
                                          user=self.candidate(), offered_rate=Decimal('70'))
        with self.assertRaises(ApiValidationError):
            finalize_shift_offer(loser)
        self.assertEqual(self.slot.assignments.filter(cover_released_at__isnull=True).count(), 1)
        # The vacancy must not block the existing AHPRA cancellation authority.
        # Removing a confirmed replacement retains both its audit and the source.
        from shifts.cancellation import cancel_upcoming_assignments
        original_id, winner_id = self.original.pk, winner.pk
        with transaction.atomic():
            cancel_upcoming_assignments(self.worker)
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=original_id).exists())
        with transaction.atomic():
            cancel_upcoming_assignments(candidate)
        self.assertFalse(ShiftSlotAssignment.objects.filter(pk=winner_id).exists())
        vacancy.refresh_from_db()
        self.assertEqual(vacancy.status, 'OPEN')
        self.assertIsNone(vacancy.filled_assignment_id)
        self.assertEqual(vacancy.filled_terms['assignment_id'], winner_id)
        self.assertEqual(vacancy.filled_terms['source_offer_id'], offer.pk)
        self.assertEqual(len(open_posted_occurrences(self.shift, expand_shift_slots(self.shift))), 1)

    def test_internal_replacement_has_own_terms_and_creates_no_offer(self):
        replacement = make_user('PHARMACIST')
        Membership.objects.create(user=replacement, pharmacy=self.pharmacy, role='PHARMACIST',
            employment_type='FULL_TIME', is_active=True, status=Membership.Status.ACCEPTED)
        with patch('workforce.roster.cover_vacancies.staff_assignment_defaults', return_value={
                'engagement_kind': 'STAFF_EMPLOYMENT', 'engagement_terms_snapshot': {'worker_id': replacement.pk},
                'settlement_channel': 'TIMESHEET_ONLY'}), \
             patch('workforce.roster.assignment_rates.refresh_assignment_rate'):
            new_assignment = fill_internal_roster_cover(self.owner, self.original.pk, replacement)
        self.assertEqual(new_assignment.user_id, replacement.pk)
        self.assertNotEqual(new_assignment.pk, self.original.pk)
        self.assertIsNone(new_assignment.source_offer_id)
        self.assertEqual(new_assignment.engagement_terms_snapshot['worker_id'], replacement.pk)
        self.assertFalse(ShiftOffer.objects.exists())
        self.original.refresh_from_db()
        self.assertEqual(self.original.user_id, self.worker.pk)
        self.assertEqual(RosterCoverVacancy.objects.get().filled_assignment_id, new_assignment.pk)
        with self.assertRaises(IntegrityError), transaction.atomic():
            ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.slot, slot_date=self.day, user=self.worker)

    def test_released_source_is_not_attendance_reminder_or_completed_work_authority(self):
        self.open()
        self.publish()
        self.original.refresh_from_db()
        from attendance.eligibility import _find_matching_assignment
        from shifts.reminders import reminder_due
        from ratings.policy import completed_posted_assignments
        start, end = assignment_interval(self.original)
        self.assertIsNone(_find_matching_assignment(self.worker, self.pharmacy, start + timedelta(hours=1), self.original.pk))
        self.assertIsNone(reminder_due(self.original, start - timedelta(hours=2)))
        self.assertEqual(list(completed_posted_assignments(user=self.worker, now=end + timedelta(days=1))), [])

    def test_real_open_cover_api_requires_preview_and_returns_durable_provenance(self):
        client = client_for(self.owner)
        url = '/api/v1/attendance/roster/manager/open-cover/'
        self.assertEqual(client.post(url, {'assignment_id': self.original.pk}, format='json').status_code, 400)
        response = client.post(url, {'assignment_id': self.original.pk, **self.options}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['shift_id'], self.shift.pk)
        self.assertTrue(response.data['requires_republish'])
        self.assertEqual(response.data['status'], 'OPEN')

    def test_roster_grid_exposes_exact_cover_review_and_scoped_mutation(self):
        client = client_for(self.owner)
        url = '/api/v1/attendance/roster/manager/open-cover/'
        grid_url = '/api/v1/attendance/roster/period/'
        query = {'pharmacy_id': self.pharmacy.pk, 'week_start': str(self.period.week_start)}
        grid = client.get(grid_url, query)
        self.assertEqual(grid.status_code, 200, grid.data)
        row = next(item for item in grid.data['assignments'] if item['id'] == self.original.pk)
        review = row['cover_review']
        self.assertEqual(review['assignment_id'], self.original.pk)
        self.assertEqual(review['worker_id'], self.worker.pk)
        self.assertEqual(review['role'], 'PHARMACIST')
        self.assertEqual(review['start_at'], self.options['expected_start_at'])
        self.assertEqual(review['end_at'], self.options['expected_end_at'])
        self.assertTrue(review['can_request_cover'])
        self.assertFalse(review['needs_unpublish'])
        self.assertIn('PLATFORM', review['cover_audiences'])
        payload = {'assignment_id': self.original.pk, **self.options,
                   'expected_worker_id': self.worker.pk, 'expected_pharmacy_id': self.pharmacy.pk,
                   'expected_role': 'PHARMACIST'}
        foreign, other_pharmacy = make_owner_with_pharmacy('Foreign roster review')
        self.assertEqual(client_for(foreign).get(grid_url, query).status_code, 403)
        self.assertEqual(client_for(foreign).post(url, payload, format='json').status_code, 403)
        for changed in ({'expected_worker_id': foreign.pk}, {'expected_pharmacy_id': other_pharmacy.pk},
                        {'expected_role': 'ASSISTANT'}, {'expected_start_at': 'stale'},
                        {'fixed_rate': '0'}, {'visibility': 'REGION', 'escalation_region': 'foreign'}):
            refused = client.post(url, {**payload, **changed}, format='json')
            self.assertEqual(refused.status_code, 400, refused.data)
        self.original.refresh_from_db()
        self.assertIsNone(self.original.cover_released_at)
        self.assertFalse(RosterCoverVacancy.objects.exists())
        response = client.post(url, payload, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['assignment_id'], self.original.pk)
        self.assertEqual(response.data['slot_id'], self.slot.pk)
        self.assertTrue(response.data['requires_republish'])
        replay = client.post(url, payload, format='json')
        self.assertEqual(replay.status_code, 200, replay.data)
        self.assertEqual(replay.data['id'], response.data['id'])
        self.assertEqual(client.post(url, {**payload, 'fixed_rate': '71.00'}, format='json').status_code, 400)
        self.assertEqual(RosterCoverVacancy.objects.count(), 1)
        self.original.refresh_from_db()
        self.assertEqual(self.original.user_id, self.worker.pk)
        self.assertEqual(self.original.unit_rate, Decimal('47.00'))
        self.assertIsNotNone(self.original.cover_released_at)
