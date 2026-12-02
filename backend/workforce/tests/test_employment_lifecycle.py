"""GM-06-Q02: current dated terms at admission/publication and reminder delivery."""
from datetime import datetime, time, timedelta, timezone as dt_timezone
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError
from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from notifications.alerts import deliver_alert_email
from notifications.delivery_port import authorize_alert_delivery
from notifications.models import AlertEvent, AlertPreference
from notifications.services import _deliver_notification
from organizations.models import PharmacyAdmin
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment
from workforce.employment_lifecycle import KIND, send_due_employment_expiry_reminders
from workforce.models import EmploymentEngagement, RosterPeriod
from workforce.roster.publication import republish_roster_shift, unpublish_roster_shift
from workforce.roster.revisions import get_revision_state
from workforce.roster.validation import worker_issues


class EmploymentLifecycleFixture:
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Dated terms')
        self.pharmacy.timezone = 'Australia/Sydney'
        self.pharmacy.use_chemisttasker_payroll = False
        self.pharmacy.save(update_fields=['timezone', 'use_chemisttasker_payroll'])
        self.worker = make_user('PHARMACIST', first_name='Dated', last_name='Worker')
        self.member = Membership.objects.create(user=self.worker, pharmacy=self.pharmacy,
            role='PHARMACIST', employment_type='FULL_TIME', is_active=True, status='ACCEPTED')
        self.today = timezone.now().astimezone(ZoneInfo('Australia/Sydney')).date()
        self.day = self.today + timedelta(days=3)

    def terms(self, first=None, end=None, *, member=None, pay_basis='ABOVE_AWARD', **fields):
        member = member or self.member
        return EmploymentEngagement.objects.create(membership=member,
            effective_from=first or self.today - timedelta(days=5), effective_to=end,
            role=member.role, employment_type='FULL_TIME', pay_basis=pay_basis,
            rate_weekday=Decimal('50'), rate_saturday=Decimal('65'),
            rate_sunday=Decimal('80'), rate_public_holiday=Decimal('110'),
            created_by=self.owner, updated_by=self.owner, **fields)

    def assignment(self):
        self.period = RosterPeriod.objects.create(pharmacy=self.pharmacy,
            week_start=self.day - timedelta(days=self.day.weekday()), created_by=self.owner)
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            role_needed='PHARMACIST', employment_type='FULL_TIME', visibility='FULL_PART_TIME', is_roster_container=True)
        self.slot = ShiftSlot.objects.create(shift=self.shift, date=self.day,
            start_time=time(9), end_time=time(17), roster_period=self.period)
        self.assigned = ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.slot,
            slot_date=self.day, user=self.worker, is_rostered=True, engagement_kind='STAFF_EMPLOYMENT',
            engagement_terms_snapshot={'original': 'preserved'}, unit_rate=Decimal('50'))

    def publish(self):
        return client_for(self.owner).post('/api/v1/attendance/roster/publish/', {
            'period_id': self.period.pk, 'expected_revision': get_revision_state(self.period).draft_revision,
            'operation_id': str(uuid4()), 'acknowledged_warning_keys': [],
        }, format='json')


class EmploymentCoverageContracts(EmploymentLifecycleFixture, TestCase):
    def test_legacy_non_payroll_staff_and_inclusive_end_keep_the_existing_path(self):
        self.assertEqual(worker_issues(self.pharmacy, self.worker, self.day, time(9), time(17), 'PHARMACIST')[0], [])
        self.terms(end=self.day)
        self.assertEqual(worker_issues(self.pharmacy, self.worker, self.day, time(9), time(17), 'PHARMACIST')[0], [])

    def test_expired_or_future_terms_block_real_legacy_create_without_orphan_rows(self):
        row = self.terms(end=self.day - timedelta(days=1))
        client = client_for(self.owner)
        payload = {'pharmacy_id': self.pharmacy.pk, 'user_id': self.worker.pk, 'role_needed': 'PHARMACIST',
                   'slot_date': str(self.day), 'start_time': '09:00', 'end_time': '17:00'}
        for future_only in (False, True):
            if future_only:
                row.effective_from, row.effective_to = self.day + timedelta(days=1), None
                row.save(update_fields=['effective_from', 'effective_to'])
            response = client.post('/api/v1/roster/create-and-assign-shift/', payload, format='json')
            self.assertEqual(response.status_code, 400, response.data)
            self.assertIn('employment terms covering', str(response.data))
            self.assertFalse(ShiftSlotAssignment.objects.filter(user=self.worker).exists())
            self.assertFalse(Shift.objects.filter(pharmacy=self.pharmacy).exists())

    def test_saved_draft_rechecks_ended_terms_then_successor_allows_publication_without_repricing(self):
        row = self.terms()
        self.assignment()
        before = ShiftSlotAssignment.objects.values().get(pk=self.assigned.pk)
        response = client_for(self.owner).patch(f'/api/v1/workforce/employment-engagements/{row.public_id}/',
            {'effective_to': str(self.day - timedelta(days=1))}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        blocked = self.publish()
        self.assertEqual(blocked.status_code, 409, blocked.data)
        self.assertIn('employment terms covering', str(blocked.data))
        self.period.refresh_from_db()
        self.assertEqual(self.period.status, 'DRAFT')
        self.assertEqual(ShiftSlotAssignment.objects.values().get(pk=self.assigned.pk), before)
        self.terms(first=self.day)
        allowed = self.publish()
        self.assertEqual(allowed.status_code, 200, allowed.data)
        self.assigned.refresh_from_db()
        self.assertEqual(self.assigned.engagement_terms_snapshot, before['engagement_terms_snapshot'])
        self.assertEqual(self.assigned.unit_rate, before['unit_rate'])

    def test_overnight_needs_successor_but_midnight_end_does_not(self):
        self.terms(end=self.day)
        issues, _ = worker_issues(self.pharmacy, self.worker, self.day, time(22), time(2), 'PHARMACIST')
        self.assertEqual(issues[0]['type'], 'EMPLOYMENT_TERMS_EXPIRED')
        self.assertEqual(issues[0]['uncovered_date'], str(self.day + timedelta(days=1)))
        self.assertEqual(worker_issues(self.pharmacy, self.worker, self.day, time(22), time(0), 'PHARMACIST')[0], [])
        self.terms(first=self.day + timedelta(days=1))
        self.assertEqual(worker_issues(self.pharmacy, self.worker, self.day, time(22), time(2), 'PHARMACIST')[0], [])

    def test_gap_and_foreign_pharmacy_terms_do_not_fill_this_pharmacy_coverage(self):
        self.terms(end=self.day - timedelta(days=1))
        self.terms(first=self.day + timedelta(days=1))
        _, other = make_owner_with_pharmacy('Other dated terms')
        other_member = Membership.objects.create(user=self.worker, pharmacy=other, role='PHARMACIST',
            employment_type='FULL_TIME', is_active=True, status='ACCEPTED')
        row = self.terms(first=self.day)
        row.membership = other_member
        row.save(update_fields=['membership'])
        issues, _ = worker_issues(self.pharmacy, self.worker, self.day, time(9), time(17), 'PHARMACIST')
        self.assertEqual(issues[0]['type'], 'EMPLOYMENT_TERMS_EXPIRED')

    def test_single_shift_republish_rechecks_terms_and_preserves_assignment(self):
        row = self.terms()
        self.assignment()
        self.assertEqual(self.publish().status_code, 200)
        unpublish_roster_shift(self.slot, self.owner)
        row.effective_to = self.day - timedelta(days=1)
        row.save(update_fields=['effective_to'])
        with self.assertRaisesMessage(ValidationError, 'employment terms covering'):
            republish_roster_shift(self.slot, self.owner, notify='none')
        self.slot.refresh_from_db()
        self.assigned.refresh_from_db()
        self.assertIsNotNone(self.slot.unpublished_at)
        self.assertIsNone(self.assigned.cover_released_at)


class EmploymentReminderContracts(EmploymentLifecycleFixture, TestCase):
    def junior_terms(self, local_day, review, *, pay_basis='ABOVE_AWARD', end=None):
        self.member.role = 'ASSISTANT'
        self.member.save(update_fields=['role'])
        self.worker.role = 'OTHER_STAFF'
        self.worker.save(update_fields=['role'])
        snapshot = {'rate_scope': 'junior', 'next_rate_review_date': str(review)}
        return self.terms(first=local_day - timedelta(days=28), end=end or review - timedelta(days=1),
            pay_basis=pay_basis, award_rate_snapshot={'award_floor': snapshot} if pay_basis == 'ABOVE_AWARD' else snapshot)

    def test_junior_review_reminder_uses_the_actual_rate_date_across_local_dst_and_dedupes(self):
        # Local midnight before the Sydney clock change, although UTC is still the prior day.
        now = datetime(2026, 10, 3, 14, tzinfo=dt_timezone.utc)
        local_day = now.astimezone(ZoneInfo('Australia/Sydney')).date()
        review = local_day + timedelta(days=14)
        row = self.junior_terms(local_day, review)
        manager = make_user('OWNER')
        PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, admin_level='MANAGER', is_active=True)
        with patch('workforce.employment_lifecycle.timezone.now', return_value=now - timedelta(seconds=1)):
            self.assertEqual(send_due_employment_expiry_reminders(), 0)
            self.assertFalse(AlertEvent.objects.filter(kind=KIND).exists())
        with patch('workforce.employment_lifecycle.timezone.now', return_value=now):
            self.assertEqual(send_due_employment_expiry_reminders(), 1)
            send_due_employment_expiry_reminders()
            events = list(AlertEvent.objects.filter(kind=KIND).select_related('notification'))
            self.assertCountEqual([event.user_id for event in events], [self.owner.pk, manager.pk])
            for event in events:
                self.assertTrue(authorize_alert_delivery(event))
                self.assertIn(f'end on {row.effective_to}', event.notification.body)
                self.assertIn(f'junior Award rate is due for review on {review}', event.notification.body)

    def test_direct_award_junior_review_receipt_is_revoked_if_successor_covers_review(self):
        now = datetime(2026, 12, 1, 13, tzinfo=dt_timezone.utc)
        local_day = now.astimezone(ZoneInfo('Australia/Sydney')).date()
        review = local_day + timedelta(days=14)
        self.junior_terms(local_day, review, pay_basis='AWARD')
        with patch('workforce.employment_lifecycle.timezone.now', return_value=now):
            self.assertEqual(send_due_employment_expiry_reminders(), 1)
            event = AlertEvent.objects.get(user=self.owner, kind=KIND)
            self.terms(first=review)
            self.assertEqual(send_due_employment_expiry_reminders(), 0)
            self.assertFalse(authorize_alert_delivery(event))
            with patch('notifications.alerts.send_mail') as email:
                deliver_alert_email(event.pk)
            email.assert_not_called()

    def test_intern_and_earlier_junior_fixed_term_keep_seven_day_expiry(self):
        now = datetime(2026, 12, 1, 13, tzinfo=dt_timezone.utc)
        local_day = now.astimezone(ZoneInfo('Australia/Sydney')).date()
        review = local_day + timedelta(days=14)
        row = self.junior_terms(local_day, review, end=review - timedelta(days=2))
        intern = make_user('OTHER_STAFF')
        intern_member = Membership.objects.create(user=intern, pharmacy=self.pharmacy, role='INTERN',
            employment_type='FULL_TIME', is_active=True, status='ACCEPTED')
        self.terms(first=local_day - timedelta(days=29), end=row.effective_to, member=intern_member,
            award_rate_snapshot={'rate_scope': 'adult', 'next_rate_review_date': None})
        with patch('workforce.employment_lifecycle.timezone.now', return_value=now):
            self.assertEqual(send_due_employment_expiry_reminders(), 0)
        with patch('workforce.employment_lifecycle.timezone.now', return_value=now + timedelta(days=5)):
            self.assertEqual(send_due_employment_expiry_reminders(), 2)
            self.assertEqual(AlertEvent.objects.filter(kind=KIND, user=self.owner).count(), 2)
            for event in AlertEvent.objects.filter(kind=KIND, user=self.owner):
                self.assertNotIn('junior Award rate is due for review', event.notification.body)

    def test_daily_retry_dedupes_current_managers_and_excludes_worker_comms_and_foreign_owner(self):
        self.terms(end=self.today + timedelta(days=7))
        staff_manager = make_user('OWNER')
        PharmacyAdmin.objects.create(user=staff_manager, pharmacy=self.pharmacy, admin_level='MANAGER', is_active=True)
        comms = make_user('OWNER')
        PharmacyAdmin.objects.create(user=comms, pharmacy=self.pharmacy, admin_level='COMMUNICATION_MANAGER', is_active=True)
        self.assertEqual(send_due_employment_expiry_reminders(), 1)
        self.assertEqual(send_due_employment_expiry_reminders(), 1)
        self.assertEqual(set(AlertEvent.objects.values_list('user_id', flat=True)), {self.owner.pk, staff_manager.pk})
        for event in AlertEvent.objects.select_related('notification'):
            self.assertTrue(authorize_alert_delivery(event))
            self.assertEqual(event.action_url, f'/dashboard/workforce/settings?pharmacy_id={self.pharmacy.pk}&tab=employment')
            self.assertIn('Dated Worker', event.notification.body)
            self.assertEqual(event.notification.payload, {'kind': KIND, 'category': 'roster', 'important': False})

    def test_successor_and_removed_membership_suppress_new_or_previously_queued_notice(self):
        row = self.terms(end=self.today + timedelta(days=3))
        send_due_employment_expiry_reminders()
        event = AlertEvent.objects.get(user=self.owner, kind=KIND)
        self.terms(first=row.effective_to + timedelta(days=1))
        self.assertEqual(send_due_employment_expiry_reminders(), 0)
        self.assertFalse(authorize_alert_delivery(event))
        self.assertEqual(client_for(self.owner).get(f'/api/v1/alerts/{event.notification_id}/').status_code, 404)
        with patch('notifications.alerts.send_mail') as email, patch('notifications.services._broadcast') as socket:
            deliver_alert_email(event.pk)
            _deliver_notification(event.notification)
        email.assert_not_called()
        socket.assert_not_called()
        EmploymentEngagement.objects.exclude(pk=row.pk).delete()
        Membership.objects.filter(pk=self.member.pk).update(is_active=False)
        self.assertFalse(authorize_alert_delivery(event))

    def test_manager_revocation_and_changed_end_date_revoke_detail_and_email(self):
        row = self.terms(end=self.today + timedelta(days=2))
        manager = make_user('OWNER')
        admin = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, admin_level='ROSTER_MANAGER', is_active=True)
        send_due_employment_expiry_reminders()
        event = AlertEvent.objects.get(user=manager, kind=KIND)
        self.assertEqual(client_for(manager).get(f'/api/v1/alerts/{event.notification_id}/').status_code, 200)
        admin.is_active = False
        admin.save(update_fields=['is_active'])
        self.assertEqual(client_for(manager).get(f'/api/v1/alerts/{event.notification_id}/').status_code, 404)
        owner_event = AlertEvent.objects.get(user=self.owner, kind=KIND)
        row.effective_to += timedelta(days=2)
        row.save(update_fields=['effective_to'])
        self.assertFalse(authorize_alert_delivery(owner_event))
        send_due_employment_expiry_reminders()
        self.assertEqual(AlertEvent.objects.filter(user=self.owner).count(), 2)

    def test_window_uses_pharmacy_local_date_and_optional_channel_preferences(self):
        # Sydney is already on 2 December while UTC is still 1 December.
        now = datetime(2026, 12, 1, 14, tzinfo=dt_timezone.utc)
        self.today = now.astimezone(ZoneInfo('Australia/Sydney')).date()
        self.terms(first=self.today - timedelta(days=3), end=self.today + timedelta(days=7))
        AlertPreference.objects.create(user=self.owner, category='roster', app_enabled=False, email_enabled=True)
        with patch('workforce.employment_lifecycle.timezone.now', return_value=now):
            self.assertEqual(send_due_employment_expiry_reminders(), 1)
            event = AlertEvent.objects.get(user=self.owner)
            self.assertIsNone(event.notification_id)
            with patch('notifications.alerts.send_mail', return_value=1) as send:
                deliver_alert_email(event.pk)
            self.assertIn('/dashboard/workforce/settings?pharmacy_id=', send.call_args.args[1])
            self.assertEqual(AlertEvent.objects.get(pk=event.pk).email_status, 'sent')
