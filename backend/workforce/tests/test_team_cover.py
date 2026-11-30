"""R04A/B/C: named own-team consent and manager approval retain R06 history."""
from concurrent.futures import ThreadPoolExecutor
from datetime import time, timedelta
from threading import Barrier, Event
from unittest import skipUnless
from unittest.mock import patch

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import close_old_connections, connection
from django.test import TestCase, TransactionTestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from notifications.alerts import deliver_alert_email
from notifications.models import AlertEvent
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment, WorkerCoverInvitation
from workforce.models import RosterCoverVacancy, RosterPeriod
from workforce.roster.team_cover import (approve_consented_cover, invite_colleague, preview_response,
    publish_to_team, respond)
from workforce.roster.worker_actions import request_direct_swap, submit_cover_request

BASE = '/api/v1/attendance/roster/team-cover/'


class TeamCoverFixture:
    def setUp(self):
        super().setUp()
        self.owner, self.pharmacy = make_owner_with_pharmacy('Consent pharmacy')
        self.foreign_owner, self.foreign_pharmacy = make_owner_with_pharmacy('Other pharmacy')
        self.pharmacy.timezone = 'Australia/Brisbane'
        self.pharmacy.save(update_fields=['timezone'])
        self.worker, self.worker_member = self.member()
        self.target, self.target_member = self.member('PART_TIME')
        self.peer, self.peer_member = self.member('CASUAL')
        self.outsider = make_user('PHARMACIST')
        Membership.objects.create(user=self.outsider, pharmacy=self.pharmacy, role='PHARMACIST', employment_type='LOCUM')
        self.day = timezone.localdate() + timedelta(days=10)
        self.period = RosterPeriod.objects.create(pharmacy=self.pharmacy,
            week_start=self.day - timedelta(days=self.day.weekday()), created_by=self.owner)
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST',
            employment_type='FULL_TIME', is_roster_container=True, visibility='FULL_PART_TIME')
        self.slot = ShiftSlot.objects.create(shift=self.shift, date=self.day, start_time=time(9), end_time=time(17), roster_period=self.period)
        self.assignment = ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.slot, slot_date=self.day,
            user=self.worker, is_rostered=True, engagement_kind='STAFF_EMPLOYMENT', settlement_channel='TIMESHEET_ONLY',
            engagement_terms_snapshot={'original_private_pay': '47.00', 'membership_id': self.worker_member.pk})
        self.email = patch('notifications.alerts.queue_alert_email').start()
        self.push = patch('notifications.alerts.deliver_created_notification').start()
        self.addCleanup(patch.stopall)

    def member(self, employment='FULL_TIME'):
        worker = make_user('PHARMACIST')
        return worker, Membership.objects.create(user=worker, pharmacy=self.pharmacy, role='PHARMACIST',
            employment_type=employment, status='ACCEPTED', is_active=True)

    def cover(self):
        return submit_cover_request(self.assignment, self.worker, 'Private reason for manager')[0]

    def accept(self, request, target=None):
        target = target or self.target
        invite_colleague(request, self.owner, target)
        preview = preview_response(request, target)
        return respond(request, target, decision='ACCEPTED', expected_version=preview['version'])

    def board(self, user):
        return client_for(user).get(BASE, {'pharmacy_id': self.pharmacy.pk})


class TeamCoverContracts(TeamCoverFixture, TestCase):
    def test_owner_setting_controls_new_requests_and_explicit_manager_publication(self):
        request = self.cover()
        self.assertEqual(self.board(self.target).data['requests'], [])
        self.assertEqual(len(self.board(self.worker).data['requests']), 1)
        self.assertEqual(len(self.board(self.owner).data['requests']), 1)
        with self.assertRaises(PermissionDenied):
            publish_to_team(request, self.worker)
        with self.assertRaises(PermissionDenied):
            invite_colleague(request, self.worker, self.target)
        self.pharmacy.auto_publish_worker_requests = True
        self.pharmacy.save(update_fields=['auto_publish_worker_requests'])
        # Changing the setting does not silently publish a previous private request.
        self.assertEqual(self.board(self.target).data['requests'], [])
        created = self.cover()
        self.assertEqual([row['id'] for row in self.board(self.target).data['requests']], [created.pk])
        publish_to_team(request, self.owner)
        self.assertEqual(len(self.board(self.target).data['requests']), 2)
        self.assignment.refresh_from_db()
        self.assertIsNone(self.assignment.cover_released_at)
        self.assertEqual((Shift.objects.count(), ShiftSlot.objects.count()), (1, 1))

    def test_named_invitation_is_private_idempotent_and_does_not_publish_to_everyone(self):
        request = self.cover()
        first = invite_colleague(request, self.owner, self.target)
        retry = invite_colleague(request, self.owner, self.target)
        self.assertEqual(first.pk, retry.pk)
        self.assertEqual(WorkerCoverInvitation.objects.count(), 1)
        self.assertEqual(AlertEvent.objects.filter(kind='roster_cover_invited').count(), 1)
        self.assertEqual(self.board(self.peer).data['requests'], [])
        visible = self.board(self.target)
        self.assertEqual(visible['Cache-Control'], 'private, no-store')
        row = visible.data['requests'][0]
        self.assertIsNone(row['note'])
        self.assertEqual(row['candidates'], [])
        self.assertNotIn('original_private_pay', str(row))
        self.assertEqual(self.board(self.outsider).status_code, 403)
        self.assertEqual(self.board(self.foreign_owner).status_code, 403)
        with self.assertRaises(PermissionDenied):
            preview_response(request, self.peer)

    def test_no_manager_or_requester_can_forge_target_acceptance(self):
        request = self.cover()
        invite_colleague(request, self.owner, self.target)
        preview = preview_response(request, self.target)
        for actor in (self.owner, self.worker, self.peer, self.outsider):
            response = client_for(actor).post(f'{BASE}{request.pk}/', {
                'action': 'ACCEPTED', 'target_id': self.target.pk, 'expected_version': preview['version']}, format='json')
            self.assertEqual(response.status_code, 403)
        with self.assertRaisesMessage(ValidationError, 'must accept'):
            approve_consented_cover(request, self.target, self.owner)
        self.assignment.refresh_from_db()
        self.assertIsNone(self.assignment.cover_released_at)

    def test_acceptance_binds_own_terms_then_manager_approval_preserves_same_slot_history(self):
        request = self.cover()
        consent = self.accept(request)
        self.assertEqual(consent.accepted_snapshot['terms']['membership_id'], self.target_member.pk)
        self.assertEqual(consent.accepted_snapshot['terms']['employment_type'], 'PART_TIME')
        self.assertNotIn('original_private_pay', str(consent.accepted_snapshot))
        self.assignment.refresh_from_db()
        self.assertIsNone(self.assignment.cover_released_at)
        current = approve_consented_cover(request, self.target, self.owner)
        self.assignment.refresh_from_db()
        self.assertNotEqual(current.pk, self.assignment.pk)
        self.assertEqual((current.shift_id, current.slot_id), (self.shift.pk, self.slot.pk))
        self.assertEqual(self.assignment.user_id, self.worker.pk)
        self.assertEqual(self.assignment.engagement_terms_snapshot['original_private_pay'], '47.00')
        self.assertIsNotNone(self.assignment.cover_released_at)
        self.assertEqual(current.engagement_terms_snapshot['membership_id'], self.target_member.pk)
        vacancy = RosterCoverVacancy.objects.get(original_assignment=self.assignment)
        self.assertEqual((vacancy.status, vacancy.filled_assignment_id), ('FILLED', current.pk))
        self.assertEqual((Shift.objects.count(), ShiftSlot.objects.count()), (1, 1))
        with self.assertRaises(ValidationError):
            approve_consented_cover(request, self.target, self.owner)
        self.assertEqual(ShiftSlotAssignment.objects.filter(cover_released_at__isnull=True).count(), 1)

    def test_stale_preview_and_stale_accepted_terms_require_explicit_rereview(self):
        request = self.cover()
        invite_colleague(request, self.owner, self.target)
        preview = preview_response(request, self.target)
        Membership.objects.filter(pk=self.target_member.pk).update(employment_type='CASUAL')
        with self.assertRaisesMessage(ValidationError, 'changed'):
            respond(request, self.target, decision='ACCEPTED', expected_version=preview['version'])
        self.accept(request)
        Membership.objects.filter(pk=self.target_member.pk).update(employment_type='FULL_TIME')
        with self.assertRaisesMessage(ValidationError, 'changed'):
            approve_consented_cover(request, self.target, self.owner)
        self.assertFalse(self.board(self.owner).data['requests'][0]['invitations'][0]['consent_current'])
        self.accept(request)
        self.assertEqual(approve_consented_cover(request, self.target, self.owner).user_id, self.target.pk)

    def test_changed_occurrence_revoked_member_actor_and_overlap_are_denied(self):
        request = self.cover()
        self.accept(request)
        Membership.objects.filter(pk=self.target_member.pk).update(is_active=False)
        with self.assertRaises(ValidationError):
            approve_consented_cover(request, self.target, self.owner)
        self.assertEqual(self.board(self.target).status_code, 403)
        Membership.objects.filter(pk=self.target_member.pk).update(is_active=True)
        User = type(self.owner)
        User.objects.filter(pk=self.owner.pk).update(is_active=False)
        with self.assertRaises(PermissionDenied):
            approve_consented_cover(request, self.target, self.owner)
        User.objects.filter(pk=self.owner.pk).update(is_active=True)
        ShiftSlot.objects.filter(pk=self.slot.pk).update(start_time=time(10))
        with self.assertRaisesMessage(ValidationError, 'occurrence changed'):
            approve_consented_cover(request, self.target, self.owner)
        ShiftSlot.objects.filter(pk=self.slot.pk).update(start_time=time(9))
        another_slot = ShiftSlot.objects.create(shift=self.shift, date=self.day, start_time=time(10), end_time=time(12))
        ShiftSlotAssignment.objects.create(shift=self.shift, slot=another_slot, slot_date=self.day,
                                          user=self.target, is_rostered=True)
        with self.assertRaisesMessage(ValidationError, 'overlapping'):
            approve_consented_cover(request, self.target, self.owner)

    def test_decline_does_not_require_eligibility_or_terms_and_repeated_decision_is_idempotent(self):
        request = self.cover()
        invite_colleague(request, self.owner, self.target)
        first = respond(request, self.target, decision='DECLINED', expected_version='')
        retry = respond(request, self.target, decision='DECLINED', expected_version='')
        self.assertEqual((first.pk, first.responded_at), (retry.pk, retry.responded_at))
        self.assertEqual(AlertEvent.objects.filter(kind='roster_cover_responded').count(), 2)
        with self.assertRaisesMessage(ValidationError, 'must accept'):
            approve_consented_cover(request, self.target, self.owner)

    def test_named_swap_auto_invites_only_original_target_and_retains_original_assignment(self):
        self.pharmacy.auto_publish_worker_requests = True
        self.pharmacy.save(update_fields=['auto_publish_worker_requests'])
        request, _ = request_direct_swap(self.assignment, self.worker, self.target)
        self.assertEqual(request.cover_invitations.get().target_id, self.target.pk)
        with self.assertRaises(ValidationError):
            invite_colleague(request, self.owner, self.peer)
        self.assertFalse(self.board(self.peer).data['requests'][0]['can_respond'])
        self.accept(request)
        from workforce.roster.worker_actions import approve_direct_swap
        with self.assertRaises(ValidationError):
            approve_direct_swap(request, self.owner, self.peer)
        replacement = approve_direct_swap(request, self.owner)
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.user_id, self.worker.pk)
        self.assertEqual(replacement.user_id, self.target.pk)
        self.assertEqual(replacement.slot_id, self.slot.pk)

    def test_outside_and_foreign_invites_are_denied_and_no_payment_or_public_audience_is_created(self):
        request = self.cover()
        with self.assertRaises(ValidationError):
            invite_colleague(request, self.owner, self.outsider)
        with self.assertRaises(PermissionDenied):
            invite_colleague(request, self.foreign_owner, self.target)
        publish_to_team(request, self.owner)
        self.accept(request)
        self.shift.refresh_from_db()
        self.assertTrue(self.shift.is_roster_container)
        self.assertEqual(self.shift.visibility, 'FULL_PART_TIME')
        self.assertFalse(RosterCoverVacancy.objects.exists())

    def test_legacy_worker_create_uses_same_publication_policy(self):
        self.pharmacy.auto_publish_worker_requests = True
        self.pharmacy.save(update_fields=['auto_publish_worker_requests'])
        with patch('shifts.worker_requests.async_task'):
            response = client_for(self.worker).post('/api/v1/worker-shift-requests/', {
                'pharmacy': self.pharmacy.pk, 'shift': self.assignment.pk, 'role': 'PHARMACIST',
                'slot_date': str(self.day), 'start_time': '09:00', 'end_time': '17:00', 'note': 'Private'}, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(self.board(self.target).data['requests'][0]['id'], response.data['id'])

    def test_queued_invitation_delivery_rechecks_current_membership(self):
        request = self.cover()
        invite_colleague(request, self.owner, self.target)
        event = AlertEvent.objects.get(kind='roster_cover_invited')
        Membership.objects.filter(pk=self.target_member.pk).update(is_active=False)
        with patch('notifications.alerts.send_mail') as send:
            deliver_alert_email(event.pk)
        send.assert_not_called()
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'skipped')

    def test_payroll_preview_and_replacement_keep_target_rates_and_changed_rate_requires_reacceptance(self):
        from onboarding.models import PharmacistOnboarding
        from workforce.models import EmploymentEngagement
        self.pharmacy.use_chemisttasker_payroll = True
        self.pharmacy.state = 'QLD'
        self.pharmacy.public_holiday_region = 'QLD_BRISBANE'
        self.pharmacy.save(update_fields=['use_chemisttasker_payroll', 'state', 'public_holiday_region'])
        PharmacistOnboarding.objects.create(user=self.target, payment_preference='TFN', tfn_number='123456789',
            super_fund_name='Fixture fund', super_usi='fixture-usi', super_member_number='fixture-member')
        terms = EmploymentEngagement.objects.create(membership=self.target_member, effective_from=self.day,
            role='PHARMACIST', employment_type='PART_TIME', pay_basis='ABOVE_AWARD',
            rate_weekday='70', rate_saturday='80', rate_sunday='90', rate_public_holiday='120',
            created_by=self.owner, updated_by=self.owner)
        request = self.cover()
        consent = self.accept(request)
        self.assertEqual(consent.accepted_snapshot['terms']['rates']['weekday'], '70.00')
        EmploymentEngagement.objects.filter(pk=terms.pk).update(rate_weekday='72')
        with self.assertRaisesMessage(ValidationError, 'terms changed'):
            approve_consented_cover(request, self.target, self.owner)
        self.accept(request)
        replacement = approve_consented_cover(request, self.target, self.owner)
        self.assertEqual(replacement.engagement_terms_snapshot['rates']['weekday'], '72.00')
        self.assertEqual(replacement.settlement_channel, 'PAYROLL')


@skipUnless(connection.vendor == 'postgresql', 'Consent transfer concurrency requires PostgreSQL')
class TeamCoverConcurrencyContracts(TeamCoverFixture, TransactionTestCase):
    def test_response_holding_request_refuses_worker_contention_without_deadlocking_approval(self):
        """Force the request -> worker / period -> worker -> request interleaving."""
        from workforce.roster import slot_locking
        request = self.cover()
        self.accept(request)
        request_held, workers_held = Event(), Event()
        real_lock = slot_locking.lock_roster_workers

        def delayed_response_lock(ids):
            request_held.set()
            if not workers_held.wait(timeout=10):
                raise AssertionError('Approval never acquired its worker lock')
            return real_lock(ids)

        def approval_lock(ids):
            rows = real_lock(ids)
            workers_held.set()
            return rows

        def decline():
            close_old_connections()
            try:
                try:
                    respond(request.pk, self.target, decision='DECLINED', expected_version='')
                    return 'declined'
                except ValidationError:
                    return 'contention refused'
            finally:
                close_old_connections()

        def approve():
            close_old_connections()
            try:
                return approve_consented_cover(request.pk, self.target, self.owner).pk
            finally:
                close_old_connections()

        with patch('workforce.roster.team_cover.lock_roster_workers', side_effect=delayed_response_lock), \
             patch('workforce.roster.slot_locking.lock_roster_workers', side_effect=approval_lock), \
             ThreadPoolExecutor(max_workers=2) as executor:
            declining = executor.submit(decline)
            self.assertTrue(request_held.wait(timeout=10))
            approving = executor.submit(approve)
            self.assertEqual(declining.result(timeout=15), 'contention refused')
            replacement_id = approving.result(timeout=15)
        request.refresh_from_db()
        self.assertEqual(request.status, 'APPROVED')
        self.assertEqual(request.cover_invitations.get().status, 'ACCEPTED')
        self.assertEqual(ShiftSlotAssignment.objects.get(pk=replacement_id).user_id, self.target.pk)
        self.assertEqual(ShiftSlotAssignment.objects.filter(cover_released_at__isnull=True).count(), 1)

    def test_two_accepted_targets_and_concurrent_manager_approvals_have_one_current_assignment(self):
        request = self.cover()
        self.accept(request, self.target)
        self.accept(request, self.peer)
        barrier = Barrier(2)

        def approve(target):
            close_old_connections()
            try:
                barrier.wait(timeout=5)
                try:
                    row = approve_consented_cover(request.pk, target, self.owner)
                    return 'approved', row.pk
                except ValidationError:
                    return 'refused', None
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(approve, [self.target, self.peer]))
        self.assertEqual(sorted(state for state, _ in results), ['approved', 'refused'])
        self.assertEqual(ShiftSlotAssignment.objects.filter(cover_released_at__isnull=True).count(), 1)
        self.assertEqual(RosterCoverVacancy.objects.count(), 1)
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.user_id, self.worker.pk)
        self.assertEqual((Shift.objects.count(), ShiftSlot.objects.count()), (1, 1))
