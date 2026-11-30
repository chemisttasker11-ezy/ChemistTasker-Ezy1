"""GM-24-Q30: durable daily deduplication including concurrent HTTP requests."""
from datetime import datetime, timedelta, timezone as dt_timezone
from queue import Queue
from threading import Barrier, Thread
from unittest import mock, skipUnless

from django.db import close_old_connections, connection, transaction
from django.test import TestCase, TransactionTestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_user
from talent.models import ExplorerPost, TalentPostView
from talent.post_views import record_post_view


class DailyViewTests(TestCase):
    def setUp(self):
        self.viewer = make_user('PHARMACIST')
        self.post = ExplorerPost.objects.create(author_user=make_user('EXPLORER'), headline='Available')
        self.url = f'/api/v1/explorer-posts/{self.post.pk}/view/'

    def test_retry_is_one_view_but_other_person_and_next_day_count(self):
        c = client_for(self.viewer)
        day = timezone.localdate()
        with mock.patch('talent.post_views.timezone.localdate', return_value=day):
            for _ in range(3):
                self.assertEqual(c.post(self.url).json(), {'view_count': 1})
            self.assertEqual(client_for(make_user()).post(self.url).json(), {'view_count': 2})
        with mock.patch('talent.post_views.timezone.localdate', return_value=day + timedelta(days=1)):
            self.assertEqual(c.post(self.url).json(), {'view_count': 3})
        self.assertEqual(TalentPostView.objects.count(), 3)

    def test_local_midnight_is_the_boundary_including_dst_day(self):
        with timezone.override('Australia/Sydney'):
            for instant, expected in [(datetime(2026, 10, 3, 13, 59, tzinfo=dt_timezone.utc), 1),
                                      (datetime(2026, 10, 3, 14, 0, tzinfo=dt_timezone.utc), 2),
                                      (datetime(2026, 10, 3, 16, 1, tzinfo=dt_timezone.utc), 2)]:
                with mock.patch('django.utils.timezone.now', return_value=instant):
                    self.assertEqual(record_post_view(self.post, self.viewer), expected)

    def test_failed_transaction_does_not_consume_view(self):
        with self.assertRaises(RuntimeError):
            with transaction.atomic():
                record_post_view(self.post, self.viewer)
                raise RuntimeError('interrupted operation')
        self.post.refresh_from_db()
        self.assertEqual(self.post.view_count, 0)
        self.assertFalse(TalentPostView.objects.exists())
        self.assertEqual(record_post_view(self.post, self.viewer), 1)

    def test_auth_and_current_visibility_are_rechecked_on_retry(self):
        self.assertIn(client_for().post(self.url).status_code, (401, 403))
        self.assertEqual(client_for(self.viewer).post(self.url).status_code, 200)
        ExplorerPost.objects.filter(pk=self.post.pk).update(hidden_at=timezone.now())
        self.assertEqual(client_for(self.viewer).post(self.url).status_code, 404)
        self.assertEqual(TalentPostView.objects.count(), 1)


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL concurrency contract')
class DailyViewConcurrencyTests(TransactionTestCase):
    def test_parallel_retries_count_once(self):
        viewer = make_user('PHARMACIST')
        post = ExplorerPost.objects.create(author_user=make_user('EXPLORER'), headline='Available')
        ready, results = Barrier(4), Queue()
        def read():
            close_old_connections()
            try:
                ready.wait(timeout=10)
                results.put(client_for(viewer).post(f'/api/v1/explorer-posts/{post.pk}/view/').status_code)
            except Exception as exc:
                results.put(exc)
            finally:
                close_old_connections()
        threads = [Thread(target=read) for _ in range(4)]
        for thread in threads: thread.start()
        for thread in threads: thread.join(timeout=15)
        self.assertFalse(any(thread.is_alive() for thread in threads))
        self.assertEqual([results.get_nowait() for _ in threads], [200] * 4)
        post.refresh_from_db()
        self.assertEqual(post.view_count, 1)
        self.assertEqual(TalentPostView.objects.count(), 1)
