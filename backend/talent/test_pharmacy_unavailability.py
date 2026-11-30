"""GM-19-Q11: private, pharmacy-local negative preferences remain roster warnings."""
from datetime import datetime, time, timedelta, timezone as dt_timezone
from unittest import skipUnless
from unittest.mock import patch
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

from django.db import connection, close_old_connections
from django.test import TestCase, TransactionTestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_staff_member
from memberships.models import Membership
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment
from talent.models import PharmacyUnavailability, UserAvailability
from workforce.roster.validation import worker_issues


URL = '/api/v1/pharmacy-unavailability/'


@skipUnless(connection.vendor == 'postgresql', 'Row-lock evidence requires PostgreSQL')
class PharmacyUnavailabilityConcurrencyContracts(TransactionTestCase):
    def test_two_lost_response_retries_create_one_window(self):
        _owner, pharmacy = make_owner_with_pharmacy('Concurrent unavailable preference')
        worker, membership = make_staff_member(pharmacy)
        Membership.objects.filter(pk=membership.pk).update(employment_type='FULL_TIME')
        barrier = Barrier(2)
        payload = {'pharmacy': pharmacy.pk, 'date': str(timezone.localdate() + timedelta(days=12)),
                   'start_time': '09:00', 'end_time': '17:00', 'is_all_day': False}

        def create():
            close_old_connections()
            try:
                barrier.wait(timeout=5)
                response = client_for(worker).post(URL, payload, format='json')
                return response.status_code, response.data.get('id')
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(lambda _: create(), range(2)))
        self.assertEqual(sorted(status for status, _ in results), [200, 201])
        self.assertEqual(len({pk for _, pk in results}), 1)
        self.assertEqual(PharmacyUnavailability.objects.count(), 1)


class PharmacyUnavailabilityContracts(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Unavailable team A')
        self.other_owner, self.other_pharmacy = make_owner_with_pharmacy('Unavailable team B')
        self.pharmacy.state = 'QLD'
        self.pharmacy.save(update_fields=['state'])
        self.worker, self.membership = make_staff_member(self.pharmacy)
        self.membership.employment_type = 'FULL_TIME'
        self.membership.save(update_fields=['employment_type'])
        self.peer, peer_membership = make_staff_member(self.pharmacy)
        peer_membership.employment_type = 'CASUAL'
        peer_membership.save(update_fields=['employment_type'])
        self.day = timezone.localdate() + timedelta(days=12)

    def payload(self, **extra):
        return {'pharmacy': self.pharmacy.pk, 'date': str(self.day), 'start_time': '09:00',
                'end_time': '17:00', 'is_all_day': False, **extra}

    def create(self, user=None, **extra):
        return client_for(user or self.worker).post(URL, self.payload(**extra), format='json')

    def test_optional_creation_and_exact_retry_are_private_and_do_not_change_leave_or_roster(self):
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
                                     role_needed='ASSISTANT', employment_type='FULL_TIME',
                                     min_hourly_rate=45, max_hourly_rate=60)
        slot = ShiftSlot.objects.create(shift=shift, date=self.day, start_time=time(9), end_time=time(17))
        assignment = ShiftSlotAssignment.objects.create(
            shift=shift, slot=slot, slot_date=self.day, user=self.worker, is_rostered=True)
        first, retry = self.create(), self.create()
        self.assertEqual(first.status_code, 201, first.data)
        self.assertEqual(retry.status_code, 200, retry.data)
        self.assertEqual(first.data['id'], retry.data['id'])
        self.assertEqual(PharmacyUnavailability.objects.count(), 1)
        self.assertEqual(first.data['timezone'], 'Australia/Brisbane')
        self.assertEqual(first['Cache-Control'], 'private, no-store')
        assignment.refresh_from_db()
        self.assertEqual(assignment.user_id, self.worker.pk)
        self.assertIsNone(assignment.cover_released_at)
        from workforce.models import WorkforceLeaveRequest
        self.assertFalse(WorkforceLeaveRequest.objects.exists())
        self.assertFalse(UserAvailability.objects.exists())

    def test_all_day_normalizes_time_and_deduplicates_a_lost_response_retry(self):
        first = self.create(is_all_day=True)
        retry = self.create(is_all_day=True, start_time='00:00', end_time='00:00')
        self.assertEqual(first.status_code, 201, first.data)
        self.assertEqual(retry.status_code, 200, retry.data)
        self.assertEqual((first.data['start_time'], first.data['end_time']), ('00:00:00', '00:00:00'))
        self.assertEqual(first.data['id'], retry.data['id'])

    def test_only_own_active_internal_team_members_can_create(self):
        self.assertEqual(self.create(pharmacy=self.other_pharmacy.pk).status_code, 403)
        self.assertEqual(self.create(user=self.owner).status_code, 403)
        for changes in ({'status': 'PENDING'}, {'is_active': False}, {'employment_type': 'LOCUM'},
                        {'employment_type': 'SHIFT_HERO'}, {'role': 'CONTACT'}):
            with self.subTest(changes=changes):
                Membership.objects.filter(pk=self.membership.pk).update(**changes)
                self.assertEqual(self.create().status_code, 403)
                Membership.objects.filter(pk=self.membership.pk).update(
                    status='ACCEPTED', is_active=True, employment_type='FULL_TIME', role='ASSISTANT')
        self.assertFalse(PharmacyUnavailability.objects.exists())

    def test_other_worker_and_managers_cannot_retrieve_or_remove_the_private_row(self):
        created = self.create()
        self.assertEqual(created.status_code, 201, created.data)
        detail = f"{URL}{created.data['id']}/"
        for user in (self.peer, self.owner, self.other_owner):
            with self.subTest(user=user.pk):
                client = client_for(user)
                response = client.get(URL, {'pharmacy': self.pharmacy.pk, 'user': self.worker.pk})
                rows = response.data.get('results', []) if isinstance(response.data, dict) else response.data
                self.assertEqual(rows, [])
                self.assertEqual(client.get(detail).status_code, 404)
                self.assertEqual(client.delete(detail).status_code, 404)
        self.assertEqual(client_for(self.worker).delete(detail).status_code, 204)
        self.assertFalse(PharmacyUnavailability.objects.exists())

    def test_user_identity_cannot_be_spoofed_and_a_team_change_revokes_old_reads_and_writes(self):
        created = self.create(user_id=self.peer.pk, requested_by=self.peer.pk)
        self.assertEqual(created.status_code, 201, created.data)
        row = PharmacyUnavailability.objects.get(pk=created.data['id'])
        self.assertEqual(row.user_id, self.worker.pk)
        Membership.objects.filter(pk=self.membership.pk).update(is_active=False)
        client = client_for(self.worker)
        self.assertEqual(client.get(f'{URL}{row.pk}/').status_code, 404)
        self.assertEqual(client.delete(f'{URL}{row.pk}/').status_code, 404)
        self.assertEqual(self.create().status_code, 403)

    def test_teams_are_current_internal_memberships_without_other_pharmacy_leak(self):
        response = client_for(self.worker).get(URL + 'teams/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, [{'id': self.pharmacy.pk, 'name': self.pharmacy.name,
                                         'timezone': 'Australia/Brisbane'}])
        Membership.objects.filter(pk=self.membership.pk).update(employment_type='LOCUM')
        self.assertEqual(client_for(self.worker).get(URL + 'teams/').data, [])

    def test_date_validation_uses_the_pharmacy_day_and_rejects_invalid_or_equal_times(self):
        now = datetime(2026, 11, 29, 14, 30, tzinfo=dt_timezone.utc)
        with timezone.override('UTC'), patch('django.utils.timezone.now', return_value=now):
            self.assertEqual(self.create(date='2026-11-29').status_code, 400)
            self.assertEqual(self.create(date='2026-11-30').status_code, 201)
        self.assertEqual(self.create(start_time='25:00').status_code, 400)
        self.assertEqual(self.create(start_time='09:00', end_time='09:00').status_code, 400)
        self.assertEqual(self.create(date='not-a-date').status_code, 400)
        self.assertEqual(client_for(self.worker).get(URL, {'pharmacy': 'invalid'}).status_code, 400)

    def test_negative_window_wins_over_positive_pattern_but_remains_a_same_pharmacy_warning(self):
        UserAvailability.objects.create(user=self.worker, date=self.day, start_time=time(0),
                                         end_time=time(23, 59), is_all_day=True)
        self.assertEqual(self.create().status_code, 201)
        errors, warnings = worker_issues(self.pharmacy, self.worker, self.day, time(10), time(11), 'ASSISTANT')
        self.assertEqual(errors, [])
        self.assertEqual([row['type'] for row in warnings], ['PHARMACY_UNAVAILABILITY'])
        self.assertEqual(warnings[0]['start_at'], f'{self.day}T09:00:00+10:00')
        Membership.objects.create(user=self.worker, pharmacy=self.other_pharmacy, role='ASSISTANT', employment_type='CASUAL')
        other_errors, other_warnings = worker_issues(self.other_pharmacy, self.worker, self.day,
                                                    time(10), time(11), 'ASSISTANT')
        self.assertEqual((other_errors, other_warnings), ([], []))

    def test_overnight_and_all_day_blocks_use_half_open_boundaries(self):
        self.assertEqual(self.create(start_time='22:00', end_time='02:00').status_code, 201)
        for day, start, end, expected in (
            (self.day, time(21), time(22), False),
            (self.day, time(23), time(23, 30), True),
            (self.day + timedelta(days=1), time(1), time(2), True),
            (self.day + timedelta(days=1), time(2), time(3), False),
        ):
            with self.subTest(day=day, start=start):
                errors, warnings = worker_issues(self.pharmacy, self.worker, day, start, end, 'ASSISTANT')
                self.assertEqual(errors, [])
                self.assertEqual(bool(warnings), expected)
        PharmacyUnavailability.objects.all().delete()
        self.assertEqual(self.create(is_all_day=True).status_code, 201)
        self.assertTrue(worker_issues(self.pharmacy, self.worker, self.day, time(23), time(0), 'ASSISTANT')[1])
        self.assertFalse(worker_issues(self.pharmacy, self.worker, self.day + timedelta(days=1),
                                      time(0), time(1), 'ASSISTANT')[1])
