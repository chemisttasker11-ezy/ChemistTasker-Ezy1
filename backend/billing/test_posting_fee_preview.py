"""Draft fee disclosure never posts, charges, reserves work or consumes trial days."""
from datetime import timedelta

from django.test import TestCase, override_settings
from django.utils import timezone

from billing import test_fulfillment_fee_preview as fixtures
from billing.models import FulfillmentCheckout, OwnerSubscription, PostedTrialUsage, ShiftPayment
from client_profile.characterization_support import client_for, make_owner_with_pharmacy
from shifts.models import Shift


class PostingFeePreviewTests(TestCase):
    setUp = fixtures.FulfillmentFeePreviewTests.setUp
    terms = fixtures.FulfillmentFeePreviewTests.terms

    def preview(self, **payload):
        return self.client.post(f'/api/v1/billing/posting-fee-preview/{self.pharmacy.pk}/', {
            'employment_type': 'LOCUM', 'dates': [str(self.slot.date), str(self.slot.date + timedelta(days=1))], **payload,
        }, format='json')

    def test_full_date_estimate_uses_canonical_per_worker_schedule_without_side_effects(self):
        shifts_before = Shift.objects.count()
        result = self.preview(dates=[str(self.slot.date), str(self.slot.date + timedelta(days=1)), str(self.slot.date)])
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.data['amount_cents'], 5000)
        self.assertEqual(result.data['selected_day_count'], 2)
        self.assertEqual(result.data['price_basis'], 'per_worker_days')
        self.assertIn('AUD $50.00', result.data['lines'][0])
        self.assertIn('separate booking', result.data['lines'][1])
        self.assertIn('accepted workers', result.data['lines'][-1])
        self.assertEqual(Shift.objects.count(), shifts_before)
        for model in (FulfillmentCheckout, ShiftPayment, PostedTrialUsage):
            self.assertFalse(model.objects.exists())
        self.checkout.assert_not_called(); self.invoice_account_read.assert_not_called()
        self.assertIn('no-store', result['Cache-Control'])

    def test_approved_subscriber_half_schedule_is_disclosed_per_worker_days(self):
        OwnerSubscription.objects.create(owner=self.owner, status='active', stripe_subscription_id='sub_posting_quote')
        result = self.preview()
        # Owner approval 2026-12-01 replaces the previously deferred per-offer
        # subscriber basis with exactly half the standard unique-day schedule.
        self.assertEqual(result.data['price_basis'], 'per_worker_days')
        self.assertEqual(result.data['amount_cents'], 2500)
        self.assertIn('AUD $25.00', result.data['lines'][0])
        self.assertIn('50%', result.data['lines'][2])
        self.assertIn('Split offers', result.data['lines'][3])

    def test_fixed_job_fees_reuse_current_prices_without_changing_payment_timing(self):
        for employment_type in ('FULL_TIME', 'PART_TIME', 'CASUAL'):
            result = self.preview(employment_type=employment_type, dates=[])
            self.assertEqual(result.status_code, 200, result.data)
            self.assertEqual(result.data['amount_cents'], 8000)
            self.assertEqual(result.data['price_basis'], 'per_accepted_offer')
        self.checkout.assert_not_called()

    def test_trial_allowance_is_current_conditional_and_never_reserved_by_preview(self):
        self.owner.date_joined = timezone.now() - timedelta(days=1); self.owner.save()
        PostedTrialUsage.objects.create(pharmacy=self.pharmacy, original_shift_id=self.shift.pk, work_date=self.slot.date)
        result = self.preview(editing_shift_id=self.shift.pk)
        self.assertEqual(result.data['trial_days_remaining'], 9)
        self.assertEqual(result.data['trial_covered_days'], 1)
        self.assertEqual(PostedTrialUsage.objects.count(), 1)
        self.assertTrue(any('checked again when you book' in line for line in result.data['lines']))

    def test_preview_enforces_the_same_pharmacy_scope_as_posting(self):
        path = f'/api/v1/billing/posting-fee-preview/{self.pharmacy.pk}/'
        body = {'employment_type': 'LOCUM', 'dates': [str(self.slot.date)]}
        self.assertEqual(client_for(self.worker).post(path, body, format='json').status_code, 403)
        _other, other_pharmacy = make_owner_with_pharmacy('Other quote pharmacy')
        self.assertEqual(self.client.post(f'/api/v1/billing/posting-fee-preview/{other_pharmacy.pk}/', body, format='json').status_code, 403)
        other_shift = Shift.objects.create(pharmacy=other_pharmacy, role_needed='PHARMACIST', employment_type='LOCUM')
        self.assertEqual(self.preview(editing_shift_id=other_shift.pk).status_code, 404)

    def test_malformed_dates_and_ids_are_refused_without_a_server_error(self):
        for payload in ({'dates': []}, {'dates': [False]}, {'dates': [['2026-12-01']]}, {'dates': {}},
                {'dates': ['2026-02-30']}, {'dates': ['20261201']}, {'employment_type': 'OTHER'},
                {'editing_shift_id': 'unknown'}, {'editing_shift_id': True}, {'editing_shift_id': '²'}):
            with self.subTest(payload=payload):
                self.assertEqual(self.preview(**payload).status_code, 400)
        self.assertEqual(self.client.post(f'/api/v1/billing/posting-fee-preview/{self.pharmacy.pk}/', [], format='json').status_code, 400)
        self.checkout.assert_not_called()

    def test_roster_container_never_inherits_the_public_locum_day_schedule_or_trial(self):
        self.owner.date_joined = timezone.now() - timedelta(days=1); self.owner.save()
        self.shift.is_roster_container = True; self.shift.save()
        result = self.preview(editing_shift_id=self.shift.pk)
        self.assertEqual(result.data['price_basis'], 'per_accepted_offer')
        self.assertEqual(result.data['amount_cents'], 3000)
        self.assertEqual(result.data['trial_days_remaining'], 0)

    def test_current_global_no_fee_period_is_disclosed_without_a_paid_estimate(self):
        with override_settings(BILLING_LIVE_DATE=timezone.localdate() + timedelta(days=1)):
            result = self.preview()
        self.assertEqual(result.data['price_basis'], 'waived')
        self.assertEqual(result.data['amount_cents'], 0)
