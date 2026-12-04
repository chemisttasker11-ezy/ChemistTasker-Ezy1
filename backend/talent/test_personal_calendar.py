"""Decision 54: private busy import, authoritative own work export and recovery."""
import uuid
from datetime import datetime, time, timedelta, timezone as dt_timezone
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, IntegrityError, transaction
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_staff_member
from memberships.models import Membership
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment, ShiftOffer
from talent.models import UserAvailability
from talent.personal_calendar_models import PersonalCalendarConnection, PersonalCalendarBusyInterval
from talent.personal_calendar import revoke_personal_calendars, revoke_personal_calendar_device
from shifts.talent_availability import unbooked_shift_occurrences
from workforce.roster.validation import worker_issues
from workforce.models import RosterPeriod, WorkforceLeaveRequest


class CalendarFixture:
    def setup_calendar(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Personal calendar pharmacy')
        self.worker, self.membership = make_staff_member(self.pharmacy)
        Membership.objects.filter(pk=self.membership.pk).update(employment_type='FULL_TIME')
        self.peer, _ = make_staff_member(self.pharmacy)
        self.day = timezone.now().date() + timedelta(days=12)
        self.start = datetime.combine(self.day, time(0), dt_timezone.utc)
        self.end = self.start + timedelta(days=3)
        self.device, self.consent = str(uuid.uuid4()), str(uuid.uuid4())
        self.url = f'/api/v1/personal-calendar/{self.device}/'

    def consent_data(self, **extra):
        return {'account_id': self.worker.pk, 'consent_id': self.consent, 'expected_consent_id': None,
                'export_enabled': True, 'import_enabled': True, **extra}

    def sync_data(self, **extra):
        return {'account_id': self.worker.pk, 'consent_id': self.consent, 'sequence': 1,
                'window_start': self.start.isoformat(), 'window_end': self.end.isoformat(),
                'busy': [{'start_at': (self.start + timedelta(hours=1)).isoformat(),
                          'end_at': (self.start + timedelta(hours=2)).isoformat()}], **extra}

    def connect(self, **extra):
        return client_for(self.worker).put(self.url, self.consent_data(**extra), format='json')

    def sync(self, **extra):
        return client_for(self.worker).post(self.url + 'sync/', self.sync_data(**extra), format='json')

    def revoke(self):
        return client_for(self.worker).delete(self.url, {'account_id': self.worker.pk,
                                                       'consent_id': self.consent}, format='json')

    def work(self, user=None):
        user = user or self.worker
        return client_for(user).get('/api/v1/personal-calendar/work/', {
            'account_id': user.pk, 'start': self.start.isoformat(), 'end': self.end.isoformat(),
        })

    def assignment(self, *, worker=None, published=True, booked=False, **overrides):
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='ASSISTANT',
            employment_type='LOCUM' if booked else 'FULL_TIME', min_hourly_rate=45, max_hourly_rate=60,
            is_roster_container=not booked)
        monday = self.day - timedelta(days=self.day.weekday())
        period, _ = RosterPeriod.objects.get_or_create(pharmacy=self.pharmacy, week_start=monday,
                                                       defaults={'status': 'DRAFT'})
        RosterPeriod.objects.filter(pk=period.pk).update(status='DRAFT')
        period.refresh_from_db()
        slot = ShiftSlot.objects.create(shift=shift, date=self.day, start_time=time(9), end_time=time(17),
                                       roster_period=None if booked else period)
        offer = ShiftOffer.objects.create(shift=shift, user=worker or self.worker, slot=slot,
                                         status='ACCEPTED') if booked else None
        result = ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=self.day,
            user=worker or self.worker, is_rostered=not booked, source_offer=offer,
            engagement_kind='INDEPENDENT_CONTRACTOR' if booked else 'STAFF_EMPLOYMENT', **overrides)
        if published:
            RosterPeriod.objects.filter(pk=period.pk).update(status='PUBLISHED')
        return result


class PersonalCalendarContracts(CalendarFixture, TestCase):
    def setUp(self):
        self.setup_calendar()

    def test_explicit_consent_required_and_unknown_fields_are_rejected(self):
        self.assertEqual(self.sync().status_code, 409)
        self.assertEqual(self.connect(title='Private medical visit').status_code, 400)
        self.assertEqual(self.connect().status_code, 200)
        response = self.sync()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response['Cache-Control'], 'private, no-store')
        self.assertEqual(response.data['busy_count'], 1)
        self.assertFalse(UserAvailability.objects.exists())

    def test_account_and_device_isolation_with_no_calendar_metadata(self):
        self.connect(); self.sync()
        for user in [self.peer, self.owner]:
            result = client_for(user).get(self.url, {'account_id': self.worker.pk})
            self.assertEqual(result.status_code, 403)
            result = client_for(user).get(self.url, {'account_id': user.pk})
            self.assertEqual(result.data['busy_count'], 0)
            result = client_for(user).post(self.url+'sync/', self.sync_data(account_id=user.pk), format='json')
            self.assertEqual(result.status_code, 409)
        self.assertEqual(APIClient().get(self.url, {'account_id': self.worker.pk}).status_code, 401)
        self.assertEqual(self.sync(busy=[dict(self.sync_data()['busy'][0], title='Do not store')]).status_code, 400)
        fields = {field.name for field in PersonalCalendarBusyInterval._meta.fields}
        self.assertEqual(fields, {'id', 'connection', 'start_at', 'end_at'})

    def test_snapshot_retry_monotonicity_and_interrupted_response(self):
        self.connect()
        self.assertEqual(self.connect().status_code, 200)
        self.assertEqual(self.sync().status_code, 200)
        self.assertEqual(self.sync().status_code, 200)
        self.assertEqual(PersonalCalendarBusyInterval.objects.count(), 1)
        self.assertEqual(self.sync(busy=[]).status_code, 409)
        self.assertEqual(self.sync(sequence=2, busy=[]).status_code, 200)
        self.assertEqual(self.sync().status_code, 409)
        self.assertFalse(PersonalCalendarBusyInterval.objects.exists())

    def test_permission_withdrawal_rejects_late_upload_and_requires_new_consent(self):
        self.connect(); self.sync()
        self.assertEqual(self.revoke().status_code, 200)
        self.assertEqual(self.revoke().status_code, 200)
        self.assertFalse(PersonalCalendarBusyInterval.objects.exists())
        self.assertEqual(self.sync(sequence=2).status_code, 409)
        self.assertEqual(self.connect().status_code, 409)
        old = self.consent
        self.consent = str(uuid.uuid4())
        self.assertEqual(self.connect(expected_consent_id=old).status_code, 200)
        self.assertEqual(self.sync().status_code, 200)
        result = client_for(self.worker).delete(self.url, {'account_id': self.worker.pk,
                                                           'consent_id': old}, format='json')
        self.assertEqual(result.status_code, 409)
        self.assertEqual(PersonalCalendarBusyInterval.objects.count(), 1)

    def test_other_device_busy_time_survives_disconnection(self):
        self.connect(); self.sync()
        second = PersonalCalendarConnection.objects.create(user=self.worker, device_id=uuid.uuid4(),
            consent_id=uuid.uuid4(), export_enabled=True, import_enabled=True)
        PersonalCalendarBusyInterval.objects.create(connection=second, start_at=self.start, end_at=self.end)
        self.revoke()
        self.assertEqual(PersonalCalendarBusyInterval.objects.get().connection_id, second.pk)
        revoke_personal_calendars(self.worker)
        self.assertFalse(PersonalCalendarBusyInterval.objects.exists())
        self.assertEqual(self.sync().status_code, 409)

    def test_database_constraints_reject_duplicate_devices_and_nonpositive_busy_intervals(self):
        self.connect()
        connection_row = PersonalCalendarConnection.objects.get()
        with self.assertRaises(IntegrityError), transaction.atomic():
            PersonalCalendarConnection.objects.create(user=self.worker, device_id=self.device, consent_id=uuid.uuid4())
        with self.assertRaises(IntegrityError), transaction.atomic():
            PersonalCalendarBusyInterval.objects.create(connection=connection_row, start_at=self.start, end_at=self.start)
        self.assertEqual(PersonalCalendarConnection.objects.count(), 1)
        self.assertFalse(PersonalCalendarBusyInterval.objects.exists())

    def test_overlaps_are_merged_without_changing_manual_availability(self):
        manual = UserAvailability.objects.create(user=self.worker, date=self.day, start_time=time(0),
                                                end_time=time(0), is_all_day=True)
        self.connect()
        first = self.sync_data()['busy'][0]
        second = {'start_at': first['end_at'], 'end_at': (self.start+timedelta(hours=3)).isoformat()}
        self.assertEqual(self.sync(busy=[second, first, first]).data['busy_count'], 1)
        self.assertEqual(PersonalCalendarBusyInterval.objects.get().end_at, self.start+timedelta(hours=3))
        manual.refresh_from_db()
        self.assertTrue(manual.is_all_day)
        self.assertFalse(manual.is_unavailable)

    def test_busy_interval_uses_real_offsets_and_exclusive_end(self):
        self.connect()
        self.assertEqual(self.sync(busy=[{'start_at': str(self.day)+'T09:00:00+10:00',
            'end_at': str(self.day)+'T10:00:00+10:00'}]).status_code, 400)  # outside UTC window
        self.assertEqual(self.sync(busy=[{'start_at': str(self.day)+'T10:00:00+10:00',
            'end_at': str(self.day)+'T11:00:00+10:00'}]).status_code, 200)
        row = PersonalCalendarBusyInterval.objects.get()
        self.assertEqual(row.start_at, self.start)
        self.assertEqual(self.sync(sequence=2, busy=[{'start_at': str(self.day)+'T11:00:00',
            'end_at': str(self.day)+'T12:00:00'}]).status_code, 400)

    def test_imported_busy_excludes_matches_and_roster_warns_without_cancelling(self):
        assignment = self.assignment()
        from organizations.timezone import get_pharmacy_timezone
        local = get_pharmacy_timezone(self.pharmacy)
        busy_start = datetime.combine(self.day, time(18), local)
        busy_end = datetime.combine(self.day, time(19), local)
        self.connect()
        self.assertEqual(self.sync(busy=[{'start_at': busy_start.isoformat(), 'end_at': busy_end.isoformat()}]).status_code, 200)
        shift = assignment.shift
        proposed = [{'date': self.day, 'start_time': time(18), 'end_time': time(19)}]
        self.assertEqual(unbooked_shift_occurrences(self.worker, shift, proposed), [])
        # Peer has no booking or imported block: same date remains eligible.
        self.assertEqual(unbooked_shift_occurrences(self.peer, shift, proposed), proposed)
        _, warnings = worker_issues(self.pharmacy, self.worker, self.day, time(18), time(19), 'ASSISTANT',
                                     exclude_assignment_id=assignment.pk)
        self.assertTrue(any(row['type'] == 'AVAILABILITY_CONFLICT' for row in warnings))
        self.assertNotIn('calendar', str(warnings).lower())
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=assignment.pk).exists())
        self.revoke()
        self.assertEqual(unbooked_shift_occurrences(self.worker, shift, proposed), proposed)

    def test_own_work_has_no_colleagues_unpublished_roster_or_communication_data(self):
        own = self.assignment()
        self.assignment(worker=self.peer)
        result = self.work()
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual([row['key'] for row in result.data['work']], [f'work-{own.pk}-0'])
        self.assertEqual(set(result.data['work'][0]), {'key', 'kind', 'start_at', 'end_at', 'timezone', 'busy_conflict'})
        ShiftSlot.objects.filter(pk=own.slot_id).update(unpublished_at=timezone.now())
        self.assertEqual(self.work().data['work'], [])

    def test_cancelled_bookings_and_released_cover_disappear(self):
        own = self.assignment(booked=True)
        self.assertEqual(len(self.work().data['work']), 1)
        ShiftOffer.objects.filter(pk=own.source_offer_id).update(status='REJECTED')
        self.assertEqual(self.work().data['work'], [])
        ShiftOffer.objects.filter(pk=own.source_offer_id).update(status='ACCEPTED')
        ShiftSlotAssignment.objects.filter(pk=own.pk).update(cover_released_at=timezone.now())
        self.assertEqual(self.work().data['work'], [])

    def test_frozen_timezone_overnight_and_amendment_keep_stable_work_identity(self):
        own = self.assignment(booked=True, engagement_terms_snapshot={
            'booking_site': {'timezone': 'Australia/Perth'},
            'occurrences': []})
        # Canonical snapshot timezone key is read from get_booking_timezone.
        from organizations.timezone import get_booking_timezone
        snapshot = own.engagement_terms_snapshot
        snapshot['occurrences'] = [{'slot_id': own.slot_id, 'date': str(self.day),
                                   'start_time': '23:00:00', 'end_time': '07:00:00'}]
        own.engagement_terms_snapshot = snapshot; own.save(update_fields=['engagement_terms_snapshot'])
        before = self.work().data['work'][0]
        self.assertEqual(before['key'], f'work-{own.pk}-0')
        self.assertGreater(datetime.fromisoformat(before['end_at']), datetime.fromisoformat(before['start_at']))
        self.assertEqual(before['timezone'], get_booking_timezone(self.pharmacy, snapshot).key)
        snapshot['occurrences'][0]['start_time'] = '22:00:00'
        own.engagement_terms_snapshot = snapshot; own.save(update_fields=['engagement_terms_snapshot'])
        after = self.work().data['work'][0]
        self.assertEqual(before['key'], after['key'])
        self.assertNotEqual(before['start_at'], after['start_at'])

    def test_draft_and_fully_approved_leave_are_not_exported_as_work(self):
        assignment = self.assignment(published=False)
        self.assertEqual(self.work().data['work'], [])
        RosterPeriod.objects.update(status='PUBLISHED')
        WorkforceLeaveRequest.objects.create(user=self.worker, pharmacy=self.pharmacy, status='APPROVED',
            leave_type='ANNUAL', start_at=self.start-timedelta(days=1), end_at=self.end)
        self.assertEqual(self.work().data['work'], [])
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=assignment.pk).exists())


    def test_logout_device_scope_retains_other_devices_and_never_clears_peer(self):
        self.connect(); self.sync()
        other = PersonalCalendarConnection.objects.create(user=self.worker, device_id=uuid.uuid4(),
            consent_id=uuid.uuid4(), import_enabled=True)
        peer = PersonalCalendarConnection.objects.create(user=self.peer, device_id=self.device,
            consent_id=uuid.uuid4(), import_enabled=True)
        for row in (other, peer):
            PersonalCalendarBusyInterval.objects.create(connection=row, start_at=self.start, end_at=self.end)
        revoke_personal_calendar_device(self.worker, self.device)
        self.assertSetEqual(set(PersonalCalendarBusyInterval.objects.values_list('connection_id', flat=True)), {other.pk, peer.pk})
        self.assertEqual(self.sync(sequence=2).status_code, 409)
        revoke_personal_calendar_device(self.worker, self.device)  # retry after lost logout response
        self.assertEqual(PersonalCalendarBusyInterval.objects.count(), 2)

    def test_paused_account_cannot_restore_calendar_data_but_can_disconnect(self):
        from types import SimpleNamespace
        self.connect(); self.sync()
        # Exercise the fresh locked User read, compatible with the additive M13 relation.
        with patch.object(type(self.worker), 'account_lifecycle', property(lambda user: SimpleNamespace(state='PAUSED')), create=True):
            self.assertEqual(self.sync(sequence=2).status_code, 403)
            self.assertEqual(self.connect().status_code, 403)
            self.assertEqual(self.revoke().status_code, 200)
        self.assertFalse(PersonalCalendarBusyInterval.objects.exists())

    def test_own_busy_endpoint_never_exposes_peer_or_device_metadata(self):
        self.connect(); self.sync()
        for user, count in ((self.worker, 1), (self.peer, 0), (self.owner, 0)):
            response = client_for(user).get('/api/v1/personal-calendar/busy/', {
                'account_id': user.pk, 'start': self.start.isoformat(), 'end': self.end.isoformat()})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(len(response.data['busy']), count)
            self.assertEqual(response['Cache-Control'], 'private, no-store')
            if count:
                self.assertEqual(set(response.data['busy'][0]), {'start_at', 'end_at'})
        denied = client_for(self.peer).get('/api/v1/personal-calendar/work/', {
            'account_id': self.worker.pk, 'start': self.start.isoformat(), 'end': self.end.isoformat()})
        self.assertEqual(denied.status_code, 403)

    def test_partial_leave_preserves_surviving_segment_identity(self):
        assignment = self.assignment()
        from workforce.leave_staffing import assignment_interval
        lower, upper = assignment_interval(assignment)
        leave = WorkforceLeaveRequest.objects.create(user=self.worker, pharmacy=self.pharmacy, status='APPROVED',
            leave_type='ANNUAL', start_at=lower+timedelta(hours=2), end_at=lower+timedelta(hours=4))
        before = self.work().data['work']
        self.assertEqual([row['key'] for row in before], [f'work-{assignment.pk}-0', f'work-{assignment.pk}-{leave.pk}'])
        leave.start_at = lower
        leave.save(update_fields=['start_at'])
        after = self.work().data['work']
        self.assertEqual(len(after), 1)
        self.assertEqual(after[0]['key'], before[1]['key'])
        self.assertEqual(after[0]['start_at'], before[1]['start_at'])
        leave.status = 'CANCELLED'; leave.save(update_fields=['status'])
        restored = self.work().data['work']
        self.assertEqual([row['key'] for row in restored], [f'work-{assignment.pk}-0'])

    def test_daylight_saving_uses_frozen_site_timezone_and_real_elapsed_time(self):
        from datetime import date
        self.day = date(2027, 4, 4)
        self.start = datetime(2027, 4, 3, tzinfo=dt_timezone.utc)
        self.end = self.start+timedelta(days=3)
        assignment = self.assignment(booked=True, engagement_terms_snapshot={
            'booking_site': {'timezone': 'Australia/Sydney'}})
        assignment.engagement_terms_snapshot['occurrences'] = [{'slot_id': assignment.slot_id, 'date': str(self.day),
            'start_time': '00:00:00', 'end_time': '04:00:00'}]
        assignment.save(update_fields=['engagement_terms_snapshot'])
        with patch('django.utils.timezone.now', return_value=datetime(2026, 11, 30, tzinfo=dt_timezone.utc)):
            result = self.work()
        self.assertEqual(result.status_code, 200, result.data)
        row = result.data['work'][0]
        self.assertEqual(row['timezone'], 'Australia/Sydney')
        self.assertEqual(datetime.fromisoformat(row['end_at']) - datetime.fromisoformat(row['start_at']), timedelta(hours=5))

    def test_invalid_source_time_returns_error_instead_of_partial_deletion_snapshot(self):
        own = self.assignment(booked=True)
        own.engagement_terms_snapshot = {'occurrences': [{'slot_id': own.slot_id, 'date': str(self.day), 'start_time': 'invalid'}]}
        own.save(update_fields=['engagement_terms_snapshot'])
        self.assertEqual(self.work().status_code, 400)

    def test_multiple_booking_days_keep_separate_keys_and_one_cancellation_does_not_hide_other(self):
        first = self.assignment(booked=True)
        self.day += timedelta(days=1)
        second = self.assignment(booked=True)
        rows = self.work().data['work']
        self.assertEqual({row['key'] for row in rows}, {f'work-{first.pk}-0', f'work-{second.pk}-0'})
        ShiftSlotAssignment.objects.filter(pk=first.pk).update(cover_released_at=timezone.now())
        self.assertEqual([row['key'] for row in self.work().data['work']], [f'work-{second.pk}-0'])


@skipUnless(connection.vendor == 'postgresql', 'Row-lock behavior requires PostgreSQL')
class PersonalCalendarConcurrency(CalendarFixture, TransactionTestCase):
    def setUp(self):
        self.setup_calendar(); self.connect()

    def parallel(self, operations):
        barrier = Barrier(len(operations))
        def run(operation):
            close_old_connections()
            try:
                barrier.wait(timeout=10)
                return operation().status_code
            finally:
                close_old_connections()
        with ThreadPoolExecutor(max_workers=len(operations)) as executor:
            return list(executor.map(run, operations))

    def test_duplicate_snapshot_is_one_recoverable_write(self):
        self.assertEqual(self.parallel([self.sync, self.sync]), [200, 200])
        self.assertEqual(PersonalCalendarBusyInterval.objects.count(), 1)
        self.assertEqual(PersonalCalendarConnection.objects.get().sequence, 1)

    def test_revocation_wins_against_inflight_snapshot(self):
        codes = self.parallel([self.sync, self.revoke])
        self.assertIn(codes[0], (200, 409)); self.assertEqual(codes[1], 200)
        self.assertFalse(PersonalCalendarBusyInterval.objects.exists())
        self.assertIsNotNone(PersonalCalendarConnection.objects.get().revoked_at)

    def test_older_snapshot_cannot_replace_newer_snapshot(self):
        codes = self.parallel([self.sync, lambda: self.sync(sequence=2, busy=[])])
        self.assertIn(codes[0], (200, 409)); self.assertEqual(codes[1], 200)
        self.assertEqual(PersonalCalendarConnection.objects.get().sequence, 2)
        self.assertFalse(PersonalCalendarBusyInterval.objects.exists())
