from datetime import date, datetime, time, timezone
from unittest.mock import patch
from zoneinfo import ZoneInfo

from client_profile.characterization_support import client_for, make_user
from onboarding.models import PharmacistOnboarding
from shifts.engagement import build_shift_engagement_terms, shift_engagement_terms_version
from shifts.models import ShiftOffer, ShiftSlot
from shifts.pay_review import estimate_offer_pay
from shifts.test_shift_actions_contract import ShiftActionFixture


class OfferPayReviewTests(ShiftActionFixture):
    def setUp(self):
        super().setUp()
        self.pharmacy.timezone = 'Australia/Sydney'
        self.pharmacy.save(update_fields=['timezone'])
        self.candidate = self.worker(employment_type=None)
        self.profile = PharmacistOnboarding.objects.get(user=self.candidate)
        self.profile.payment_preference = 'ABN'
        self.profile.abn = '51824753556'
        self.profile.abn_verified = self.profile.abn_entity_confirmed = True
        self.profile.gst_registered = self.profile.abn_gst_registered = True
        self.profile.save()
        self.post = self.shift(slots=0, payment_preference='ABN')
        self.offer = ShiftOffer.objects.create(shift=self.post, user=self.candidate)
        self.url = f'/api/v1/shift-offers/{self.offer.pk}/'

    def add_slot(self, day, start, end, rate, **fields):
        return ShiftSlot.objects.create(shift=self.post, date=day, start_time=start, end_time=end,
                                        rate=rate, **fields)

    def preview(self, user=None):
        response = client_for(user or self.candidate).get(self.url)
        self.assertEqual(response.status_code, 200, response.data)
        return response.data['engagement_terms_preview']

    def test_own_exact_review_is_decimal_and_excludes_only_unpaid_break(self):
        self.add_slot(date(2026, 12, 14), time(22), time(6), '70.01', planned_breaks=[
            {'kind': 'PAID', 'start_time': '23:00'}, {'kind': 'UNPAID', 'start_time': '02:00'},
        ])
        self.add_slot(date(2026, 12, 16), time(9), time(11), '80.00')
        with patch('django.utils.timezone.now', return_value=datetime(2026, 12, 2, tzinfo=timezone.utc)):
            terms = self.preview()
            canonical = build_shift_engagement_terms(shift=self.post, user=self.candidate, offer=self.offer)
            self.assertEqual(terms['terms_version'], shift_engagement_terms_version(canonical))
            self.assertEqual(terms['income_estimate'], {
                'currency': 'AUD', 'scheduled_base_cents': 68508, 'gst_status': 'UNCONFIRMED',
                'super_status': 'UNCONFIRMED', 'status': 'ESTIMATED',
            })
            self.assertNotIn('income_estimate', self.preview(self.owner) or {})
            response = client_for(self.candidate).get('/api/v1/shift-offers/?status=PENDING')
            rows = response.data.get('results', []) if isinstance(response.data, dict) else response.data
            self.assertNotIn('income_estimate', rows[0]['engagement_terms_preview'])
            self.assertEqual(client_for(make_user('PHARMACIST')).get(self.url).status_code, 404)
            self.offer.status = ShiftOffer.Status.DECLINED
            self.offer.save(update_fields=['status'])
            self.assertNotIn('income_estimate', self.preview())

    @patch('django.utils.timezone.now', new=lambda: datetime(2026, 12, 2, tzinfo=timezone.utc))
    def test_agreed_contractor_super_is_versioned_and_separate_from_payment(self):
        self.add_slot(date(2026, 12, 15), time(9), time(17), '80.00')
        without_super = self.preview()
        self.post.super_percent = '12.00'
        self.post.save(update_fields=['super_percent'])
        terms = self.preview()
        self.assertNotEqual(terms['terms_version'], without_super['terms_version'])
        self.assertTrue(terms['super_payable_confirmed'])
        self.assertEqual(terms['income_estimate']['scheduled_base_cents'], 64000)
        self.assertEqual(terms['income_estimate']['gst_status'], 'UNCONFIRMED')
        self.assertNotIn('gst_cents', terms['income_estimate'])
        self.assertNotIn('scheduled_payment_cents', terms['income_estimate'])
        self.assertEqual(terms['income_estimate']['super_status'], 'AGREED_ON_TOP')
        self.assertEqual(terms['income_estimate']['super_cents'], 7680)

    def test_verified_abn_locum_rate_includes_gst_on_top_in_accepted_terms(self):
        self.add_slot(date(2026, 12, 15), time(22), time(6), '80.00')
        self.profile.abn_details_for = self.profile.abn
        self.profile.abn_gst_from = date(2026, 12, 15)
        self.profile.abn_gst_to = date(2026, 12, 16)
        self.profile.save(update_fields=['abn_details_for', 'abn_gst_from', 'abn_gst_to'])
        with patch('django.utils.timezone.now', return_value=datetime(2026, 12, 2, tzinfo=timezone.utc)), \
             patch('shifts.offers.notify_shift_users'), patch('shifts.offers.async_task'):
            ending_overnight = self.preview()
            self.assertEqual(ending_overnight['income_estimate']['gst_status'], 'UNCONFIRMED')
            self.profile.abn_gst_to = None
            self.profile.save(update_fields=['abn_gst_to'])
            self.post.payment_preference = None
            self.post.save(update_fields=['payment_preference'])
            self.assertNotIn('gst_treatment', self.preview())
            self.post.payment_preference = 'ABN'
            self.post.save(update_fields=['payment_preference'])
            terms = self.preview()
            self.assertNotEqual(terms['terms_version'], ending_overnight['terms_version'])
            self.assertEqual(terms['gst_treatment'], 'GST_ON_TOP')
            self.assertEqual(terms['income_estimate']['gst_status'], 'INCLUDED_IN_TOTAL')
            self.assertEqual(terms['income_estimate']['gst_cents'], 6400)
            self.assertEqual(terms['income_estimate']['scheduled_payment_cents'], 70400)
            result = client_for(self.candidate).post(self.url + 'accept/', {
                'engagement_terms_accepted': True, 'independent_contractor_status_confirmed': True,
                'terms_version': terms['terms_version'],
            }, format='json')
            self.assertEqual(result.status_code, 200, result.data)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.engagement_terms_snapshot['gst_treatment'], 'GST_ON_TOP')
        self.assertNotIn('income_estimate', self.offer.engagement_terms_snapshot)

    def test_tfn_review_never_guesses_super_and_gst_is_not_applicable(self):
        self.profile.payment_preference = 'TFN'
        self.profile.save(update_fields=['payment_preference'])
        self.post.payment_preference = 'TFN'
        self.post.save(update_fields=['payment_preference'])
        self.pharmacy.state = 'NSW'
        self.pharmacy.public_holiday_region = 'NSW_WALCHA'
        self.pharmacy.save(update_fields=['state', 'public_holiday_region'])
        self.add_slot(date(2026, 12, 15), time(9), time(17), '90.00')
        with patch('django.utils.timezone.now', return_value=datetime(2026, 12, 2, tzinfo=timezone.utc)):
            self.assertEqual(self.preview()['income_estimate'], {
                'currency': 'AUD', 'scheduled_base_cents': 72000, 'gst_status': 'NOT_APPLICABLE',
                'scheduled_payment_cents': 72000, 'super_status': 'UNCONFIRMED', 'status': 'ESTIMATED',
            })

    def test_legacy_dated_permanent_offer_is_not_a_scheduled_income_quote(self):
        self.profile.payment_preference = 'TFN'
        self.profile.save(update_fields=['payment_preference'])
        self.post.payment_preference = 'TFN'
        self.post.min_annual_salary, self.post.max_annual_salary = '90000.00', '110000.00'
        self.post.super_percent = '12.00'
        self.pharmacy.state = 'NSW'
        self.pharmacy.public_holiday_region = 'NSW_WALCHA'
        self.pharmacy.save(update_fields=['state', 'public_holiday_region'])
        self.add_slot(date(2026, 12, 15), time(9), time(17), '90.00')
        with patch('django.utils.timezone.now', return_value=datetime(2026, 12, 2, tzinfo=timezone.utc)):
            for employment_type in ('FULL_TIME', 'PART_TIME'):
                with self.subTest(employment_type=employment_type):
                    self.post.employment_type = employment_type
                    self.post.save(update_fields=[
                        'employment_type', 'payment_preference', 'min_annual_salary', 'max_annual_salary', 'super_percent',
                    ])
                    terms = self.preview()
                    self.assertNotIn('recruitment_terms', terms)
                    self.assertEqual(terms['occurrences'][0]['agreed_rate'], '90.00')
                    self.assertEqual(terms['income_estimate']['status'], 'UNAVAILABLE')
                    self.assertIsNone(terms['income_estimate']['scheduled_base_cents'])
                    self.assertEqual(terms['income_estimate']['super_status'], 'UNCONFIRMED')

    def test_nonexistent_or_ambiguous_local_time_does_not_generate_an_estimate(self):
        for day in (date(2027, 4, 4), date(2027, 10, 3)):
            with self.subTest(day=day):
                slot = self.add_slot(day, time(2, 30), time(4), '70.00')
                with patch('django.utils.timezone.now', return_value=datetime(2026, 12, 2, tzinfo=timezone.utc)):
                    self.assertEqual(self.preview()['income_estimate']['status'], 'UNAVAILABLE')
                    self.assertIsNone(self.preview()['income_estimate']['scheduled_base_cents'])
                slot.delete()

    def test_estimate_does_not_change_consent_or_enter_the_accepted_snapshot(self):
        slot = self.add_slot(date(2026, 12, 14), time(9), time(10), '70.00')
        payload = {'engagement_terms_accepted': True, 'independent_contractor_status_confirmed': True}
        client = client_for(self.candidate)
        with patch('django.utils.timezone.now', return_value=datetime(2026, 12, 2, tzinfo=timezone.utc)), \
             patch('shifts.offers.notify_shift_users'), patch('shifts.offers.async_task'):
            original = self.preview()
            slot.rate = '80.00'
            slot.save(update_fields=['rate'])
            stale = client.post(self.url + 'accept/', {**payload, 'terms_version': original['terms_version']}, format='json')
            self.assertEqual((stale.status_code, stale.data.get('code')), (409, 'TERMS_CHANGED'))
            current = self.preview()
            self.assertEqual(current['income_estimate']['scheduled_base_cents'], 8000)
            self.assertEqual(current['income_estimate']['gst_status'], 'UNCONFIRMED')
            self.assertNotIn('scheduled_payment_cents', current['income_estimate'])
            accepted = client.post(self.url + 'accept/', {**payload, 'terms_version': current['terms_version']}, format='json')
            self.assertEqual(accepted.status_code, 200, accepted.data)
        self.offer.refresh_from_db()
        self.assertNotIn('income_estimate', self.offer.engagement_terms_snapshot)
        self.assertEqual(self.offer.engagement_terms_snapshot['occurrences'][0]['agreed_rate'], '80.00')
        self.assertFalse(self.offer.slot_assignments.exists())

    def test_missing_booking_zone_never_uses_host_clock_for_pay(self):
        self.add_slot(date(2026, 12, 15), time(22), time(6), '80.00')
        with patch('organizations.timezone.get_known_booking_timezone', return_value=None):
            estimate = self.preview()['income_estimate']
        self.assertEqual(estimate['status'], 'UNAVAILABLE')
        self.assertIsNone(estimate['scheduled_base_cents'])
        self.assertNotIn('scheduled_payment_cents', estimate)

        terms = {'payment_preference': 'ABN', 'occurrences': [{
            'date': '2026-12-15', 'start_time': '22:00', 'end_time': '06:00',
            'agreed_rate': '80.00', 'unpaid_break_minutes': 0,
        }]}
        estimate = estimate_offer_pay(terms, None, employment_type='LOCUM')
        self.assertEqual(estimate['status'], 'UNAVAILABLE')
        self.assertIsNone(estimate['scheduled_base_cents'])

    def test_one_invalid_occurrence_never_returns_a_partial_total(self):
        valid = {
            'date': '2026-12-14', 'start_time': '09:00', 'end_time': '10:00',
            'agreed_rate': '70.00', 'unpaid_break_minutes': 0,
        }
        for fields in ({'agreed_rate': None}, {'agreed_rate': 'NaN'}, {'unpaid_break_minutes': 60},
                       {'start_time': '09:00+11:00'}, {'end_time': '09:00'}):
            with self.subTest(fields=fields):
                estimate = estimate_offer_pay(
                    {'payment_preference': 'ABN', 'occurrences': [valid, {**valid, **fields}]},
                    ZoneInfo('Australia/Sydney'), employment_type='LOCUM',
                )
                self.assertEqual(estimate['status'], 'UNAVAILABLE')
                self.assertIsNone(estimate['scheduled_base_cents'])
