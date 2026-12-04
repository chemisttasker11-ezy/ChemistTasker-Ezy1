"""Paid renewal recovery and expiry serialize on the same billing account row."""
from datetime import timedelta
from queue import Queue
from threading import Thread
from time import monotonic, sleep
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, transaction
from django.test import TransactionTestCase, override_settings

from billing.models import OwnerSubscription, SubscriptionRenewalGrace
from billing.subscription_events import handle_invoice_paid, handle_invoice_payment_failed
from billing.subscription_grace import expire_due_grace, subscription_is_active
from billing.test_f08_n2 import StripeObject
from billing import test_subscription_grace as fixtures
from notifications.models import AlertEvent


@skipUnless(connection.vendor == 'postgresql', 'Requires PostgreSQL row locks and independent database connections.')
@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class SubscriptionGraceConcurrencyTests(TransactionTestCase):
    setUp = fixtures.SubscriptionRenewalGraceTests.setUp
    invoice = fixtures.SubscriptionRenewalGraceTests.invoice
    provider = fixtures.SubscriptionRenewalGraceTests.provider

    def event(self, invoice):
        return StripeObject(data=StripeObject(object=invoice))

    def worker(self, action):
        ids, results = Queue(), Queue()
        def run():
            close_old_connections()
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '8s'")
                    cursor.execute("SET statement_timeout = '12s'")
                    cursor.execute('SELECT pg_backend_pid()')
                    ids.put(cursor.fetchone()[0])
                results.put(('ok', action()))
            except Exception as exc:
                results.put(('error', repr(exc)))
            finally:
                connection.close()
        thread = Thread(target=run, daemon=True); thread.start()
        return thread, ids.get(timeout=3), results

    def assert_waiting_for_lock(self, pid):
        cutoff = monotonic() + 5
        while monotonic() < cutoff:
            with connection.cursor() as cursor:
                cursor.execute('SELECT wait_event_type FROM pg_stat_activity WHERE pid=%s', [pid])
                state = cursor.fetchone()
            if state and state[0] == 'Lock':
                return
            sleep(.01)
        self.fail('The competing PostgreSQL connection did not reach its account row lock')

    def seed_failure(self):
        with patch('billing.stripe_support.stripe.Subscription.retrieve', return_value=self.provider()), transaction.atomic():
            handle_invoice_payment_failed(self.event(self.invoice()))
        self.now += timedelta(days=7)

    def pay(self):
        invoice = self.invoice(); invoice['status'] = 'paid'
        with transaction.atomic():
            handle_invoice_paid(self.event(invoice))

    def test_recovery_commits_before_waiting_expiry_and_prevents_false_expired_warning(self):
        self.seed_failure()
        paid = self.invoice(); paid['status'] = 'paid'
        with patch('billing.stripe_support.stripe.Subscription.retrieve', return_value=self.provider(status='active', invoice=paid)):
            with transaction.atomic():
                OwnerSubscription.objects.select_for_update().get(pk=self.sub.pk)
                thread, pid, results = self.worker(expire_due_grace)
                self.assert_waiting_for_lock(pid)
                self.pay()
            thread.join(10)
        self.assertFalse(thread.is_alive())
        self.assertEqual(results.get(timeout=2), ('ok', 0))
        self.sub.refresh_from_db()
        self.assertTrue(subscription_is_active(self.sub))
        self.assertEqual(SubscriptionRenewalGrace.objects.get().state, 'recovered')
        self.assertFalse(AlertEvent.objects.filter(kind='subscription_grace_ended').exists())

    def test_expiry_commits_before_waiting_payment_and_recovery_restores_entitlement(self):
        self.seed_failure()
        paid = self.invoice(); paid['status'] = 'paid'
        with patch('billing.stripe_support.stripe.Subscription.retrieve', return_value=self.provider(status='active', invoice=paid)):
            with transaction.atomic():
                OwnerSubscription.objects.select_for_update().get(pk=self.sub.pk)
                thread, pid, results = self.worker(self.pay)
                self.assert_waiting_for_lock(pid)
                self.assertEqual(expire_due_grace(), 1)
            thread.join(10)
        self.assertFalse(thread.is_alive())
        self.assertEqual(results.get(timeout=2)[0], 'ok')
        self.sub.refresh_from_db()
        self.assertTrue(subscription_is_active(self.sub))
        self.assertEqual(self.sub.status, 'active')
        self.assertEqual(SubscriptionRenewalGrace.objects.get().state, 'recovered')
        self.assertEqual(AlertEvent.objects.filter(kind='subscription_grace_ended').count(), 1)
        self.assertEqual(expire_due_grace(), 0)

    def test_concurrent_provider_retries_share_one_deadline_and_one_warning(self):
        def fail():
            with transaction.atomic():
                handle_invoice_payment_failed(self.event(self.invoice()))
        with patch('billing.stripe_support.stripe.Subscription.retrieve', return_value=self.provider()):
            with transaction.atomic():
                OwnerSubscription.objects.select_for_update().get(pk=self.sub.pk)
                thread, pid, results = self.worker(fail)
                self.assert_waiting_for_lock(pid)
                fail()
            thread.join(10)
        self.assertFalse(thread.is_alive())
        self.assertEqual(results.get(timeout=2)[0], 'ok')
        self.assertEqual(SubscriptionRenewalGrace.objects.count(), 1)
        self.assertEqual(AlertEvent.objects.filter(kind='subscription_payment_failed').count(), 1)
        self.assertEqual(SubscriptionRenewalGrace.objects.get().grace_until, self.start + timedelta(days=7))
