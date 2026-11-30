"""Actual concurrent PostgreSQL correction request/response and authority waits."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from time import monotonic
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, transaction
from django.test import TransactionTestCase

from notifications.models import AlertEvent
from organizations.models import PharmacyAdmin
from workforce.models import TimesheetCorrectionRequest, TimesheetPeriod
from workforce.tests.test_correction_context import CorrectionContextFixture
from workforce.timesheet_builder import build_timesheet


@skipUnless(connection.vendor == "postgresql", "Separate-connection PostgreSQL row-lock proof")
class TimesheetCorrectionPostgresContracts(CorrectionContextFixture, TransactionTestCase):
    def setUp(self):
        super().setUp()
        # These module globals are shared by every worker. Own their lifetime
        # here so overlapping thread exits cannot restore another thread's mock
        # into the notification transport used by later tests.
        self.enterContext(patch("notifications.alerts.queue_alert_email"))
        self.enterContext(patch("notifications.alerts.deliver_created_notification"))

    def in_connection(self, action):
        close_old_connections()
        try:
            return action()
        finally:
            close_old_connections()

    def test_simultaneous_identical_request_creates_one_row_and_one_receipt_per_manager(self):
        payload, barrier = self.payload(), Barrier(2)
        def create():
            barrier.wait(timeout=10)
            return self.post(payload)
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(self.in_connection, create) for _ in range(2)]
            results = [future.result(timeout=15) for future in futures]
        self.assertEqual(sorted(result.status_code for result in results), [200, 201])
        self.assertEqual(TimesheetCorrectionRequest.objects.count(), 1)
        self.assertEqual(AlertEvent.objects.filter(kind="timesheet_correction_requested").count(), 2)

    def test_opposite_actor_create_and_response_do_not_deadlock_on_notification_recipient_fks(self):
        old = self.post().data
        payload, barrier = self.payload(), Barrier(2)
        from workforce import correction_requests
        original = correction_requests.current_actor
        def synchronized(actor, *, lock=False):
            current = original(actor, lock=lock)
            if lock:
                barrier.wait(timeout=10)
            return current
        with patch("workforce.correction_requests.current_actor", side_effect=synchronized), ThreadPoolExecutor(max_workers=2) as pool:
            requests = pool.submit(self.in_connection, lambda: self.post(payload))
            # Use the owner, who also receives the worker's new request.
            decisions = pool.submit(self.in_connection, lambda: self.respond(old["id"], self.owner))
            request, decision = requests.result(timeout=15), decisions.result(timeout=15)
        self.assertEqual(request.status_code, 201, request.data)
        self.assertEqual(decision.status_code, 200, decision.data)
        self.assertEqual(AlertEvent.objects.filter(kind="timesheet_correction_responded", user=self.worker).count(), 1)

    def waiting_command(self, action, mutate):
        issued, pid_ready = Event(), Event()
        pid = []
        def contender():
            with connection.cursor() as cursor:
                cursor.execute("SELECT pg_backend_pid()")
                pid.append(cursor.fetchone()[0])
                pid_ready.set()
            def capture(execute, sql, params, many, context):
                if "workforce_timesheetperiod" in sql and "FOR NO KEY UPDATE" in sql:
                    issued.set()
                return execute(sql, params, many, context)
            with connection.execute_wrapper(capture):
                return action()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                TimesheetPeriod.objects.select_for_update().get(pk=self.period.pk)
                future = pool.submit(self.in_connection, contender)
                self.assertTrue(pid_ready.wait(5))
                self.assertTrue(issued.wait(5))
                deadline = monotonic() + 5
                waiting = False
                while monotonic() < deadline:
                    with connection.cursor() as cursor:
                        cursor.execute("SELECT wait_event_type FROM pg_stat_activity WHERE pid = %s", [pid[0]])
                        waiting = cursor.fetchone() == ("Lock",)
                    if waiting:
                        break
                    Event().wait(0.01)
                self.assertTrue(waiting, "The command must actually wait on the PostgreSQL period lock")
                mutate()
            return future.result(timeout=10)

    def test_request_waits_for_rebuilt_revision_and_refuses_the_stale_selection(self):
        payload = self.payload()
        response = self.waiting_command(lambda: self.post(payload),
            lambda: build_timesheet(self.timesheet.pk, actor=self.owner, force=True))
        self.assertEqual(response.status_code, 409, response.data)
        self.assertFalse(TimesheetCorrectionRequest.objects.exists())

    def test_decision_rechecks_manager_revocation_after_the_period_wait(self):
        row = self.post().data
        response = self.waiting_command(lambda: self.respond(row["id"]),
            lambda: PharmacyAdmin.objects.filter(pk=self.admin.pk).update(is_active=False))
        self.assertEqual(response.status_code, 403, response.data)
        self.assertEqual(TimesheetCorrectionRequest.objects.get().status, "OPEN")
        self.assertFalse(AlertEvent.objects.filter(kind="timesheet_correction_responded").exists())
