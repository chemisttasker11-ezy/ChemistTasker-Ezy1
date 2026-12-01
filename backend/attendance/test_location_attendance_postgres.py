"""Real PostgreSQL ordering for simultaneous location requests and booking release."""
from queue import Queue
from threading import Event, Thread
from unittest.mock import patch

from django.db import close_old_connections, connection, transaction
from django.test import TransactionTestCase, override_settings

from attendance.models import AttendanceEvent, AttendanceSession, LocationClockReceipt
from attendance.test_location_attendance import CLOCK, POLICY, LocationFixture
from client_profile.characterization_support import client_for
from shifts.models import Shift, ShiftSlotAssignment


@override_settings(ATTENDANCE_LOCATION_POLICY=POLICY)
class LocationAttendanceConcurrencyTests(LocationFixture, TransactionTestCase):
    def setUp(self):
        super().setUp()
        self.assertEqual(connection.vendor, "postgresql", "Real PostgreSQL row locks are required.")
        clock = patch('attendance.location_service.timezone.now', return_value=self.now)
        clock.start()
        self.addCleanup(clock.stop)

    def launch(self, payload, reached, results):
        worker_id = self.worker.pk
        table = connection.ops.quote_name(Shift._meta.db_table)

        def observe(execute, sql, params, many, context):
            if table in sql and 'FOR UPDATE' in sql:
                reached.set()
            return execute(sql, params, many, context)

        def run():
            close_old_connections()
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout='5s'")
                    cursor.execute("SET statement_timeout='12s'")
                worker = type(self.worker).objects.get(pk=worker_id)
                with connection.execute_wrapper(observe):
                    response = client_for(worker).post(CLOCK, payload, format='json')
                results.put((response.status_code, response.data))
            except Exception as exc:
                results.put(('ERROR', repr(exc)))
            finally:
                reached.set()
                connection.close()
        thread = Thread(target=run, daemon=True)
        thread.start()
        return thread

    def test_two_exact_requests_commit_one_event_and_replay_one_receipt(self):
        payload = self.payload()
        results, first_reached, second_reached = Queue(), Event(), Event()
        threads = []
        try:
            with transaction.atomic():
                Shift.objects.select_for_update().get(pk=self.shift.pk)
                threads = [self.launch(payload, first_reached, results), self.launch(payload, second_reached, results)]
                self.assertTrue(first_reached.wait(3))
                self.assertTrue(second_reached.wait(3))
                self.assertFalse(AttendanceSession.objects.exists())
            for thread in threads:
                thread.join(15)
                self.assertFalse(thread.is_alive())
            replies = [results.get(timeout=2), results.get(timeout=2)]
            self.assertEqual([status for status, _ in replies], [200, 200], replies)
            self.assertEqual({data['event_id'] for _, data in replies}, {AttendanceEvent.objects.get().pk})
            self.assertEqual({data['replayed'] for _, data in replies}, {False, True})
            self.assertEqual(AttendanceSession.objects.count(), 1)
            self.assertEqual(LocationClockReceipt.objects.count(), 1)
        finally:
            for thread in threads:
                thread.join(15)

    def test_release_committing_while_request_waits_is_rechecked_before_attendance(self):
        payload = self.payload()
        results, reached = Queue(), Event()
        thread = None
        try:
            with transaction.atomic():
                Shift.objects.select_for_update().get(pk=self.shift.pk)
                thread = self.launch(payload, reached, results)
                self.assertTrue(reached.wait(3))
                ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(cover_released_at=self.now)
            thread.join(15)
            self.assertFalse(thread.is_alive())
            status, data = results.get(timeout=2)
            self.assertEqual(status, 409, data)
            self.assertEqual(data['code'], 'BOOKING_CHANGED')
            self.assertFalse(AttendanceSession.objects.exists())
            self.assertFalse(LocationClockReceipt.objects.exists())
        finally:
            if thread:
                thread.join(15)
