"""Fixture/endpoint controls; these do not claim real browser authentication."""
import os
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import mail
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from memberships.models import Membership
from notifications.models import Notification
from organizations.access import user_can_manage_pharmacy
from ratings.models import PharmacyWorkerBlock, Rating, RatingWorkAgain
from ratings.policy import completed_posted_assignments
from shifts.models import ShiftOffer, ShiftSlotAssignment
from testing.ratings_acceptance_fixture import ACTORS, seed_ratings_work

API = '/api/v1/'


@override_settings(
    E2E_RATINGS_ACCEPTANCE=True, EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
    CELERY_BROKER_URL='memory://',
)
class RatingsAcceptanceFixtureTests(TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {
            'APP_ENV': 'test', 'DJANGO_SETTINGS_MODULE': 'core.e2e_acceptance_settings',
        }))

    def seed(self):
        self.data = seed_ratings_work('synthetic-rating-fixture-password')
        return self.data

    def api_for(self, role):
        client = APIClient()
        client.force_authenticate(self.data['actors'][role])
        return client

    def rows(self, response):
        self.assertEqual(response.status_code, 200, response.data)
        return response.data.get('results', response.data) if isinstance(response.data, dict) else response.data

    def rating_bodies(self):
        return (
            ('owner', {'direction': 'OWNER_TO_WORKER', 'ratee_user': self.data['actors']['worker'].pk,
                       'stars': 4, 'comment': 'Clear communication during the completed booking.'}),
            ('worker', {'direction': 'WORKER_TO_PHARMACY', 'ratee_pharmacy': self.data['pharmacy'].pk,
                        'stars': 5, 'comment': 'The pharmacy prepared the agreed work.'}),
        )

    def test_guard_rejects_other_environment_settings_opt_in_and_external_delivery_before_writes(self):
        for env in ({'APP_ENV': 'production'}, {'DJANGO_SETTINGS_MODULE': 'core.native_smoke_settings'}):
            with patch.dict(os.environ, env), self.assertRaises(RuntimeError):
                self.seed()
        for changed in ({'E2E_RATINGS_ACCEPTANCE': False},
                        {'EMAIL_BACKEND': 'django.core.mail.backends.smtp.EmailBackend'},
                        {'CELERY_BROKER_URL': 'redis://localhost/0'}):
            with override_settings(**changed), self.assertRaises(RuntimeError):
                self.seed()
        self.assertFalse(get_user_model().objects.filter(email__in=ACTORS.values()).exists())
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_seed_preserves_external_posted_provenance_and_leaves_rating_and_block_actions_unperformed(self):
        data = self.seed()
        worker = data['actors']['worker']
        self.assertFalse(Membership.objects.filter(user=worker).exists())
        self.assertFalse(user_can_manage_pharmacy(worker, data['pharmacy']))
        self.assertTrue(user_can_manage_pharmacy(data['actors']['outsider'], data['other_pharmacy']))
        self.assertFalse(user_can_manage_pharmacy(data['actors']['outsider'], data['pharmacy']))
        self.assertEqual(data['offer'].status, ShiftOffer.Status.ACCEPTED)
        self.assertEqual(data['assignment'].engagement_terms_snapshot['source_visibility'], 'PLATFORM')
        self.assertEqual(data['assignment'].engagement_terms_snapshot['booking_source'], 'PUBLIC')
        self.assertEqual([row.pk for row in completed_posted_assignments(user=worker)], [data['assignment'].pk])
        self.assertFalse(Rating.objects.exists())
        self.assertFalse(RatingWorkAgain.objects.exists())
        self.assertFalse(PharmacyWorkerBlock.objects.exists())
        self.assertEqual([row['id'] for row in self.rows(self.api_for('owner').get(API + 'shifts/history/'))], [data['completed'].pk])
        self.assertEqual([row['id'] for row in self.rows(self.api_for('worker').get(API + 'my-history-shifts/'))], [data['completed'].pk])
        self.assertIn(data['future'].pk, [row['id'] for row in self.rows(self.api_for('worker').get(API + 'public-shifts/'))])
        counts = (get_user_model().objects.count(), ShiftSlotAssignment.objects.count())
        with self.assertRaises(RuntimeError):
            self.seed()
        self.assertEqual((get_user_model().objects.count(), ShiftSlotAssignment.objects.count()), counts)

    def test_unknown_frozen_provenance_still_refuses_first_pair_ratings(self):
        data = self.seed()
        # Deliberately incomplete legacy evidence is not permission to rate.
        ShiftSlotAssignment.objects.filter(pk=data['assignment'].pk).update(engagement_terms_snapshot={})
        for role, body in self.rating_bodies():
            response = self.api_for(role).post(API + 'ratings/', body, format='json')
            self.assertEqual(response.status_code, 403, response.data)
        self.assertFalse(Rating.objects.exists())

    def test_first_pair_ratings_store_exact_targets_and_complete_without_extra_repeat_records(self):
        data = self.seed()
        for role, body in self.rating_bodies():
            client = self.api_for(role)
            target_type = 'worker' if role == 'owner' else 'pharmacy'
            target_id = body['ratee_user'] if role == 'owner' else body['ratee_pharmacy']
            prompt = API + f'ratings/work-again/?target_type={target_type}&target_id={target_id}'
            initial = client.get(prompt)
            self.assertEqual((initial.status_code, initial.data), (200, {'mode': 'initial'}))
            created = client.post(API + 'ratings/', body, format='json')
            self.assertEqual(created.status_code, 201, created.data)
            self.assertEqual(created.data['rater_user_id'], data['actors'][role].pk)
            self.assertEqual(created.data['ratee_user_id' if role == 'owner' else 'ratee_pharmacy_id'], target_id)
            self.assertEqual((created.data['stars'], created.data['comment']), (body['stars'], body['comment']))
            replay = client.post(API + 'ratings/', body, format='json')
            self.assertEqual((replay.status_code, replay.data), (200, created.data))
            self.assertEqual(client.get(prompt).data, {'mode': 'complete'})
        self.assertEqual(Rating.objects.count(), 2)
        self.assertFalse(RatingWorkAgain.objects.exists())

    def test_private_block_hides_only_future_work_and_preserves_history_ratings_and_notification_count(self):
        data = self.seed()
        owner, worker, outsider = (self.api_for(role) for role in ('owner', 'worker', 'outsider'))
        for role, body in self.rating_bodies():
            self.assertEqual(self.api_for(role).post(API + 'ratings/', body, format='json').status_code, 201)
        ratings_before = list(Rating.objects.order_by('pk').values())
        notifications_before = Notification.objects.count()
        emails_before = len(mail.outbox)
        future_ids = lambda: [row['id'] for row in self.rows(worker.get(API + 'public-shifts/'))]
        self.assertIn(data['future'].pk, future_ids())
        path = API + f'ratings/pharmacy-worker-blocks/{data["pharmacy"].pk}/{data["actors"]["worker"].pk}/'
        self.assertEqual(owner.get(path).data, {'pharmacy_id': data['pharmacy'].pk, 'worker_id': data['actors']['worker'].pk, 'blocked': False})
        blocked = owner.put(path, {'blocked': True}, format='json')
        self.assertEqual((blocked.status_code, blocked.data['blocked']), (200, True))
        for actor in (worker, outsider):
            for refused in (actor.get(path), actor.put(path, {'blocked': False}, format='json')):
                self.assertEqual(refused.status_code, 404, refused.data)
                self.assertNotIn('blocked', refused.data)
        self.assertNotIn(data['future'].pk, future_ids())
        self.assertEqual([row['id'] for row in self.rows(worker.get(API + 'my-history-shifts/'))], [data['completed'].pk])
        profile = owner.post(API + f'shifts/history/{data["completed"].pk}/view_assigned_profile/',
                             {'user_id': data['actors']['worker'].pk, 'slot_id': data['assignment'].slot_id}, format='json')
        self.assertEqual(profile.status_code, 200, profile.data)
        self.assertEqual(profile.data['id'], data['actors']['worker'].pk)
        for private in ('email', 'phone_number', 'resume'):
            self.assertNotIn(private, profile.data)
        self.assertEqual(list(Rating.objects.order_by('pk').values()), ratings_before)
        self.assertEqual(Notification.objects.count(), notifications_before)
        self.assertEqual(len(mail.outbox), emails_before)
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=data['assignment'].pk, cover_released_at__isnull=True).exists())
        data['offer'].refresh_from_db()
        self.assertEqual(data['offer'].status, ShiftOffer.Status.ACCEPTED)
        unblocked = owner.put(path, {'blocked': False}, format='json')
        self.assertEqual((unblocked.status_code, unblocked.data['blocked']), (200, False))
        self.assertIn(data['future'].pk, future_ids())
        self.assertEqual(PharmacyWorkerBlock.objects.count(), 1)
