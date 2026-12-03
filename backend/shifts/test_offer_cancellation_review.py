from datetime import date, datetime, time, timezone
from unittest.mock import patch

from client_profile.characterization_support import client_for, make_user
from onboarding.models import PharmacistOnboarding
from shifts.engagement import build_shift_engagement_terms, shift_engagement_terms_version
from shifts.models import ShiftOffer, ShiftSlot
from shifts.test_shift_actions_contract import ShiftActionFixture


class OfferCancellationReviewTests(ShiftActionFixture):
    def setUp(self):
        super().setUp()
        self.candidate = self.worker(employment_type=None)
        profile = PharmacistOnboarding.objects.get(user=self.candidate)
        profile.payment_preference = 'ABN'
        profile.abn = '51824753556'
        profile.abn_verified = profile.abn_entity_confirmed = True
        profile.save()
        self.post = self.shift(slots=0, payment_preference='ABN')
        self.offer = ShiftOffer.objects.create(shift=self.post, user=self.candidate)
        self.url = f'/api/v1/shift-offers/{self.offer.pk}/'
        self.client = client_for(self.candidate)
        clock = patch('django.utils.timezone.now', return_value=datetime(2026, 12, 2, tzinfo=timezone.utc))
        clock.start()
        self.addCleanup(clock.stop)

    def add_slot(self):
        return ShiftSlot.objects.create(shift=self.post, date=date(2026, 12, 14),
                                       start_time=time(9), end_time=time(17), rate='75.00')

    def preview(self, user=None):
        result = (client_for(user) if user else self.client).get(self.url)
        self.assertEqual(result.status_code, 200, result.data)
        return result.data['engagement_terms_preview']

    def test_review_is_worker_only_and_keeps_legacy_version_and_accepted_snapshot(self):
        self.add_slot()
        legacy_version = shift_engagement_terms_version(
            build_shift_engagement_terms(shift=self.post, user=self.candidate, offer=self.offer),
        )
        terms = self.preview()
        self.assertEqual(terms['terms_version'], legacy_version)
        self.assertEqual(terms['cancellation_compensation'], {
            'policy_version': 'grill-cancellation-20261130-nopen-r04d',
            'notice_bands': [
                {'minimum_notice_hours': 72, 'percent': 0},
                {'minimum_notice_hours': 48, 'percent': 5},
                {'minimum_notice_hours': 24, 'percent': 10},
            ],
            'before_start_percent': 15,
            'at_or_after_start_percent': 20,
        })
        self.assertNotIn('cancellation_compensation', self.preview(self.owner) or {})
        self.assertEqual(client_for(make_user('PHARMACIST')).get(self.url).status_code, 404)
        listing = self.client.get('/api/v1/shift-offers/?status=PENDING')
        rows = listing.data['results'] if isinstance(listing.data, dict) else listing.data
        self.assertNotIn('cancellation_compensation', rows[0]['engagement_terms_preview'])
        with patch('shifts.offers.notify_shift_users'), patch('shifts.offers.async_task'):
            result = self.client.post(self.url + 'accept/', {
                'engagement_terms_accepted': True, 'independent_contractor_status_confirmed': True,
                'terms_version': legacy_version,
            }, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.assertNotIn('cancellation_compensation', self.offer.engagement_terms_snapshot)
        self.assertFalse(self.offer.slot_assignments.exists())
        self.assertNotIn('cancellation_compensation', self.preview())

    def test_no_dated_compensation_for_slotless_legacy_permanent_or_roster(self):
        self.assertNotIn('cancellation_compensation', self.preview())
        self.add_slot()
        for employment_type in ('FULL_TIME', 'PART_TIME'):
            with self.subTest(employment_type=employment_type):
                self.post.employment_type = employment_type
                self.post.min_hourly_rate, self.post.max_hourly_rate = '70.00', '90.00'
                self.post.save(update_fields=['employment_type', 'min_hourly_rate', 'max_hourly_rate'])
                self.assertNotIn('cancellation_compensation', self.preview())
        self.post.employment_type, self.post.is_roster_container = 'LOCUM', True
        self.post.save(update_fields=['employment_type', 'is_roster_container'])
        self.assertNotIn('cancellation_compensation', self.preview())

    def test_no_compensation_terms_for_own_team(self):
        self.add_slot()
        employee = self.worker(employment_type='FULL_TIME')
        offer = ShiftOffer.objects.create(shift=self.post, user=employee)
        response = client_for(employee).get(f'/api/v1/shift-offers/{offer.pk}/')
        self.assertEqual(response.status_code, 200, response.data)
        terms = response.data['engagement_terms_preview']
        self.assertEqual(terms['booking_source'], 'STAFF')
        self.assertNotIn('cancellation_compensation', terms)

    def test_anonymous_casual_review_does_not_identify_the_pharmacy(self):
        self.post.employment_type, self.post.visibility, self.post.post_anonymously = 'CASUAL', 'PLATFORM', True
        self.post.save(update_fields=['employment_type', 'visibility', 'post_anonymously'])
        self.add_slot()
        terms = self.preview()
        self.assertIn('cancellation_compensation', terms)
        self.assertEqual(terms['pharmacy_name'], 'Anonymous Pharmacy')
        self.assertIsNone(terms['pharmacy_id'])
        self.assertIsNone(terms['pharmacy_abn'])
        self.assertNotIn(self.pharmacy.name, str(terms['cancellation_compensation']))
