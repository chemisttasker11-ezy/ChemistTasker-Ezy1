"""Subscription purchases keep one durable request across independent connections."""
from copy import deepcopy
from threading import Event
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.db import connection, transaction
from django.test import TransactionTestCase

from billing import test_subscription_grace_postgres as concurrent
from billing import test_subscription_purchase_recovery as fixtures
from billing.models import OwnerSubscription, SubscriptionPurchase
from billing.tests import _StripeObject as ProviderObject
from client_profile.characterization_support import client_for


@skipUnless(connection.vendor == 'postgresql', 'Requires PostgreSQL row locks and independent connections.')
class SubscriptionPurchaseConcurrencyTests(TransactionTestCase):
    setUp = fixtures.SubscriptionPurchaseRecoveryTests.setUp
    run_worker = concurrent.SubscriptionGraceConcurrencyTests.worker
    assert_waiting_for_lock = concurrent.SubscriptionGraceConcurrencyTests.assert_waiting_for_lock
    active_base = fixtures.SubscriptionPurchaseRecoveryTests.active_base

    def purchase(self, **payload):
        return client_for(self.owner).post('/api/v1/billing/subscribe/', payload, format='json').status_code

    def run_competing_purchases(self, *, lose_first_response=False):
        entered, release = Event(), Event()
        parameters = []

        def create(**kwargs):
            parameters.append(deepcopy(kwargs))
            if len(parameters) == 1:
                entered.set()
                if not release.wait(7):
                    raise AssertionError('Test did not release the synthetic provider callback')
                if lose_first_response:
                    raise TimeoutError('Synthetic first response lost')
            return ProviderObject(id='cs_recovery', customer='cus_recovery', status='open',
                url='https://checkout.stripe.com/recovery')

        self.create.side_effect = create
        first = second = None
        try:
            first, _pid, first_results = self.run_worker(self.purchase)
            self.assertTrue(entered.wait(5))
            # Read from the main independent connection before the provider
            # returns: intent and frozen customer must already be committed.
            attempt = SubscriptionPurchase.objects.get()
            self.assertEqual(attempt.state, 'prepared')
            self.assertEqual(attempt.parameters['customer'], 'cus_recovery')
            self.assertEqual(OwnerSubscription.objects.get(pk=self.sub.pk).stripe_customer_id, 'cus_recovery')
            second, pid, second_results = self.run_worker(self.purchase)
            self.assert_waiting_for_lock(pid)
        finally:
            release.set()
            if first is not None:
                first.join(15)
            if second is not None:
                second.join(15)
        self.assertFalse(first.is_alive())
        self.assertFalse(second.is_alive())
        self.assertEqual(first_results.get(timeout=2), ('ok', 503 if lose_first_response else 200))
        self.assertEqual(second_results.get(timeout=2), ('ok', 200))
        self.assertEqual(SubscriptionPurchase.objects.count(), 1)
        self.assertEqual(SubscriptionPurchase.objects.get().state, 'open')
        if lose_first_response:
            self.assertEqual(len(parameters), 2)
            self.assertEqual(parameters[0], parameters[1])
        else:
            self.assertEqual(len(parameters), 1)

    def test_concurrent_requests_wait_and_return_the_same_checkout(self):
        self.run_competing_purchases()

    def test_competing_retry_recovers_unknown_response_without_new_provider_key(self):
        self.run_competing_purchases(lose_first_response=True)

    def cancellation_payload(self):
        preview = self.client.get('/api/v1/billing/subscription/cancellation/')
        self.assertEqual(preview.status_code, 200, preview.data)
        return {'scope': 'subscription', 'request_key': str(uuid4()), 'preview_token': preview.data['token'], 'confirmed': True}

    def addon_purchase(self):
        return client_for(self.owner).post('/api/v1/billing/subscription/seats/', {'staff_count': 8}, format='json').status_code

    def test_cancellation_committed_between_seat_review_and_prepare_prevents_purchase(self):
        from billing.subscription_purchases import prepare_purchase
        provider = self.active_base()
        entered, release = Event(), Event()
        def after_review(**kwargs):
            entered.set()
            if not release.wait(7):
                raise AssertionError('Test did not release the reviewed purchase')
            return prepare_purchase(**kwargs)
        thread = None
        with patch('billing.stripe_support.stripe.Subscription.retrieve', return_value=provider), \
                patch('billing.stripe_support.stripe.Subscription.modify', return_value={**provider, 'cancel_at_period_end': True}), \
                patch('billing.subscription_operations.prepare_purchase', side_effect=after_review):
            payload = self.cancellation_payload()
            try:
                thread, pid, results = self.run_worker(self.addon_purchase)
                self.assertTrue(entered.wait(5))
                with transaction.atomic():
                    OwnerSubscription.objects.select_for_update().get(pk=self.sub.pk)
                    release.set()
                    self.assert_waiting_for_lock(pid)
                    response = self.client.post('/api/v1/billing/subscription/cancellation/', payload, format='json')
                    self.assertEqual(response.status_code, 200, response.data)
            finally:
                release.set()
                if thread is not None:
                    thread.join(15)
        self.assertFalse(thread.is_alive())
        self.assertEqual(results.get(timeout=2), ('ok', 409))
        self.assertFalse(SubscriptionPurchase.objects.exists()); self.create.assert_not_called()

    def test_purchase_committed_before_waiting_cancellation_prevents_false_success(self):
        provider = self.active_base()
        entered, release = Event(), Event()
        def create(**kwargs):
            entered.set()
            if not release.wait(7):
                raise AssertionError('Test did not release the provider callback')
            return ProviderObject(id='cs_recovery', customer='cus_recovery', status='open',
                url='https://checkout.stripe.com/recovery')
        first = second = None
        with patch('billing.stripe_support.stripe.Subscription.retrieve', return_value=provider), \
                patch('billing.stripe_support.stripe.Subscription.modify') as modify:
            payload = self.cancellation_payload()
            self.create.side_effect = create
            try:
                first, _pid, first_results = self.run_worker(self.addon_purchase)
                self.assertTrue(entered.wait(5))
                second, pid, second_results = self.run_worker(lambda: client_for(self.owner).post(
                    '/api/v1/billing/subscription/cancellation/', payload, format='json').status_code)
                self.assert_waiting_for_lock(pid)
            finally:
                release.set()
                if first is not None: first.join(15)
                if second is not None: second.join(15)
            modify.assert_not_called()
        self.assertFalse(first.is_alive()); self.assertFalse(second.is_alive())
        self.assertEqual(first_results.get(timeout=2), ('ok', 200))
        self.assertEqual(second_results.get(timeout=2), ('ok', 409))
        self.assertFalse(self.sub.cancellation_requests.exists())
