"""Test-only pharmacy-owner assent; no live pricing or authority changes."""
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.utils import timezone

from billing.models import FulfillmentCheckout, FulfillmentReservation, OwnerSubscription
from billing import test_fulfillment_fee_preview as fixtures
from client_profile.characterization_support import client_for, make_owner_with_pharmacy
from organizations.models import PharmacyAdmin

_DOCUMENTS = {
    'booking_payment': {'version': 'synthetic-payment-1', 'text': 'Synthetic QA payment example only.'},
    'cancellation': {'version': 'synthetic-cancellation-1', 'text': 'Synthetic QA cancellation example only.'},
}


@override_settings(BOOKING_TERMS_AGREEMENT_TEST_DOCUMENTS=_DOCUMENTS)
class BookingTermsAssentTests(TestCase):
    setUp = fixtures.FulfillmentFeePreviewTests.setUp
    terms = fixtures.FulfillmentFeePreviewTests.terms
    payload = fixtures.FulfillmentFeePreviewTests.payload
    preview = fixtures.FulfillmentFeePreviewTests.preview
    next_slot = fixtures.FulfillmentFeePreviewTests.next_slot
    competing_offer = fixtures.FulfillmentFeePreviewTests.competing_offer

    def agreement(self):
        preview = self.preview()
        self.assertEqual(preview.status_code, 200, preview.data)
        return preview.data['booking_agreement']

    def pay(self, acceptance=None, *offers, client=None, amount=3000, ack=True):
        assent = {} if acceptance is None else {
            'booking_agreement_token': acceptance['token'],
            'accept_booking_agreement': ack,
        }
        return (client or self.client).post(
            self.url, self.payload(*offers, quoted_amount_cents=amount, **assent), format='json',
        )

    def test_explicit_assent_is_read_only_until_durable_checkout_and_never_sent_to_provider(self):
        agreement = self.agreement()
        self.assertEqual(agreement['documents'], _DOCUMENTS)
        self.assertFalse(FulfillmentCheckout.objects.exists())
        for no_ack in (None, False, 'true', 1):
            with self.subTest(ack=no_ack):
                response = self.pay(agreement, ack=no_ack)
                self.assertEqual(response.status_code, 400, response.data)
                self.assertEqual(response.data['code'], 'booking_agreement_required')
        self.assertFalse(FulfillmentCheckout.objects.exists())
        self.checkout.assert_not_called()

        before = timezone.now()
        response = self.pay(agreement)
        self.assertEqual(response.status_code, 200, response.data)
        attempt = FulfillmentCheckout.objects.get(pk=response.data['checkout_id'])
        evidence = attempt.parameters['booking_terms_assent']
        for kind, document in _DOCUMENTS.items():
            self.assertEqual(evidence['documents'][kind]['version'], document['version'])
            self.assertEqual(evidence['documents'][kind]['text'], document['text'])
        self.assertGreaterEqual(timezone.datetime.fromisoformat(evidence['accepted_at']), before)
        self.assertEqual(evidence['amount_cents'], 3000)
        self.assertEqual(evidence['owner_id'], self.owner.pk)
        self.assertEqual(evidence['pharmacy_id'], self.shift.pharmacy_id)
        self.assertEqual(evidence['selection_hash'], attempt.parameters['metadata']['fulfillment_selection_hash'])
        self.assertNotIn('booking_terms_assent', self.checkout.call_args.kwargs)
        self.assertNotIn('booking_terms_assent', self.checkout.call_args.kwargs['metadata'])
        self.assertNotIn(agreement['token'], str(attempt.parameters))
        self.assertEqual(self.pay().data['checkout_id'], str(attempt.pk))
        attempt.refresh_from_db()
        self.assertEqual(attempt.parameters['booking_terms_assent'], evidence)
        self.checkout.assert_called_once()

    def test_document_version_or_same_version_text_change_requires_new_review(self):
        agreement = self.agreement()
        for new_document in (
            {**_DOCUMENTS, 'booking_payment': {**_DOCUMENTS['booking_payment'], 'version': 'synthetic-2'}},
            {**_DOCUMENTS, 'cancellation': {**_DOCUMENTS['cancellation'], 'text': 'Different text despite version reuse.'}},
        ):
            with self.override_document(new_document):
                response = self.pay(agreement)
                self.assertEqual(response.status_code, 400, response.data)
                self.assertEqual(response.data['code'], 'booking_agreement_required')
        self.assertFalse(FulfillmentCheckout.objects.exists())
        self.checkout.assert_not_called()

    @staticmethod
    def override_document(document):
        return override_settings(BOOKING_TERMS_AGREEMENT_TEST_DOCUMENTS=document)

    def test_exact_occurrence_and_price_binding(self):
        agreement = self.agreement()
        other = self.competing_offer(self.next_slot())
        for response in (
            self.pay(agreement, other),  # same amount, different work
            self.pay({**agreement, 'token': agreement['token'] + 'changed'}),
        ):
            self.assertEqual(response.status_code, 400, response.data)
            self.assertEqual(response.data['code'], 'booking_agreement_required')
        OwnerSubscription.objects.create(owner=self.owner, status='active', stripe_subscription_id='sub_qa')
        response = self.pay(agreement, amount=1500)
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(response.data['code'], 'booking_agreement_required')
        self.assertFalse(FulfillmentCheckout.objects.exists())
        self.checkout.assert_not_called()

    def test_historical_checkout_replays_after_test_agreement_becomes_available(self):
        with self.override_document(None):
            self.assertNotIn('booking_agreement', self.preview().data)
            started = self.pay()
        self.assertEqual(started.status_code, 200, started.data)
        self.assertEqual(self.pay().data['checkout_id'], started.data['checkout_id'])
        self.assertEqual(FulfillmentCheckout.objects.count(), 1)
        self.assertNotIn('booking_terms_assent', FulfillmentCheckout.objects.get().parameters)
        self.checkout.assert_called_once()

    def test_manager_can_pay_but_cannot_sign_as_owner(self):
        agreement = self.agreement()
        manager, _ = make_owner_with_pharmacy('Unrelated synthetic manager pharmacy')
        admin = PharmacyAdmin.objects.create(user=manager, pharmacy=self.shift.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER, is_active=True)
        client = client_for(manager)
        response = self.pay(agreement, client=client)
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(response.data['code'], 'booking_agreement_inapplicable')
        self.assertFalse(FulfillmentCheckout.objects.exists())
        response = self.pay(client=client)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertNotIn('booking_terms_assent', FulfillmentCheckout.objects.get().parameters)
        admin.is_active = False
        admin.save(update_fields=['is_active'])
        self.assertEqual(self.pay(client=client).status_code, 403)
        self.checkout.assert_called_once()

    def test_reservation_failure_rolls_back_new_attempt_and_assent(self):
        agreement = self.agreement()
        with patch.object(FulfillmentReservation.objects, 'bulk_create', side_effect=RuntimeError('test rollback')):
            self.assertEqual(self.pay(agreement).status_code, 400)
        self.assertFalse(FulfillmentCheckout.objects.exists())
        self.assertFalse(FulfillmentReservation.objects.exists())
        self.checkout.assert_not_called()

    def test_missing_cancellation_document_never_offers_partial_assent(self):
        with self.override_document({'booking_payment': _DOCUMENTS['booking_payment']}):
            self.assertNotIn('booking_agreement', self.preview().data)
            self.assertEqual(self.pay().status_code, 200)
        self.assertNotIn('booking_terms_assent', FulfillmentCheckout.objects.get().parameters)

    @override_settings(BOOKING_CANCELLATION_CONSENT_ENABLED=True)
    def test_existing_two_party_experiment_never_produces_two_prompts(self):
        response = self.preview()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertNotIn('booking_agreement', response.data)
        self.assertIn('cancellation_agreement', response.data)
        self.checkout.assert_not_called()
