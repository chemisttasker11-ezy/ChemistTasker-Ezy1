"""Synthetic existing booking routes, with the GM15-47 capability explicitly enabled."""
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from billing import test_posted_booking_policy as fixtures
from billing.models import FulfillmentCheckout, FulfillmentReservation, PostedTrialUsage, ShiftPayment
from billing.test_booking_terms_assent import _DOCUMENTS
from client_profile.characterization_support import client_for
from invoicing.services import _internal_invoice_source_snapshot
from rewards.models import PillLedgerEntry
from rewards.services import get_shift_post_pill_cost
from shifts.cancellation_agreement import record_worker_cancellation_consent, worker_cancellation_review
from shifts.engagement import freeze_accepted_terms
from shifts.models import BookingCancellationConsent
from shifts.pharmacy_changes import booking_site
from worker_finance.services import _source_snapshot


@override_settings(BOOKING_CANCELLATION_CONSENT_ENABLED=True)
class ManagerCancellationAgreementIntegrationTests(TestCase):
    setUp = fixtures.PostedBookingPolicyTests.setUp
    terms = fixtures.PostedBookingPolicyTests.terms
    next_slot = fixtures.PostedBookingPolicyTests.next_slot
    paid = fixtures.PostedBookingPolicyTests.paid

    def selection(self, **extra):
        return {'offer_ids': [self.offer.pk], 'occurrence_ids': {
            str(self.offer.pk): self.offer.engagement_terms_snapshot['booking_occurrence_ids'],
        }, **extra}

    def accepted_worker_review(self):
        terms = {**self.offer.engagement_terms_snapshot,
                 'acceptance_required': True, 'booking_source': 'PUBLIC',
                 'worker_id': self.worker.pk, 'shift_id': self.shift.pk, 'pharmacy_id': self.pharmacy.pk}
        review = worker_cancellation_review(shift=self.shift, offer_id=self.offer.pk, terms=terms)
        evidence = record_worker_cancellation_consent(shift=self.shift, offer_id=self.offer.pk, terms=terms,
            data={'terms_version': review['terms_version'], 'cancellation_policy_accepted': True})
        self.offer.engagement_terms_snapshot, self.offer.engagement_terms_accepted_at = freeze_accepted_terms(
            terms=evidence, user=self.worker,
        )
        self.offer.payment_due_at = timezone.now() + timedelta(hours=2)
        self.offer.save(update_fields=['engagement_terms_snapshot', 'engagement_terms_accepted_at', 'payment_due_at'])

    def preview(self):
        return self.client.post(reverse('api_v1:billing:preview_fulfillment', args=[self.shift.pk]),
                                self.selection(), format='json')

    def pills(self, *, review=False, client=None, **extra):
        tail = 'cancellation-review/' if review else ''
        return (client or self.client).post(f'/api/v1/pill-rewards/pay-shift/{tail}',
                                           self.selection(shift_id=self.shift.pk, **extra), format='json')

    @staticmethod
    def reviewed(envelope):
        return {'cancellation_policy_accepted': True, 'cancellation_agreement_token': envelope['token']}

    def assert_no_state_created(self):
        for model in (BookingCancellationConsent, FulfillmentCheckout, FulfillmentReservation, PostedTrialUsage, ShiftPayment):
            self.assertFalse(model.objects.exists())
        self.assertFalse(self.shift.slot_assignments.exists())
        self.assertFalse(PillLedgerEntry.objects.filter(entry_type='SPEND').exists())
        self.checkout.assert_not_called()

    def test_card_review_and_state_share_exact_terms_without_gateway_evidence_leak(self):
        self.accepted_worker_review()
        review = self.preview()
        self.assertEqual(review.status_code, 200, review.data)
        cancellation = review.data['cancellation_agreement']
        self.assertEqual(cancellation['status'], 'ready')
        self.assertEqual(cancellation['policy'], self.offer.engagement_terms_snapshot['cancellation_compensation'])
        rejected = self.client.post(self.url, self.selection(), format='json')
        self.assertEqual((rejected.status_code, rejected.data['code']), (400, 'cancellation_agreement_required'))
        self.assert_no_state_created()
        with patch('shifts.cancellation_agreement.persist_manager_cancellation_consent',
                   side_effect=ValidationError({'detail': 'Synthetic receipt rejection.'})):
            rollback = self.client.post(self.url, self.selection(**self.reviewed(cancellation)), format='json')
        self.assertEqual(rollback.status_code, 400, rollback.data)
        self.assert_no_state_created()
        paid = self.client.post(self.url, self.selection(**self.reviewed(cancellation)), format='json')
        self.assertEqual(paid.status_code, 200, paid.data)
        attempt = FulfillmentCheckout.objects.get()
        receipt = BookingCancellationConsent.objects.get()
        self.assertEqual(receipt.operation_key, f'card:{attempt.pk}')
        self.assertEqual(receipt.snapshot['tender'], 'card')
        self.assertEqual(receipt.snapshot['policy'], cancellation['policy'])
        self.assertIsNotNone(attempt.parameters.get('d02_payment_due_at'))
        self.assertNotIn('cancellation_agreement_token', str(self.checkout.call_args.kwargs))
        self.assertNotIn(cancellation['token'], str(attempt.parameters))
        retry = self.client.post(self.url, self.selection(), format='json')
        self.assertEqual(retry.status_code, 200, retry.data)
        self.assertEqual(retry.data['checkout_id'], paid.data['checkout_id'])
        self.assertEqual(BookingCancellationConsent.objects.count(), 1)
        self.checkout.assert_called_once()

    def test_original_dates_remain_bookable_with_exact_proof_while_reduction_is_pending(self):
        later = self.next_slot()
        self.shift.single_user_only = True
        self.shift.save(update_fields=['single_user_only'])
        self.offer.slot = None
        self.offer.save(update_fields=['slot'])
        self.terms(self.offer, self.slot, later)
        self.accepted_worker_review()
        frozen = self.offer.engagement_terms_snapshot
        original_dates = sorted(frozen['booking_occurrence_ids'])
        reduced_id = f'{later.pk}:{later.date}'
        base = f'/api/v1/shift-offers/{self.offer.pk}'
        proposed = self.client.post(f'{base}/propose-reduced-dates/',
                                    {'occurrence_ids': [reduced_id]}, format='json')
        self.assertEqual(proposed.status_code, 200, proposed.data)
        proposal_version = proposed.data['reduced_date_proposal']['version']

        preview = self.preview()
        self.assertEqual(preview.status_code, 200, preview.data)
        review = preview.data['cancellation_agreement']
        self.assertEqual(review['status'], 'ready')
        reduced = self.client.post(self.url, self.selection(
            occurrence_ids={str(self.offer.pk): [reduced_id]}, **self.reviewed(review),
        ), format='json')
        self.assertEqual((reduced.status_code, reduced.data['code']), (400, 'worker_date_consent_required'))
        self.assert_no_state_created()

        opened = self.client.post(self.url, self.selection(**self.reviewed(review)), format='json')
        self.assertEqual(opened.status_code, 200, opened.data)
        attempt = FulfillmentCheckout.objects.get(pk=opened.data['checkout_id'])
        receipt = BookingCancellationConsent.objects.get(operation_key=f'card:{attempt.pk}')
        self.assertEqual(receipt.snapshot['offers'][0]['occurrence_ids'], original_dates)
        self.paid(attempt, intent='pi_original_dates_canonical')
        self.paid(attempt, intent='pi_original_dates_canonical')
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.engagement_terms_snapshot, frozen)
        self.assertEqual(self.offer.reduced_date_proposal, {})
        self.assertEqual(BookingCancellationConsent.objects.count(), 1)
        self.assertCountEqual(self.shift.slot_assignments.values_list('slot_id', flat=True),
                              [self.slot.pk, later.pk])
        stale = client_for(self.worker).post(f'{base}/decide-reduced-dates/',
            {'version': proposal_version, 'decision': 'accept'}, format='json')
        self.assertEqual(stale.status_code, 400, stale.data)

    @override_settings(BOOKING_TERMS_AGREEMENT_TEST_DOCUMENTS=_DOCUMENTS)
    def test_owner_card_requires_both_exact_assents_before_gateway_and_persists_each_once(self):
        self.accepted_worker_review()
        preview = self.preview()
        self.assertEqual(preview.status_code, 200, preview.data)
        fee = preview.data['booking_agreement']
        policy = preview.data['cancellation_agreement']
        self.assertEqual(fee['documents'], _DOCUMENTS)
        self.assertEqual(policy['status'], 'ready')
        self.assertNotEqual(fee['token'], policy['token'])
        self.assert_no_state_created()

        fee_only = {'accept_booking_agreement': True, 'booking_agreement_token': fee['token']}
        policy_only = self.reviewed(policy)
        for supplied, code in (
            (fee_only, 'cancellation_agreement_required'),
            (policy_only, 'booking_agreement_required'),
            ({**policy_only, **fee_only, 'booking_agreement_token': policy['token']},
             'booking_agreement_required'),
            ({**policy_only, **fee_only, 'cancellation_agreement_token': fee['token']},
             'cancellation_terms_changed'),
        ):
            with self.subTest(code=code):
                denied = self.client.post(self.url, self.selection(**supplied), format='json')
                self.assertEqual((denied.status_code, denied.data['code']), (400, code))
                self.assert_no_state_created()

        opened = self.client.post(self.url, self.selection(**policy_only, **fee_only), format='json')
        self.assertEqual(opened.status_code, 200, opened.data)
        attempt = FulfillmentCheckout.objects.get(pk=opened.data['checkout_id'])
        assent = attempt.parameters['booking_terms_assent']
        self.assertEqual(assent['owner_id'], self.owner.pk)
        self.assertEqual(assent['amount_cents'], attempt.expected_amount_cents)
        receipt = BookingCancellationConsent.objects.get(operation_key=f'card:{attempt.pk}')
        self.assertEqual(receipt.snapshot['policy'], policy['policy'])
        self.assertEqual(receipt.actor_id, self.owner.pk)
        wire = str(self.checkout.call_args.kwargs)
        for secret in (fee['token'], policy['token'], 'booking_terms_assent'):
            self.assertNotIn(secret, wire)

        replay = self.client.post(self.url, self.selection(), format='json')
        self.assertEqual(replay.status_code, 200, replay.data)
        self.assertEqual(replay.data['checkout_id'], str(attempt.pk))
        self.assertEqual(BookingCancellationConsent.objects.count(), 1)
        self.assertEqual(FulfillmentCheckout.objects.count(), 1)
        self.checkout.assert_called_once()

    def test_legacy_checkout_audit_fields_are_not_forwarded_on_recovery(self):
        from billing.checkout_reservations import _create_provider_session

        historic = SimpleNamespace(pk='historic', parameters={
            'mode': 'payment',
            'manager_cancellation_acknowledgements': {'synthetic-private-evidence': True},
        })
        self.assertEqual(_create_provider_session(historic), self.checkout.return_value)
        self.checkout.assert_called_once_with(mode='payment', idempotency_key='shift-fulfillment:historic')

    def test_legacy_accepted_without_issue_is_held_but_already_issued_recovery_is_unchanged(self):
        review = self.preview()
        self.assertEqual(review.status_code, 200, review.data)
        self.assertEqual(review.data['cancellation_agreement']['status'], 'worker_review_required')
        self.assertNotIn('token', review.data['cancellation_agreement'])
        rejected = self.client.post(self.url, self.selection(), format='json')
        self.assertEqual((rejected.status_code, rejected.data['code']), (400, 'worker_cancellation_review_required'))
        self.assert_no_state_created()
        with override_settings(BOOKING_CANCELLATION_CONSENT_ENABLED=False):
            self.assertNotIn('cancellation_agreement', self.preview().data)
            self.assertEqual(self.pills(review=True).status_code, 404)
            paid = self.client.post(self.url, self.selection(), format='json')
        self.assertEqual(paid.status_code, 200, paid.data)
        retry = self.client.post(self.url, self.selection(), format='json')
        self.assertEqual(retry.status_code, 200, retry.data)
        self.assertEqual(retry.data['checkout_id'], paid.data['checkout_id'])
        self.assertFalse(BookingCancellationConsent.objects.exists())
        self.checkout.assert_called_once()

    @patch('billing.posted_trial.is_billing_active', return_value=False)
    def test_fee_waived_confirmation_has_same_policy_and_atomic_receipt(self, inactive):
        self.accepted_worker_review()
        review = self.preview()
        self.assertEqual(review.status_code, 200, review.data)
        self.assertEqual(review.data['confirmation_method'], 'pre_live')
        cancellation = review.data['cancellation_agreement']
        payload = self.selection(confirmation_method='pre_live', **self.reviewed(cancellation))
        denied = self.client.post(self.url, self.selection(confirmation_method='pre_live'), format='json')
        self.assertEqual((denied.status_code, denied.data['code']), (400, 'cancellation_agreement_required'))
        with patch('billing.shift_payments.persist_manager_cancellation_consent',
                   side_effect=ValidationError({'detail': 'Synthetic receipt rejection.'})):
            rollback = self.client.post(self.url, payload, format='json')
        self.assertEqual(rollback.status_code, 400, rollback.data)
        self.assert_no_state_created()
        confirmed = self.client.post(self.url, payload, format='json')
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        receipt = BookingCancellationConsent.objects.get()
        self.assertEqual(receipt.snapshot['tender'], 'pre_live')
        self.assertEqual(receipt.snapshot['policy'], cancellation['policy'])
        assignment = self.shift.slot_assignments.get()
        self.assertEqual(assignment.source_offer_id, self.offer.pk)
        accepted = self.offer.engagement_terms_snapshot
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.engagement_terms_snapshot, accepted)
        self.assertIn('cancellation_policy_worker_consent', accepted)
        expected_terms = {
            key: value for key, value in accepted.items() if key != 'cancellation_policy_worker_consent'
        }
        expected_terms['booking_site'] = booking_site(self.pharmacy)
        self.assertEqual(assignment.engagement_terms_snapshot, expected_terms)
        for snapshot_builder in (_internal_invoice_source_snapshot, _source_snapshot):
            with self.subTest(snapshot_builder=snapshot_builder.__module__):
                [entry] = snapshot_builder([assignment])['accepted_terms']
                self.assertEqual(entry['terms'], expected_terms)
                self.assertEqual(entry['accepted_at'], self.offer.engagement_terms_accepted_at.isoformat())
        retry = self.client.post(self.url, self.selection(confirmation_method='pre_live'), format='json')
        self.assertEqual(retry.status_code, 200, retry.data)
        self.assertTrue(retry.data['replayed'])
        self.assertEqual(BookingCancellationConsent.objects.count(), 1)

    @patch('rewards.views.send_shift_payment_finalized_notifications')
    def test_pills_uses_dedicated_read_only_review_and_not_a_card_token(self, notify):
        self.accepted_worker_review()
        cost = get_shift_post_pill_cost()
        PillLedgerEntry.objects.create(user=self.owner, entry_type='EARN', source='MANUAL', delta=cost,
                                      balance_after=cost, idempotency_key='synthetic-gm15-47-credit')
        self.assertEqual(self.pills(review=True, client=client_for(self.worker)).status_code, 403)
        preview = self.pills(review=True)
        self.assertEqual(preview.status_code, 200, preview.data)
        self.assertIn('no-store', preview['Cache-Control'])
        self.assertEqual(set(preview.data), {'cancellation_agreement'})
        cancellation = preview.data['cancellation_agreement']
        self.assertEqual(cancellation['status'], 'ready')
        card_review = self.preview().data['cancellation_agreement']
        self.assertEqual(card_review['policy'], cancellation['policy'])
        wrong = self.pills(**self.reviewed(card_review))
        self.assertEqual((wrong.status_code, wrong.data['code']), (400, 'cancellation_terms_changed'))
        self.assert_no_state_created()
        with patch('shifts.cancellation_agreement.persist_manager_cancellation_consent',
                   side_effect=ValidationError({'detail': 'Synthetic receipt rejection.'})):
            rollback = self.pills(**self.reviewed(cancellation))
        self.assertEqual(rollback.status_code, 400, rollback.data)
        self.assert_no_state_created()
        response = self.pills(**self.reviewed(cancellation))
        self.assertEqual(response.status_code, 200, response.data)
        receipt = BookingCancellationConsent.objects.get()
        self.assertEqual(receipt.snapshot['tender'], 'pills')
        self.assertEqual(receipt.snapshot['policy'], cancellation['policy'])
        self.assertEqual(PillLedgerEntry.objects.filter(entry_type='SPEND').count(), 1)
        retry = self.pills()
        self.assertEqual(retry.status_code, 200, retry.data)
        self.assertEqual(BookingCancellationConsent.objects.count(), 1)
        notify.assert_called_once()
        self.checkout.assert_not_called()

    def test_exact_options_show_capability_only_to_current_manager(self):
        self.accepted_worker_review()
        url = f'/api/v1/shifts/{self.shift.pk}/'
        manager = self.client.get(url)
        self.assertEqual(manager.status_code, 200, manager.data)
        self.assertIs(manager.data['payment_options'][0]['cancellation_agreement_review_required'], True)
        worker = client_for(self.worker).get(url)
        self.assertEqual(worker.status_code, 200, worker.data)
        self.assertNotIn('cancellation_agreement_review_required', worker.data['payment_options'][0])
        with override_settings(BOOKING_CANCELLATION_CONSENT_ENABLED=False):
            manager = self.client.get(url)
            self.assertNotIn('cancellation_agreement_review_required', manager.data['payment_options'][0])
