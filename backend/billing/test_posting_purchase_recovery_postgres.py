"""Real PostgreSQL ordering of prepare and exact expired-request resolution."""
from datetime import timedelta
from threading import Event
from unittest import skipUnless
from unittest.mock import patch

from django.db import connection
from django.test import TransactionTestCase
from django.utils import timezone

from billing import test_subscription_grace_postgres as concurrency
from billing.models import PostingPurchase, PostingPurchaseAttempt, PostingPurchaseRequest
from billing.posting_purchase_validation import current_scope
from billing.posting_purchases import _new_attempt
from billing.test_posting_purchases import PostingPurchaseFixtures
from client_profile.characterization_support import client_for


@skipUnless(connection.vendor == 'postgresql', 'Requires real PostgreSQL locks and independent connections.')
class PostingRequestResolutionConcurrencyTests(PostingPurchaseFixtures, TransactionTestCase):
    worker = concurrency.SubscriptionGraceConcurrencyTests.worker
    assert_waiting_for_lock = concurrency.SubscriptionGraceConcurrencyTests.assert_waiting_for_lock

    def request(self, body, *, resolution=False):
        actor = type(self.owner).objects.get(pk=self.owner.pk)
        client = client_for(actor)
        client.raise_request_exception = False
        path = self.path + 'requests/' + body['request_key'] + '/resolve/' if resolution else self.path
        result = client.post(path, body, format='json')
        return result.status_code, result.data

    def finish_workers(self, workers):
        for thread, _, _ in workers:
            thread.join(15)
            self.assertFalse(thread.is_alive())
        results = [queue.get(timeout=2) for _, _, queue in workers]
        self.assertTrue(all(result[0] == 'ok' for result in results), results)
        return [result[1] for result in results]

    def test_prepare_commits_before_waiting_resolution_and_exact_receipt_wins_after_expiry(self):
        body = self.request_data()
        held, release = Event(), Event()
        workers = []
        def held_attempt(*args, **kwargs):
            attempt = _new_attempt(*args, **kwargs)
            held.set()
            if not release.wait(6):
                raise AssertionError('Resolution did not reach the real actor/foundation lock wait.')
            return attempt
        try:
            with patch('billing.posting_purchases._new_attempt', side_effect=held_attempt):
                workers.append(self.worker(lambda: self.request(body)))
                self.assertTrue(held.wait(5))
                with patch('billing.posting_purchase_recovery.timezone.now', return_value=timezone.now() + timedelta(minutes=11)):
                    workers.append(self.worker(lambda: self.request(body, resolution=True)))
                    self.assert_waiting_for_lock(workers[1][1])
                    release.set()
                    prepared, resolved = self.finish_workers(workers)
        finally:
            release.set()
            for thread, _, _ in workers:
                thread.join(15)
        self.assertEqual(prepared[0], 201, prepared)
        self.assertEqual(resolved[0], 200, resolved)
        self.assertEqual(resolved[1]['resolution'], 'committed')
        self.assertEqual(resolved[1]['purchase']['id'], prepared[1]['id'])
        self.assertEqual(PostingPurchase.objects.count(), 1)
        self.assertEqual(PostingPurchaseAttempt.objects.count(), 1)
        self.assertEqual(PostingPurchaseRequest.objects.count(), 1)
        self.provider_create.assert_not_called()

    def test_expired_resolution_wins_and_waiting_prepare_cannot_commit_later(self):
        body = self.request_data()
        held, release = Event(), Event()
        workers = []
        def held_scope(*args, **kwargs):
            result = current_scope(*args, **kwargs)
            held.set()
            if not release.wait(6):
                raise AssertionError('Preparation did not reach the real actor/foundation lock wait.')
            return result
        try:
            with patch('billing.posting_purchase_recovery.current_scope', side_effect=held_scope), \
                    patch('billing.posting_purchase_recovery.timezone.now', return_value=timezone.now() + timedelta(minutes=11)):
                workers.append(self.worker(lambda: self.request(body, resolution=True)))
                self.assertTrue(held.wait(5))
                workers.append(self.worker(lambda: self.request(body)))
                self.assert_waiting_for_lock(workers[1][1])
                release.set()
                resolved, prepared = self.finish_workers(workers)
        finally:
            release.set()
            for thread, _, _ in workers:
                thread.join(15)
        self.assertEqual(resolved[0], 200, resolved)
        self.assertEqual(resolved[1]['resolution'], 'not_committed')
        self.assertEqual(prepared[0], 409, prepared)
        self.assertEqual(prepared[1]['code'], 'POSTING_QUOTE_CHANGED')
        self.assertEqual(PostingPurchase.objects.count(), 0)
        self.assertEqual(PostingPurchaseAttempt.objects.count(), 0)
        self.assertEqual(PostingPurchaseRequest.objects.count(), 0)
        self.provider_create.assert_not_called()
