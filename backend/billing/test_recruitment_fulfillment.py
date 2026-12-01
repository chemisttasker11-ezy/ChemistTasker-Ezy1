"""Actual owner/worker HTTP confirmation paths for approved recruitment.

Only provider IO is synthetic. The post, offer, worker acceptance, fee review,
explicit confirmation and receipt replay use their production API handlers.
"""
from unittest.mock import patch

from django.test import TestCase
from rest_framework.exceptions import ValidationError

from billing import test_recruitment_policy as fixtures
from billing.models import (FulfillmentCheckout, LocumFeeConfirmation, PostedTrialUsage,
                            RecruitmentVacancyClaim, ShiftPayment)
from client_profile.characterization_support import client_for, make_staff_member
from onboarding.models import OtherStaffOnboarding
from rewards.models import PillLedgerEntry
from rewards.services import get_pill_balance
from shifts.models import Shift, ShiftOffer, ShiftSlotAssignment


class RecruitmentFulfillmentHTTPTests(fixtures.ApprovedRecruitmentFixture, TestCase):
    def setUp(self):
        super().setUp()
        # The existing permanent-posting form does not opt into one worker for
        # every dated slot; a vacancy advertisement has no dated slots at all.
        self.posting['single_user_only'] = False

    def send_and_accept(self, shift, *, employee=False):
        worker, membership = make_staff_member(self.pharmacy)
        if employee:
            membership.employment_type = 'FULL_TIME'
            membership.save(update_fields=['employment_type'])
        OtherStaffOnboarding.objects.filter(user=worker).update(
            verified=True, payment_preference='TFN', classification_level='LEVEL_1')
        sent = self.client.post(f'/api/v1/shifts/{shift.pk}/accept_user/',
                                {'user_id': worker.pk}, format='json')
        self.assertEqual(sent.status_code, 200, sent.data)
        offer = ShiftOffer.objects.get(pk=sent.data['offer_id'])
        worker_client = client_for(worker)
        preview = worker_client.get(f'/api/v1/shift-offers/{offer.pk}/')
        self.assertEqual(preview.status_code, 200, preview.data)
        terms = preview.data['engagement_terms_preview']
        self.assertFalse(terms.get('blocked'), terms)
        with patch('billing.utils.get_billing_state_for_pharmacy', return_value='PRE_LIVE'):
            accepted = worker_client.post(f'/api/v1/shift-offers/{offer.pk}/accept/', {
                'engagement_terms_accepted': True, 'terms_version': terms['terms_version'],
            }, format='json')
        self.assertEqual(accepted.status_code, 200, accepted.data)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.assertIn('booking_occurrence_ids', offer.engagement_terms_snapshot)
        self.assertEqual(offer.engagement_terms_snapshot['booking_occurrence_ids'], [])
        self.assertFalse(RecruitmentVacancyClaim.objects.filter(original_worker_id=worker.pk).exists())
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        return offer

    def body(self, offer, method=None):
        return {'offer_ids': [offer.pk], 'occurrence_ids': {str(offer.pk): []},
                **({'confirmation_method': method} if method else {})}

    def review(self, offer=None):
        if offer is None:
            return super().review()
        return self.client.post(f'/api/v1/billing/charge-fulfillment/{offer.shift_id}/preview/',
                                self.body(offer), format='json')

    def confirm(self, offer, method='posting_purchase'):
        return self.client.post(f'/api/v1/billing/charge-fulfillment/{offer.shift_id}/',
                                self.body(offer, method), format='json')

    def test_default_slotless_form_supports_two_hires_exact_review_and_lost_response_replay(self):
        purchase, shift = self.paid_post(2)
        self.assertFalse(shift.single_user_only)
        first, second = self.send_and_accept(shift), self.send_and_accept(shift)
        first_review = self.review(first)
        self.assertEqual(first_review.status_code, 200, first_review.data)
        self.assertEqual(first_review.data, {'free': True, 'confirmation_method': 'posting_purchase',
                                           'currency': 'AUD', 'amount_cents': 0})
        missing_consent = self.confirm(first, method=None)
        self.assertEqual(missing_consent.status_code, 400, missing_consent.data)
        self.assertFalse(RecruitmentVacancyClaim.objects.exists())
        confirmed = self.confirm(first)
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        self.assertEqual(confirmed.data['confirmation_method'], 'posting_purchase')
        replay = self.confirm(first)
        self.assertEqual(replay.status_code, 200, replay.data)
        self.assertTrue(replay.data['replayed'])
        self.assertEqual(replay.data['vacancy_receipt_ids'], confirmed.data['vacancy_receipt_ids'])
        second.refresh_from_db()
        self.assertEqual(second.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        second_review = self.review(second)
        self.assertEqual(second_review.status_code, 200, second_review.data)
        self.assertEqual(second_review.data['amount_cents'], 0)
        second_confirmation = self.confirm(second)
        self.assertEqual(second_confirmation.status_code, 200, second_confirmation.data)
        self.assertEqual(RecruitmentVacancyClaim.objects.filter(purchase=purchase).count(), 2)
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.assertEqual(self.provider_create.call_count, 1)
        self.assertFalse(FulfillmentCheckout.objects.exists())
        self.assertFalse(PostedTrialUsage.objects.exists())
        self.assertFalse(LocumFeeConfirmation.objects.exists())
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_purchased_hire_refuses_client_selected_trial_and_pills_without_consuming_either(self):
        _, shift = self.paid_post()
        offer = self.send_and_accept(shift, employee=True)
        for method in ('trial', 'internal_recruitment', 'covered_days'):
            refused = self.confirm(offer, method)
            self.assertEqual(refused.status_code, 400, refused.data)
        PillLedgerEntry.objects.create(user=self.owner, entry_type='EARN', source='MANUAL',
            delta=1000, balance_after=1000, idempotency_key='recruitment-no-pill-spend')
        refused = self.client.post('/api/v1/pill-rewards/pay-shift/',
            {'shift_id': shift.pk, 'offer_ids': [offer.pk]}, format='json')
        self.assertEqual(refused.status_code, 400, refused.data)
        self.assertIn('without spending Pills', str(refused.data))
        self.assertEqual(get_pill_balance(self.owner), 1000)
        self.assertFalse(RecruitmentVacancyClaim.objects.exists())
        self.assertFalse(PostedTrialUsage.objects.exists())
        self.assertFalse(FulfillmentCheckout.objects.exists())
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.assertEqual(self.provider_create.call_count, 1)

    def test_internal_default_slotless_form_has_explicit_no_benefit_confirmation(self):
        created = self.client.post('/api/v1/shifts/',
            {**self.posting, 'visibility': 'FULL_PART_TIME'}, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        shift = Shift.objects.get(pk=created.data['id'])
        offer = self.send_and_accept(shift, employee=True)
        review = self.review(offer)
        self.assertEqual(review.status_code, 200, review.data)
        self.assertEqual(review.data, {'free': True, 'confirmation_method': 'internal_recruitment',
                                       'currency': 'AUD', 'amount_cents': 0})
        missing_consent = self.confirm(offer, method=None)
        self.assertEqual(missing_consent.status_code, 400, missing_consent.data)
        confirmed = self.confirm(offer, 'internal_recruitment')
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED)
        self.assertFalse(ShiftPayment.objects.exists())
        self.assertFalse(RecruitmentVacancyClaim.objects.exists())
        self.assertFalse(PostedTrialUsage.objects.exists())
        self.assertFalse(FulfillmentCheckout.objects.exists())
        self.assertFalse(LocumFeeConfirmation.objects.exists())
        self.provider_create.assert_not_called()

    def test_saved_hire_receipt_does_not_bypass_current_owner_account_state(self):
        _, shift = self.paid_post()
        offer = self.send_and_accept(shift)
        confirmed = self.confirm(offer)
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        type(self.owner).objects.filter(pk=self.owner.pk).update(is_active=False)
        refused = self.confirm(offer)
        self.assertIn(refused.status_code, (400, 403), refused.data)
        self.assertEqual(RecruitmentVacancyClaim.objects.count(), 1)
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.assertFalse(FulfillmentCheckout.objects.exists())

    def test_sold_out_and_ordinary_whole_bookings_keep_the_existing_occurrence_lock(self):
        from billing.checkout_reservations import assert_occurrences_open

        _, purchased = self.paid_post()
        first = self.send_and_accept(purchased)
        confirmed = self.confirm(first)
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        another = self.candidate(purchased)
        with self.assertRaises(ValidationError) as sold_out:
            assert_occurrences_open(purchased, another)
        self.assertEqual(str(sold_out.exception.detail['code']), 'booking_selection_unavailable')

        for employment_type in ('LOCUM', 'FULL_TIME'):
            with self.subTest(employment_type=employment_type):
                ordinary = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
                    role_needed='ASSISTANT', employment_type=employment_type, single_user_only=True,
                    min_hourly_rate='31.00', max_hourly_rate='37.00')
                prior = self.candidate(ordinary)
                prior.status = ShiftOffer.Status.ACCEPTED
                prior.save(update_fields=['status'])
                current = self.candidate(ordinary)
                with self.assertRaises(ValidationError) as blocked:
                    assert_occurrences_open(ordinary, current)
                self.assertEqual(str(blocked.exception.detail['code']), 'booking_selection_unavailable')
