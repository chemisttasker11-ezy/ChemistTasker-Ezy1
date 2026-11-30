"""A plan change committed while checkout waits must invalidate the old fee."""
from unittest import skipUnless

from django.db import connection, transaction
from django.test import TransactionTestCase

from billing.models import FulfillmentCheckout, OwnerSubscription
from billing import test_fulfillment_fee_preview as fixtures
from billing import test_subscription_grace_postgres as threads
from shifts.models import Shift


@skipUnless(connection.vendor == 'postgresql', 'Requires real PostgreSQL row locks.')
class FulfillmentFeeConcurrencyTests(TransactionTestCase):
    setUp = fixtures.FulfillmentFeePreviewTests.setUp
    terms = fixtures.FulfillmentFeePreviewTests.terms
    payload = fixtures.FulfillmentFeePreviewTests.payload
    assert_waiting_for_lock = threads.SubscriptionGraceConcurrencyTests.assert_waiting_for_lock

    def test_subscription_change_while_waiting_requires_new_fee_confirmation(self):
        # The fixture's worker account would mask the thread helper of the same name.
        with transaction.atomic():
            Shift.objects.select_for_update().get(pk=self.shift.pk)
            thread, pid, result = threads.SubscriptionGraceConcurrencyTests.worker(self, lambda: self.client.post(
                self.url, self.payload(quoted_amount_cents=3000), format='json'))
            self.assert_waiting_for_lock(pid)
            OwnerSubscription.objects.create(owner=self.owner, status='active', stripe_subscription_id='sub_quote_changed')
        thread.join(12)
        self.assertFalse(thread.is_alive())
        kind, response = result.get(timeout=2)
        self.assertEqual(kind, 'ok', response)
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(response.data['code'], 'booking_fee_changed')
        self.assertFalse(FulfillmentCheckout.objects.exists()); self.checkout.assert_not_called()
