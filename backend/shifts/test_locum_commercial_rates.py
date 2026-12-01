"""Owner approval 1 December 2026: a locum pharmacist floor, not a new Award table."""
from datetime import time, timedelta
from decimal import Decimal
from types import SimpleNamespace

from django.test import TestCase
from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from onboarding.models import PharmacistOnboarding
from shifts.engagement import build_shift_engagement_terms
from shifts.models import Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment
from shifts.pricing import calculate_shift_rates, get_locked_rate_for_slot
from shifts.test_shift_posting_contract import DAY, ShiftPostingFixture
from shifts import test_shift_actions_contract as actions


class LocumCommercialPostingTests(ShiftPostingFixture):
    def test_every_explicit_rate_mode_rejects_4999_for_abn_and_tfn(self):
        for payment in ('ABN', 'TFN'):
            for mode in ('FIXED', 'FLEXIBLE', 'PHARMACIST_PROVIDED'):
                with self.subTest(payment=payment, mode=mode):
                    before = Shift.objects.count()
                    response, _ = self.post_shift(rate_type=mode, payment_preference=payment,
                        fixed_rate='70.00' if mode == 'FIXED' else None,
                        slots=[{'date': str(DAY), 'start_time': '09:00', 'end_time': '17:00', 'rate': '49.99'}])
                    self.assertEqual(response.status_code, 400, response.data)
                    self.assertIn('50.00', str(response.data))
                    self.assertEqual(Shift.objects.count(), before)

    def test_fixed_rate_cannot_hide_below_a_higher_slot_rate(self):
        response, _ = self.post_shift(rate_type='FIXED', fixed_rate='49.99')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('fixed_rate', response.data)
        self.assertFalse(Shift.objects.exists())

    def test_every_pharmacy_default_input_alias_is_validated_before_it_is_saved(self):
        for key in ('rate_weekday', 'rateWeekday', 'rate_public_holiday', 'ratePublicHoliday'):
            with self.subTest(key=key):
                response, _ = self.post_shift(apply_rates_to_pharmacy=True, **{key: '49.99'})
                self.assertEqual(response.status_code, 400, response.data)
                self.assertIn('50.00', str(response.data))
                self.assertFalse(Shift.objects.exists())
                self.pharmacy.refresh_from_db()
                self.assertNotEqual(self.pharmacy.rate_weekday, Decimal('49.99'))

    def test_abn_boundary_and_higher_rate_are_accepted(self):
        for rate in ('50.00', '75.25'):
            with self.subTest(rate=rate):
                response, _ = self.post_shift(payment_preference='ABN', rate_type='FIXED', fixed_rate=rate,
                    slots=[{'date': str(DAY), 'start_time': '09:00', 'end_time': '17:00', 'rate': rate}])
                self.assertEqual(response.status_code, 201, response.data)
                self.assertEqual(Shift.objects.get(pk=response.data['id']).slots.get().rate, Decimal(rate))

    def test_rate_edit_cannot_bypass_the_floor_or_reprice_existing_row(self):
        response, _ = self.post_shift()
        self.assertEqual(response.status_code, 201, response.data)
        shift = Shift.objects.get(pk=response.data['id'])
        original = list(shift.slots.values_list('id', 'rate'))
        changed = client_for(self.owner).patch(f'/api/v1/shifts/{shift.pk}/', {
            'slots': [{'date': str(DAY), 'start_time': '09:00', 'end_time': '17:00', 'rate': '49.99'}],
        }, format='json')
        self.assertEqual(changed.status_code, 400, changed.data)
        self.assertEqual(list(shift.slots.values_list('id', 'rate')), original)

    def test_permanent_and_non_pharmacist_work_keep_their_existing_rates(self):
        permanent, _ = self.post_shift(employment_type='FULL_TIME', visibility='FULL_PART_TIME',
            min_hourly_rate='30.00', max_hourly_rate='40.00', slots=[])
        self.assertEqual(permanent.status_code, 201, permanent.data)
        other, _ = self.post_shift(role_needed='ASSISTANT', employment_type='CASUAL',
            rate_type=None, slots=[{'date': str(DAY), 'start_time': '09:00', 'end_time': '17:00', 'rate': '35.00'}])
        self.assertEqual(other.status_code, 201, other.data)


class LocumCommercialTermsTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Commercial floor fixture')
        self.pharmacy.state = 'QLD'
        self.pharmacy.public_holiday_region = 'QLD_BRISBANE'
        self.pharmacy.save()
        self.worker = make_user('PHARMACIST', is_mobile_verified=True, is_otp_verified=True)
        self.profile = PharmacistOnboarding.objects.create(user=self.worker, verified=True, ahpra_verified=True,
            payment_preference='ABN', abn='51824753556', abn_verified=True, abn_entity_confirmed=True)
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST',
            employment_type='LOCUM', visibility='LOCUM_CASUAL', payment_preference='ABN', rate_type='FLEXIBLE')
        day = timezone.localdate() + timedelta(days=7)
        while day.weekday() != 1:
            day += timedelta(days=1)
        self.slot = ShiftSlot.objects.create(shift=self.shift, date=day, start_time=time(9), end_time=time(17), rate='70.00')
        self.offer = ShiftOffer.objects.create(shift=self.shift, slot=self.slot, user=self.worker,
            offered_slot_date=day, offered_rate='49.99')

    def terms(self):
        return build_shift_engagement_terms(shift=self.shift, user=self.worker, offer=self.offer)

    def test_an_old_or_directly_inserted_low_offer_cannot_be_accepted(self):
        with self.assertRaises(ValidationError) as raised:
            self.terms()
        self.assertIn('50.00', str(raised.exception.detail))
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_exact_abn_floor_is_frozen_with_its_commercial_basis(self):
        self.offer.offered_rate = Decimal('50.00')
        terms = self.terms()
        self.assertEqual(terms['occurrences'][0]['agreed_rate'], '50.00')
        self.assertEqual(terms['commercial_rate_policy']['minimum_hourly_rate'], '50.00')
        self.assertEqual(terms['commercial_rate_policy']['currency'], 'AUD')

    def test_tfn_retains_the_higher_canonical_award_floor(self):
        self.shift.payment_preference = 'TFN'
        self.profile.payment_preference = 'TFN'
        self.profile.save()
        self.offer.offered_rate = Decimal('50.00')
        with self.assertRaises(DjangoValidationError) as raised:
            self.terms()
        self.assertIn('Award', str(raised.exception))
        self.offer.offered_rate = Decimal('90.00')
        terms = self.terms()
        self.assertEqual(terms['occurrences'][0]['agreed_rate'], '90.00')

    def test_pharmacist_provided_rates_are_resolved_and_cannot_bypass_the_floor(self):
        self.shift.rate_type = 'PHARMACIST_PROVIDED'
        self.slot.rate = None
        self.slot.save()
        self.offer.offered_rate = None
        self.profile.rate_preference = {'weekday': '49.99'}
        self.profile.save()
        with self.assertRaises(ValidationError):
            self.terms()
        self.profile.rate_preference = {'weekday': '55.00'}
        self.profile.save()
        self.assertEqual(self.terms()['occurrences'][0]['agreed_rate'], '55.00')

    def test_preview_refuses_a_low_default_without_rewriting_historical_pricing(self):
        self.pharmacy.rate_weekday = Decimal('49.99')
        shift = SimpleNamespace(pharmacy=self.pharmacy, role_needed='PHARMACIST', employment_type='LOCUM',
            rate_type='FLEXIBLE', owner_adjusted_rate=None)
        rate, reason = calculate_shift_rates(shift, self.slot.date, time(9), time(17))
        self.assertEqual(rate, Decimal('0.00'))
        self.assertIn('50.00', reason['error'])
        self.slot.rate = Decimal('49.99')
        historical, _ = get_locked_rate_for_slot(self.slot, self.shift, self.worker)
        self.assertEqual(historical, Decimal('49.99'))


class LocumCommercialActionTests(actions.ShiftActionFixture):
    submit = actions.CounterOfferTests.submit

    def test_new_counter_offer_refuses_below_floor_and_accepts_exact_boundary(self):
        worker = self.worker()
        shift = self.shift(single_user_only=False, rate_type='FLEXIBLE')
        slot = shift.slots.get()
        refused, _ = self.submit(worker, shift, slot, rate='49.99')
        self.assertEqual(refused.status_code, 400, refused.data)
        self.assertIn('50.00', str(refused.data))
        self.assertFalse(shift.counter_offers.exists())
        accepted, _ = self.submit(worker, shift, slot, rate='50.00')
        self.assertEqual(accepted.status_code, 201, accepted.data)
        self.assertEqual(shift.counter_offers.get().slots.get().proposed_rate, Decimal('50.00'))

    def test_old_low_counter_offer_cannot_be_sent_to_worker(self):
        worker = self.worker()
        shift = self.shift(single_user_only=False, rate_type='FLEXIBLE')
        counter = actions.ShiftCounterOffer.objects.create(shift=shift, user=worker)
        actions.ShiftCounterOfferSlot.objects.create(offer=counter, slot=shift.slots.get(),
            proposed_start_time=time(9), proposed_end_time=time(17), proposed_rate='49.99')
        refused, _ = self.post(self.owner, f'shifts/{shift.pk}/counter-offers/{counter.pk}/accept/')
        self.assertEqual(refused.status_code, 400, refused.data)
        self.assertIn('50.00', str(refused.data))
        self.assertFalse(shift.offers.exists())
        counter.refresh_from_db()
        self.assertEqual(counter.status, actions.ShiftCounterOffer.Status.PENDING)

    def test_manager_direct_offers_validate_slot_and_whole_post_before_writing(self):
        worker = self.worker()
        for whole_post in (False, True):
            with self.subTest(whole_post=whole_post):
                shift = self.shift(single_user_only=whole_post, rate_type='FLEXIBLE')
                slot = shift.slots.get()
                slot.rate = Decimal('49.99')
                slot.save(update_fields=['rate'])
                refused, _ = self.post(self.owner, f'shifts/{shift.pk}/accept_user/', {'user_id': worker.pk})
                self.assertEqual(refused.status_code, 400, refused.data)
                self.assertIn('50.00', str(refused.data))
                self.assertFalse(shift.offers.exists())
                slot.rate = Decimal('50.00')
                slot.save(update_fields=['rate'])
                accepted, _ = self.post(self.owner, f'shifts/{shift.pk}/accept_user/', {'user_id': worker.pk})
                self.assertEqual(accepted.status_code, 200, accepted.data)
                self.assertEqual(shift.offers.count(), 1)
