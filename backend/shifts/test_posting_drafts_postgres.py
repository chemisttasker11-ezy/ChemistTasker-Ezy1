"""Separate connections prove safe scope contention and exact private draft replay."""
from concurrent.futures import ThreadPoolExecutor
from unittest import skipUnless

from django.db import close_old_connections, connection, connections, transaction
from django.test import TransactionTestCase

from client_profile.characterization_support import client_for
from shifts import test_posting_drafts as fixtures
from shifts.models import ShiftPostingDraft


@skipUnless(connection.vendor == 'postgresql', 'PostgreSQL separate-connection draft races')
class PostingDraftPostgresTests(TransactionTestCase):
    setUp = fixtures.PrivatePostingDraftTests.setUp
    save = fixtures.PrivatePostingDraftTests.save

    def send(self, body):
        close_old_connections()
        try:
            result = client_for(type(self.owner).objects.get(pk=self.owner.pk)).post(fixtures.BASE, body, format='json')
            return result.status_code, result.data
        finally:
            connections.close_all()

    def assert_scope_busy(self, status, body):
        self.assertEqual(status, 409, body)
        self.assertEqual(body, {
            'detail': 'The pharmacy is being updated. Try changing this private draft again.',
            'code': 'DRAFT_SCOPE_BUSY',
        })

    def test_parallel_create_retries_make_one_private_draft(self):
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                first = self.save()
                self.assertEqual(first.status_code, 201, first.data)
                # Refuse contention at the shared parent lock instead of
                # waiting with a partial set of authority locks.
                busy, body = pool.submit(self.send, self.body).result(timeout=10)
                self.assert_scope_busy(busy, body)
            status, replayed = pool.submit(self.send, self.body).result(timeout=10)
        self.assertEqual((status, replayed), (200, first.data))
        self.assertEqual(ShiftPostingDraft.objects.count(), 1)
        self.assertEqual(ShiftPostingDraft.objects.get().revision, 1)

    def test_stale_save_retries_after_contention_but_cannot_replace_newer_revision(self):
        self.save()
        stale = {**self.body, 'expected_revision': 1, 'payload': {'description': 'Stale device'}}
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                changed = self.save(expected_revision=1, payload={'description': 'Newer device'})
                self.assertEqual(changed.status_code, 200, changed.data)
                busy, body = pool.submit(self.send, stale).result(timeout=10)
                self.assert_scope_busy(busy, body)
            status, body = pool.submit(self.send, stale).result(timeout=10)
        self.assertEqual(status, 409, body)
        self.assertEqual(body['code'], 'DRAFT_CHANGED')
        row = ShiftPostingDraft.objects.get(pk=self.id)
        self.assertEqual(row.payload, {'description': 'Newer device'})
        self.assertEqual(row.revision, 2)

    def test_concurrent_delete_blocks_delayed_save_and_create_replay(self):
        self.save()
        with ThreadPoolExecutor(max_workers=1) as pool:
            for expected_revision in (0, 1):
                with self.subTest(expected_revision=expected_revision):
                    if expected_revision == 1:
                        ShiftPostingDraft.objects.filter(pk=self.id).update(deleted_at=None, payload=self.body['payload'])
                    delayed = {**self.body, 'expected_revision': expected_revision}
                    with transaction.atomic():
                        deleted = self.client.delete(f'{fixtures.BASE}{self.id}/', {'expected_revision': 1}, format='json')
                        self.assertEqual(deleted.status_code, 204, deleted.data)
                        busy, body = pool.submit(self.send, delayed).result(timeout=10)
                        self.assert_scope_busy(busy, body)
                    status, body = pool.submit(self.send, delayed).result(timeout=10)
                    self.assertEqual(status, 404, body)
                    row = ShiftPostingDraft.objects.get(pk=self.id)
                    self.assertIsNotNone(row.deleted_at)
                    self.assertEqual(row.payload, {})
