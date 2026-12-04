"""Professional replacement does not buy a fresh Recently Posted position."""
from datetime import timedelta
from queue import Queue
from threading import Barrier, Thread
from unittest import mock, skipUnless
from uuid import uuid4

from django.core.management import call_command
from django.db import close_old_connections, connection
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient

from onboarding.models import ExplorerOnboarding
from talent.account_cleanup import erase_private_account_data
from talent.models import ExplorerPost, ProfessionalTalentRank
from talent.test_pitch_idempotency import PAYLOAD, URL, submit, worker


class ProfessionalRankTests(TestCase):
    def setUp(self):
        self.start = timezone.now()
        self.author = worker()
        self.peer = worker()

    def publish(self, actor, when, payload=None, key=None):
        with mock.patch('django.utils.timezone.now', return_value=when):
            response = submit(actor, key or str(uuid4()), payload)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertNotIn('feed_rank_at', response.data)
        return ExplorerPost.objects.get(pk=response.data['id'])

    def delete(self, actor, row, when):
        client = APIClient()
        client.force_authenticate(actor)
        with mock.patch('django.utils.timezone.now', return_value=when):
            response = client.delete(f'{URL}{row.pk}/')
        self.assertEqual(response.status_code, 204, getattr(response, 'data', None))
        self.assertFalse(ExplorerPost.objects.filter(pk=row.pk).exists())

    def public_order(self, when):
        with mock.patch('django.utils.timezone.now', return_value=when):
            response = APIClient().get(f'{URL}public-feed/')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(all('feed_rank_at' not in row for row in response.data['results']))
        return [row['id'] for row in response.data['results']]

    def test_repeated_replacement_keeps_original_rank_until_exact_day_30(self):
        start = self.start
        key = str(uuid4())
        first = self.publish(self.author, start, key=key)
        peer = self.publish(self.peer, start + timedelta(days=1))
        old_ref = first.reference_code
        d5 = start + timedelta(days=5)
        self.delete(self.author, first, d5)
        with mock.patch('django.utils.timezone.now', return_value=d5):
            replay = submit(self.author, key)
            self.assertEqual((replay.status_code, replay.data['code']), (410, 'PITCH_DELETED'))
            self.assertEqual(APIClient().get(f'{URL}public-feed/', {'reference_code': old_ref}).data['results'], [])
        second = self.publish(self.author, d5, {**PAYLOAD, 'headline': 'Replacement'})
        self.assertEqual(second.created_at, d5)
        self.assertEqual(second.expires_at, d5 + timedelta(days=30))
        self.assertEqual(second.availability_confirmed_at, d5)
        self.assertEqual(second.feed_rank_at, start)
        self.assertEqual(self.public_order(d5), [peer.pk, second.pk])

        almost = start + timedelta(days=30, microseconds=-1)
        self.delete(self.author, second, almost)
        third = self.publish(self.author, almost)
        self.assertEqual(third.feed_rank_at, start)
        marker = ProfessionalTalentRank.objects.get(author=self.author)
        self.assertEqual((marker.rank_at, marker.expires_at), (start, start + timedelta(days=30)))
        self.assertEqual(self.public_order(almost), [peer.pk, third.pk])

        boundary = start + timedelta(days=30)
        self.delete(self.author, third, boundary)
        fresh = self.publish(self.author, boundary)
        self.assertIsNone(fresh.feed_rank_at)
        self.assertEqual(self.public_order(boundary), [fresh.pk, peer.pk])

    def test_same_time_tie_and_normal_edit_do_not_promote_replacement(self):
        first = self.publish(self.author, self.start)
        peer = self.publish(self.peer, self.start)
        edit_time = self.start + timedelta(days=2)
        self.assertEqual(self.public_order(edit_time), [peer.pk, first.pk])
        client = APIClient()
        client.force_authenticate(self.author)
        with mock.patch('django.utils.timezone.now', return_value=edit_time):
            response = client.patch(f'{URL}{first.pk}/', {'headline': 'Ordinary edit'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        first.refresh_from_db()
        self.assertEqual(first.created_at, self.start)
        self.assertIsNone(first.feed_rank_at)
        self.assertEqual(self.public_order(edit_time), [peer.pk, first.pk])
        self.delete(self.author, first, edit_time)
        replacement = self.publish(self.author, edit_time)
        self.assertEqual(self.public_order(edit_time), [peer.pk, replacement.pk])

    def test_naturally_closed_dated_post_does_not_prevent_new_listing_or_boost_rank(self):
        start = self.start
        dated = self.publish(self.author, start, {**PAYLOAD, 'availability_days': [timezone.localdate(start).isoformat()]})
        next_date = start + timedelta(days=2)
        self.assertEqual(self.public_order(next_date), [])
        continuation = self.publish(self.author, next_date)
        self.assertEqual(continuation.feed_rank_at, start)
        self.assertTrue(ExplorerPost.objects.filter(pk=dated.pk).exists())
        self.assertFalse(ProfessionalTalentRank.objects.exists())
        client = APIClient()
        client.force_authenticate(self.author)
        with mock.patch('django.utils.timezone.now', return_value=next_date):
            results = client.get(URL, {'mine': 'true'}).data['results']
        self.assertEqual([item['id'] for item in results], [continuation.pk, dated.pk])

    def test_legacy_categorization_and_profile_owner_cannot_bypass_professional_rank(self):
        start = self.start
        peer = self.publish(self.peer, start + timedelta(days=1))
        for case in ('direct-uncategorized', 'profile-uncategorized', 'profile-professional'):
            with self.subTest(case=case):
                author = worker()
                kwargs = {'author_user': author} if case.startswith('direct') else {
                    'explorer_profile': ExplorerOnboarding.objects.create(user=author, verified=True),
                }
                category = 'OTHER_STAFF' if case == 'profile-professional' else None
                with mock.patch('django.utils.timezone.now', return_value=start):
                    legacy = ExplorerPost.objects.create(headline='Legacy card', role_category=category, **kwargs)
                when = start + timedelta(days=5)
                self.assertIn(legacy.pk, self.public_order(when))
                self.delete(author, legacy, when)
                replacement = self.publish(author, when)
                self.assertEqual(replacement.feed_rank_at, start)
                listing = self.public_order(when)
                self.assertLess(listing.index(peer.pk), listing.index(replacement.pk))

    def test_explicit_newcomer_listing_after_staff_upgrade_does_not_create_professional_rank(self):
        profile = ExplorerOnboarding.objects.create(user=self.author, verified=True)
        with mock.patch('django.utils.timezone.now', return_value=self.start):
            newcomer = ExplorerPost.objects.create(author_user=self.author, explorer_profile=profile,
                                                   role_category='EXPLORER', headline='Training pitch')
        changed = self.start + timedelta(days=4)
        self.delete(self.author, newcomer, changed)
        professional = self.publish(self.author, changed)
        self.assertIsNone(professional.feed_rank_at)
        self.assertFalse(ProfessionalTalentRank.objects.exists())

    def test_cleanup_purges_marks_only_at_cutoff_and_explicit_account_cleanup(self):
        first = self.publish(self.author, self.start)
        self.delete(self.author, first, self.start + timedelta(days=2))
        boundary = self.start + timedelta(days=30)
        with mock.patch('django.utils.timezone.now', return_value=boundary - timedelta(microseconds=1)):
            call_command('cleanup_pitch_receipts', verbosity=0)
        self.assertTrue(ProfessionalTalentRank.objects.filter(author=self.author).exists())
        self.assertEqual(ProfessionalTalentRank._meta.pk.name, 'author')
        other = self.publish(self.peer, self.start + timedelta(days=1))
        self.delete(self.peer, other, self.start + timedelta(days=2))
        with mock.patch('django.utils.timezone.now', return_value=boundary):
            call_command('cleanup_pitch_receipts', verbosity=0)
        self.assertFalse(ProfessionalTalentRank.objects.filter(author=self.author).exists())
        self.assertTrue(ProfessionalTalentRank.objects.filter(author=self.peer).exists())
        erase_private_account_data(self.peer)
        self.assertFalse(ProfessionalTalentRank.objects.exists())

    def test_explorer_repost_retains_existing_separate_order_without_rank_marker(self):
        explorer = worker('EXPLORER')
        content = {**PAYLOAD, 'role_category': 'EXPLORER'}
        initial = self.publish(explorer, self.start, content)
        new_time = self.start + timedelta(days=4)
        self.delete(explorer, initial, new_time)
        new = self.publish(explorer, new_time, content)
        self.assertEqual(new.created_at, initial.created_at)
        self.assertIsNone(new.feed_rank_at)
        self.assertFalse(ProfessionalTalentRank.objects.exists())


@skipUnless(connection.vendor == 'postgresql', 'Requires PostgreSQL row locks')
class ProfessionalRankConcurrencyTests(TransactionTestCase):
    def test_create_and_delete_share_author_lock_and_keep_original_rank(self):
        author = worker()
        initial = submit(author, str(uuid4()))
        self.assertEqual(initial.status_code, 201, initial.data)
        post = ExplorerPost.objects.get(pk=initial.data['id'])
        barrier, results = Barrier(2), Queue()

        def delete():
            client = APIClient()
            client.force_authenticate(author)
            return client.delete(f'{URL}{post.pk}/')

        def run(label, fn):
            close_old_connections()
            try:
                barrier.wait(timeout=10)
                results.put((label, fn()))
            except Exception as exc:
                results.put((label, exc))
            finally:
                close_old_connections()

        threads = [Thread(target=run, args=('delete', delete)),
                   Thread(target=run, args=('create', lambda: submit(author, str(uuid4()))))]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)
        self.assertFalse(any(thread.is_alive() for thread in threads), 'Talent rank locks did not converge.')
        outcomes = dict(results.get(timeout=5) for _ in threads)
        for outcome in outcomes.values():
            self.assertNotIsInstance(outcome, Exception, outcomes)
        self.assertEqual(outcomes['delete'].status_code, 204)
        if outcomes['create'].status_code == 400:
            # When create won the lock first, one-live protection rejected it.
            self.assertIn('live talent post', str(outcomes['create'].data))
            outcomes['create'] = submit(author, str(uuid4()))
        self.assertEqual(outcomes['create'].status_code, 201, outcomes['create'].data)
        replacement = ExplorerPost.objects.get(author_user=author)
        self.assertEqual(replacement.feed_rank_at, post.created_at)
        self.assertEqual(ProfessionalTalentRank.objects.get(author=author).rank_at, post.created_at)
