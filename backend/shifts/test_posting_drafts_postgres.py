"""Separate connections prove create, update and delete ordering for private drafts."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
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

    def send(self, body, entered=None, barrier=None):
        close_old_connections()
        table = f'FROM "{ShiftPostingDraft._meta.db_table}"'
        touched = False

        def gate(execute, sql, params, many, context):
            nonlocal touched
            target = not touched and table in sql and 'FOR UPDATE' in sql
            if target:
                touched = True
                if entered: entered.set()
            result = execute(sql, params, many, context)
            # The create case has no row to lock. Both first reads must see
            # absence before racing through the unique-key get_or_create path.
            if target and barrier: barrier.wait(timeout=10)
            return result
        try:
            with connection.execute_wrapper(gate):
                result = client_for(type(self.owner).objects.get(pk=self.owner.pk)).post(fixtures.BASE, body, format='json')
                return result.status_code, result.data
        finally:
            connections.close_all()

    def test_parallel_create_retries_make_one_private_draft(self):
        barrier = Barrier(2)
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(self.send, self.body, barrier=barrier) for _ in range(2)]
            results = [future.result(timeout=20) for future in futures]
        self.assertEqual(sorted(status for status, _ in results), [200, 201])
        self.assertEqual(results[0][1], results[1][1])
        self.assertEqual(ShiftPostingDraft.objects.count(), 1)
        self.assertEqual(ShiftPostingDraft.objects.get().revision, 1)

    def test_waiting_stale_save_sees_the_committed_newer_revision(self):
        self.save()
        entered = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                row = ShiftPostingDraft.objects.select_for_update().get(pk=self.id)
                changed = self.save(expected_revision=1, payload={'description': 'Newer device'})
                self.assertEqual(changed.status_code, 200)
                future = pool.submit(self.send, {**self.body, 'expected_revision': 1, 'payload': {'description': 'Stale device'}}, entered)
                self.assertTrue(entered.wait(5), 'Stale save never reached the contended row lock.')
                self.assertFalse(future.done(), 'Stale save bypassed the locked newer revision.')
            status, body = future.result(timeout=15)
        self.assertEqual(status, 409, body)
        row.refresh_from_db()
        self.assertEqual(row.payload, {'description': 'Newer device'})
        self.assertEqual(row.revision, 2)

    def test_concurrent_delete_blocks_delayed_save_and_create_replay(self):
        self.save()
        for expected_revision in (0, 1):
            with self.subTest(expected_revision=expected_revision):
                if expected_revision == 1:
                    ShiftPostingDraft.objects.filter(pk=self.id).update(deleted_at=None, payload=self.body['payload'])
                entered = Event()
                with ThreadPoolExecutor(max_workers=1) as pool:
                    with transaction.atomic():
                        ShiftPostingDraft.objects.select_for_update().get(pk=self.id)
                        deleted = self.client.delete(f'{fixtures.BASE}{self.id}/', {'expected_revision': 1}, format='json')
                        self.assertEqual(deleted.status_code, 204)
                        future = pool.submit(self.send, {**self.body, 'expected_revision': expected_revision}, entered)
                        self.assertTrue(entered.wait(5), 'Delayed write never reached the contended delete.')
                        self.assertFalse(future.done(), 'Delayed write bypassed the uncommitted delete.')
                    status, body = future.result(timeout=15)
                self.assertEqual(status, 404, body)
                row = ShiftPostingDraft.objects.get(pk=self.id)
                self.assertIsNotNone(row.deleted_at)
                self.assertEqual(row.payload, {})
