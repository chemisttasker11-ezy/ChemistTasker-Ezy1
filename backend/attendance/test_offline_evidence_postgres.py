"""Real PostgreSQL receipts, competing row edits and booking revocation; no simulated locks."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, time
from threading import Barrier, Event
from time import monotonic
from unittest import skipUnless
from uuid import uuid4
from zoneinfo import ZoneInfo

from django.db import close_old_connections, connection, transaction
from django.test import TransactionTestCase
from django.utils import timezone

from attendance.models import WorkerShiftEvidence
from client_profile.characterization_support import BASE, client_for, make_assignment, make_owner_with_pharmacy, make_user
from shifts.models import ShiftSlotAssignment
from talent.models import AvailabilityOfflineChange, UserAvailability


@skipUnless(connection.vendor == 'postgresql', 'Requires real PostgreSQL row locks.')
class OfflineEvidenceConcurrencyTests(TransactionTestCase):
    def setUp(self):
        self.user = make_user('PHARMACIST')
        self.day = timezone.localdate() + timedelta(days=2)

    def submit(self, path, payload, barrier=None, waiting=None):
        close_old_connections()
        try:
            if barrier is not None:
                barrier.wait(timeout=10)
            def observe_lock(execute, sql, params, many, context):
                if waiting and 'FOR UPDATE' in sql and waiting['table'] in sql:
                    waiting['started'].set()
                return execute(sql, params, many, context)
            if waiting:
                with connection.cursor() as cursor:
                    cursor.execute('SELECT pg_backend_pid()')
                    waiting['pid'] = cursor.fetchone()[0]
            with connection.execute_wrapper(observe_lock):
                response = client_for(self.user).post(BASE + path, payload, format='json')
            return response.status_code, response.data
        finally:
            close_old_connections()

    def assert_waiting_for_database_lock(self, waiting):
        self.assertTrue(waiting['started'].wait(10), 'request did not attempt the contested row lock')
        deadline = monotonic() + 5
        while monotonic() < deadline:
            with connection.cursor() as cursor:
                cursor.execute('SELECT wait_event_type FROM pg_stat_activity WHERE pid = %s', [waiting['pid']])
                row = cursor.fetchone()
            if row and row[0] == 'Lock':
                return
            Event().wait(.01)
        self.fail('PostgreSQL never observed the request blocked on the competing transaction')

    def change(self):
        return {'request_id': str(uuid4()), 'observed_at': timezone.now().isoformat(), 'operation': 'create',
                'values': {'date': str(self.day), 'start_time': '09:00', 'end_time': '17:00'}}

    def test_parallel_availability_create_has_one_mutation_and_one_immutable_receipt(self):
        payload = self.change()
        barrier = Barrier(2)
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(self.submit, 'user-availability/offline-change/', payload, barrier) for _ in range(2)]
            results = [future.result(timeout=20) for future in futures]
        self.assertEqual([code for code, _ in results], [200, 200], results)
        self.assertEqual(results[0][1], results[1][1])
        self.assertEqual(UserAvailability.objects.filter(user=self.user).count(), 1)
        self.assertEqual(AvailabilityOfflineChange.objects.filter(user=self.user).count(), 1)

    def test_offline_update_waits_for_newer_committed_edit_then_returns_conflict(self):
        row = UserAvailability.objects.create(user=self.user, date=self.day, start_time=time(9), end_time=time(17))
        payload = {**self.change(), 'operation': 'update', 'id': row.pk,
                   'expected_updated_at': row.updated_at.isoformat(), 'values': {'notes': 'old offline note'}}
        locked, release = Event(), Event()
        waiting = {'table': 'talent_useravailability', 'started': Event()}

        def edit_online():
            close_old_connections()
            try:
                with transaction.atomic():
                    current = UserAvailability.objects.select_for_update().get(pk=row.pk)
                    current.notes = 'newer online edit'
                    current.save(update_fields=['notes', 'updated_at'])
                    locked.set()
                    if not release.wait(10):
                        raise AssertionError('test did not release live edit')
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as pool:
            editor = pool.submit(edit_online)
            self.assertTrue(locked.wait(10))
            replay = pool.submit(self.submit, 'user-availability/offline-change/', payload, waiting=waiting)
            try:
                self.assert_waiting_for_database_lock(waiting)
            finally:
                release.set()
            editor.result(timeout=20)
            code, result = replay.result(timeout=20)
        self.assertEqual(code, 409, result)
        row.refresh_from_db()
        self.assertEqual(row.notes, 'newer online edit')
        self.assertFalse(AvailabilityOfflineChange.objects.exists())

    def evidence(self):
        owner, pharmacy = make_owner_with_pharmacy()
        pharmacy.timezone = 'Australia/Brisbane'
        pharmacy.save(update_fields=['timezone'])
        shift, slot, assignment = make_assignment(pharmacy, owner, self.user, self.day)
        zone = ZoneInfo('Australia/Brisbane')
        return assignment, {'request_id': str(uuid4()), 'kind': 'note', 'assignment_id': assignment.pk,
                'shift_id': shift.pk, 'slot_id': slot.pk, 'work_date': str(self.day),
                'expected_start': datetime.combine(self.day, slot.start_time, zone).isoformat(),
                'expected_end': datetime.combine(self.day, slot.end_time, zone).isoformat(),
                'observed_at': timezone.now().isoformat(), 'note': 'Private note before travel'}

    def test_parallel_personal_notes_replay_once_with_identical_server_result(self):
        _, payload = self.evidence()
        barrier = Barrier(2)
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(self.submit, 'attendance/worker/shift-evidence/', payload, barrier) for _ in range(2)]
            results = [future.result(timeout=20) for future in futures]
        self.assertEqual([code for code, _ in results], [200, 200], results)
        self.assertEqual(results[0][1], results[1][1])
        self.assertEqual(WorkerShiftEvidence.objects.count(), 1)

    def test_booking_revocation_commit_wins_before_waiting_evidence_request(self):
        assignment, payload = self.evidence()
        locked, release = Event(), Event()
        waiting = {'table': 'client_profile_shiftslotassignment', 'started': Event()}

        def revoke_booking():
            close_old_connections()
            try:
                with transaction.atomic():
                    current = ShiftSlotAssignment.objects.select_for_update().get(pk=assignment.pk)
                    ShiftSlotAssignment.objects.filter(pk=current.pk).delete()
                    locked.set()
                    if not release.wait(10):
                        raise AssertionError('test did not release cancellation')
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as pool:
            cancellation = pool.submit(revoke_booking)
            self.assertTrue(locked.wait(10))
            replay = pool.submit(self.submit, 'attendance/worker/shift-evidence/', payload, waiting=waiting)
            try:
                self.assert_waiting_for_database_lock(waiting)
            finally:
                release.set()
            cancellation.result(timeout=20)
            code, result = replay.result(timeout=20)
        self.assertEqual(code, 404, result)
        self.assertFalse(WorkerShiftEvidence.objects.exists())
