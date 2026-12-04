"""Pending-offer withdrawal and real booking confirmation share row-lock authority."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, connections, transaction
from django.test import TransactionTestCase

from client_profile.characterization_support import client_for
from notifications.models import AlertEvent
from shifts import test_agreements as fixtures
from shifts.models import Shift, ShiftOffer, ShiftOfferWithdrawal
from shifts.test_shift_actions_contract import confirm_free_booking


@skipUnless(connection.vendor == 'postgresql', 'PostgreSQL separate-connection withdrawal races')
class OfferWithdrawalPostgresTests(fixtures.AgreementFixture, TransactionTestCase):
    def setUp(self):
        super().setUp()
        for target in ('notifications.alerts.queue_alert_email', 'notifications.alerts.deliver_created_notification'):
            mocker = patch(target)
            mocker.start()
            self.addCleanup(mocker.stop)
        self.accept()

    def withdraw(self, reason='The staffing plan changed.'):
        return client_for(self.owner).post(f'/api/v1/shift-offers/{self.offer.pk}/withdraw/',
                                           {'reason': reason}, format='json')

    def contended(self, action, entered):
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

    def race_after_uncommitted(self, first, second):
        entered = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                result = first()
                self.assertEqual(result.status_code, 200, result.data)
                future = pool.submit(self.contended, second, entered)
                self.assertTrue(entered.wait(5), 'The competing action did not reach the booking row lock.')
                self.assertFalse(future.done(), 'The competing action bypassed the uncommitted booking decision.')
            return future.result(timeout=15)

    def test_parallel_reasons_cannot_replace_the_committed_worker_message(self):
        status, data = self.race_after_uncommitted(self.withdraw, lambda: self.withdraw('A conflicting second reason.'))
        self.assertEqual(status, 409, data)
        self.assertEqual(ShiftOfferWithdrawal.objects.get().reason, 'The staffing plan changed.')
        self.assertEqual(AlertEvent.objects.filter(kind='offer_withdrawn').count(), 1)

    def test_withdrawal_waits_for_confirmation_and_cannot_cancel_confirmed_work(self):
        status, data = self.race_after_uncommitted(lambda: confirm_free_booking(self.owner, self.offer), self.withdraw)
        self.assertEqual(status, 400, data)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED)
        self.assertTrue(self.offer.slot_assignments.exists())
        self.assertFalse(ShiftOfferWithdrawal.objects.exists())

    def test_confirmation_waits_for_withdrawal_and_cannot_book_the_lost_offer(self):
        status, data = self.race_after_uncommitted(self.withdraw, lambda: confirm_free_booking(self.owner, self.offer))
        self.assertIn(status, (400, 409), data)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.DECLINED)
        self.assertFalse(self.offer.slot_assignments.exists())
        self.assertEqual(ShiftOfferWithdrawal.objects.count(), 1)

    def test_account_deactivation_while_waiting_refuses_the_pending_mutation(self):
        entered = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Shift.objects.select_for_update().get(pk=self.shift.pk)
                future = pool.submit(self.contended, self.withdraw, entered)
                self.assertTrue(entered.wait(5), 'Withdrawal did not reach the contended booking lock.')
                self.assertFalse(future.done())
                type(self.owner).objects.filter(pk=self.owner.pk).update(is_active=False)
            status, data = future.result(timeout=15)
        self.assertEqual(status, 403, data)
        self.assertFalse(ShiftOfferWithdrawal.objects.exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
