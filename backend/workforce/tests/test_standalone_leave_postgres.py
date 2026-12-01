"""Actual separate-connection conservation of projected leave entitlement."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier, Event
from time import monotonic
from unittest import skipUnless

from django.db import close_old_connections, connection, transaction
from django.test import TransactionTestCase

from client_profile.characterization_support import client_for
from organizations.identity_reads import lock_admin_foundations
from users.authority_lock import lock_authority_users
from workforce.leave_accrual import post_certified_accrual
from workforce.leave_accrual_jobs import run_standalone_accrual_batch
from workforce.leave_balance_models import LeaveBalanceEntry
from workforce.leave_source_service import configure_source
from workforce.tests.test_standalone_leave import StandaloneLeaveFixture


@skipUnless(connection.vendor == 'postgresql', 'Requires PostgreSQL worker/account row locks.')
class StandaloneLeavePostgresContracts(StandaloneLeaveFixture, TransactionTestCase):
    def independent(self, action):
        close_old_connections()
        try:
            return action()
        finally:
            close_old_connections()

    def post(self, leave, token):
        return client_for(self.owner).post(f'/api/v1/workforce/leave/{leave.pk}/decision/',
            {'decision': 'APPROVED', 'staffing_decisions': [], 'balance_token': token}, format='json').status_code

    def test_two_future_approvals_cannot_spend_the_same_projected_personal_accrual(self):
        self.open_account(code='PERSONAL')
        first = self.leave('SICK')
        second = self.leave('CARER', start_at=(self.start + timedelta(days=1)).isoformat(), end_at=(self.end + timedelta(days=1)).isoformat())
        tokens = [self.quote(row)['approval_token'] for row in (first, second)]
        barrier = Barrier(2)
        def post(row, token):
            barrier.wait(timeout=10)
            return self.post(row, token)
        with ThreadPoolExecutor(max_workers=2) as pool:
            jobs = [pool.submit(self.independent, lambda row=row, token=token: post(row, token)) for row, token in zip((first, second), tokens)]
            results = [job.result(timeout=15) for job in jobs]
        self.assertEqual(sorted(results), [200, 409])
        self.assertEqual(LeaveBalanceEntry.objects.filter(kind='COMMITMENT').count(), 1)
        self.assertFalse(LeaveBalanceEntry.objects.filter(kind='ACCRUAL').exists())

    def test_duplicate_source_accrual_posts_one_period_and_one_rounding_remainder(self):
        account = self.open_account()
        barrier = Barrier(2)
        def post():
            barrier.wait(timeout=10)
            return post_certified_accrual(self.owner, account.pk, through=self.now, request_key='same-period').pk
        with ThreadPoolExecutor(max_workers=2) as pool:
            jobs = [pool.submit(self.independent, post) for _ in range(2)]
            results = [job.result(timeout=15) for job in jobs]
        self.assertEqual(results[0], results[1])
        self.assertEqual(LeaveBalanceEntry.objects.filter(kind='ACCRUAL').count(), 1)

    def test_overlapping_scheduled_jobs_post_one_daily_credit(self):
        self.open_account()
        barrier = Barrier(2)
        def post():
            barrier.wait(timeout=10)
            return run_standalone_accrual_batch()
        with ThreadPoolExecutor(max_workers=2) as pool:
            jobs = [pool.submit(self.independent, post) for _ in range(2)]
            results = [job.result(timeout=15) for job in jobs]
        self.assertEqual(sum(row['posted'] for row in results), 1)
        self.assertEqual(LeaveBalanceEntry.objects.filter(kind='ACCRUAL').count(), 1)

    def test_waiting_approval_observes_external_cutover_and_cannot_use_old_standalone_projection(self):
        account = self.open_account()
        leave = self.leave()
        token = self.quote(leave)['approval_token']
        ready, pids = Event(), []
        def post():
            with connection.cursor() as cursor:
                cursor.execute('SELECT pg_backend_pid()')
                pids.append(cursor.fetchone()[0])
            ready.set()
            return self.post(leave, token)
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                lock_admin_foundations([], [self.pharmacy.pk])
                lock_authority_users([self.owner.pk, self.worker.pk])
                job = pool.submit(self.independent, post)
                self.assertTrue(ready.wait(5))
                waiting = False
                deadline = monotonic() + 5
                while monotonic() < deadline:
                    with connection.cursor() as cursor:
                        cursor.execute('SELECT wait_event_type FROM pg_stat_activity WHERE pid=%s', [pids[0]])
                        waiting = cursor.fetchone() == ('Lock',)
                    if waiting:
                        break
                    Event().wait(0.01)
                self.assertTrue(waiting, 'The approval must actually wait on the PostgreSQL worker mutex.')
                configure_source(self.owner, account.pk, expected_revision=account.revision, expected_source_version=1,
                    mode='EXTERNAL', cutover_at=self.opening_at, target_posted='0',
                    source_reference='Certified external cutover during wait', request_key='cutover-under-wait')
            result = job.result(timeout=15)
        self.assertEqual(result, 409)
        self.assertFalse(LeaveBalanceEntry.objects.filter(kind='COMMITMENT').exists())
