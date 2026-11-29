"""Cancellation intent durability and duplicate confirmations on migrated PostgreSQL."""
from unittest import skipUnless
from django.db import connection, transaction
from django.test import TransactionTestCase
from billing.models import OwnerSubscription, SubscriptionCancellationRequest
from billing import test_subscription_cancellation as fixtures
from billing import test_subscription_grace_postgres as concurrent
from client_profile.characterization_support import client_for


@skipUnless(connection.vendor == 'postgresql', 'Requires independent PostgreSQL connections and row locks.')
class SubscriptionCancellationConcurrencyTests(TransactionTestCase):
    setUp = fixtures.SubscriptionCancellationTests.setUp
    accept = fixtures.SubscriptionCancellationTests.accept
    review = fixtures.SubscriptionCancellationTests.review
    payload = fixtures.SubscriptionCancellationTests.payload
    path = fixtures.SubscriptionCancellationTests.path
    worker = concurrent.SubscriptionGraceConcurrencyTests.worker
    assert_waiting_for_lock = concurrent.SubscriptionGraceConcurrencyTests.assert_waiting_for_lock

    def test_duplicate_confirmations_serialize_to_one_request_and_one_mutation_per_component(self):
        payload = self.payload()
        def confirm():
            client = client_for(type(self.owner).objects.get(pk=self.owner.pk))
            response = client.post(self.path, payload, format='json')
            return response.status_code, response.data['status']
        thread = None
        try:
            with transaction.atomic():
                OwnerSubscription.objects.select_for_update().get(pk=self.sub.pk)
                thread, pid, results = self.worker(confirm)
                self.assert_waiting_for_lock(pid)
                first = self.client.post(self.path, payload, format='json')
                self.assertEqual(first.status_code, 200, first.data)
        finally:
            # Release the row lock and finish the worker before fixture patches
            # can be cleaned up, including on an assertion failure.
            if thread is not None:
                thread.join(15)
        self.assertFalse(thread.is_alive())
        self.assertEqual(results.get(timeout=2), ('ok', (200, 'confirmed')))
        self.assertEqual(SubscriptionCancellationRequest.objects.count(), 1)
        self.assertEqual(self.modify.call_count, 2)

    def test_intent_is_committed_and_visible_to_another_connection_before_provider_mutation(self):
        observations = []
        def accept_after_observing_intent(key, **kwargs):
            def inspect():
                row = SubscriptionCancellationRequest.objects.get()
                return str(row.pk), row.base_state, row.extra_state
            thread, _pid, results = self.worker(inspect)
            thread.join(5)
            self.assertFalse(thread.is_alive())
            result = results.get(timeout=2)
            self.assertEqual(result[0], 'ok')
            observations.append(result[1])
            return self.accept(key, **kwargs)
        self.modify.side_effect = accept_after_observing_intent
        response = self.client.post(self.path, self.payload(), format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(observations[0][1:], ('pending', 'pending'))
        self.assertEqual(observations[1][1:], ('confirmed', 'pending'))
        self.assertEqual(observations[0][0], observations[1][0])
