"""Approved recruitment HTTP, exact money, expiry, hire and refund contracts.

Provider objects are explicit synthetic test doubles. These tests do not claim
a real Stripe test-mode journey or authorize production collection.
"""
from copy import deepcopy
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

from django.db import IntegrityError, transaction
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.exceptions import ValidationError as APIValidationError

from billing.models import (OwnerSubscription, PostingPublicationRefund, PostingPurchase,
    PostingPurchaseAttempt, RecruitmentVacancyClaim, ShiftPayment, PostedTrialUsage)
from billing.posting_purchase_errors import PostingPurchaseConflict
from billing.posting_purchase_operations import require_posting_operation
from billing.posting_purchase_publication import publish_paid_purchase, recover_paid_postings
from billing.recruitment_entitlements import (claim_purchased_vacancies, filter_current_recruitment_advertisements,
    replay_purchased_vacancies, require_recruitment_admission)
from billing.recruitment_policy import RECRUITMENT_POLICY_VERSION
from billing.test_posting_purchases import PostingPurchaseFixtures
from client_profile.characterization_support import client_for, make_staff_member, make_user
from shifts.finalize import finalize_shift_offer, expire_competing_offers
from shifts.models import Shift, ShiftOffer, ShiftPostingDraft, ShiftSlotAssignment


APPROVED_SETTINGS = {
    'BILLING_POSTING_PURCHASE_ENABLED': True,
    'BILLING_POSTING_PURCHASE_POLICY_RESOLVER': 'billing.recruitment_policy.approved_recruitment_policy',
    'BILLING_POSTING_PURCHASE_OPERATION_RESOLVER': 'billing.recruitment_policy.approved_recruitment_operation',
}


class ApprovedRecruitmentFixture(PostingPurchaseFixtures):
    def setUp(self):
        super().setUp()
        self.enterContext(override_settings(**APPROVED_SETTINGS))
        self.posting['vacancy_count'] = 1
        self.posting['single_user_only'] = True

    def create_session(self, **parameters):
        result = super().create_session(**parameters)
        result['amount_total'] = sum(line['price_data']['unit_amount'] * line['quantity']
                                     for line in parameters['line_items'])
        self.provider_sessions[result['id']] = deepcopy(result)
        return result

    def paid_post(self, count=1, *, failure=False):
        self.posting['vacancy_count'] = count
        prepared = self.prepare()
        purchase = PostingPurchase.objects.get(pk=prepared.data['id'])
        attempt = purchase.attempts.latest('created_at')
        response = self.resume(purchase, attempt)
        self.assertEqual(response.status_code, 200, response.data)
        attempt.refresh_from_db()
        if failure:
            with patch('shifts.serialization.shifts.ShiftSerializer.save', side_effect=RuntimeError('Synthetic publication outage')):
                with self.captureOnCommitCallbacks(execute=True):
                    result = self.send('checkout.session.completed', self.paid_session(attempt))
        else:
            with self.captureOnCommitCallbacks(execute=True):
                result = self.send('checkout.session.completed', self.paid_session(attempt))
        self.assertEqual(result.status_code, 200)
        purchase.refresh_from_db()
        self.assertEqual(purchase.publication_state, 'reconciliation' if failure else 'published', purchase.reconciliation_reason)
        return purchase, purchase.published_shift

    def candidate(self, shift):
        worker, _ = make_staff_member(self.pharmacy)
        from onboarding.models import OtherStaffOnboarding
        OtherStaffOnboarding.objects.filter(user=worker).update(verified=True)
        return ShiftOffer.objects.create(shift=shift, user=worker,
            status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)

    def confirm_candidates(self, shift, offers):
        ids = [row.pk for row in offers]
        with transaction.atomic():
            shift = Shift.objects.select_for_update().get(pk=shift.pk)
            result = require_posting_operation(shift, 'booking_confirmation', actor=self.owner,
                                               changes={'offer_ids': ids}, locked=True)
            self.assertEqual(result['fee_mode'], 'purchased_vacancy')
            for offer in offers:
                finalize_shift_offer(offer)
            expire_competing_offers(shift, offers)
            return claim_purchased_vacancies(shift=shift, actor=self.owner, offer_ids=ids)

    def refund_command(self, purchase, **changes):
        return {'request_key': str(uuid4()), 'reviewed_policy_hash': purchase.policy_hash,
                'reason': 'The recorded system publication failure cannot be resolved.', **changes}

    def prepare_refund(self, purchase, body=None):
        result = self.client.post(self.path + str(purchase.pk) + '/refund/',
                                 body or self.refund_command(purchase), format='json')
        self.assertEqual(result.status_code, 200, result.data)
        return PostingPublicationRefund.objects.get(purchase=purchase)

    def provider_refund(self, instruction, **changes):
        return {'id': 're_test_' + instruction.pk.hex, 'object': 'refund',
                'payment_intent': instruction.parameters['payment_intent'], 'currency': 'aud',
                'amount': instruction.amount_cents, 'metadata': instruction.parameters['metadata'],
                'status': 'succeeded', **changes}

    def submit_refund(self, purchase, instruction):
        return self.client.post(self.path + str(purchase.pk) + '/refund/submit/',
                                {'refund_id': str(instruction.pk)}, format='json')


class ApprovedRecruitmentContracts(ApprovedRecruitmentFixture, TestCase):
    def test_per_vacancy_standard_and_subscriber_quotes_use_exact_gross_cents(self):
        self.posting['vacancy_count'] = 3
        quote = self.review()
        self.assertEqual(quote['policy']['version'], RECRUITMENT_POLICY_VERSION)
        self.assertEqual(quote['policy']['amount_cents'], 24000)
        self.assertEqual(quote['policy']['entitlement']['unit_amount_cents'], 8000)
        self.assertEqual(quote['policy']['entitlement']['vacancy_count'], 3)
        OwnerSubscription.objects.update_or_create(owner=self.owner, defaults={'status': 'active'})
        quote = self.review()
        self.assertEqual(quote['policy']['amount_cents'], 12000)
        self.assertTrue(quote['policy']['entitlement']['subscriber'])
        self.assertFalse(ShiftPayment.objects.exists())
        self.assertFalse(PostedTrialUsage.objects.exists())

    def test_rejects_coerced_zero_negative_and_excessive_vacancy_count_before_provider(self):
        for count in (True, '2', 0, -1, 1.5, 1001):
            with self.subTest(count=count):
                self.posting['vacancy_count'] = count
                result = self.client.post(self.path + 'quote/', self.quote_data(), format='json')
                self.assertEqual(result.status_code, 400, result.data)
        self.provider_create.assert_not_called()

    def test_subscription_tier_change_requires_new_quote_without_changing_prior_purchase(self):
        sub, _ = OwnerSubscription.objects.update_or_create(owner=self.owner, defaults={'status': 'active'})
        body = self.request_data()
        sub.status, sub.current_period_end = 'inactive', timezone.now() - timedelta(seconds=1)
        sub.save(update_fields=['status', 'current_period_end'])
        response = self.client.post(self.path, body, format='json')
        self.assertEqual(response.status_code, 409, response.data)
        self.assertFalse(PostingPurchase.objects.exists())

    def test_multiple_vacancies_bind_quantity_invoice_total_and_one_publication_without_worker_booking(self):
        purchase, shift = self.paid_post(3)
        line = purchase.attempts.get().parameters['line_items'][0]
        self.assertEqual((line['quantity'], line['price_data']['unit_amount']), (3, 8000))
        self.assertEqual((purchase.advertised_vacancies, purchase.payment.amount_aud), (3, Decimal('240')))
        self.assertEqual(purchase.payment.payment_type, 'posting')
        self.assertEqual(purchase.advertising_expires_at - purchase.published_at, timedelta(days=30))
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        self.assertFalse(RecruitmentVacancyClaim.objects.exists())
        self.assertFalse(ShiftOffer.objects.exists())
        first = (purchase.published_at, purchase.advertising_expires_at, shift.pk)
        publish_paid_purchase(purchase.pk)
        purchase.refresh_from_db()
        self.assertEqual(first, (purchase.published_at, purchase.advertising_expires_at, purchase.published_shift_id))
        self.assertEqual(Shift.objects.count(), 1)

    def test_internal_advertisement_is_free_but_external_conversion_requires_purchase(self):
        internal = {**self.posting, 'visibility': 'FULL_PART_TIME'}
        created = self.client.post('/api/v1/shifts/', internal, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        shift = Shift.objects.get(pk=created.data['id'])
        mode = require_posting_operation(shift, 'booking_confirmation', actor=self.owner)
        self.assertEqual((mode['fee_mode'], mode['benefit_mode']), ('internal_recruitment', 'no_booking_benefits'))
        result = self.client.patch(f'/api/v1/shifts/{shift.pk}/', {'visibility': 'LOCUM_CASUAL'}, format='json')
        self.assertEqual(result.status_code, 409, result.data)
        shift.refresh_from_db()
        self.assertEqual(shift.visibility, 'FULL_PART_TIME')
        self.assertFalse(PostingPurchase.objects.exists())
        self.provider_create.assert_not_called()

    def test_internal_visibility_with_future_external_promotion_requires_payment(self):
        payload = {**self.posting, 'visibility': 'FULL_PART_TIME',
                   'escalate_to_locum_casual': (timezone.now() + timedelta(hours=1)).isoformat()}
        result = self.client.post('/api/v1/shifts/', payload, format='json')
        self.assertEqual(result.status_code, 409, result.data)
        self.assertFalse(Shift.objects.exists())

    def test_permitted_edit_withdraw_and_reopen_do_not_restart_expiry_or_add_capacity(self):
        purchase, shift = self.paid_post(2)
        original_expiry = purchase.advertising_expires_at
        result = self.client.patch(f'/api/v1/shifts/{shift.pk}/', {'description': 'Updated duties for the same vacancies.'}, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        route = f'/api/v1/shifts/{shift.pk}/posting-state/'
        self.assertEqual(self.client.post(route, {'action': 'withdraw', 'expected_revision': 0,
            'request_id': str(uuid4())}, format='json').status_code, 200)
        result = self.client.post(route, {'action': 'reopen', 'expected_revision': 1,
            'request_id': str(uuid4())}, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        purchase.refresh_from_db()
        self.assertEqual(purchase.advertising_expires_at, original_expiry)
        self.assertEqual(purchase.advertised_vacancies, 2)
        self.assertEqual(ShiftPayment.objects.count(), 1)
        with transaction.atomic(), self.assertRaises(PostingPurchaseConflict):
            require_posting_operation(shift, 'edit', actor=self.owner, changes={'vacancy_count': 3}, locked=True)

    def test_expired_advertisement_blocks_new_discovery_and_admission_but_existing_hire_keeps_no_fee(self):
        purchase, shift = self.paid_post()
        existing = self.candidate(shift)
        outsider = make_user('OTHER_STAFF')
        with patch('billing.recruitment_policy.timezone.now', return_value=purchase.advertising_expires_at):
            self.assertFalse(filter_current_recruitment_advertisements(Shift.objects.all()).exists())
            with self.assertRaises(PostingPurchaseConflict):
                require_recruitment_admission(shift, outsider)
            require_recruitment_admission(shift, existing.user)
            self.assertEqual(require_posting_operation(shift, 'booking_confirmation', actor=self.owner,
                changes={'offer_ids': [existing.pk]})['fee_mode'], 'purchased_vacancy')
            with self.assertRaises(PostingPurchaseConflict):
                require_posting_operation(shift, 'reopen', actor=self.owner)
        self.assertEqual(ShiftPayment.objects.count(), 1)

    def test_two_successful_candidates_consume_two_vacancies_and_third_cannot_overfill(self):
        purchase, shift = self.paid_post(2)
        offers = [self.candidate(shift) for _ in range(3)]
        first = self.confirm_candidates(shift, [offers[0]])
        offers[1].refresh_from_db()
        self.assertEqual(offers[1].status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        second = self.confirm_candidates(shift, [offers[1]])
        self.assertNotEqual(first, second)
        self.assertEqual(RecruitmentVacancyClaim.objects.count(), 2)
        with self.assertRaises(PostingPurchaseConflict):
            self.confirm_candidates(shift, [offers[2]])
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.assertFalse(PostedTrialUsage.objects.exists())
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_lost_hire_response_replays_original_claim_and_revoked_actor_cannot_read_it(self):
        _, shift = self.paid_post()
        offer = self.candidate(shift)
        receipts = self.confirm_candidates(shift, [offer])
        replay = replay_purchased_vacancies(shift=shift, actor=self.owner, offer_ids=[offer.pk])
        self.assertEqual(replay['vacancy_receipt_ids'], receipts)
        self.assertEqual(replay['confirmed_count'], 1)
        self.assertEqual(RecruitmentVacancyClaim.objects.count(), 1)
        self.owner.is_active = False
        self.owner.save(update_fields=['is_active'])
        with self.assertRaises(APIValidationError) as refused:
            replay_purchased_vacancies(shift=shift, actor=self.owner, offer_ids=[offer.pk])
        self.assertEqual(str(refused.exception.detail['code']), 'account_participation_paused')

    def test_half_initialized_publication_window_is_rejected_by_database(self):
        self.prepare()
        with self.assertRaises(IntegrityError), transaction.atomic():
            PostingPurchase.objects.update(published_at=timezone.now())

    def test_paid_publication_failure_is_recoverable_without_second_charge(self):
        purchase, _ = self.paid_post(failure=True)
        self.assertIsNone(purchase.published_at)
        self.assertEqual(purchase.reconciliation_reason, 'PUBLICATION_REVIEW_REQUIRED')
        result = self.client.post(self.path + str(purchase.pk) + '/recover-publication/',
                                 {'reviewed_policy_hash': purchase.policy_hash}, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.data['publication_state'], 'published')
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.provider_create.assert_called_once()

    def test_refund_instruction_is_durable_before_provider_and_blocks_publication(self):
        purchase, _ = self.paid_post(failure=True)
        with patch('billing.recruitment_refunds.stripe.Refund.create') as provider:
            instruction = self.prepare_refund(purchase)
            provider.assert_not_called()
        self.assertEqual(instruction.amount_cents, 8000)
        self.assertEqual(recover_paid_postings(), 0)
        publish_paid_purchase(purchase.pk)
        purchase.refresh_from_db()
        self.assertIsNone(purchase.published_shift_id)
        self.assertEqual(purchase.reconciliation_reason, 'PUBLICATION_REFUND_PENDING')

    def test_refund_lost_response_uses_same_parameters_key_and_reconciles_once(self):
        purchase, _ = self.paid_post(failure=True)
        instruction = self.prepare_refund(purchase)
        response = self.provider_refund(instruction)
        with patch('billing.recruitment_refunds.stripe.Refund.create',
                   side_effect=[TimeoutError('Synthetic lost refund response'), response]) as provider:
            first = self.submit_refund(purchase, instruction)
            self.assertEqual(first.status_code, 503, first.data)
            instruction.refresh_from_db()
            self.assertEqual(instruction.state, 'unknown')
            second = self.submit_refund(purchase, instruction)
            self.assertEqual(second.status_code, 200, second.data)
            self.assertEqual(provider.call_args_list[0], provider.call_args_list[1])
        purchase.refresh_from_db()
        self.assertEqual(second.data['payment_state'], 'refunded')
        self.assertEqual(purchase.payment.status, 'refunded')
        self.assertEqual(purchase.payment.refunded_amount_aud, Decimal('80'))
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.assertFalse(Shift.objects.exists())

    def test_refund_request_identity_is_never_acknowledged_as_an_unrecorded_alias(self):
        first, _ = self.paid_post(failure=True)
        first_body = self.refund_command(first)
        original = self.prepare_refund(first, first_body)
        alias = str(uuid4())
        denied = self.client.post(self.path + str(first.pk) + '/refund/',
            {**first_body, 'request_key': alias}, format='json')
        self.assertEqual(denied.status_code, 409, denied.data)
        self.assertEqual(str(denied.data['code']), 'POSTING_REFUND_ALREADY_RECORDED')
        self.assertEqual(self.prepare_refund(first, first_body).pk, original.pk)
        self.draft = ShiftPostingDraft.objects.create(user=self.owner, pharmacy=self.pharmacy,
            payload=deepcopy(self.draft.payload))
        second, _ = self.paid_post(failure=True)
        second_instruction = self.prepare_refund(second, self.refund_command(second, request_key=alias))
        self.assertNotEqual(second_instruction.pk, original.pk)
        denied = self.client.post(self.path + str(second.pk) + '/refund/',
            self.refund_command(second, request_key=first_body['request_key']), format='json')
        self.assertEqual(denied.status_code, 409, denied.data)
        self.assertEqual(str(denied.data['code']), 'POSTING_REFUND_REQUEST_REUSED')
        self.assertEqual(PostingPublicationRefund.objects.count(), 2)

    def test_unknown_refund_instruction_is_a_controlled_conflict_without_provider_io(self):
        purchase, _ = self.paid_post(failure=True)
        self.prepare_refund(purchase)
        with patch('billing.recruitment_refunds.stripe.Refund.create') as provider:
            result = self.client.post(self.path + str(purchase.pk) + '/refund/submit/',
                                     {'refund_id': str(uuid4())}, format='json')
        self.assertEqual(result.status_code, 409, result.data)
        provider.assert_not_called()

    def test_signed_refund_callback_wrong_amount_is_rejected_and_duplicate_success_is_idempotent(self):
        purchase, _ = self.paid_post(failure=True)
        instruction = self.prepare_refund(purchase)
        invalid = self.send('refund.updated', self.provider_refund(instruction, amount=7900))
        self.assertEqual(invalid.status_code, 500)
        purchase.payment.refresh_from_db()
        self.assertEqual(purchase.payment.refunded_amount_aud, Decimal('0'))
        for _ in range(2):
            result = self.send('refund.updated', self.provider_refund(instruction))
            self.assertEqual(result.status_code, 200)
        instruction.refresh_from_db()
        self.assertEqual(instruction.state, 'succeeded')
        self.assertEqual(PostingPublicationRefund.objects.count(), 1)

    def test_no_candidate_failure_cannot_refund_a_published_advertisement(self):
        purchase, _ = self.paid_post()
        result = self.client.post(self.path + str(purchase.pk) + '/refund/', self.refund_command(purchase), format='json')
        self.assertEqual(result.status_code, 409, result.data)
        self.assertFalse(PostingPublicationRefund.objects.exists())

    def test_refund_authorization_and_live_collection_are_separate(self):
        purchase, _ = self.paid_post(failure=True)
        outsider = client_for(make_user('OWNER'))
        response = outsider.post(self.path + str(purchase.pk) + '/refund/', self.refund_command(purchase), format='json')
        self.assertEqual(response.status_code, 403)
        with override_settings(STRIPE_SECRET_KEY='sk_live_' + 'a' * 32,
                               BILLING_LIVE_POSTING_PURCHASE_ENABLED=True, BILLING_LIVE_POSTING_REFUND_ENABLED=False):
            response = self.client.post(self.path + str(purchase.pk) + '/refund/', self.refund_command(purchase), format='json')
            self.assertEqual(response.status_code, 503, response.data)
        self.assertFalse(PostingPublicationRefund.objects.exists())
