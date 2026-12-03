"""Durable checkout ownership through HTTP and signed-payment dispatch boundaries."""
from datetime import datetime, time, timedelta, timezone as utc_timezone
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from billing import tests as fixtures
from billing.models import FulfillmentCheckout, FulfillmentReservation, ShiftPayment
from billing.checkout_reservations import occurrence_keys
from client_profile.characterization_support import client_for, make_user, make_verified_pharmacist
from shifts.models import ShiftOffer, ShiftSlot, ShiftSlotAssignment


@override_settings(STRIPE_WEBHOOK_SECRET="whsec-disposable-reservation")
class CheckoutReservationTests(TestCase):
    def setUp(self):
        fixtures.ShiftFulfillmentCheckoutTests.setUp(self)
        rate = patch('shifts.finalize.get_locked_rate_for_slot', return_value=(Decimal('70'), {}))
        rate.start()
        self.addCleanup(rate.stop)

    def charge(self, offer=None, **extra):
        return self.client.post(self.url, {'offer_ids': [(offer or self.offer).pk], **extra}, format='json')

    def attempt(self):
        return FulfillmentCheckout.objects.get()

    def expire(self, actor=None):
        return client_for(actor or self.owner).post(reverse('api_v1:billing:expire_fulfillment_checkout',
                    args=[self.shift.pk, self.attempt().pk]), {}, format='json')

    def pay(self, *, metadata=None, intent='pi_reserved', session_id='cs_test', currency='aud', amount=3000, completed_at=None):
        session = fixtures._StripeObject(id=session_id, mode='payment', payment_status='paid',
            amount_total=amount, currency=currency, payment_intent=intent,
            metadata=metadata if metadata is not None else self.attempt().parameters['metadata'])
        event = fixtures._StripeObject(id=f'evt_{intent}', type='checkout.session.completed',
                                      created=int(completed_at.timestamp()) if completed_at is not None else None,
                                      data=fixtures._StripeObject(object=session))
        with (patch('billing.stripe_support.stripe.Webhook.construct_event', return_value=event),
              patch('shifts.emails.send_shift_payment_finalized_notifications'),
              patch('notifications.services.notify_users') as alert):
            response = client_for().post(reverse('api_v1:billing:stripe_webhook'), b'{}', content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        return alert

    def test_return_status_is_attempt_scoped_and_requires_committed_booking(self):
        from urllib.parse import parse_qs, urlsplit

        self.assertEqual(self.charge(platform='mobile').status_code, 200)
        attempt = self.attempt()
        for key, expected in (('success_url', 'success'), ('cancel_url', 'cancel')):
            query = parse_qs(urlsplit(attempt.parameters[key]).query)
            self.assertEqual(query['payment'], [expected])
            self.assertEqual(query['checkout_id'], [str(attempt.pk)])
            self.assertEqual(query['shift_id'], [str(self.shift.pk)])
        url = reverse('api_v1:billing:fulfillment_checkout_status', args=[self.shift.pk, attempt.pk])
        self.assertEqual(client_for(self.worker).get(url).status_code, 403)
        wrong_shift = reverse('api_v1:billing:fulfillment_checkout_status', args=[self.shift.pk + 100000, attempt.pk])
        self.assertEqual(self.client.get(wrong_shift).status_code, 404)
        self.assertEqual(self.client.get(url).data['status'], 'pending')
        self.assertEqual(ShiftPayment.objects.count(), 0)
        self.checkout.assert_called_once()
        self.pay()
        response = self.client.get(url)
        self.assertEqual(response.data['status'], 'booked')
        self.assertEqual(response['Cache-Control'], 'no-store')
        ShiftSlotAssignment.objects.filter(source_offer=self.offer).delete()
        self.assertEqual(self.client.get(url).data['status'], 'reconciliation')
        ShiftPayment.objects.update(status='refunded')
        self.assertEqual(self.client.get(url).data['status'], 'refunded')

    def test_return_status_never_claims_failed_selection_is_booked(self):
        self.assertEqual(self.charge().status_code, 200)
        attempt = self.attempt()
        deadline = timezone.now() - timedelta(minutes=1)
        ShiftOffer.objects.filter(pk=self.offer.pk).update(pay_by_at=deadline)
        self.pay(completed_at=deadline + timedelta(seconds=5))
        url = reverse('api_v1:billing:fulfillment_checkout_status', args=[self.shift.pk, attempt.pk])
        self.assertEqual(self.client.get(url).data['status'], 'reconciliation')
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_late_paid_completion_needs_refund_before_expiry_job_runs(self):
        self.assertEqual(self.charge().status_code, 200)
        deadline = timezone.now() - timedelta(minutes=1)
        ShiftOffer.objects.filter(pk=self.offer.pk).update(pay_by_at=deadline)
        self.pay(completed_at=deadline + timedelta(seconds=5))
        payment = ShiftPayment.objects.get()
        self.assertTrue(payment.reconciliation_required)
        self.assertEqual(payment.reconciliation_reason, 'payment_deadline_passed')
        self.assertFalse(ShiftSlotAssignment.objects.filter(source_offer=self.offer).exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.EXPIRED)

    def test_delayed_webhook_still_books_when_checkout_completed_in_time(self):
        self.assertEqual(self.charge().status_code, 200)
        deadline = timezone.now() - timedelta(minutes=1)
        ShiftOffer.objects.filter(pk=self.offer.pk).update(pay_by_at=deadline)
        self.pay(completed_at=deadline - timedelta(seconds=5))
        self.assertFalse(ShiftPayment.objects.get().reconciliation_required)
        self.assertTrue(ShiftSlotAssignment.objects.filter(source_offer=self.offer).exists())

    def test_unknown_provider_outcome_persists_reservation_and_retries_identical_parameters(self):
        def lost_ack(**kwargs):
            self.assertTrue(FulfillmentReservation.objects.filter(active=True).exists())
            raise TimeoutError('provider may have accepted')
        self.checkout.side_effect = lost_ack
        self.assertEqual(self.charge().status_code, 503)
        attempt = self.attempt()
        self.assertEqual(attempt.state, FulfillmentCheckout.State.UNKNOWN)
        first = self.checkout.call_args.kwargs.copy()
        self.assertEqual(self.charge(platform='mobile').status_code, 409)
        self.checkout.side_effect = None
        retry = self.charge()
        self.assertEqual(retry.status_code, 200, retry.data)
        self.assertEqual(first, self.checkout.call_args.kwargs)
        self.assertEqual(FulfillmentCheckout.objects.count(), 1)

    def test_unknown_past_provider_key_retention_requires_reconciliation(self):
        self.checkout.side_effect = TimeoutError('unknown')
        self.assertEqual(self.charge().status_code, 503)
        FulfillmentCheckout.objects.update(created_at=timezone.now() - timedelta(hours=24))
        self.assertEqual(self.charge().status_code, 503)
        self.assertEqual(self.checkout.call_count, 1)

    def test_alternate_candidate_on_same_occurrence_is_reserved(self):
        self.assertEqual(self.charge().status_code, 200)
        competitor = ShiftOffer.objects.create(shift=self.shift, slot=self.slot, user=make_verified_pharmacist(),
                                              status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.assertEqual(self.charge(competitor).status_code, 409)
        self.checkout.assert_called_once()

    def test_disjoint_occurrence_for_different_worker_allows_independent_checkout(self):
        self.assertEqual(self.charge().status_code, 200)
        slot = ShiftSlot.objects.create(shift=self.shift, date=self.slot.date, start_time=time(18), end_time=time(21))
        other = ShiftOffer.objects.create(shift=self.shift, slot=slot, user=make_verified_pharmacist(),
                                         status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.checkout.return_value = fixtures._StripeObject(id='cs_other', url='https://checkout.example.test/other')
        self.assertEqual(self.charge(other).status_code, 200)
        self.assertEqual(FulfillmentCheckout.objects.count(), 2)
        self.assertEqual(len({c.kwargs['idempotency_key'] for c in self.checkout.call_args_list}), 2)

    def test_whole_shift_overlaps_existing_slot_checkout(self):
        self.assertEqual(self.charge().status_code, 200)
        whole = ShiftOffer.objects.create(shift=self.shift, user=self.worker,
                                         status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.assertEqual(self.charge(whole).status_code, 409)

    def test_recurrence_selection_reserves_only_accepted_dates(self):
        self.slot.is_recurring, self.slot.recurring_days = True, list(range(7))
        self.slot.recurring_end_date = self.slot.date + timedelta(days=2)
        self.slot.save()
        self.offer.offered_slot_date = self.slot.date
        self.offer.save()
        self.assertEqual(occurrence_keys(self.offer), {f'{self.shift.pk}:{self.slot.pk}:{self.slot.date}'})
        whole = ShiftOffer.objects.create(shift=self.shift, user=self.worker,
            engagement_terms_snapshot={'occurrences': [{'slot_id': self.slot.pk, 'date': str(self.slot.date)}]})
        self.assertEqual(len(occurrence_keys(whole)), 3)

    def test_expiry_requires_payer_authority_before_contacting_provider(self):
        self.charge()
        with patch('billing.stripe_support.stripe.checkout.Session.retrieve') as retrieve:
            self.assertEqual(self.expire(self.worker).status_code, 403)
        retrieve.assert_not_called()

    def test_payment_deadline_bands_and_start_cap(self):
        from shifts.payment_deadlines import payment_deadline

        reserved = datetime(2026, 12, 1, tzinfo=utc_timezone.utc)
        for start, deadline in ((49, 24), (48, 6), (12, 6), (11, 2), (2, 0.5), (1, 0.5), (0.25, 0.25)):
            with self.subTest(hours_until_start=start):
                self.assertEqual(payment_deadline(reserved, reserved + timedelta(hours=start)),
                                 reserved + timedelta(hours=deadline))

    def test_deadline_expiry_reopens_only_to_existing_audience_and_notifies_once(self):
        from billing.tasks import expire_payment_reservations
        from notifications.models import AlertEvent, Notification
        from shifts.assignment import slot_locked_for_shift_offer
        from shifts.escalation import auto_escalate_due_shifts

        self.shift.visibility = 'LOCUM_CASUAL'
        self.shift.escalation_level = 1
        self.shift.escalate_to_platform = timezone.now() - timedelta(minutes=1)
        self.shift.save()
        self.slot.date = timezone.localdate() + timedelta(days=3)
        self.slot.save(update_fields=['date'])
        self.assertEqual(self.charge().status_code, 200)
        now = timezone.now()
        ShiftOffer.objects.filter(pk=self.offer.pk).update(pay_by_at=now + timedelta(minutes=1))
        self.assertTrue(slot_locked_for_shift_offer(shift=self.shift, slot=self.slot))
        expired = fixtures._StripeObject(id='cs_test', status='expired', payment_status='unpaid')
        with patch('billing.stripe_support.stripe.checkout.Session.retrieve', return_value=expired) as retrieve, \
                patch('notifications.alerts.queue_alert_email') as queued, \
                self.captureOnCommitCallbacks(execute=True):
            expire_payment_reservations.run()
            retrieve.assert_not_called()
            ShiftOffer.objects.filter(pk=self.offer.pk).update(pay_by_at=now - timedelta(minutes=1))
            expire_payment_reservations.run()
            expire_payment_reservations.run()
            self.assertFalse(AlertEvent.objects.filter(kind='offer_expired').exists())
        retrieve.assert_called_once_with('cs_test')
        auto_escalate_due_shifts(timezone.now())
        self.shift.refresh_from_db()
        self.offer.refresh_from_db()
        self.assertEqual(self.attempt().state, FulfillmentCheckout.State.EXPIRED)
        self.assertFalse(FulfillmentReservation.objects.filter(active=True).exists())
        self.assertFalse(slot_locked_for_shift_offer(shift=self.shift, slot=self.slot))
        self.assertEqual(self.offer.status, ShiftOffer.Status.EXPIRED)
        self.assertEqual(self.shift.payment_status, 'NOT_REQUIRED')
        self.assertEqual((self.shift.visibility, self.shift.escalation_level), ('LOCUM_CASUAL', 1))
        events = AlertEvent.objects.filter(kind='offer_expired')
        self.assertCountEqual(events.values_list('user_id', flat=True), [self.owner.pk, self.worker.pk])
        self.assertCountEqual(Notification.objects.filter(payload__kind='offer_expired').values_list('user_id', flat=True),
                              [self.owner.pk, self.worker.pk])
        self.assertCountEqual([c.args[0] for c in queued.call_args_list], list(events.values_list('pk', flat=True)))
        self.assertFalse(Notification.objects.filter(payload__notification_kind='shift_payment_expired').exists())
        self.assertFalse(ShiftPayment.objects.exists())

    def test_due_offer_expires_without_ever_starting_checkout(self):
        from billing.tasks import expire_payment_reservations

        ShiftOffer.objects.filter(pk=self.offer.pk).update(pay_by_at=timezone.now() - timedelta(minutes=1))
        self.assertEqual(self.charge().status_code, 409)
        expire_payment_reservations.run()
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.EXPIRED)
        self.checkout.assert_not_called()

    def test_deadline_expiry_keeps_provider_paid_hold_before_webhook(self):
        from billing.tasks import expire_payment_reservations

        self.assertEqual(self.charge().status_code, 200)
        ShiftOffer.objects.filter(pk=self.offer.pk).update(pay_by_at=timezone.now() - timedelta(minutes=1))
        session = fixtures._StripeObject(id='cs_test', status='complete', payment_status='paid')
        with (patch('billing.stripe_support.stripe.checkout.Session.retrieve', return_value=session),
              patch('billing.stripe_support.stripe.checkout.Session.expire') as expire):
            expire_payment_reservations.run()
            self.assertEqual(self.expire().status_code, 409)
        expire.assert_not_called()
        self.assertTrue(FulfillmentReservation.objects.filter(active=True).exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)

    def test_deadline_expiry_recovers_a_checkout_after_lost_acknowledgment(self):
        from billing.tasks import expire_payment_reservations

        self.checkout.side_effect = TimeoutError
        self.assertEqual(self.charge().status_code, 503)
        original_request = self.checkout.call_args.kwargs
        self.checkout.side_effect = None
        ShiftOffer.objects.filter(pk=self.offer.pk).update(pay_by_at=timezone.now() - timedelta(minutes=1))
        expired = fixtures._StripeObject(id='cs_test', status='expired', payment_status='unpaid')
        with patch('billing.stripe_support.stripe.checkout.Session.retrieve', return_value=expired) as retrieve:
            expire_payment_reservations.run()
        self.assertEqual(self.checkout.call_args.kwargs, original_request)
        retrieve.assert_called_once_with('cs_test')
        self.assertEqual(self.attempt().state, FulfillmentCheckout.State.EXPIRED)
        self.assertFalse(FulfillmentReservation.objects.filter(active=True).exists())

    @override_settings(AHPRA_ENFORCEMENT_ENABLED=True)
    def test_checkout_rechecks_worker_credentials_before_payment(self):
        from onboarding.models import PharmacistOnboarding

        PharmacistOnboarding.objects.filter(user=self.worker).update(verified=False)
        response = self.charge()
        self.assertEqual((response.status_code, response.data.get('code')), (403, 'candidate_ahpra_ineligible'))
        self.checkout.assert_not_called()
        self.assertFalse(FulfillmentCheckout.objects.exists())

    @override_settings(AHPRA_ENFORCEMENT_ENABLED=True)
    def test_ahpra_cancellation_expires_unpaid_checkout_and_releases_its_hold(self):
        from shifts.cancellation import cancel_upcoming_assignments

        self.slot.date = timezone.localdate() + timedelta(days=3)
        self.slot.save(update_fields=['date'])
        self.assertEqual(self.charge().status_code, 200)
        session = fixtures._StripeObject(id='cs_test', status='open', payment_status='unpaid')
        expired = fixtures._StripeObject(id='cs_test', status='expired', payment_status='unpaid')
        with (patch('billing.stripe_support.stripe.checkout.Session.retrieve', return_value=session),
              patch('billing.stripe_support.stripe.checkout.Session.expire', return_value=expired) as expire,
              patch('shifts.cancellation._announce_cancellation'),
              self.captureOnCommitCallbacks(execute=True)):
            cancel_upcoming_assignments(self.worker)
        expire.assert_called_once_with('cs_test')
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.DECLINED)
        self.assertEqual(self.attempt().state, FulfillmentCheckout.State.EXPIRED)
        self.assertFalse(FulfillmentReservation.objects.filter(active=True).exists())

    @override_settings(AHPRA_ENFORCEMENT_ENABLED=True)
    def test_ahpra_checkout_expiry_retries_after_provider_timeout(self):
        from billing.tasks import expire_payment_reservations
        from shifts.cancellation import cancel_upcoming_assignments

        self.slot.date = timezone.localdate() + timedelta(days=3)
        self.slot.save(update_fields=['date'])
        self.assertEqual(self.charge().status_code, 200)
        with (patch('billing.stripe_support.stripe.checkout.Session.retrieve', side_effect=TimeoutError),
              patch('shifts.cancellation._announce_cancellation'),
              self.captureOnCommitCallbacks(execute=True)):
            cancel_upcoming_assignments(self.worker)
        self.assertTrue(FulfillmentReservation.objects.filter(active=True).exists())
        expired = fixtures._StripeObject(id='cs_test', status='expired', payment_status='unpaid')
        with patch('billing.stripe_support.stripe.checkout.Session.retrieve', return_value=expired):
            expire_payment_reservations.run()
        self.assertEqual(self.attempt().state, FulfillmentCheckout.State.EXPIRED)
        self.assertFalse(FulfillmentReservation.objects.filter(active=True).exists())

    def test_expiry_releases_only_after_confirmed_unpaid_expiry(self):
        first = self.charge()
        original_key = self.checkout.call_args.kwargs['idempotency_key']
        expired = fixtures._StripeObject(id='cs_test', status='expired', payment_status='unpaid')
        with (patch('billing.stripe_support.stripe.checkout.Session.retrieve', return_value=fixtures._StripeObject(id='cs_test', status='open')),
              patch('billing.stripe_support.stripe.checkout.Session.expire', return_value=expired) as expire):
            self.assertEqual(self.expire().status_code, 200)
            expire.assert_called_once_with('cs_test')
        self.assertFalse(FulfillmentReservation.objects.filter(active=True).exists())
        self.checkout.return_value = fixtures._StripeObject(id='cs_new', url='https://checkout.example.test/new')
        second = self.charge(platform='mobile')
        self.assertEqual(second.status_code, 200, second.data)
        self.assertNotEqual(first.data['checkout_id'], second.data['checkout_id'])
        self.assertNotEqual(original_key, self.checkout.call_args.kwargs['idempotency_key'])

    def test_paid_or_uncertain_expiry_never_releases_reservation(self):
        self.charge()
        for result in (TimeoutError('lost'), fixtures._StripeObject(id='cs_test', status='complete', payment_status='paid'),
                       fixtures._StripeObject(id='different', status='expired', payment_status='unpaid')):
            with self.subTest(result=type(result).__name__):
                with patch('billing.stripe_support.stripe.checkout.Session.retrieve',
                           **({'side_effect': result} if isinstance(result, Exception) else {'return_value': result})):
                    self.assertIn(self.expire().status_code, (409, 503))
                self.assertTrue(FulfillmentReservation.objects.filter(active=True).exists())

    def test_free_route_cannot_bypass_card_reservation(self):
        self.charge()
        with patch('billing.views.get_billing_state_for_account', return_value='PRE_LIVE'):
            response = self.charge()
        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)

    def test_deletion_guard_survives_offer_withdrawal_and_status_changes(self):
        from shifts.deletion import protect_shift_deletion
        from shifts.access import ShiftActionRefused
        self.charge()
        self.shift.payment_status = 'PAID'
        self.shift.save()
        self.offer.delete()
        with self.assertRaises(ShiftActionRefused):
            protect_shift_deletion(self.shift)

    def test_roster_and_direct_delete_refuse_a_live_checkout_after_offer_withdrawal(self):
        from shifts.models import Shift
        self.charge()
        Shift.objects.filter(pk=self.shift.pk).update(payment_status='PAID')
        self.offer.delete()
        for url in (f'/api/v1/roster-shifts/{self.shift.pk}/', f'/api/v1/shifts/{self.shift.pk}/'):
            with self.subTest(url):
                self.assertEqual(client_for(self.owner).delete(url).status_code, 409)
                self.assertTrue(Shift.objects.filter(pk=self.shift.pk).exists())
                self.assertTrue(FulfillmentReservation.objects.filter(active=True).exists())

    def test_signed_payment_binds_and_books_once(self):
        self.charge()
        self.pay()
        self.pay()  # event replay
        attempt = self.attempt()
        self.assertEqual(attempt.state, FulfillmentCheckout.State.COMPLETE)
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.assertEqual(ShiftSlotAssignment.objects.count(), 1)
        self.assertFalse(ShiftPayment.objects.get().reconciliation_required)

    def test_webhook_before_provider_ack_is_reconciled_without_second_checkout(self):
        def paid_before_ack(**kwargs):
            self.pay()
            return fixtures._StripeObject(id='cs_test', url='https://checkout.example.test/paid')
        self.checkout.side_effect = paid_before_ack
        self.assertEqual(self.charge().status_code, 409)
        self.assertEqual(self.attempt().state, FulfillmentCheckout.State.COMPLETE)
        self.assertEqual(ShiftSlotAssignment.objects.count(), 1)
        self.assertEqual(self.charge().status_code, 400)
        self.checkout.assert_called_once()

    def test_mismatched_paid_identity_retains_money_and_reconciliation_flag(self):
        self.charge()
        metadata = dict(self.attempt().parameters['metadata'], fulfillment_checkout_id='invalid-uuid')
        alert = self.pay(metadata=metadata)
        payment = ShiftPayment.objects.get()
        self.assertEqual(payment.amount_aud, Decimal('30.00'))
        self.assertEqual(payment.reconciliation_reason, 'invalid_checkout_identity')
        self.assertTrue(payment.reconciliation_required)
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        alert.assert_called_once()

    def test_currency_or_metadata_mismatch_cannot_fulfill_reserved_work(self):
        self.charge()
        metadata = dict(self.attempt().parameters['metadata'], offer_ids='999999')
        self.pay(metadata=metadata)
        self.pay(intent='pi_wrong_currency', currency='usd')
        self.assertEqual(set(ShiftPayment.objects.values_list('reconciliation_reason', flat=True)),
                         {'checkout_metadata_mismatch', 'checkout_currency_mismatch'})
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_second_paid_intent_is_recorded_for_refund_and_not_rebooked(self):
        self.charge()
        self.pay()
        self.pay(intent='pi_duplicate')
        self.assertEqual(ShiftSlotAssignment.objects.count(), 1)
        second = ShiftPayment.objects.get(stripe_payment_intent_id='pi_duplicate')
        self.assertTrue(second.reconciliation_required)
        self.assertEqual(second.reconciliation_reason, 'duplicate_paid_checkout_intent')

    def _replacement_after_paid_booking(self, *, cancel):
        self._freeze_synthetic_outside_terms()
        self.charge()
        self.pay()
        if cancel:
            self._record_paid_cancellation(ShiftSlotAssignment.objects.get(source_offer=self.offer))
        self.checkout.return_value = fixtures._StripeObject(id='cs_replacement', url='https://checkout.example.test/new')
        return ShiftOffer.objects.create(shift=self.shift, slot=self.slot, user=make_verified_pharmacist(),
                                         status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)

    def _freeze_synthetic_outside_terms(self):
        # Unlike the original raw-row fixture, this runs the normal M8
        # authority and cannot cancel work which has already finished.
        self.slot.date = timezone.localdate() + timedelta(days=14)
        self.slot.save(update_fields=['date'])
        self.offer.engagement_terms_snapshot = {'booking_source': 'PUBLIC'}
        self.offer.engagement_terms_accepted_at = timezone.now()
        self.offer.save(update_fields=['engagement_terms_snapshot', 'engagement_terms_accepted_at'])

    def _record_paid_cancellation(self, assignment):
        from shifts.booking_cancellation import cancellation_preview, request_cancellation

        now = timezone.now()
        scope = {'shift_id': self.shift.pk, 'assignment_ids': [assignment.pk], 'now': now}
        preview = cancellation_preview(self.owner, **scope)
        case = request_cancellation(self.owner, **scope, request_key=uuid4(), preview_token=preview['preview_token'],
                                    reason='Synthetic pharmacy cancellation of booked work')
        self.assertEqual(case.state, 'cancelled')

    def test_cancelled_paid_booking_frees_occurrence_for_card_replacement(self):
        replacement = self._replacement_after_paid_booking(cancel=True)
        response = self.charge(replacement)
        self.assertEqual(response.status_code, 200, response.data)
        payment = ShiftPayment.objects.get()
        self.assertEqual((payment.status, FulfillmentCheckout.objects.filter(payment=payment).count()), ('paid', 1))

    def test_cancelled_paid_booking_frees_occurrence_for_free_route(self):
        replacement = self._replacement_after_paid_booking(cancel=True)
        with patch('billing.views.get_billing_state_for_account', return_value='PRE_LIVE'):
            response = self.charge(replacement)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(ShiftSlotAssignment.objects.filter(source_offer=replacement).exists())

    def test_booked_or_only_refunded_paid_occurrence_stays_reserved(self):
        replacement = self._replacement_after_paid_booking(cancel=False)
        ShiftPayment.objects.update(status='refunded', refunded_amount_aud=Decimal('30'))
        self.assertEqual(self.charge(replacement).status_code, 409)
        with patch('billing.views.get_billing_state_for_account', return_value='PRE_LIVE'):
            self.assertEqual(self.charge(replacement).status_code, 400)
        self.assertFalse(ShiftSlotAssignment.objects.filter(source_offer=replacement).exists())

    def test_partial_recurrence_cancellation_frees_only_the_cancelled_date(self):
        self._freeze_synthetic_outside_terms()
        self.slot.is_recurring, self.slot.recurring_days = True, list(range(7))
        self.slot.recurring_end_date = self.slot.date + timedelta(days=2)
        self.slot.save()
        self.assertEqual(self.charge().status_code, 200)
        self.assertEqual(self.attempt().expected_amount_cents, 7000)  # $30 first day + $20 for each of two more.
        self.assertEqual(self.attempt().parameters['line_items'][0]['price_data']['currency'], 'aud')
        self.pay(amount=7000)
        cancelled, kept = self.slot.date, self.slot.date + timedelta(days=1)
        self.assertTrue(ShiftSlotAssignment.objects.filter(source_offer=self.offer, slot_date=kept).exists())
        self._record_paid_cancellation(ShiftSlotAssignment.objects.get(source_offer=self.offer, slot_date=cancelled))
        self.checkout.return_value = fixtures._StripeObject(id='cs_replacement', url='https://checkout.example.test/new')
        for work_date, expected in ((kept, 409), (cancelled, 200)):
            with self.subTest(work_date=work_date):
                replacement = ShiftOffer.objects.create(
                    shift=self.shift, slot=self.slot, offered_slot_date=work_date, user=make_verified_pharmacist(),
                    status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
                self.assertEqual(self.charge(replacement).status_code, expected)

    def test_declined_offer_alone_does_not_release_paid_slotless_history(self):
        from billing.checkout_reservations import release_cancelled_paid_work
        self.slot.delete()  # A slotless shift is booked by its accepted offer and never gets an assignment.
        self.offer.refresh_from_db()
        self.assertEqual(occurrence_keys(self.offer), {f'{self.shift.pk}:whole'})
        self.assertEqual(self.charge().status_code, 200)
        FulfillmentCheckout.objects.update(state=FulfillmentCheckout.State.COMPLETE)
        ShiftOffer.objects.filter(pk=self.offer.pk).update(status=ShiftOffer.Status.ACCEPTED)
        release_cancelled_paid_work(self.shift.pk)
        self.assertTrue(FulfillmentReservation.objects.filter(active=True).exists())
        ShiftOffer.objects.filter(pk=self.offer.pk).update(status=ShiftOffer.Status.DECLINED)
        release_cancelled_paid_work(self.shift.pk)
        self.assertTrue(FulfillmentReservation.objects.filter(active=True).exists())
        replacement = ShiftOffer.objects.create(shift=self.shift, user=make_verified_pharmacist(),
                                                status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.checkout.return_value = fixtures._StripeObject(id='cs_replacement', url='https://checkout.example.test/new')
        refused = self.charge(replacement)
        self.assertEqual(refused.status_code, 409)
        self.assertEqual(refused.data['code'], 'paid_booking_release_review_required')
        self.assertNotIn('checkout_id', refused.data)

    def test_late_payment_after_expiry_does_not_consume_new_reserved_work(self):
        self.charge()
        old = self.attempt()
        expired = fixtures._StripeObject(id='cs_test', status='expired', payment_status='unpaid')
        with patch('billing.stripe_support.stripe.checkout.Session.retrieve', return_value=expired):
            self.assertEqual(self.expire().status_code, 200)
        self.checkout.return_value = fixtures._StripeObject(id='cs_replacement', url='https://checkout.example.test/new')
        self.assertEqual(self.charge(platform='mobile').status_code, 200)
        with patch.object(self, 'attempt', return_value=old):
            self.pay()
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        self.assertEqual(ShiftPayment.objects.get().reconciliation_reason, 'paid_work_unavailable')
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)

    def test_wrong_paid_amount_is_retained_without_booking(self):
        self.charge()
        self.pay(amount=1)
        self.assertEqual(ShiftPayment.objects.get().reconciliation_reason, 'checkout_amount_mismatch')
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_resume_uses_original_parameters_across_platforms_and_authorizes_first(self):
        self.checkout.side_effect = TimeoutError('unknown')
        self.assertEqual(self.charge().status_code, 503)
        original = self.checkout.call_args.kwargs.copy()
        url = reverse('api_v1:billing:resume_fulfillment_checkout', args=[self.shift.pk, self.attempt().pk])
        self.assertEqual(client_for(self.worker).post(url).status_code, 403)
        self.assertEqual(self.checkout.call_count, 1)
        self.checkout.side_effect = None
        response = self.client.post(url)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(original, self.checkout.call_args.kwargs)

    def test_pill_route_rolls_back_debit_when_card_checkout_owns_work(self):
        from rewards.models import PillLedgerEntry
        from rewards.services import get_shift_post_pill_cost, get_pill_balance
        cost = get_shift_post_pill_cost()
        PillLedgerEntry.objects.create(user=self.owner, entry_type='EARN', source='MANUAL', delta=cost,
                                      balance_after=cost, idempotency_key='reservation-test-credit')
        self.charge()
        response = self.client.post('/api/v1/pill-rewards/pay-shift/',
                                    {'shift_id': self.shift.pk, 'offer_ids': [self.offer.pk]}, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(get_pill_balance(self.owner), cost)
        self.assertFalse(PillLedgerEntry.objects.filter(entry_type='SPEND').exists())
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_real_stripe_signature_accepts_original_payload_and_rejects_tampering(self):
        import hashlib
        import hmac
        import json
        import time as clock
        self.charge()
        event = {'id': 'evt_real_signature', 'object': 'event', 'type': 'checkout.session.completed',
                 'data': {'object': {'id': 'cs_test', 'object': 'checkout.session', 'mode': 'payment',
                     'payment_status': 'paid', 'payment_intent': 'pi_real_signature', 'amount_total': 3000,
                     'currency': 'aud', 'metadata': self.attempt().parameters['metadata']}}}
        payload = json.dumps(event).encode()
        timestamp = int(clock.time())
        signature = hmac.new(b'whsec-disposable-reservation', str(timestamp).encode() + b'.' + payload,
                             hashlib.sha256).hexdigest()
        url = reverse('api_v1:billing:stripe_webhook')
        headers = {'HTTP_STRIPE_SIGNATURE': f't={timestamp},v1={signature}'}
        with patch('shifts.emails.send_shift_payment_finalized_notifications'):
            rejected = client_for().post(url, payload + b' ', content_type='application/json', **headers)
            self.assertEqual(rejected.status_code, 400)
            self.assertFalse(ShiftPayment.objects.exists())
            accepted = client_for().post(url, payload, content_type='application/json', **headers)
        self.assertEqual(accepted.status_code, 200, accepted.content)
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.assertEqual(ShiftSlotAssignment.objects.count(), 1)

    def test_changed_occurrence_after_checkout_retains_payment_and_original_selection(self):
        self.charge()
        original = set(self.attempt().reservations.values_list('occurrence_key', flat=True))
        self.slot.date += timedelta(days=1)
        self.slot.save(update_fields=['date'])
        self.pay()
        self.assertEqual(ShiftPayment.objects.get().reconciliation_reason, 'paid_work_unavailable')
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        self.assertEqual(set(self.attempt().reservations.values_list('occurrence_key', flat=True)), original)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)

    def test_changed_worker_after_checkout_cannot_redirect_paid_booking(self):
        self.charge()
        self.offer.user = make_verified_pharmacist()
        self.offer.save(update_fields=['user'])
        self.pay()
        self.assertTrue(ShiftPayment.objects.get().reconciliation_required)
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_changed_selection_metadata_cannot_bind_to_original_paid_attempt(self):
        self.charge()
        metadata = dict(self.attempt().parameters['metadata'], fulfillment_selection_hash='different')
        self.pay(metadata=metadata)
        self.assertEqual(ShiftPayment.objects.get().reconciliation_reason, 'checkout_metadata_mismatch')
        self.assertFalse(ShiftSlotAssignment.objects.exists())


@override_settings(SECURE_SSL_REDIRECT=False)
class CheckoutReconciliationAdminTests(TestCase):
    """F2: a provider-unknown attempt past retry age is freed only by a superuser with a reason."""
    setUp = CheckoutReservationTests.setUp
    charge = CheckoutReservationTests.charge
    attempt = CheckoutReservationTests.attempt

    def stuck_attempt(self, age=timedelta(hours=48)):
        self.checkout.side_effect = TimeoutError('provider may have accepted')
        self.assertEqual(self.charge().status_code, 503)
        FulfillmentCheckout.objects.update(created_at=timezone.now() - age)
        self.checkout.side_effect = None
        return self.attempt()

    def run_action(self, user, attempt, reason='PROVIDER_RECONCILIATION', confirmed=True):
        from django.test import Client
        from django_otp import DEVICE_ID_SESSION_KEY
        from django_otp.plugins.otp_totp.models import TOTPDevice
        # Exercise the current OTP/CSRF gate and explicit provider confirmation,
        # rather than submitting the obsolete free-text action contract.
        admin = Client(enforce_csrf_checks=True)
        admin.force_login(user, backend='django.contrib.auth.backends.ModelBackend')
        session = admin.session
        session[DEVICE_ID_SESSION_KEY] = TOTPDevice.objects.create(user=user, confirmed=True, name='Administration').persistent_id
        session.save()
        url = reverse('otpadmin:billing_fulfillmentcheckout_changelist')
        page = admin.get(url)
        self.assertEqual(page.status_code, 200)
        return admin.post(url, {
            'action': 'mark_expired_after_reconciliation', '_selected_action': [str(attempt.pk)],
            'history_reason': reason, 'confirmed_no_provider_payment': 'on' if confirmed else '',
            'select_across': '0', 'index': '0', 'csrfmiddlewaretoken': admin.cookies['csrftoken'].value,
        })

    def test_superuser_expires_stuck_attempt_with_reason_and_work_is_payable_again(self):
        from django.contrib.admin.models import LogEntry
        attempt = self.stuck_attempt()
        self.assertEqual(self.charge().status_code, 503)  # Before: permanently blocked.
        self.run_action(make_user(is_staff=True, is_superuser=True), attempt)
        attempt.refresh_from_db()
        self.assertEqual(attempt.state, FulfillmentCheckout.State.EXPIRED)
        self.assertFalse(FulfillmentReservation.objects.filter(active=True).exists())
        self.assertIn('confirmed provider reconciliation', LogEntry.objects.get(object_id=str(attempt.pk)).change_message)
        from support.models import DomainAction
        action = DomainAction.objects.get(operation='checkout_reconciled_expired', target_reference=str(attempt.pk))
        self.assertEqual(action.reason_code, 'PROVIDER_RECONCILIATION')
        self.assertTrue(action.after['provider_confirmed'])
        self.checkout.return_value = fixtures._StripeObject(id='cs_new', url='https://checkout.example.test/new')
        self.assertEqual(self.charge().status_code, 200)

    def test_refusals_leave_the_reservation_in_place(self):
        from django.contrib.auth.models import Permission
        superuser = make_user(is_staff=True, is_superuser=True)
        staff = make_user(is_staff=True)  # Can view checkouts, but the action is superuser-only.
        staff.user_permissions.add(*Permission.objects.filter(codename='view_fulfillmentcheckout'))
        attempt = self.stuck_attempt(age=timedelta(hours=47))
        cases = [('within the late provider window', 47, {}, superuser, 'PROVIDER_RECONCILIATION'), ('no reason', 49, {}, superuser, ''),
                 ('not a superuser', 49, {}, staff, 'PROVIDER_RECONCILIATION'),
                 ('has a provider session', 49, {'stripe_session_id': 'cs_known'}, superuser, 'PROVIDER_RECONCILIATION')]
        for label, hours, fields, user, reason in cases:
            with self.subTest(label):
                FulfillmentCheckout.objects.update(created_at=timezone.now() - timedelta(hours=hours), **fields)
                self.run_action(user, attempt, reason)
                attempt.refresh_from_db()
                self.assertNotEqual(attempt.state, FulfillmentCheckout.State.EXPIRED)
                self.assertTrue(FulfillmentReservation.objects.filter(active=True).exists())

    def test_no_provider_confirmation_leaves_checkout_and_history_unchanged(self):
        from support.models import DomainAction
        attempt = self.stuck_attempt()
        self.assertEqual(self.run_action(make_user(is_staff=True, is_superuser=True), attempt, confirmed=False).status_code, 302)
        attempt.refresh_from_db()
        self.assertEqual(attempt.state, FulfillmentCheckout.State.UNKNOWN)
        self.assertTrue(FulfillmentReservation.objects.filter(active=True).exists())
        self.assertFalse(DomainAction.objects.filter(operation='checkout_reconciled_expired').exists())

    def test_audit_failure_rolls_back_the_release(self):
        attempt = self.stuck_attempt()
        with patch('billing.admin.FulfillmentCheckoutAdmin.log_change', side_effect=RuntimeError('audit down')):
            with self.assertRaises(RuntimeError):
                self.run_action(make_user(is_staff=True, is_superuser=True), attempt)
        attempt.refresh_from_db()
        self.assertNotEqual(attempt.state, FulfillmentCheckout.State.EXPIRED)
        self.assertTrue(FulfillmentReservation.objects.filter(active=True).exists())

    def test_late_paid_session_after_recovery_is_ledgered_without_booking(self):
        attempt = self.stuck_attempt()
        self.run_action(make_user(is_staff=True, is_superuser=True), attempt)
        # The lost provider request had created a session after all, and it is paid now.
        CheckoutReservationTests.pay(self, session_id='cs_late', intent='pi_late')
        payment = ShiftPayment.objects.get()
        self.assertTrue(payment.reconciliation_required)
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_delayed_provider_creation_after_recovery_is_expired_at_the_provider(self):
        from billing.checkout_reservations import CheckoutConflict, expire_unreconciled_checkout, open_checkout
        self.checkout.side_effect = TimeoutError('provider may have accepted')
        self.assertEqual(self.charge().status_code, 503)
        attempt = self.attempt()

        def resumes_after_recovery(**kwargs):
            # The request passed its age check, then stalled while an operator recovered the attempt.
            FulfillmentCheckout.objects.update(created_at=timezone.now() - timedelta(hours=49))
            expire_unreconciled_checkout(attempt)
            return fixtures._StripeObject(id='cs_orphan', url='https://checkout.example.test/orphan')
        self.checkout.side_effect = resumes_after_recovery
        with patch('billing.stripe_support.stripe.checkout.Session.expire') as expire:
            with self.assertRaises(CheckoutConflict):
                open_checkout(attempt)
        expire.assert_called_once_with('cs_orphan')
        attempt.refresh_from_db()
        self.assertEqual((attempt.state, attempt.stripe_session_id), (FulfillmentCheckout.State.EXPIRED, None))

    def unexpirable_orphan(self, during_recovery=lambda: None):
        from billing.checkout_reservations import CheckoutUncertain, expire_unreconciled_checkout, open_checkout
        self.checkout.side_effect = TimeoutError('provider may have accepted')
        self.assertEqual(self.charge().status_code, 503)
        attempt = self.attempt()

        def resumes_after_recovery(**kwargs):
            FulfillmentCheckout.objects.filter(pk=attempt.pk).update(created_at=timezone.now() - timedelta(hours=49))
            expire_unreconciled_checkout(attempt)
            during_recovery()
            return fixtures._StripeObject(id='cs_orphan', url='https://checkout.example.test/orphan')
        self.checkout.side_effect = resumes_after_recovery
        with patch('billing.stripe_support.stripe.checkout.Session.expire', side_effect=TimeoutError('provider down')):
            with self.assertRaises(CheckoutUncertain):
                open_checkout(attempt)
        self.checkout.side_effect = None
        attempt.refresh_from_db()
        return attempt

    def test_paid_unexpirable_orphan_books_the_work_it_reclaimed_once(self):
        attempt = self.unexpirable_orphan()
        metadata = attempt.parameters['metadata']
        CheckoutReservationTests.pay(self, session_id='cs_orphan', intent='pi_orphan', metadata=metadata)
        CheckoutReservationTests.pay(self, session_id='cs_orphan', intent='pi_orphan', metadata=metadata)  # replay
        attempt.refresh_from_db()
        self.assertEqual(attempt.state, FulfillmentCheckout.State.COMPLETE)
        self.assertEqual(ShiftSlotAssignment.objects.get().user_id, self.offer.user_id)
        self.assertFalse(ShiftPayment.objects.get().reconciliation_required)

    def test_paid_unexpirable_orphan_never_books_work_a_replacement_reserved_first(self):
        replacement = ShiftOffer.objects.create(shift=self.shift, slot=self.slot, user=make_verified_pharmacist(),
                                                status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)

        def replacement_reserves():
            self.checkout.side_effect = None
            self.checkout.return_value = fixtures._StripeObject(id='cs_new', url='https://checkout.example.test/new')
            self.assertEqual(self.charge(replacement).status_code, 200)
        attempt = self.unexpirable_orphan(replacement_reserves)
        self.assertFalse(attempt.reservations.filter(active=True).exists())
        CheckoutReservationTests.pay(self, session_id='cs_orphan', intent='pi_orphan',
                                     metadata=attempt.parameters['metadata'])
        self.assertTrue(ShiftPayment.objects.get().reconciliation_required)
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_orphan_that_cannot_be_expired_is_kept_on_the_attempt_for_reconciliation(self):
        attempt = self.unexpirable_orphan()
        # Kept for the normal provider-confirmed expiry; never shown as a payable checkout URL.
        self.assertEqual((attempt.state, attempt.stripe_session_id, attempt.checkout_url),
                         (FulfillmentCheckout.State.UNKNOWN, 'cs_orphan', ''))
        self.assertTrue(attempt.reservations.filter(active=True).exists(), 'The possibly payable orphan owns its work again')
        replacement = ShiftOffer.objects.create(shift=self.shift, slot=self.slot, user=make_verified_pharmacist(),
                                                status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.checkout.side_effect = None
        self.assertEqual(self.charge(replacement).status_code, 409)
