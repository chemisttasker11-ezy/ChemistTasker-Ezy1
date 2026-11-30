"""Actual concurrent post decisions serialize with booking and current authority."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest import skipUnless
from unittest.mock import patch
import uuid

from django.db import close_old_connections, connection, connections, transaction
from django.test import TransactionTestCase

from client_profile.characterization_support import client_for, make_user
from organizations.models import PharmacyAdmin
from shifts.models import Shift, ShiftInterestWithdrawal, ShiftPostTransition
from shifts.test_post_lifecycle import PostFixture
from shifts.test_shift_actions_contract import confirm_free_booking


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL posting row-lock interleavings')
class PostLifecyclePostgresTests(PostFixture, TransactionTestCase):
    def setUp(self):
        super().setUp()
        for name in ('notifications.alerts.queue_alert_email', 'notifications.alerts.deliver_created_notification'):
            patcher = patch(name); patcher.start(); self.addCleanup(patcher.stop)

    def contender(self, action, entered):
        close_old_connections()
        table = f'FROM "{Shift._meta.db_table}"'
        def gate(execute, sql, params, many, context):
            if table in sql and 'FOR UPDATE' in sql:
                entered.set()
            return execute(sql, params, many, context)
        try:
            with connection.execute_wrapper(gate):
                response = action()
                return response.status_code, response.data
        finally:
            connections.close_all()

    def after_uncommitted(self, first, second, expected=200):
        entered = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                result = first()
                self.assertEqual(result.status_code, expected, result.data)
                pending = pool.submit(self.contender, second, entered)
                self.assertTrue(entered.wait(5), 'The contender never reached the actual Shift lock.')
                self.assertFalse(pending.done(), 'The contender bypassed the uncommitted posting decision.')
            return pending.result(timeout=15)

    def test_duplicate_request_waits_and_returns_one_transition(self):
        status, data = self.after_uncommitted(self.change, self.change)
        self.assertEqual(status, 200, data)
        self.assertEqual(ShiftPostTransition.objects.count(), 1)

    def test_competing_revision_decision_cannot_rewrite_withdrawal(self):
        status, data = self.after_uncommitted(self.change,
            lambda: self.change({**self.body, 'request_id': str(uuid.uuid4()), 'reason': 'Another reason'}))
        self.assertEqual(status, 409, data)
        self.assertEqual(ShiftPostTransition.objects.get().reason, self.body['reason'])

    def test_withdrawal_waits_for_confirmation_and_cannot_cancel(self):
        self.accept()
        status, data = self.after_uncommitted(lambda: confirm_free_booking(self.owner, self.offer), self.change)
        self.assertEqual(status, 409, data)
        self.assertTrue(self.shift.slot_assignments.exists())
        self.assertFalse(ShiftPostTransition.objects.exists())

    def test_confirmation_waits_for_withdrawal_and_creates_no_assignment(self):
        self.accept()
        status, data = self.after_uncommitted(self.change, lambda: confirm_free_booking(self.owner, self.offer))
        self.assertIn(status, (400, 409), data)
        self.assertFalse(self.shift.slot_assignments.exists())
        self.assertEqual(ShiftPostTransition.objects.count(), 1)

    def test_manager_revocation_during_real_shift_wait_is_rechecked(self):
        manager = make_user('PHARMACIST')
        grant = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        entered = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Shift.objects.select_for_update().get(pk=self.shift.pk)
                pending = pool.submit(self.contender, lambda: self.change(actor=manager), entered)
                self.assertTrue(entered.wait(5))
                grant.is_active = False; grant.save(update_fields=['is_active'])
            status, data = pending.result(timeout=15)
        self.assertEqual(status, 404, data)
        self.assertFalse(ShiftPostTransition.objects.exists())

    def test_application_withdrawal_replays_after_actual_row_wait(self):
        url = f'/api/v1/shift-interests/{self.interest.pk}/'
        action = lambda: client_for(self.worker).delete(url)
        status, data = self.after_uncommitted(action, action, expected=204)
        self.assertEqual(status, 204, data)
        self.assertEqual(ShiftInterestWithdrawal.objects.count(), 1)
