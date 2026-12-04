"""Actual separate-connection PostgreSQL controls for balance reservations/corrections."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier, Event
from time import monotonic
from unittest import skipUnless
from unittest.mock import patch

from django.conf import settings
from django.core.exceptions import PermissionDenied
from django.db import close_old_connections, connection, transaction
from django.test import TransactionTestCase, override_settings

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from organizations.models import PharmacyAdmin
from organizations.identity_reads import lock_admin_foundations
from users.authority_lock import lock_authority_users
from users.lifecycle import change_account_state
from users.models import User
from workforce.models import EmploymentEngagement, WorkforceLeaveRequest
from workforce.leave_balance_models import LeaveBalanceEntry
from workforce.leave_balance_ledger import balance, configure_policy, lock_policy_gates
from workforce.leave_balance_imports import preview_openings, import_openings
from workforce.leave_balance_policy import LeaveBalanceConflict
from workforce.leave_balance_posting import post_accrual, reverse_entry, require_write_authority
from workforce.tests.test_leave_balances import LeaveBalanceFixture, fixture_work_source


def waiting_fixture_work_source(*, leave, policy):
    """Immutable synthetic facts behind an observed PostgreSQL source-read wait."""
    with connection.cursor() as cursor:
        cursor.execute('SELECT pg_advisory_xact_lock(%s)', [settings.LEAVE_BALANCE_TEST_SOURCE_GATE])
    return fixture_work_source(leave=leave, policy=policy)


@skipUnless(connection.vendor == 'postgresql', 'Requires actual separate-connection PostgreSQL row locks.')
class LeaveBalancePostgresContracts(LeaveBalanceFixture, TransactionTestCase):
    def in_connection(self, action):
        close_old_connections()
        try:
            return action()
        finally:
            close_old_connections()

    def race(self, *actions):
        barrier = Barrier(len(actions))
        def run(action):
            barrier.wait(timeout=10)
            try:
                result = action()
                return ('ok', getattr(result, 'pk', result))
            except LeaveBalanceConflict as exc:
                return ('conflict', exc.code)
        with ThreadPoolExecutor(max_workers=len(actions)) as pool:
            futures = [pool.submit(self.in_connection, lambda action=action: run(action)) for action in actions]
            return [future.result(timeout=20) for future in futures]

    def post_approval(self, row, token, actor=None):
        response = client_for(actor or self.owner).post(f'/api/v1/workforce/leave/{row.pk}/decision/',
            {'decision': 'APPROVED', 'staffing_decisions': [], 'balance_token': token}, format='json')
        return response.status_code

    def identified(self, action, pid, ready):
        with connection.cursor() as cursor:
            cursor.execute('SELECT pg_backend_pid()')
            pid.append(cursor.fetchone()[0])
        ready.set()
        return action()

    def assert_database_wait(self, pid, *, event=None):
        deadline = monotonic() + 5
        observed = None
        while monotonic() < deadline:
            with connection.cursor() as cursor:
                cursor.execute('SELECT wait_event_type, wait_event FROM pg_stat_activity WHERE pid=%s', [pid])
                observed = cursor.fetchone()
            if observed and observed[0] == 'Lock' and (event is None or observed[1] == event):
                return
            Event().wait(0.01)
        self.fail(f'The contender must actually wait on the expected PostgreSQL lock: {observed!r}')

    def test_two_nonoverlapping_approvals_cannot_spend_one_known_balance(self):
        self.open_account('10')
        first = self.leave()
        second = self.leave(start_at=(self.start + timedelta(days=2)).isoformat(), end_at=(self.end + timedelta(days=2)).isoformat())
        tokens = [self.quote(row)['approval_token'] for row in (first, second)]
        results = self.race(lambda: self.post_approval(first, tokens[0]), lambda: self.post_approval(second, tokens[1]))
        self.assertEqual(sorted(result[1] for result in results), [200, 409])
        self.assertEqual(WorkforceLeaveRequest.objects.filter(status='APPROVED').count(), 1)
        self.assertEqual(LeaveBalanceEntry.objects.filter(kind='COMMITMENT').count(), 1)
        self.account.refresh_from_db()
        self.assertEqual(balance(self.account)['available'], '2.500000')

    def test_duplicate_accrual_period_posts_once_across_connections(self):
        self.open_account()
        results = self.race(self.accrue, self.accrue)
        self.assertEqual(results[0], results[1])
        self.assertEqual(results[0][0], 'ok')
        self.assertEqual(LeaveBalanceEntry.objects.filter(kind='ACCRUAL').count(), 1)
        self.account.refresh_from_db()
        self.assertEqual((self.account.revision, balance(self.account)['available']), (2, '18.000000'))

    def test_duplicate_reversal_returns_one_compensating_receipt(self):
        self.open_account()
        entry = self.accrue()
        def reverse():
            return reverse_entry(self.owner, entry.pk, source_key='same-reversal', source_version='1',
                                 reason='Synthetic event', source_reference='fixture')
        results = self.race(reverse, reverse)
        self.assertEqual(results[0], results[1])
        self.assertEqual(results[0][0], 'ok')
        self.assertEqual(LeaveBalanceEntry.objects.filter(reverses=entry).count(), 1)
        self.account.refresh_from_db()
        self.assertEqual(balance(self.account)['available'], '10.000000')

    def test_different_reversal_ids_cannot_compensate_one_fact_twice(self):
        self.open_account()
        entry = self.accrue()
        def reverse(key):
            return reverse_entry(self.owner, entry.pk, source_key=key, source_version='1',
                                 reason='Synthetic event', source_reference='fixture')
        results = self.race(lambda: reverse('first'), lambda: reverse('second'))
        self.assertEqual(sorted(result[0] for result in results), ['conflict', 'ok'])
        self.assertEqual(LeaveBalanceEntry.objects.filter(reverses=entry).count(), 1)

    def test_approval_and_accrual_reversal_cannot_leave_a_negative_available_balance(self):
        self.open_account('0')
        credit = self.accrue(basis_quantity='100')
        row = self.leave()
        token = self.quote(row)['approval_token']
        def reverse():
            return reverse_entry(self.owner, credit.pk, source_key='credit-correction', source_version='1',
                                 reason='Synthetic correction', source_reference='fixture')
        self.race(lambda: self.post_approval(row, token), reverse)
        self.account.refresh_from_db()
        self.assertIn(balance(self.account)['available'], ['0.000000', '2.500000'])
        self.assertEqual(LeaveBalanceEntry.objects.filter(kind='COMMITMENT').count()
                         + LeaveBalanceEntry.objects.filter(reverses=credit).count(), 1)

    def waiting_approval(self, row, token, mutate, actor=None):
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
                return self.post_approval(row, token, actor)
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update(no_key=True).get(pk=self.worker.pk)
                future = pool.submit(self.in_connection, contender)
                self.assertTrue(ready.wait(5))
                self.assertTrue(issued.wait(5))
                waiting, deadline = False, monotonic() + 5
                while monotonic() < deadline:
                    with connection.cursor() as cursor:
                        cursor.execute('SELECT wait_event_type FROM pg_stat_activity WHERE pid=%s', [pid[0]])
                        waiting = cursor.fetchone() == ('Lock',)
                    if waiting:
                        break
                    Event().wait(0.01)
                self.assertTrue(waiting, 'Approval must actually wait for the PostgreSQL worker mutex.')
                mutate()
            return future.result(timeout=15)

    def test_membership_revoked_during_worker_wait_cannot_reserve_balance(self):
        self.open_account()
        row = self.leave()
        result = self.waiting_approval(row, self.quote(row)['approval_token'],
            lambda: Membership.objects.filter(pk=self.member.pk).update(is_active=False))
        self.assertEqual(result, 409)
        self.assertFalse(LeaveBalanceEntry.objects.filter(kind='COMMITMENT').exists())
        row.refresh_from_db()
        self.assertEqual((row.status, row.pay_treatment_snapshot), ('PENDING', {}))

    def test_manager_revoked_during_worker_wait_cannot_reserve_balance(self):
        self.open_account()
        manager = make_user('OWNER')
        admin = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER, is_active=True)
        row = self.leave()
        result = self.waiting_approval(row, self.quote(row)['approval_token'],
            lambda: PharmacyAdmin.objects.filter(pk=admin.pk).update(is_active=False), manager)
        self.assertEqual(result, 403)
        self.assertFalse(LeaveBalanceEntry.objects.filter(kind='COMMITMENT').exists())

    def approval_waiting_for_work_source(self, row, token, actor, mutate):
        ready, pid = Event(), []
        gate = 593542019937321  # Separate synthetic source namespace; never a policy gate.
        with override_settings(
            LEAVE_BALANCE_WORK_EVIDENCE_ADAPTER=(
                'workforce.tests.test_leave_balances_postgres.waiting_fixture_work_source'),
            LEAVE_BALANCE_TEST_SOURCE_GATE=gate,
        ), ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                with connection.cursor() as cursor:
                    cursor.execute('SELECT pg_advisory_xact_lock(%s)', [gate])
                future = pool.submit(self.in_connection, lambda: self.identified(
                    lambda: self.post_approval(row, token, actor), pid, ready))
                self.assertTrue(ready.wait(5))
                self.assert_database_wait(pid[0], event='advisory')
                mutate()
            result = future.result(timeout=15)
        row.refresh_from_db()
        self.assertEqual(result, 403, {'response_status': result, 'leave_status': row.status,
            'commitments': LeaveBalanceEntry.objects.filter(kind='COMMITMENT').count()})
        self.assertEqual((row.status, row.staffing_decisions, row.pay_treatment_snapshot), ('PENDING', [], {}))
        self.assertFalse(LeaveBalanceEntry.objects.filter(kind='COMMITMENT').exists())

    def test_work_source_wait_rechecks_revoked_manager_before_commitment(self):
        self.open_account()
        manager = make_user('OWNER')
        grant = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER, is_active=True)
        row = self.leave()
        self.approval_waiting_for_work_source(row, self.quote(row)['approval_token'], manager,
            lambda: PharmacyAdmin.objects.filter(pk=grant.pk).update(is_active=False))

    def test_work_source_wait_rechecks_paused_manager_before_commitment(self):
        self.open_account()
        manager = make_user('OWNER')
        PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER, is_active=True)
        row = self.leave()
        self.approval_waiting_for_work_source(row, self.quote(row)['approval_token'], manager,
            lambda: change_account_state(manager, 'pause'))

    def test_unconfigured_policy_wait_rechecks_manager_before_decision(self):
        manager = make_user('OWNER')
        grant = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER, is_active=True)
        row = self.leave('OTHER')
        self.assertEqual(self.quote(row)['status'], 'NOT_CONFIGURED')
        ready, pid = Event(), []
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                lock_policy_gates([self.pharmacy.pk])
                future = pool.submit(self.in_connection, lambda: self.identified(
                    lambda: self.post_approval(row, None, manager), pid, ready))
                self.assertTrue(ready.wait(5))
                self.assert_database_wait(pid[0], event='advisory')
                PharmacyAdmin.objects.filter(pk=grant.pk).update(is_active=False)
            result = future.result(timeout=15)
        row.refresh_from_db()
        self.assertEqual(result, 403, {'response_status': result, 'leave_status': row.status})
        self.assertEqual((row.status, row.pay_treatment_snapshot), ('PENDING', {}))

    def test_existing_employment_wait_is_rechecked_before_balance_estimation(self):
        from workforce.leave_balance_estimates import _estimate

        self.open_account()
        manager = make_user('OWNER')
        grant = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER, is_active=True)
        row = self.leave()
        token = self.quote(row)['approval_token']
        ready, estimated, pid = Event(), Event(), []
        def observe_estimate(*args, **kwargs):
            estimated.set()
            return _estimate(*args, **kwargs)
        with patch('workforce.leave_balance_estimates._estimate', side_effect=observe_estimate), ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                EmploymentEngagement.objects.select_for_update().get(pk=self.terms.pk)
                future = pool.submit(self.in_connection, lambda: self.identified(
                    lambda: self.post_approval(row, token, manager), pid, ready))
                self.assertTrue(ready.wait(5))
                self.assert_database_wait(pid[0])
                self.assertFalse(estimated.is_set(), 'Canonical classification already locks the dated terms first.')
                PharmacyAdmin.objects.filter(pk=grant.pk).update(is_active=False)
            self.assertEqual(future.result(timeout=15), 403)
        self.assertFalse(estimated.is_set())
        self.assertFalse(LeaveBalanceEntry.objects.filter(kind='COMMITMENT').exists())

    def source_post_waiting_for_authority(self, mutate):
        ready, pid = Event(), []
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                lock_admin_foundations([], [self.pharmacy.pk])
                lock_authority_users([self.owner.pk])
                future = pool.submit(self.in_connection, lambda: self.identified(self.accrue, pid, ready))
                self.assertTrue(ready.wait(5))
                self.assert_database_wait(pid[0])
                mutate()
            return future.result(timeout=15)

    def test_paused_source_actor_cannot_post_after_the_actual_authority_wait(self):
        self.open_account()
        with self.assertRaises(PermissionDenied):
            self.source_post_waiting_for_authority(lambda: change_account_state(self.owner, 'pause'))
        self.assertFalse(LeaveBalanceEntry.objects.filter(kind='ACCRUAL').exists())

    def test_configured_source_grant_revoked_during_wait_cannot_post(self):
        self.open_account()
        grant = PharmacyAdmin.objects.create(user=self.owner, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER, is_active=True)
        with override_settings(LEAVE_BALANCE_AUTHORITY_ADAPTER='workforce.tests.test_leave_balances.fixture_database_grant_authority'):
            with self.assertRaises(PermissionDenied):
                self.source_post_waiting_for_authority(lambda: PharmacyAdmin.objects.filter(pk=grant.pk).update(is_active=False))
        self.assertFalse(LeaveBalanceEntry.objects.filter(kind='ACCRUAL').exists())

    def test_pause_cannot_commit_between_final_authority_check_and_posted_fact(self):
        self.open_account()
        checked, release, ready, pid = Event(), Event(), Event(), []
        def observe_authority(*args, **kwargs):
            result = require_write_authority(*args, **kwargs)
            checked.set()
            self.assertTrue(release.wait(10))
            return result
        def pause():
            result = change_account_state(self.owner, 'pause')
            return result['state'], LeaveBalanceEntry.objects.filter(kind='ACCRUAL').count()
        with patch('workforce.leave_balance_posting.require_write_authority', side_effect=observe_authority), ThreadPoolExecutor(max_workers=2) as pool:
            post = pool.submit(self.in_connection, self.accrue)
            try:
                self.assertTrue(checked.wait(5))
                revoked = pool.submit(self.in_connection, lambda: self.identified(pause, pid, ready))
                self.assertTrue(ready.wait(5))
                self.assert_database_wait(pid[0])
            finally:
                release.set()
            self.assertEqual(post.result(timeout=15).kind, 'ACCRUAL')
            self.assertEqual(revoked.result(timeout=15), ('PAUSED', 1))

    def test_reciprocal_source_actors_lock_the_same_user_set_without_deadlock(self):
        self.open_account()
        _foreign_owner, second_pharmacy = make_owner_with_pharmacy('Reciprocal synthetic source')
        member = Membership.objects.create(user=self.owner, pharmacy=second_pharmacy, role='PHARMACIST',
            employment_type='FULL_TIME', status='ACCEPTED', is_active=True)
        terms = EmploymentEngagement.objects.create(membership=member, employment_type='FULL_TIME',
            effective_from=self.terms.effective_from, role='PHARMACIST', pay_basis='ABOVE_AWARD',
            rate_weekday='50', rate_saturday='60', rate_sunday='70', rate_public_holiday='100',
            created_by=self.owner, updated_by=self.owner)
        with override_settings(LEAVE_BALANCE_TEST_ACTORS=[self.owner.pk, self.worker.pk],
                               LEAVE_BALANCE_TEST_PHARMACIES=[self.pharmacy.pk, second_pharmacy.pk]):
            configure_policy(self.owner, second_pharmacy, 'FIXTURE_ANNUAL', expected_version=0,
                effective_from=self.opening_at.date(), effective_to=None, inputs=self.inputs)
            rows = [{**self.opening_rows()[0], 'membership_id': member.pk}]
            preview = preview_openings(self.owner, second_pharmacy, rows, source_reference='fixture', cutover_policy='fixture')
            batch = import_openings(self.owner, second_pharmacy, 'opposite-worker', rows,
                source_reference='fixture', cutover_policy='fixture', preview_hash=preview['preview_hash'])
            def opposite():
                return post_accrual(self.worker, batch.receipts[0]['account_id'], source_key='opposite-period', source_version='1',
                    policy_version=1, period_start=self.now - timedelta(days=10), period_end=self.now - timedelta(days=9),
                    basis_quantity='80', work_unit='fixture-work-hours', engagement_id=terms.pk, source_reference='fixture')
            results = self.race(self.accrue, opposite)
        self.assertEqual([value[0] for value in results], ['ok', 'ok'])
        self.assertEqual(LeaveBalanceEntry.objects.filter(kind='ACCRUAL').count(), 2)

    def test_initial_policy_activation_wins_gate_before_an_unconfigured_approval(self):
        row = self.leave('OTHER')
        self.assertEqual(self.quote(row)['status'], 'NOT_CONFIGURED')
        ready, pid = Event(), []
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                configure_policy(self.owner, self.pharmacy, 'FIXTURE_OTHER', expected_version=0,
                    effective_from=self.opening_at.date(), effective_to=None, inputs={**self.inputs, 'leave_types': ['OTHER']})
                future = pool.submit(self.in_connection, lambda: self.identified(lambda: self.post_approval(row, None), pid, ready))
                self.assertTrue(ready.wait(5))
                self.assert_database_wait(pid[0], event='advisory')
            self.assertEqual(future.result(timeout=15), 409)
        row.refresh_from_db()
        self.assertEqual(row.status, 'PENDING')
        self.assertFalse(LeaveBalanceEntry.objects.filter(kind='COMMITMENT').exists())

    def test_unconfigured_approval_wins_gate_before_initial_policy_activation(self):
        row = self.leave('OTHER')
        ready, pid = Event(), []
        def configure():
            return configure_policy(self.owner, self.pharmacy, 'FIXTURE_OTHER', expected_version=0,
                effective_from=self.opening_at.date(), effective_to=None, inputs={**self.inputs, 'leave_types': ['OTHER']})
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                self.assertEqual(self.post_approval(row, None), 200)
                future = pool.submit(self.in_connection, lambda: self.identified(configure, pid, ready))
                self.assertTrue(ready.wait(5))
                self.assert_database_wait(pid[0], event='advisory')
            self.assertEqual(future.result(timeout=15).version, 1)
        row.refresh_from_db()
        self.assertEqual(row.status, 'APPROVED')
        self.assertFalse(LeaveBalanceEntry.objects.filter(kind='COMMITMENT').exists())
