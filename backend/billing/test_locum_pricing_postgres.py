"""Actual PostgreSQL waits protect worker/post pricing and zero-fee receipts."""
from unittest import skipUnless

from django.db import connection, transaction
from django.test import TransactionTestCase, override_settings

from billing import test_locum_subscription_pricing as fixtures
from billing import test_subscription_grace_postgres as threads
from billing.models import FulfillmentCheckout, LocumFeeConfirmation
from client_profile.characterization_support import client_for
from shifts.models import Shift


@skipUnless(connection.vendor == 'postgresql', 'Requires real PostgreSQL row locks.')
@override_settings(STRIPE_WEBHOOK_SECRET='whsec-disposable-posted-booking')
class LocumPricingConcurrencyTests(TransactionTestCase):
    setUp = fixtures.IncrementalLocumFeeTests.setUp
    terms = fixtures.IncrementalLocumFeeTests.terms
    next_slot = fixtures.IncrementalLocumFeeTests.next_slot
    payload = fixtures.IncrementalLocumFeeTests.payload
    additional = fixtures.IncrementalLocumFeeTests.additional
    checkout_for = fixtures.IncrementalLocumFeeTests.checkout_for
    paid = fixtures.IncrementalLocumFeeTests.paid
    initial_paid = fixtures.IncrementalLocumFeeTests.initial_paid
    assert_waiting_for_lock = threads.SubscriptionGraceConcurrencyTests.assert_waiting_for_lock

    def start(self, offer, **extra):
        return threads.SubscriptionGraceConcurrencyTests.worker(self, lambda: client_for(self.owner).post(
            self.url, self.payload(offer, **extra), format='json'))

    def finish(self, job):
        thread, _pid, results = job
        thread.join(15)
        self.assertFalse(thread.is_alive(), 'Booking lock order must not deadlock.')
        kind, response = results.get(timeout=2)
        self.assertEqual(kind, 'ok', response)
        return response

    def test_disjoint_first_day_checkouts_for_one_worker_serialize_to_one_charge(self):
        other = self.additional()
        with transaction.atomic():
            Shift.objects.select_for_update().get(pk=self.shift.pk)
            first, second = self.start(self.offer), self.start(other)
            self.assert_waiting_for_lock(first[1])
            self.assert_waiting_for_lock(second[1])
        responses = [self.finish(first), self.finish(second)]
        self.assertEqual(sorted(row.status_code for row in responses), [200, 409])
        refused = next(row for row in responses if row.status_code == 409)
        self.assertEqual(refused.data['code'], 'locum_worker_checkout_in_progress')
        self.assertEqual(FulfillmentCheckout.objects.count(), 1)
        self.assertEqual(FulfillmentCheckout.objects.get().expected_amount_cents, 3000)
        self.checkout.assert_called_once()

    def test_prior_payment_committed_during_wait_invalidates_a_stale_first_day_quote(self):
        attempt = self.checkout_for(self.offer, session_id='cs_history_wait')
        other = self.additional()
        with transaction.atomic():
            Shift.objects.select_for_update().get(pk=self.shift.pk)
            waiting = self.start(other, quoted_amount_cents=3000)
            self.assert_waiting_for_lock(waiting[1])
            self.paid(attempt, intent='pi_history_wait')
        response = self.finish(waiting)
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(response.data['code'], 'booking_fee_changed')
        self.assertEqual(FulfillmentCheckout.objects.count(), 1)
        self.assertEqual(self.shift.slot_assignments.count(), 1)

    def test_simultaneous_exact_zero_confirmation_retries_share_one_immutable_receipt(self):
        self.initial_paid()
        other = self.additional(same_day=True)
        with transaction.atomic():
            Shift.objects.select_for_update().get(pk=self.shift.pk)
            first = self.start(other, confirmation_method='covered_days')
            second = self.start(other, confirmation_method='covered_days')
            self.assert_waiting_for_lock(first[1])
            self.assert_waiting_for_lock(second[1])
        responses = [self.finish(first), self.finish(second)]
        self.assertEqual([row.status_code for row in responses], [200, 200], [row.data for row in responses])
        self.assertEqual(LocumFeeConfirmation.objects.count(), 1)
        receipt = LocumFeeConfirmation.objects.get()
        self.assertEqual({row.data['confirmation_receipt_id'] for row in responses}, {str(receipt.pk)})
        self.assertEqual(self.shift.slot_assignments.count(), 2)
        self.assertEqual(FulfillmentCheckout.objects.count(), 1)

    def test_account_disabled_while_confirmation_waits_cannot_claim_covered_dates(self):
        self.initial_paid()
        other = self.additional(same_day=True)
        with transaction.atomic():
            Shift.objects.select_for_update().get(pk=self.shift.pk)
            waiting = self.start(other, confirmation_method='covered_days')
            self.assert_waiting_for_lock(waiting[1])
            type(self.owner).objects.filter(pk=self.owner.pk).update(is_active=False)
        response = self.finish(waiting)
        self.assertIn(response.status_code, (400, 403), response.data)
        self.assertFalse(LocumFeeConfirmation.objects.exists())
        self.assertEqual(self.shift.slot_assignments.count(), 1)
