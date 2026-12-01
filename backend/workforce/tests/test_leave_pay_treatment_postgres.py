"""Approval classification serializes with employment edits and current scope."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from time import monotonic
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, transaction
from django.test import TransactionTestCase

from client_profile.characterization_support import client_for
from memberships.models import Membership
from organizations.models import PharmacyAdmin
from users.models import User
from workforce.leave_service import create_leave, record_staffing_decisions
from workforce.models import EmploymentEngagement, RosterActionAudit, WorkforceLeaveRequest
from workforce.tests.test_leave_pay_treatment import LeaveTreatmentFixture
from workforce.tests.leave_classification_support import classification_balance_token, prepare_classification_balance


@skipUnless(connection.vendor == 'postgresql', 'Requires actual separate-connection PostgreSQL row locks.')
class LeaveTreatmentPostgresContracts(LeaveTreatmentFixture, TransactionTestCase):
    def setUp(self):
        super().setUp()
        # One parent-owned patch spans all joined workers; per-worker patches
        # can restore another worker's mock when they exit out of order.
        self.enterContext(patch('workforce.leave_service.async_task'))
        prepare_classification_balance(self)

    def in_connection(self, action):
        close_old_connections()
        try:
            return action()
        finally:
            close_old_connections()

    def post(self, leave, actor=None):
        return client_for(actor or self.owner).post(f'/api/v1/workforce/leave/{leave.pk}/decision/',
            {'decision': 'APPROVED', 'staffing_decisions': [], 'balance_token': self.tokens.get(leave.pk)}, format='json')

    def waiting_approval(self, leave, mutate, actor=None):
        self.tokens = {leave.pk: classification_balance_token(self, leave)}
        issued, ready, pid = Event(), Event(), []
        def contender():
            with connection.cursor() as cursor:
                cursor.execute('SELECT pg_backend_pid()')
                pid.append(cursor.fetchone()[0])
                ready.set()
            def capture(execute, sql, params, many, context):
                if 'users_user' in sql and 'FOR NO KEY UPDATE' in sql:
                    issued.set()
                return execute(sql, params, many, context)
            with connection.execute_wrapper(capture):
                return self.post(leave, actor)
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update(no_key=True).get(pk=self.worker.pk)
                future = pool.submit(self.in_connection, contender)
                self.assertTrue(ready.wait(5))
                self.assertTrue(issued.wait(5))
                waiting, deadline = False, monotonic() + 5
                while monotonic() < deadline:
                    with connection.cursor() as cursor:
                        cursor.execute('SELECT wait_event_type FROM pg_stat_activity WHERE pid = %s', [pid[0]])
                        waiting = cursor.fetchone() == ('Lock',)
                    if waiting:
                        break
                    Event().wait(0.01)
                self.assertTrue(waiting, 'Approval must actually wait for the PostgreSQL worker mutex')
                mutate()
            return future.result(timeout=10)

    def test_approval_waits_for_current_employment_terms_before_freezing_classification(self):
        leave = self.leave()
        result = self.waiting_approval(leave, lambda: EmploymentEngagement.objects.filter(pk=self.terms.pk).update(employment_type='CASUAL'))
        self.assertEqual(result.status_code, 409, result.data)
        leave.refresh_from_db()
        self.assertEqual(leave.status, 'PENDING')
        self.tokens[leave.pk] = classification_balance_token(self, leave)
        result = self.post(leave)
        self.assertEqual(result.status_code, 200, result.data)
        leave.refresh_from_db()
        self.assertEqual(leave.pay_treatment_snapshot['classification'], 'UNPAID')
        self.assertEqual(leave.pay_treatment_snapshot['intervals'][0]['employment_evidence'][0]['employment_type'], 'CASUAL')

    def test_manager_revoked_during_worker_wait_cannot_commit_classification_or_approval(self):
        from client_profile.characterization_support import make_user
        manager = make_user('OWNER')
        admin = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER, is_active=True)
        leave = self.leave()
        result = self.waiting_approval(leave,
            lambda: PharmacyAdmin.objects.filter(pk=admin.pk).update(is_active=False), manager)
        self.assertEqual(result.status_code, 403, result.data)
        leave.refresh_from_db()
        self.assertEqual((leave.status, leave.pay_treatment_snapshot, leave.staffing_decisions), ('PENDING', {}, []))
        self.assertFalse(RosterActionAudit.objects.exists())

    def test_opposite_manager_worker_approvals_do_not_deadlock_on_actor_foreign_keys(self):
        first = self.leave()
        owner_member = Membership.objects.create(user=self.owner, pharmacy=self.pharmacy, role='PHARMACIST',
            employment_type='FULL_TIME', status='ACCEPTED', is_active=True)
        second = create_leave(self.owner, {'membership_id': owner_member.pk, 'leave_type': 'UNPAID',
            'start_at': self.start.isoformat(), 'end_at': self.end.isoformat()})
        PharmacyAdmin.objects.create(user=self.worker, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER, is_active=True)
        self.tokens = {first.pk: classification_balance_token(self, first), second.pk: None}
        barrier = Barrier(2)
        def synchronized(*args):
            barrier.wait(timeout=10)
            return record_staffing_decisions(*args)
        with patch('workforce.leave_service.record_staffing_decisions', side_effect=synchronized), ThreadPoolExecutor(max_workers=2) as pool:
            first_future = pool.submit(self.in_connection, lambda: self.post(first, self.owner))
            second_future = pool.submit(self.in_connection, lambda: self.post(second, self.worker))
            results = [first_future.result(timeout=15), second_future.result(timeout=15)]
        self.assertEqual([row.status_code for row in results], [200, 200], [row.data for row in results])
        self.assertEqual(WorkforceLeaveRequest.objects.filter(status='APPROVED').count(), 2)
