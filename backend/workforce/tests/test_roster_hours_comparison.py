"""GM-06-Q03: approved payroll-only informational roster comparison."""
from datetime import date, time, timedelta
from decimal import Decimal
from queue import Queue
from threading import Event, Thread
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.db import close_old_connections, connection, transaction
from django.test import TestCase, TransactionTestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment
from users.models import User
from workforce.employment_terms import normalise_part_time_pattern
from workforce.models import EmploymentEngagement, MembershipWorkSettings, RosterPeriod, RosterPublicationAudit
from workforce.roster.periods import validate_roster_period
from workforce.roster.revisions import get_revision_state


class HoursComparisonFixture:
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Hours review')
        self.pharmacy.use_chemisttasker_payroll = True
        self.pharmacy.timezone = 'Australia/Brisbane'
        self.pharmacy.save(update_fields=['use_chemisttasker_payroll', 'timezone'])
        self.worker = make_user('PHARMACIST', first_name='Mia', last_name='Worker')
        self.member = Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role='PHARMACIST',
            employment_type='PART_TIME', is_active=True, status='ACCEPTED')
        self.day = date(2030, 1, 7)
        self.period = RosterPeriod.objects.create(pharmacy=self.pharmacy, week_start=self.day, created_by=self.owner)
        pattern = normalise_part_time_pattern({'days': [{'weekday': 0, 'start_time': '09:00', 'end_time': '17:00',
            'meal_break_minutes': 30, 'meal_break_start': '12:00'}]})
        self.terms = EmploymentEngagement.objects.create(membership=self.member,
            effective_from=self.day - timedelta(days=30), employment_type='PART_TIME', role='PHARMACIST',
            pay_basis='ABOVE_AWARD', ordinary_hours_pattern=pattern, rate_weekday=Decimal('50'),
            rate_saturday=Decimal('65'), rate_sunday=Decimal('80'), rate_public_holiday=Decimal('110'),
            created_by=self.owner, updated_by=self.owner)
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST',
            employment_type='PART_TIME', visibility='FULL_PART_TIME', is_roster_container=True)
        self.slot = ShiftSlot.objects.create(shift=self.shift, date=self.day, start_time=time(9), end_time=time(17),
            roster_period=self.period, planned_break_minutes=30, planned_breaks=[
                {'kind': 'PAID', 'minutes': 10, 'start_time': '10:30'},
                {'kind': 'UNPAID', 'minutes': 30, 'start_time': '12:00'}])
        self.assignment = ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.slot, slot_date=self.day,
            user=self.worker, is_rostered=True, engagement_kind='STAFF_EMPLOYMENT', settlement_channel='PAYROLL',
            payment_preference_snapshot='TFN', unit_rate=Decimal('50'))

    def warnings(self):
        validation = validate_roster_period(self.period)
        self.assertTrue(validation['is_valid'], validation)
        return [row for row in validation['warnings'] if row['type'] == 'CONTRACTED_HOURS_DIFFERENCE']

    def review(self, actor=None):
        return client_for(actor or self.owner).post('/api/v1/workforce/roster/validate/', {
            'period_id': self.period.pk, 'expected_revision': get_revision_state(self.period).draft_revision,
        }, format='json')

    def command(self, keys):
        return {'period_id': self.period.pk, 'expected_revision': get_revision_state(self.period).draft_revision,
                'operation_id': str(uuid4()), 'acknowledged_warning_keys': keys}


class RosterHoursComparisonContracts(HoursComparisonFixture, TestCase):
    def test_equal_pattern_counts_paid_break_inside_span_and_unpaid_once(self):
        self.assertEqual(self.warnings(), [])
        self.slot.planned_breaks = []  # Established legacy duration remains unpaid.
        self.slot.planned_break_minutes = 30
        self.slot.save(update_fields=['planned_breaks', 'planned_break_minutes'])
        self.assertEqual(self.warnings(), [])

    def test_both_directions_report_exact_rostered_agreed_difference_as_warning_only(self):
        for finish, difference in ((16, -60), (18, 60)):
            self.slot.end_time = time(finish)
            self.slot.save(update_fields=['end_time'])
            warning, = self.warnings()
            self.assertEqual(warning['agreed_minutes'], 450)
            self.assertEqual(warning['rostered_paid_minutes'], 450 + difference)
            self.assertEqual(warning['difference_minutes'], difference)
            self.assertEqual(warning['agreement_source'], 'DATED_ORDINARY_HOURS')
            self.assertIn('Mia Worker', warning['message'])
            self.assertIn('does not change pay', warning['message'])
            self.assignment.refresh_from_db()
            self.assertEqual(self.assignment.unit_rate, Decimal('50'))

    def test_same_total_on_different_day_is_an_ordinary_pattern_warning(self):
        self.slot.date += timedelta(days=1)
        self.slot.save(update_fields=['date'])
        self.assignment.slot_date = self.slot.date
        self.assignment.save(update_fields=['slot_date'])
        warning, = self.warnings()
        self.assertEqual(warning['difference_minutes'], 0)
        self.assertEqual(warning['pattern_difference_dates'], [str(self.day), str(self.day + timedelta(days=1))])

    def test_known_weekly_setting_is_fallback_but_future_or_ambiguous_terms_are_not_guessed(self):
        self.terms.delete()
        settings = MembershipWorkSettings.objects.create(membership=self.member,
            contracted_weekly_minutes=1200, effective_from=self.day)
        warning, = self.warnings()
        self.assertEqual(warning['agreement_source'], 'CONTRACTED_WEEKLY_MINUTES')
        self.assertEqual((warning['agreed_minutes'], warning['difference_minutes']), (1200, -750))
        settings.effective_from = self.day + timedelta(days=1)
        settings.save(update_fields=['effective_from'])
        self.assertEqual(self.warnings(), [])

    def test_no_warning_for_nonpayroll_invoice_only_timesheet_only_or_outside_work(self):
        self.slot.end_time = time(16)
        self.slot.save(update_fields=['end_time'])
        self.pharmacy.use_chemisttasker_payroll = False
        self.pharmacy.save(update_fields=['use_chemisttasker_payroll'])
        self.assertEqual(self.warnings(), [])
        self.pharmacy.use_chemisttasker_payroll = True
        self.pharmacy.save(update_fields=['use_chemisttasker_payroll'])
        for channel in ('INVOICE', 'TIMESHEET_ONLY'):
            self.assignment.settlement_channel = channel
            self.assignment.save(update_fields=['settlement_channel'])
            self.assertEqual(self.warnings(), [])
        self.assignment.is_rostered = False
        self.assignment.save(update_fields=['is_rostered'])
        self.assertEqual(self.warnings(), [])

    def test_no_assignments_still_shows_known_zero_rostered_hours(self):
        self.assignment.delete()
        warning, = self.warnings()
        self.assertEqual((warning['rostered_paid_minutes'], warning['agreed_minutes'], warning['difference_minutes']), (0, 450, -450))

    def test_warning_is_visible_to_current_manager_and_publishable_after_existing_review(self):
        self.slot.end_time = time(16)
        self.slot.save(update_fields=['end_time'])
        before = ShiftSlotAssignment.objects.values().get(pk=self.assignment.pk)
        other, _ = make_owner_with_pharmacy('Foreign hours')
        self.assertEqual(self.review(other).status_code, 403)
        self.assertEqual(self.review(self.worker).status_code, 403)
        review = self.review()
        self.assertEqual(review.status_code, 200, review.data)
        keys = [row['warning_key'] for row in review.data['warnings']]
        self.assertEqual(len(keys), 1)
        body = self.command(keys)
        with patch('workforce.roster.publication.notify_roster_publication'):
            response = client_for(self.owner).post('/api/v1/workforce/roster/publish/', body, format='json')
            self.assertEqual(response.status_code, 200, response.data)
            replay = client_for(self.owner).post('/api/v1/attendance/roster/publish/', body, format='json')
        self.assertEqual(replay.status_code, 200)
        self.assertEqual(replay.data, response.data)
        self.assertEqual(RosterPublicationAudit.objects.count(), 1)
        self.assertEqual(ShiftSlotAssignment.objects.values().get(pk=self.assignment.pk), before)

    def test_changed_agreement_requires_fresh_warning_review_and_keeps_published_audit_frozen(self):
        self.terms.delete()
        settings = MembershipWorkSettings.objects.create(membership=self.member, contracted_weekly_minutes=1200)
        old = self.review().data
        body = self.command([row['warning_key'] for row in old['warnings']])
        settings.contracted_weekly_minutes = 900
        settings.save(update_fields=['contracted_weekly_minutes'])
        refused = client_for(self.owner).post('/api/v1/workforce/roster/publish/', body, format='json')
        self.assertEqual(refused.status_code, 409)
        self.assertFalse(RosterPublicationAudit.objects.exists())
        reviewed = self.review().data
        body = self.command([row['warning_key'] for row in reviewed['warnings']])
        with patch('workforce.roster.publication.notify_roster_publication'):
            self.assertEqual(client_for(self.owner).post('/api/v1/workforce/roster/publish/', body, format='json').status_code, 200)
        audit = RosterPublicationAudit.objects.get()
        self.assertEqual(audit.validation_snapshot['warnings'][0]['agreed_minutes'], 900)
        settings.contracted_weekly_minutes = 600
        settings.save(update_fields=['contracted_weekly_minutes'])
        audit.refresh_from_db()
        self.assertEqual(audit.validation_snapshot['warnings'][0]['agreed_minutes'], 900)

    def test_existing_weekly_hours_writer_keeps_current_manager_scope(self):
        body = {'membership_id': self.member.pk, 'contracted_weekly_minutes': 900}
        other, _ = make_owner_with_pharmacy('Other agreement')
        for actor in (self.worker, other):
            result = client_for(actor).post('/api/v1/workforce/work-settings/', body, format='json')
            self.assertEqual(result.status_code, 403, result.data)
        self.assertFalse(MembershipWorkSettings.objects.exists())
        result = client_for(self.owner).post('/api/v1/workforce/work-settings/', body, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(MembershipWorkSettings.objects.get(membership=self.member).contracted_weekly_minutes, 900)


@skipUnless(connection.vendor == 'postgresql', 'Requires PostgreSQL row locks.')
class RosterHoursMutexContracts(HoursComparisonFixture, TransactionTestCase):
    def test_zero_roster_hours_cannot_publish_past_a_concurrent_employment_writer(self):
        self.assignment.delete()
        review = self.review().data
        body = self.command([row['warning_key'] for row in review['warnings']])
        holding, release, results = Event(), Event(), Queue()
        def writer():
            close_old_connections()
            try:
                with transaction.atomic():
                    User.objects.select_for_update(no_key=True).get(pk=self.worker.pk)
                    holding.set()
                    if not release.wait(10):
                        raise AssertionError('Employment writer barrier timed out')
                results.put('committed')
            except Exception as exc:
                results.put(exc)
            finally:
                connection.close()
        thread = Thread(target=writer, daemon=True)
        thread.start()
        try:
            self.assertTrue(holding.wait(10))
            result = client_for(self.owner).post('/api/v1/workforce/roster/publish/', body, format='json')
            self.assertEqual(result.status_code, 409, result.data)
            self.assertFalse(RosterPublicationAudit.objects.exists())
        finally:
            release.set()
            thread.join(15)
        self.assertFalse(thread.is_alive())
        self.assertEqual(results.get(timeout=2), 'committed')
        with patch('workforce.roster.publication.notify_roster_publication'):
            self.assertEqual(client_for(self.owner).post('/api/v1/workforce/roster/publish/', body, format='json').status_code, 200)

    def test_actual_weekly_hours_writer_uses_publication_mutex_and_replaces_stale_warning(self):
        self.assignment.delete()
        self.terms.delete()
        MembershipWorkSettings.objects.create(membership=self.member, contracted_weekly_minutes=1200)
        reviewed = self.review().data
        body = self.command([row['warning_key'] for row in reviewed['warnings']])
        holding, release, results = Event(), Event(), Queue()
        persist = MembershipWorkSettings.objects.update_or_create
        def pause_before_persist(*args, **kwargs):
            holding.set()
            if not release.wait(10):
                raise AssertionError('Weekly agreement writer barrier timed out')
            return persist(*args, **kwargs)
        def writer():
            close_old_connections()
            try:
                response = client_for(self.owner).post('/api/v1/workforce/work-settings/', {
                    'membership_id': self.member.pk, 'contracted_weekly_minutes': 900,
                }, format='json')
                results.put(response.status_code)
            except Exception as exc:
                results.put(exc)
            finally:
                connection.close()
        with patch('workforce.views.MembershipWorkSettings.objects.update_or_create', side_effect=pause_before_persist):
            thread = Thread(target=writer, daemon=True)
            thread.start()
            try:
                self.assertTrue(holding.wait(10))
                result = client_for(self.owner).post('/api/v1/workforce/roster/publish/', body, format='json')
                self.assertEqual(result.status_code, 409, result.data)
                self.assertFalse(RosterPublicationAudit.objects.exists())
            finally:
                release.set()
                thread.join(15)
        self.assertFalse(thread.is_alive())
        self.assertEqual(results.get(timeout=2), 200)
        refused = client_for(self.owner).post('/api/v1/workforce/roster/publish/', body, format='json')
        self.assertEqual(refused.status_code, 409, refused.data)
        self.assertFalse(RosterPublicationAudit.objects.exists())
        self.assertEqual(self.review().data['warnings'][0]['agreed_minutes'], 900)
