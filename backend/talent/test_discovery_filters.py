"""M12 filters operate on all visible cards before pages and never reveal profiles."""
import json
from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_user
from onboarding.models import PharmacistOnboarding, OtherStaffOnboarding
from onboarding.services.skill_identity import registry
from talent.models import ExplorerPost, ExplorerPostReaction
from talent.serializers.explorer import ExplorerPostReadSerializer


class TalentDiscoveryTests(TestCase):
    def setUp(self):
        self.viewer = make_user('OWNER')
        self.day = str(timezone.localdate() + timedelta(days=7))
        self.skill = next(row['code'] for row in registry()['skills'] if row.get('matchable') is not False
                          and row['group'] != 'Software & Digital' and row['eligibility'].get('PHARMACIST', 'none') != 'none')
        self.target = self.post('Target', latitude='-33.8688', longitude='151.2093', rate='65', skills=[self.skill])
        self.far = self.post('Far', latitude='-37.8136', longitude='144.9631', rate='80')
        self.missing = self.post('Unknown')
        self.hidden = self.post('Hidden', latitude='-33.8688', longitude='151.2093', rate='60', hidden_at=timezone.now())
        # Matching card is older than a full unfiltered page of 50 cards.
        for index in range(52):
            ExplorerPost.objects.create(author_user=self.missing.author_user, headline=f'Other {index}',
                role_category='PHARMACIST', role_title='PHARMACIST', location_state='VIC')

    def post(self, title, *, latitude=None, longitude=None, rate=None, skills=None, **fields):
        user = make_user('PHARMACIST', is_mobile_verified=True)
        PharmacistOnboarding.objects.create(user=user, latitude=latitude, longitude=longitude,
            rate_preference={'weekday': rate} if rate else {}, skills=skills or [],
            verified=True, ahpra_verified=True)
        return ExplorerPost.objects.create(author_user=user, headline=title, body=f'{title} pharmacy help',
            role_category='PHARMACIST', role_title='PHARMACIST', work_types=['LOCUM'],
            location_suburb='Sydney', location_state='NSW', availability_days=[self.day],
            open_to_travel=True, **fields)

    def get(self, *, public=False, **params):
        path = 'public-feed' if public else 'feed'
        response = client_for(None if public else self.viewer).get('/api/v1/explorer-posts/' + path + '/', params)
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def test_combined_filters_match_older_page_and_public_private_counts_agree(self):
        query = {'roles': json.dumps(['Pharmacist']), 'states': json.dumps(['NSW']),
                 'work_types': json.dumps(['Locum']), 'skills': json.dumps([self.skill]),
                 'availability_start': self.day, 'availability_end': self.day,
                 'willing_to_travel': 'true', 'page_size': 1}
        for public in (False, True):
            data = self.get(public=public, **query)
            self.assertEqual(data['count'], 1)
            self.assertEqual([row['id'] for row in data['results']], [self.target.pk])
            self.assertIn('VIC', data['facets']['states'])  # options do not disappear on page 1
            self.assertIn(self.skill, data['facets']['role_skills']['Pharmacist'])
        pages = [self.get(page_size=1, page=page)['results'][0]['id'] for page in (1, 2, 3)]
        self.assertEqual(len(set(pages)), 3)

    def test_distance_membership_uses_grid_cell_on_both_feeds(self):
        same_cell = self.post('Same cell', latitude='-33.832', longitude='151.18')
        sydney_ids = {self.target.pk, same_cell.pk}
        cases = (
            (-33.8688, 151.2093, 1, set()),
            (-33.85, 151.20, 1, sydney_ids),
            (-33.8688, 151.2093, 20, sydney_ids),
            (-37.8136, 144.9631, 20, {self.far.pk}),
        )
        for public in (False, True):
            for lat, lng, radius, expected_ids in cases:
                with self.subTest(public=public, origin=(lat, lng), radius=radius):
                    data = self.get(public=public, origin_latitude=lat, origin_longitude=lng, max_distance_km=radius)
                    self.assertEqual({row['id'] for row in data['results']}, expected_ids)

    def test_distance_and_weekday_preference_use_saved_profile_not_post_claims(self):
        params = {'origin_latitude': '-33.8688', 'origin_longitude': '151.2093', 'max_distance_km': '20',
                  'min_hourly_rate': '60', 'max_hourly_rate': '70'}
        data = self.get(public=True, **params)
        self.assertEqual([row['id'] for row in data['results']], [self.target.pk])
        text = json.dumps(data)
        for private in ('latitude', 'longitude', 'rate_preference', 'street_address', 'like_count'):
            self.assertNotIn(private, text)
        self.assertIsNone(data['results'][0]['author_user_id'])
        self.assertEqual(self.get(public=True, min_hourly_rate='75')['count'], 1)
        self.assertEqual(self.get(public=True, search='Target')['count'], 1)

    def test_invalid_or_missing_origin_invalid_money_and_unknown_skill_fail_closed(self):
        for params in ({'max_distance_km': 20}, {'origin_latitude': 'NaN', 'origin_longitude': 151, 'max_distance_km': 20},
                       {'min_hourly_rate': 80, 'max_hourly_rate': 50}, {'max_hourly_rate': 'NaN'},
                       {'skills': json.dumps(['invented'])}, {'roles': 'broken'}, {'saved_only': 'true'}):
            with self.subTest(params=params):
                response = client_for().get('/api/v1/explorer-posts/public-feed/', params)
                self.assertEqual(response.status_code, 400, response.data)

    def test_private_heart_is_idempotent_owned_and_queryable_only_by_saver(self):
        url = f'/api/v1/explorer-posts/{self.target.pk}/'
        own = client_for(self.viewer)
        self.assertEqual(own.post(url + 'like/').data, {'liked': True, 'saved': True, 'created': True})
        self.assertEqual(own.post(url + 'like/').data, {'liked': True, 'saved': True, 'created': False})
        self.assertEqual(self.get(saved_only='true')['count'], 1)
        other = client_for(make_user('OWNER'))
        self.assertEqual(other.get('/api/v1/explorer-posts/feed/', {'saved_only': 'true'}).data['count'], 0)
        self.assertFalse(other.get(url).data['is_liked_by_me'])
        self.assertNotIn('like_count', other.get(url).data)
        other.post(url + 'unlike/')
        self.assertTrue(ExplorerPostReaction.objects.filter(user=self.viewer, post=self.target).exists())
        self.target.refresh_from_db()
        self.assertEqual(self.target.like_count, 0)
        own.post(url + 'unlike/')
        self.assertEqual(self.get(saved_only='true')['count'], 0)

    def test_masked_contact_search_does_not_reveal_private_text(self):
        ExplorerPost.objects.filter(pk=self.target.pk).update(body='Reach private.person@example.test')
        self.assertEqual(self.get(public=True, search='private.person@example.test')['count'], 0)
        self.assertEqual(self.get(public=True, reference_code=self.hidden.reference_code or 'missing')['count'], 0)

    def test_full_card_projection_is_bounded_to_requested_page(self):
        with patch.object(ExplorerPostReadSerializer, 'get_verification', return_value=None) as verification:
            data = self.get(public=True, page_size=1)
        self.assertGreater(data['count'], 50)
        self.assertEqual(len(data['results']), 1)
        self.assertEqual(verification.call_count, 1)
