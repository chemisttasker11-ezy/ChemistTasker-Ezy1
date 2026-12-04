"""Separate PostgreSQL connections exercise owner designation/import serialization."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from time import monotonic
from unittest import skipUnless

from django.db import close_old_connections, connection, transaction
from django.test import TransactionTestCase

from client_profile.characterization_support import client_for
from organizations.identity_reads import lock_admin_foundations
from workforce.leave_balance_models import LeaveBalanceAccount, LeaveBalanceEntry, LeaveBalanceImport
from workforce.tests.test_leave_administration import LeaveAdministrationFixture, ROOT


@skipUnless(connection.vendor == 'postgresql', 'Requires real PostgreSQL participant locks.')
class LeaveAdministrationPostgresContracts(LeaveAdministrationFixture, TransactionTestCase):
    def independent(self, action):
        close_old_connections()
        try:
            return action()
        finally:
            close_old_connections()

    def assert_lock_wait(self, pid):
        deadline = monotonic() + 5
        while monotonic() < deadline:
            with connection.cursor() as cursor:
                cursor.execute('SELECT wait_event_type FROM pg_stat_activity WHERE pid=%s', [pid])
                if cursor.fetchone() == ('Lock',):
                    return
            Event().wait(0.01)
        self.fail('The import must actually wait on the PostgreSQL authority lock.')

    def test_duplicate_certified_import_returns_one_receipt_across_connections(self):
        self.designate()
        payload = self.import_payload(self.admin_user, '7.123456')
        barrier = Barrier(2)
        def post():
            barrier.wait(timeout=10)
            result = client_for(self.admin_user).post(ROOT + 'opening-import/', payload, format='json')
            return result.status_code, result.data
        with ThreadPoolExecutor(max_workers=2) as pool:
            jobs = [pool.submit(self.independent, post) for _ in range(2)]
            results = [job.result(timeout=15) for job in jobs]
        self.assertEqual(results[0][0], 200, results)
        self.assertEqual(results[0], results[1])
        self.assertEqual(LeaveBalanceImport.objects.count(), 1)
        self.assertEqual(LeaveBalanceEntry.objects.count(), 1)
        self.assertEqual(str(LeaveBalanceEntry.objects.get().quantity), '7.123456')

    def test_owner_revocation_while_import_waits_denies_all_rows_without_partial_account(self):
        self.designate()
        payload = self.import_payload(self.admin_user, '7')
        ready, pids = Event(), []
        def post():
            with connection.cursor() as cursor:
                cursor.execute('SELECT pg_backend_pid()')
                pids.append(cursor.fetchone()[0])
            ready.set()
            result = client_for(self.admin_user).post(ROOT + 'opening-import/', payload, format='json')
            return result.status_code, result.data
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                lock_admin_foundations([], [self.pharmacy.pk])
                job = pool.submit(self.independent, post)
                self.assertTrue(ready.wait(5))
                self.assert_lock_wait(pids[0])
                self.designate(enabled=False, version=1, key='revoked-before-import-lock')
            result = job.result(timeout=15)
        self.assertEqual(result[0], 403, result)
        self.assertFalse(LeaveBalanceAccount.objects.exists())
        self.assertFalse(LeaveBalanceEntry.objects.exists())
        self.assertFalse(LeaveBalanceImport.objects.exists())
