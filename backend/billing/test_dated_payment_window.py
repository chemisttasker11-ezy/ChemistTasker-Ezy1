"""D02 positive payment timing is independent of offer and waived confirmation."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone as utc
from threading import Event
from unittest import skipUnless
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.db import connection, connections
from django.test import TestCase, TransactionTestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from billing import test_checkout_reservations as checkout_fixtures
from billing import test_posted_booking_policy as posted_fixtures
from billing.models import FulfillmentCheckout, FulfillmentReservation, PostedTrialUsage, ShiftPayment
from billing.tasks import expire_payment_reservations
from client_profile.characterization_support import client_for
from onboarding.models import PharmacistOnboarding
from rewards.models import PillLedgerEntry
from rewards.services import _create_ledger_entry, seed_default_reward_rules
from shifts.models import ShiftOffer, ShiftSlot


@override_settings(STRIPE_WEBHOOK_SECRET='whsec-disposable-d02', CELERY_TASK_ALWAYS_EAGER=False)
class DatedPaymentWindowTests(TestCase):
    terms = posted_fixtures.PostedBookingPolicyTests.terms
    attempt = checkout_fixtures.CheckoutReservationTests.attempt
    provider_payment = checkout_fixtures.CheckoutReservationTests.pay

    now = datetime(2027, 1, 5, 1, tzinfo=utc.utc)
    zone = ZoneInfo('Australia/Brisbane')

    def setUp(self):
        posted_fixtures.PostedBookingPolicyTests.setUp(self)
        PharmacistOnboarding.objects.filter(user=self.worker).update(
            payment_preference='ABN', abn='53004085616', abn_verified=True, abn_entity_confirmed=True)

    def configure_dated_offer(self, hours_until_work, *, worker_has_minutes=5, slot=None):
        slot = slot or self.slot
        local = (self.now + timedelta(hours=hours_until_work)).astimezone(self.zone)
        slot.date = local.date()
        slot.start_time = local.time()
        slot.end_time = (local + timedelta(hours=3)).time()
        slot.save(update_fields=['date', 'start_time', 'end_time'])
        self.pharmacy.timezone = self.zone.key
        self.pharmacy.save(update_fields=['timezone'])
        self.offer.slot = slot
        self.offer.status = ShiftOffer.Status.PENDING
        self.offer.offered_slot_date = slot.date
        self.offer.expires_at = self.now + timedelta(minutes=worker_has_minutes)
        self.offer.pay_by_at = None
        self.offer.payment_due_at = None
        self.offer.engagement_terms_snapshot = {}
        self.offer.save()
        return self.offer

    def accept(self):
        endpoint = f'/api/v1/shift-offers/{self.offer.pk}/'
        worker = client_for(self.worker)
        with patch('django.utils.timezone.now', return_value=self.now):
            detail = worker.get(endpoint)
            self.assertEqual(detail.status_code, 200, detail.data)
            terms = detail.data['engagement_terms_preview']
            self.assertFalse(terms.get('blocked'), terms)
            response = worker.post(endpoint + 'accept/', {
                'terms_version': terms['terms_version'], 'engagement_terms_accepted': True,
                'independent_contractor_status_confirmed': True,
            }, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.offer.refresh_from_db()
        return self.offer

    def payload(self, **extra):
        return {'offer_ids': [self.offer.pk], 'occurrence_ids': {
            str(self.offer.pk): self.offer.engagement_terms_snapshot['booking_occurrence_ids']}, **extra}

    def preview(self):
        return self.client.post(reverse('api_v1:billing:preview_fulfillment', args=[self.shift.pk]),
                                self.payload(), format='json')

    def charge(self, **extra):
        return self.client.post(self.url, self.payload(**extra), format='json')

    def seed_pills(self):
        seed_default_reward_rules()
        _create_ledger_entry(user=self.owner, rule=None, entry_type=PillLedgerEntry.EntryType.ADJUSTMENT,
                             source=PillLedgerEntry.Source.MANUAL, amount=1000, idempotency_key='qa-d02-pills')

    def pay_with_pills(self):
        with patch('rewards.views.send_shift_payment_finalized_notifications'):
            return self.client.post('/api/v1/pill-rewards/pay-shift/',
                                    self.payload(shift_id=self.shift.pk), format='json')

    def make_trial_available(self):
        self.owner.date_joined = self.now - timedelta(days=1)
        self.owner.save(update_fields=['date_joined'])
        self.shift.created_at = self.now
        self.shift.save(update_fields=['created_at'])

    def test_worker_acceptance_bands_ignore_earlier_offer_response_expiry(self):
        for start, hours in ((49, 24), (48, 6), (12, 6), (10, 2), (2, 0.5), (0.25, 0.25)):
            with self.subTest(start=start):
                self.configure_dated_offer(start)
                offer = self.accept()
                self.assertEqual(offer.pay_by_at, self.now + timedelta(minutes=5))
                self.assertEqual(offer.payment_due_at, self.now + timedelta(hours=hours))
                self.assertFalse(offer.slot_assignments.exists())
                self.assertFalse(offer.shift.fulfillment_checkouts.exists())

    def test_positive_checkout_still_opens_after_generic_window_ends(self):
        from shifts.offer_requirements import edit_blocked_reason

        self.configure_dated_offer(49)
        self.accept()
        with patch('django.utils.timezone.now', return_value=self.now + timedelta(hours=1)):
            expire_payment_reservations.run()
            self.offer.refresh_from_db()
            self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
            self.assertEqual(edit_blocked_reason(self.offer), 'The offer deadline has passed.')
            dates = self.client.post(f'/api/v1/shift-offers/{self.offer.pk}/propose-reduced-dates/',
                                    {'occurrence_ids': [f'{self.slot.pk}:{self.slot.date}']}, format='json')
            self.assertEqual(dates.status_code, 400, dates.data)
            self.assertIn('no longer accepts a date change', dates.data['detail'])
            preview = self.preview()
            self.assertEqual(preview.status_code, 200, preview.data)
            self.assertEqual(preview.data['due_at'], self.offer.payment_due_at.isoformat())
            self.assertFalse(preview.data['free'])
            sent = self.charge()
            self.assertEqual(sent.status_code, 200, sent.data)
        self.checkout.assert_called_once()

    def test_whole_offer_uses_earliest_frozen_date_not_last_slot(self):
        first = self.configure_dated_offer(10).slot
        second = ShiftSlot.objects.create(
            shift=self.shift, date=first.date + timedelta(days=2),
            start_time=first.start_time, end_time=first.end_time,
        )
        self.shift.single_user_only = True
        self.shift.save(update_fields=['single_user_only'])
        self.offer.slot = None
        self.offer.offered_slot_date = None
        self.offer.save(update_fields=['slot', 'offered_slot_date'])
        offer = self.accept()
        self.assertCountEqual(offer.engagement_terms_snapshot['booking_occurrence_ids'],
                              [f'{first.pk}:{first.date}', f'{second.pk}:{second.date}'])
        self.assertEqual(offer.payment_due_at, self.now + timedelta(hours=2))

    def test_d02_uses_recorded_worker_acceptance_after_terms_validation(self):
        from shifts.engagement import freeze_accepted_terms

        self.configure_dated_offer(49)
        accepted_at = self.now + timedelta(seconds=30)

        def freeze(**kwargs):
            with patch('django.utils.timezone.now', return_value=accepted_at):
                return freeze_accepted_terms(**kwargs)

        with patch('shifts.engagement.freeze_accepted_terms', side_effect=freeze):
            offer = self.accept()
        self.assertEqual(offer.engagement_terms_accepted_at, accepted_at)
        self.assertEqual(offer.payment_due_at, accepted_at + timedelta(hours=24))

    def test_waived_trial_remains_available_after_paid_cutoff(self):
        self.configure_dated_offer(10, worker_has_minutes=600)
        self.make_trial_available()
        self.accept()
        with patch('django.utils.timezone.now', return_value=self.now + timedelta(hours=3)):
            expire_payment_reservations.run()
            preview = self.preview()
            self.assertTrue(preview.data['free'], preview.data)
            self.assertEqual(preview.data['due_at'], self.offer.pay_by_at.isoformat())
            free = self.charge(confirmation_method='trial')
            self.assertEqual(free.status_code, 200, free.data)
        self.assertEqual(PostedTrialUsage.objects.count(), 1)
        self.assertTrue(self.offer.slot_assignments.exists())
        self.checkout.assert_not_called()

    def test_paid_cutoff_blocks_card_and_pills_when_trial_unavailable(self):
        self.configure_dated_offer(10, worker_has_minutes=600)
        self.accept()
        self.seed_pills()
        with patch('django.utils.timezone.now', return_value=self.offer.payment_due_at):
            self.assertEqual(self.preview().status_code, 409)
            self.assertEqual(self.charge().status_code, 409)
            pill = self.pay_with_pills()
            self.assertEqual(pill.status_code, 400, pill.data)
            self.assertEqual(pill.data['code'], 'payment_deadline_passed')
        self.assertFalse(FulfillmentCheckout.objects.exists())
        self.assertFalse(PillLedgerEntry.objects.filter(entry_type=PillLedgerEntry.EntryType.SPEND).exists())
        self.assertFalse(self.offer.slot_assignments.exists())
        self.checkout.assert_not_called()

    def test_pills_still_available_after_generic_when_paid_in_time(self):
        self.configure_dated_offer(49)
        self.accept()
        self.seed_pills()
        with patch('django.utils.timezone.now', return_value=self.now + timedelta(hours=1)):
            pill = self.pay_with_pills()
        self.assertEqual(pill.status_code, 200, pill.data)
        self.assertEqual(PillLedgerEntry.objects.filter(entry_type=PillLedgerEntry.EntryType.SPEND).count(), 1)
        self.assertTrue(self.offer.slot_assignments.exists())

    def test_early_expiry_retires_exact_unpaid_checkout_not_shared_offer(self):
        self.configure_dated_offer(10, worker_has_minutes=600)
        self.accept()
        with patch('django.utils.timezone.now', return_value=self.now):
            self.assertEqual(self.charge().status_code, 200)
        expired = checkout_fixtures.fixtures._StripeObject(id='cs_test', status='expired', payment_status='unpaid')
        with patch('django.utils.timezone.now', return_value=self.offer.payment_due_at), \
                patch('billing.stripe_support.stripe.checkout.Session.retrieve', return_value=expired) as retrieve:
            expire_payment_reservations.run()
            expire_payment_reservations.run()
        retrieve.assert_called_once_with('cs_test')
        self.assertEqual(self.attempt().state, FulfillmentCheckout.State.EXPIRED)
        self.assertFalse(FulfillmentReservation.objects.filter(active=True).exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.assertFalse(ShiftPayment.objects.exists())
        with patch('django.utils.timezone.now', return_value=self.offer.pay_by_at), \
                patch('billing.stripe_support.stripe.checkout.Session.retrieve') as retrieve:
            expire_payment_reservations.run()
        retrieve.assert_not_called()
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.EXPIRED)

    def test_late_provider_ack_is_retained_without_releasing_checkout_link(self):
        self.configure_dated_offer(10, worker_has_minutes=600)
        self.accept()
        clock = [self.now]
        returned = self.checkout.return_value

        def delayed(**_):
            clock[0] = self.offer.payment_due_at
            return returned

        self.checkout.side_effect = delayed
        with patch('django.utils.timezone.now', side_effect=lambda: clock[0]):
            response = self.charge()
        self.assertEqual(response.status_code, 409, response.data)
        self.assertNotIn('url', response.data)
        self.assertEqual((self.attempt().state, self.attempt().stripe_session_id),
                         (FulfillmentCheckout.State.OPEN, returned.id))
        self.assertTrue(FulfillmentReservation.objects.filter(active=True).exists())

    def test_provider_create_rechecks_fresh_time_after_saved_configuration_validation(self):
        from billing.checkout_reservations import verify_saved_invoice_configuration

        self.configure_dated_offer(10, worker_has_minutes=600)
        self.accept()
        clock = [self.now]

        def validation(parameters):
            result = verify_saved_invoice_configuration(parameters)
            clock[0] = self.offer.payment_due_at
            return result

        with patch('django.utils.timezone.now', side_effect=lambda: clock[0]), \
                patch('billing.checkout_reservations.verify_saved_invoice_configuration', side_effect=validation):
            response = self.charge()
        self.assertEqual(response.status_code, 409, response.data)
        self.checkout.assert_not_called()
        self.assertIsNone(self.attempt().stripe_session_id)
        self.assertEqual(self.attempt().state, FulfillmentCheckout.State.EXPIRED)
        self.assertFalse(FulfillmentReservation.objects.filter(active=True).exists())

    def test_exact_first_sender_can_release_whole_selection_only_when_proven_unsent(self):
        from billing.checkout_reservations import _create_provider_session

        first = self.configure_dated_offer(10, worker_has_minutes=600).slot
        ShiftSlot.objects.create(shift=self.shift, date=first.date + timedelta(days=1),
                                 start_time=first.start_time, end_time=first.end_time)
        self.shift.single_user_only = True
        self.shift.save(update_fields=['single_user_only'])
        self.offer.slot = None
        self.offer.offered_slot_date = None
        self.offer.save(update_fields=['slot', 'offered_slot_date'])
        self.accept()
        clock = [self.now]

        def crossing(attempt, *, first_send_claim):
            current = self.attempt()
            self.assertEqual(current.state, FulfillmentCheckout.State.UNKNOWN)
            self.assertEqual(current.parameters['d02_first_send_claim'], first_send_claim)
            self.assertEqual(FulfillmentReservation.objects.filter(active=True).count(), 2)
            clock[0] = self.offer.payment_due_at
            return _create_provider_session(attempt, first_send_claim=first_send_claim)

        with patch('django.utils.timezone.now', side_effect=lambda: clock[0]), \
                patch('billing.checkout_reservations._create_provider_session', side_effect=crossing):
            response = self.charge()
        self.assertEqual(response.status_code, 409, response.data)
        self.checkout.assert_not_called()
        self.assertEqual(self.attempt().state, FulfillmentCheckout.State.EXPIRED)
        self.assertNotIn('d02_first_send_claim', self.attempt().parameters)
        self.assertIsNone(self.attempt().provider_expires_at)
        self.assertEqual(FulfillmentReservation.objects.filter(active=False).count(), 2)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.make_trial_available()
        with patch('django.utils.timezone.now', return_value=clock[0]):
            free = self.charge(confirmation_method='trial')
        self.assertEqual(free.status_code, 200, free.data)
        self.assertEqual(self.offer.slot_assignments.count(), 2)

    def test_parallel_retry_and_expiry_do_not_release_an_earlier_first_send(self):
        self.configure_dated_offer(10, worker_has_minutes=600)
        self.accept()
        clock = [self.now]
        returned = self.checkout.return_value

        def parallel(**kwargs):
            self.assertNotIn('d02_payment_due_at', kwargs)
            self.assertNotIn('d02_first_send_claim', kwargs)
            concurrent = self.charge()
            self.assertEqual(concurrent.status_code, 503, concurrent.data)
            clock[0] = self.offer.payment_due_at
            expire_payment_reservations.run()
            self.assertTrue(self.attempt().parameters.get('d02_first_send_claim'))
            self.assertTrue(FulfillmentReservation.objects.filter(active=True).exists())
            return returned

        self.checkout.side_effect = parallel
        with patch('django.utils.timezone.now', side_effect=lambda: clock[0]):
            response = self.charge()
        self.assertEqual(response.status_code, 409, response.data)
        self.checkout.assert_called_once()
        self.assertEqual(self.attempt().stripe_session_id, returned.id)
        self.assertNotIn('d02_first_send_claim', self.attempt().parameters)
        self.assertTrue(FulfillmentReservation.objects.filter(active=True).exists())

    def test_reported_uncertainty_allows_same_key_before_d02_without_unsent_release(self):
        self.configure_dated_offer(10, worker_has_minutes=600)
        self.accept()
        self.checkout.side_effect = TimeoutError
        with patch('django.utils.timezone.now', return_value=self.now):
            self.assertEqual(self.charge().status_code, 503)
            saved = self.attempt()
            self.assertEqual(saved.state, FulfillmentCheckout.State.UNKNOWN)
            self.assertNotIn('d02_first_send_claim', saved.parameters)
            self.checkout.side_effect = None
            response = self.charge()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['checkout_id'], str(saved.pk))
        first, retry = self.checkout.call_args_list
        self.assertEqual(first.kwargs, retry.kwargs)
        self.assertTrue(FulfillmentReservation.objects.filter(active=True).exists())

    def test_unacknowledged_early_checkout_does_not_open_a_new_provider_session(self):
        from billing.checkout_reservations import CheckoutConflict, expire_checkout

        self.configure_dated_offer(10, worker_has_minutes=600)
        self.accept()
        self.checkout.side_effect = TimeoutError
        with patch('django.utils.timezone.now', return_value=self.now):
            self.assertEqual(self.charge().status_code, 503)
        with patch('billing.stripe_support.stripe.checkout.Session.retrieve') as retrieve:
            for cutoff in (self.offer.payment_due_at, self.offer.pay_by_at):
                with patch('django.utils.timezone.now', return_value=cutoff):
                    expire_payment_reservations.run()
                    self.assertEqual(self.charge().status_code, 409)
                    with self.assertRaises(CheckoutConflict):
                        expire_checkout(self.attempt(), recover=True)
        self.checkout.assert_called_once()
        retrieve.assert_not_called()
        self.assertEqual(self.attempt().state, FulfillmentCheckout.State.UNKNOWN)
        self.assertTrue(FulfillmentReservation.objects.filter(active=True).exists())

    def test_signed_card_completion_uses_paid_clock_not_generic_or_delivery_time(self):
        self.configure_dated_offer(49)
        self.accept()
        with patch('django.utils.timezone.now', return_value=self.now + timedelta(hours=1)):
            self.assertEqual(self.charge().status_code, 200)
        placed = self.offer.payment_due_at - timedelta(seconds=5)
        with patch('django.utils.timezone.now', return_value=self.offer.payment_due_at + timedelta(minutes=1)):
            self.provider_payment(completed_at=placed)
        self.assertTrue(self.offer.slot_assignments.exists())
        self.assertFalse(ShiftPayment.objects.get().reconciliation_required)


@skipUnless(connection.vendor == 'postgresql', 'Requires independent PostgreSQL row locks')
class DatedProviderClaimPostgresTests(TransactionTestCase):
    setUp = posted_fixtures.PostedBookingPolicyTests.setUp
    terms = posted_fixtures.PostedBookingPolicyTests.terms

    def request(self):
        connections.close_all()
        try:
            return client_for(self.owner).post(self.url, {
                'offer_ids': [self.offer.pk],
                'occurrence_ids': {str(self.offer.pk): self.offer.engagement_terms_snapshot['booking_occurrence_ids']},
            }, format='json')
        finally:
            connections.close_all()

    def test_parallel_same_key_requests_do_not_send_twice_or_release_the_owned_hold(self):
        from billing.checkout_reservations import expire_payment_reservation

        due = timezone.now() + timedelta(minutes=30)
        ShiftOffer.objects.filter(pk=self.offer.pk).update(payment_due_at=due)
        entered, finish = Event(), Event()
        returned = self.checkout.return_value

        def provider(**_kwargs):
            entered.set()
            if not finish.wait(15):
                raise AssertionError('test did not release the mocked provider')
            return returned

        self.checkout.side_effect = provider
        with ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(self.request)
            try:
                self.assertTrue(entered.wait(10))
                second = pool.submit(self.request).result(timeout=10)
                self.assertEqual(second.status_code, 503, second.data)
                expire_payment_reservation(self.shift.pk, self.offer.pk, now=due)
                self.assertTrue(FulfillmentCheckout.objects.get().parameters['d02_first_send_claim'])
                self.assertEqual(FulfillmentReservation.objects.filter(active=True).count(), 1)
            finally:
                finish.set()
            response = first.result(timeout=10)
        self.assertEqual(response.status_code, 200, response.data)
        self.checkout.assert_called_once()
        self.assertNotIn('d02_first_send_claim', FulfillmentCheckout.objects.get().parameters)
