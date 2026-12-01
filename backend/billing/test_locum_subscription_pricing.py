"""Approved 50% schedule, incremental coverage and explicit zero confirmation."""
from datetime import time, timedelta
from decimal import Decimal

from django.test import TestCase, override_settings
from django.utils import timezone
from django.core.exceptions import ValidationError as DjangoValidationError

from billing.checkout_prices import locum_booking_fee_cents
from billing.models import FulfillmentCheckout, LocumFeeConfirmation, OwnerSubscription, ShiftPayment
from billing import test_fulfillment_fee_preview as preview_fixtures
from billing import test_posted_booking_policy as posted_fixtures
from shifts.models import ShiftOffer, ShiftSlot


class SubscriberScheduleTests(TestCase):
    def test_half_price_schedule_is_exact_integer_cents_at_every_boundary(self):
        for days, standard in ((1, 3000), (2, 5000), (3, 7000), (10, 21000), (1000, 2001000)):
            with self.subTest(days=days):
                self.assertEqual(locum_booking_fee_cents(days), standard)
                self.assertEqual(locum_booking_fee_cents(days, is_subscriber=True), standard // 2)


@override_settings(STRIPE_WEBHOOK_SECRET='whsec-disposable-posted-booking')
class IncrementalLocumFeeTests(TestCase):
    setUp = posted_fixtures.PostedBookingPolicyTests.setUp
    terms = posted_fixtures.PostedBookingPolicyTests.terms
    next_slot = posted_fixtures.PostedBookingPolicyTests.next_slot
    competing_offer = posted_fixtures.PostedBookingPolicyTests.competing_offer
    checkout_for = posted_fixtures.PostedBookingPolicyTests.checkout_for
    paid = posted_fixtures.PostedBookingPolicyTests.paid
    payload = preview_fixtures.FulfillmentFeePreviewTests.payload
    preview = preview_fixtures.FulfillmentFeePreviewTests.preview

    def additional(self, *, same_day=False):
        slot = (ShiftSlot.objects.create(shift=self.shift, date=self.slot.date,
                start_time=time(18), end_time=time(21), rate='70.00') if same_day else self.next_slot())
        return self.terms(ShiftOffer.objects.create(shift=self.shift, slot=slot, user=self.worker,
            status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT), slot)

    def initial_paid(self):
        attempt = self.checkout_for(self.offer, session_id='cs_incremental_first')
        self.paid(attempt, intent='pi_incremental_first')
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED)
        return attempt

    def test_split_subscriber_offers_use_one_unique_day_schedule(self):
        OwnerSubscription.objects.create(owner=self.owner, status='active', stripe_subscription_id='sub_incremental')
        other = self.additional()
        self.assertEqual(self.preview(self.offer, other).data['amount_cents'], 2500)

    def test_low_rate_unconfirmed_terms_are_refused_before_provider_payment(self):
        self.offer.engagement_terms_snapshot['occurrences'][0]['agreed_rate'] = '49.99'
        self.offer.save(update_fields=['engagement_terms_snapshot'])
        for url in (self.url, self.url.rstrip('/') + '/preview/'):
            with self.subTest(url=url):
                response = self.client.post(url, self.payload(self.offer), format='json')
                self.assertEqual(response.status_code, 400, response.data)
                self.assertIn('50.00', str(response.data))
        self.checkout.assert_not_called()
        self.assertFalse(FulfillmentCheckout.objects.exists())

    def test_finalization_replay_does_not_reprice_an_old_confirmed_rate(self):
        self.initial_paid()
        from shifts.finalize import finalize_shift_offer
        assignment = self.shift.slot_assignments.get()
        assignment.unit_rate = Decimal('49.99')
        assignment.save(update_fields=['unit_rate'])
        finalize_shift_offer(self.offer)
        assignment.refresh_from_db()
        self.assertEqual(assignment.unit_rate, Decimal('49.99'))

    def test_later_booking_adds_only_the_marginal_day_and_freezes_history(self):
        first = self.initial_paid()
        other = self.additional()
        response = self.preview(other)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['amount_cents'], 2000)
        second = self.checkout_for(other, session_id='cs_incremental_second')
        snapshot = second.parameters['locum_fee_snapshot']
        self.assertEqual(snapshot['gross_cents'], 2000)
        self.assertEqual(snapshot['workers'][0]['prior_dates'], [str(self.slot.date)])
        self.assertEqual(snapshot['workers'][0]['new_dates'], [str(other.slot.date)])
        first.refresh_from_db()
        self.assertEqual(first.expected_amount_cents, 3000)
        self.assertNotIn('locum_fee_snapshot', self.checkout.call_args.kwargs)

    def test_current_subscriber_tier_only_prices_the_new_marginal_day(self):
        first = self.initial_paid()
        OwnerSubscription.objects.create(owner=self.owner, status='active', stripe_subscription_id='sub_after_first')
        other = self.additional()
        self.assertEqual(self.preview(other).data['amount_cents'], 1000)
        second = self.checkout_for(other, session_id='cs_incremental_subscriber')
        self.assertEqual(second.expected_amount_cents, 1000)
        self.assertTrue(second.parameters['locum_fee_snapshot']['subscriber']['eligible'])
        first.refresh_from_db()
        self.assertEqual(first.expected_amount_cents, 3000)

    def test_paid_period_and_existing_renewal_grace_keep_the_half_schedule(self):
        from billing.models import SubscriptionRenewalGrace
        subscription = OwnerSubscription.objects.create(owner=self.owner, status='canceled',
            stripe_subscription_id='sub_period_retained', current_period_end=timezone.now() + timedelta(days=1))
        self.assertEqual(self.preview().data['amount_cents'], 1500)
        subscription.current_period_end = timezone.now() - timedelta(seconds=1)
        subscription.save()
        self.assertEqual(self.preview().data['amount_cents'], 3000)
        grace = SubscriptionRenewalGrace.objects.create(subscription=subscription, component='base',
            provider_subscription_id=subscription.stripe_subscription_id, invoice_id='in_retained_grace',
            due_at=timezone.now() - timedelta(days=1), grace_until=timezone.now() + timedelta(days=6))
        self.assertEqual(self.preview().data['amount_cents'], 1500)
        grace.grace_until = timezone.now() - timedelta(seconds=1)
        grace.save()
        self.assertEqual(self.preview().data['amount_cents'], 3000)

    def test_completed_or_released_assignment_does_not_reset_booking_history(self):
        self.initial_paid()
        from django.utils import timezone
        self.shift.slot_assignments.update(cover_released_at=timezone.now())
        self.offer.status = ShiftOffer.Status.EXPIRED
        self.offer.save(update_fields=['status'])
        self.assertEqual(self.preview(self.additional()).data['amount_cents'], 2000)

    def test_same_day_addition_requires_explicit_confirmation_and_has_one_nonmoney_receipt(self):
        self.initial_paid()
        other = self.additional(same_day=True)
        response = self.preview(other)
        self.assertEqual(response.data, {'free': True, 'confirmation_method': 'covered_days',
            'currency': 'AUD', 'amount_cents': 0})
        no_consent = self.client.post(self.url, self.payload(other), format='json')
        self.assertEqual(no_consent.status_code, 400, no_consent.data)
        self.assertFalse(LocumFeeConfirmation.objects.exists())
        confirmed = self.client.post(self.url, self.payload(other, confirmation_method='covered_days'), format='json')
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        self.assertEqual(confirmed.data['confirmation_method'], 'covered_days')
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.assertEqual(FulfillmentCheckout.objects.count(), 1)
        self.assertEqual(LocumFeeConfirmation.objects.count(), 1)
        receipt = LocumFeeConfirmation.objects.get()
        self.assertEqual(receipt.snapshot['gross_cents'], 0)
        replay = self.client.post(self.url, self.payload(other, confirmation_method='covered_days'), format='json')
        self.assertEqual(replay.status_code, 200, replay.data)
        self.assertEqual(replay.data['confirmation_receipt_id'], str(receipt.pk))
        self.assertEqual(self.shift.slot_assignments.count(), 2)
        original = receipt.snapshot
        receipt.snapshot = {'gross_cents': 9000}
        with self.assertRaises(DjangoValidationError):
            receipt.save()
        with self.assertRaises(DjangoValidationError):
            LocumFeeConfirmation.objects.filter(pk=receipt.pk).update(snapshot={})
        receipt.refresh_from_db()
        self.assertEqual(receipt.snapshot, original)

    def test_covered_day_cannot_spend_pills_and_is_projected_as_explicit_confirmation(self):
        self.initial_paid()
        other = self.additional(same_day=True)
        self.shift.payment_status = 'PENDING'
        self.shift.save(update_fields=['payment_status'])
        from rewards.models import PillLedgerEntry
        from rewards.services import get_pill_balance
        PillLedgerEntry.objects.create(user=self.owner, entry_type='ADJUSTMENT', source='MANUAL',
            delta=1000, balance_after=1000, idempotency_key='locum-prior-day-credit')
        response = self.client.post('/api/v1/pill-rewards/pay-shift/',
            {'shift_id': self.shift.pk, **self.payload(other)}, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('without spending Pills', str(response.data))
        self.assertEqual(get_pill_balance(self.owner), 1000)
        self.assertEqual(self.shift.slot_assignments.count(), 1)
        listing = self.client.get(f'/api/v1/shifts/{self.shift.pk}/')
        self.assertEqual(listing.status_code, 200, listing.data)
        self.assertEqual(listing.data['payment_options'][0]['confirmation_method'], 'covered_days')

    def test_partial_refund_never_invents_covered_days(self):
        first = self.initial_paid()
        first.refresh_from_db()
        payment = first.payment
        payment.status = 'partially_refunded'
        payment.refunded_amount_aud = Decimal('10.00')
        payment.save()
        response = self.preview(self.additional())
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(response.data['code'], 'locum_fee_history_review_required')

    def test_pending_disjoint_same_worker_checkout_cannot_charge_the_first_day_twice(self):
        first = self.checkout_for(self.offer, session_id='cs_first_pending')
        other = self.additional()
        refused = self.client.post(self.url, self.payload(other), format='json')
        self.assertEqual(refused.status_code, 409, refused.data)
        self.assertEqual(refused.data['code'], 'locum_worker_checkout_in_progress')
        self.assertEqual(FulfillmentCheckout.objects.count(), 1)
        retry = self.client.post(self.url, self.payload(self.offer), format='json')
        self.assertEqual(retry.status_code, 200, retry.data)
        self.assertEqual(retry.data['checkout_id'], str(first.pk))

    def test_unchanged_retry_keeps_its_frozen_fee_after_subscription_changes(self):
        first = self.checkout_for(self.offer, session_id='cs_freeze_price')
        OwnerSubscription.objects.create(owner=self.owner, status='active', stripe_subscription_id='sub_after_prepare')
        retry = self.client.post(self.url, self.payload(self.offer), format='json')
        self.assertEqual(retry.status_code, 200, retry.data)
        self.assertEqual(retry.data['checkout_id'], str(first.pk))
        first.refresh_from_db()
        self.assertEqual(first.expected_amount_cents, 3000)
        self.assertFalse(first.parameters['locum_fee_snapshot']['subscriber']['eligible'])
