"""A read-only fee review and the locked charge share the same accepted cents."""
from datetime import timedelta

from django.test import TestCase
from django.urls import reverse
from django.utils import timezone

from billing.models import FulfillmentCheckout, FulfillmentReservation, OwnerSubscription, PostedTrialUsage, ShiftPayment
from billing import test_posted_booking_policy as fixtures
from client_profile.characterization_support import client_for
from shifts.models import ShiftOffer


class FulfillmentFeePreviewTests(TestCase):
    setUp = fixtures.PostedBookingPolicyTests.setUp
    terms = fixtures.PostedBookingPolicyTests.terms
    next_slot = fixtures.PostedBookingPolicyTests.next_slot
    competing_offer = fixtures.PostedBookingPolicyTests.competing_offer

    def payload(self, *offers, **extra):
        offers = offers or (self.offer,)
        return {'offer_ids': [offer.pk for offer in offers], 'occurrence_ids': {
            str(offer.pk): offer.engagement_terms_snapshot['booking_occurrence_ids'] for offer in offers}, **extra}

    def preview(self, *offers):
        return self.client.post(reverse('api_v1:billing:preview_fulfillment', args=[self.shift.pk]),
            self.payload(*offers), format='json')

    def test_review_is_read_only_and_paid_amount_is_exact(self):
        second = self.next_slot()
        self.shift.single_user_only = True; self.shift.save()
        self.offer.slot = None; self.offer.save(); self.terms(self.offer, self.slot, second)
        response = self.preview()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data, {'free': False, 'currency': 'AUD', 'amount_cents': 5000, 'confirmation_method': None})
        for model in (FulfillmentCheckout, FulfillmentReservation, PostedTrialUsage, ShiftPayment):
            self.assertFalse(model.objects.exists())
        self.assertFalse(self.shift.slot_assignments.exists())
        self.checkout.assert_not_called(); self.invoice_account_read.assert_not_called()
        self.assertIn('no-store', response['Cache-Control'])
        paid = self.client.post(self.url, self.payload(quoted_amount_cents=5000), format='json')
        self.assertEqual(paid.status_code, 200, paid.data)
        attempt = FulfillmentCheckout.objects.get()
        self.assertEqual(attempt.expected_amount_cents, 5000)
        self.assertNotIn('quoted_amount_cents', self.checkout.call_args.kwargs)
        self.assertNotIn('canonical_fee', self.checkout.call_args.kwargs)

    def test_two_workers_keep_two_booking_fees(self):
        other = self.competing_offer(self.next_slot())
        self.assertEqual(self.preview(self.offer, other).data['amount_cents'], 6000)

    def test_same_worker_separate_offers_are_one_per_post_day_schedule(self):
        other = self.competing_offer(self.next_slot())
        other.user = self.worker; other.save()
        self.assertEqual(self.preview(self.offer, other).data['amount_cents'], 5000)

    def test_subscriber_existing_price_is_preserved_and_stale_quote_cannot_charge(self):
        quoted = self.preview().data['amount_cents']
        self.assertEqual(quoted, 3000)
        OwnerSubscription.objects.create(owner=self.owner, status='active', stripe_subscription_id='sub_quote_active')
        self.assertEqual(self.preview().data['amount_cents'], 1500)
        changed = self.client.post(self.url, self.payload(quoted_amount_cents=quoted), format='json')
        self.assertEqual(changed.status_code, 409, changed.data)
        self.assertEqual(changed.data['code'], 'booking_fee_changed')
        self.assertFalse(FulfillmentCheckout.objects.exists()); self.checkout.assert_not_called()
        accepted = self.client.post(self.url, self.payload(quoted_amount_cents=1500), format='json')
        self.assertEqual(accepted.status_code, 200, accepted.data)
        self.assertEqual(FulfillmentCheckout.objects.get().expected_amount_cents, 1500)

    def test_trial_preview_does_not_consume_days_or_replace_explicit_confirmation(self):
        self.owner.date_joined = timezone.now() - timedelta(days=1); self.owner.save()
        response = self.preview()
        self.assertEqual(response.data, {'free': True, 'currency': 'AUD', 'amount_cents': 0, 'confirmation_method': 'trial'})
        self.assertFalse(PostedTrialUsage.objects.exists())
        refused = self.client.post(self.url, self.payload(quoted_amount_cents=0), format='json')
        self.assertEqual(refused.status_code, 400, refused.data)
        self.assertEqual(refused.data['code'], 'explicit_booking_confirmation_required')
        self.offer.refresh_from_db(); self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.checkout.assert_not_called()

    def test_quote_authority_dates_and_deadline_are_rechecked(self):
        url = reverse('api_v1:billing:preview_fulfillment', args=[self.shift.pk])
        self.assertEqual(client_for(self.worker).post(url, self.payload(), format='json').status_code, 403)
        wrong = self.payload(occurrence_ids={str(self.offer.pk): ['foreign:2026-12-01']})
        self.assertEqual(self.client.post(url, wrong, format='json').status_code, 400)
        self.offer.pay_by_at = timezone.now() - timedelta(seconds=1); self.offer.save()
        self.assertEqual(self.preview().status_code, 409)
        self.checkout.assert_not_called()

    def test_invalid_quote_amount_never_creates_payment(self):
        for amount in ('3000', True, -1, 30.5):
            with self.subTest(amount=amount):
                response = self.client.post(self.url, self.payload(quoted_amount_cents=amount), format='json')
                self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(FulfillmentCheckout.objects.exists()); self.checkout.assert_not_called()
