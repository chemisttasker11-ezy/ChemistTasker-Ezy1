"""Independent signed invoice deliveries serialize on the existing paid ledger."""
from unittest import skipUnless
from unittest.mock import patch

from django.db import connection, transaction
from django.test import TransactionTestCase

from billing import test_platform_invoices as fixtures
from billing import test_subscription_grace_postgres as concurrent
from billing.models import ShiftPayment


@skipUnless(connection.vendor == 'postgresql', 'Requires PostgreSQL independent connections and row locks.')
class PlatformInvoiceConcurrencyTests(TransactionTestCase):
    setUp = fixtures.PlatformInvoiceCheckoutTests.setUp
    charge = fixtures.PlatformInvoiceCheckoutTests.charge
    attempt = fixtures.PlatformInvoiceCheckoutTests.attempt
    session = fixtures.PlatformInvoiceCheckoutTests.session
    invoice = fixtures.PlatformInvoiceCheckoutTests.invoice
    send = fixtures.PlatformInvoiceCheckoutTests.send
    run_worker = concurrent.SubscriptionGraceConcurrencyTests.worker
    assert_waiting_for_lock = concurrent.SubscriptionGraceConcurrencyTests.assert_waiting_for_lock

    def test_separate_invoice_deliveries_wait_for_payment_lock_and_bind_once(self):
        self.assertEqual(self.charge().status_code, 200)
        self.assertEqual(self.send('checkout.session.completed', self.session()).status_code, 200)
        invoice = self.invoice()
        thread = None
        with patch('billing.stripe_support.stripe.checkout.Session.retrieve', return_value=self.session('in_invoicecontract')):
            try:
                with transaction.atomic():
                    ShiftPayment.objects.select_for_update().get()
                    thread, pid, results = self.run_worker(lambda: self.send('invoice.paid', invoice).status_code)
                    self.assert_waiting_for_lock(pid)
                    self.assertEqual(self.send('invoice.paid', invoice).status_code, 200)
            finally:
                if thread is not None:
                    thread.join(15)
        self.assertFalse(thread.is_alive())
        self.assertEqual(results.get(timeout=2), ('ok', 200))
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.assertEqual(ShiftPayment.objects.get().stripe_invoice_id, 'in_invoicecontract')
        self.checkout.assert_called_once()
