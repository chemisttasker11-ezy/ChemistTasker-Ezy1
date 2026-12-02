from datetime import time, timedelta
from decimal import Decimal
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from billing import tests as fixtures
from billing.models import FulfillmentCheckout, PostedTrialUsage, ShiftPayment
from client_profile.characterization_support import client_for, make_verified_pharmacist
from memberships.models import Membership
from organizations.models import PharmacyAdmin
from shifts.cancellation import cancel_upcoming_assignments
from shifts.cancellation_policy import cancellation_terms
from shifts.models import BookingAgreement, Shift, ShiftInterest, ShiftOffer, ShiftSlot, ShiftSlotAssignment, SuspensionRepostCredit
from shifts.agreements import record_booking_agreement


@override_settings(STRIPE_WEBHOOK_SECRET='whsec-disposable-posted-booking')
class PostedBookingPolicyTests(TestCase):
    def setUp(self):
        fixtures.ShiftFulfillmentCheckoutTests.setUp(self)
        self.owner.date_joined = timezone.now() - timedelta(days=100)
        self.owner.save(update_fields=['date_joined'])
        self.shift.visibility = 'LOCUM_CASUAL'
        self.shift.save(update_fields=['visibility'])
        self.slot.date = timezone.localdate() + timedelta(days=10)
        self.slot.save(update_fields=['date'])
        self.terms(self.offer, self.slot)
        rates = patch('shifts.finalize.get_locked_rate_for_slot', return_value=(Decimal('70'), {}))
        rates.start()
        self.addCleanup(rates.stop)

    def terms(self, offer, *slots):
        offer.engagement_terms_snapshot = {
            'booking_occurrence_ids': [f'{slot.pk}:{slot.date}' for slot in slots],
            'occurrences': [{
                'slot_id': slot.pk, 'date': str(slot.date), 'start_time': str(slot.start_time),
                'end_time': str(slot.end_time), 'agreed_rate': '70.00',
            } for slot in slots],
        }
        offer.offered_slot_date = slots[0].date if offer.slot_id else None
        offer.pay_by_at = timezone.now() + timedelta(hours=2)
        offer.save(update_fields=['engagement_terms_snapshot', 'offered_slot_date', 'pay_by_at'])
        return offer

    def next_slot(self):
        return ShiftSlot.objects.create(
            shift=self.shift, date=self.slot.date + timedelta(days=1),
            start_time=time(9), end_time=time(17),
        )

    def competing_offer(self, slot):
        return self.terms(ShiftOffer.objects.create(
            shift=self.shift, slot=slot, user=make_verified_pharmacist(),
            status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
        ), slot)

    def checkout_for(self, *offers, session_id):
        self.checkout.return_value = fixtures._StripeObject(
            id=session_id, url=f'https://checkout.example.test/{session_id}',
        )
        body = {
            'offer_ids': [offer.pk for offer in offers],
            'occurrence_ids': {str(offer.pk): offer.engagement_terms_snapshot['booking_occurrence_ids'] for offer in offers},
        }
        versions = {str(offer.pk): offer.engagement_terms_snapshot['cancellation_policy']['version']
                    for offer in offers if 'cancellation_policy' in offer.engagement_terms_snapshot}
        if versions:
            body['cancellation_policy_versions'] = versions
        response = self.client.post(self.url, body, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        return FulfillmentCheckout.objects.get(pk=response.data['checkout_id'])

    def frozen_cancellation_request(self):
        policy = cancellation_terms()
        self.offer.engagement_terms_snapshot['cancellation_policy'] = policy
        self.offer.engagement_terms_accepted_at = timezone.now()
        self.offer.save(update_fields=['engagement_terms_snapshot', 'engagement_terms_accepted_at'])
        agreement = record_booking_agreement(self.offer)
        self.assertEqual(agreement.snapshot['terms']['cancellation_policy'], policy)
        self.assertNotIn('manager_cancellation_acknowledgement', agreement.snapshot)
        return {
            'offer_ids': [self.offer.pk],
            'occurrence_ids': {str(self.offer.pk): self.offer.engagement_terms_snapshot['booking_occurrence_ids']},
        }, {str(self.offer.pk): policy['version']}

    def assert_cancellation_acknowledgement_required(self, url, body, versions):
        missing = self.client.post(url, body, format='json')
        self.assertEqual((missing.status_code, missing.data['code']), (400, 'cancellation_acknowledgement_required'))
        stale = self.client.post(url, {**body, 'cancellation_policy_versions': dict.fromkeys(versions, 'stale')}, format='json')
        self.assertEqual((stale.status_code, stale.data['code']), (400, 'cancellation_acknowledgement_changed'))
        self.assertFalse(self.shift.slot_assignments.exists())

    def assert_cancellation_agreement(self, method, *, actor=None):
        from django.template.loader import render_to_string

        historical, confirmed = BookingAgreement.objects.filter(offer=self.offer).order_by('created_at')
        self.assertNotIn('manager_cancellation_acknowledgement', historical.snapshot)
        self.assertEqual(confirmed.snapshot['terms']['cancellation_policy'], historical.snapshot['terms']['cancellation_policy'])
        evidence = confirmed.snapshot['manager_cancellation_acknowledgement']
        self.assertEqual(evidence['accepted_by_user_id'], (actor or self.owner).pk)
        self.assertEqual(evidence['policy_version'], cancellation_terms()['version'])
        self.assertEqual(evidence['booking_method'], method)
        self.assertTrue(evidence['accepted_at'])
        html = render_to_string('shifts/booking_agreement.html', {
            'snapshot': confirmed.snapshot, 'terms': confirmed.snapshot['terms'], 'agreement': confirmed,
        })
        self.assertIn('Pharmacy manager accepted this cancellation policy', html)
        self.assertIn(evidence['policy_version'], html)
        self.assertIn('At or after start', html)
        return evidence

    def test_card_acknowledgement_is_required_and_survives_retry_and_paid_delivery(self):
        body, versions = self.frozen_cancellation_request()
        self.assert_cancellation_acknowledgement_required(self.url, body, versions)
        self.checkout.assert_not_called()
        self.assertFalse(FulfillmentCheckout.objects.exists())
        attempt = self.checkout_for(self.offer, session_id='cs_cancellation_agreement')
        resumed = self.client.post(self.url, {**body, 'cancellation_policy_versions': versions}, format='json')
        self.assertEqual(resumed.data['checkout_id'], str(attempt.pk))
        self.assertEqual(self.checkout.call_count, 1)
        self.assertNotIn('manager_cancellation_acknowledgements', self.checkout.call_args.kwargs)
        self.assertEqual(BookingAgreement.objects.filter(offer=self.offer).count(), 1)
        self.paid(attempt, intent='pi_cancellation_agreement')
        self.paid(attempt, intent='pi_cancellation_agreement')
        self.assertEqual(self.assert_cancellation_agreement('card'),
                         attempt.parameters['manager_cancellation_acknowledgements'][str(self.offer.pk)])

    def test_fee_free_acknowledgement_is_required_and_free_retry_retains_the_agreement(self):
        self.owner.date_joined = timezone.now() - timedelta(days=1)
        self.owner.save(update_fields=['date_joined'])
        body, versions = self.frozen_cancellation_request()
        body['confirmation_method'] = 'trial'
        self.assert_cancellation_acknowledgement_required(self.url, body, versions)
        self.assertFalse(PostedTrialUsage.objects.exists())
        body['cancellation_policy_versions'] = versions
        first = self.client.post(self.url, body, format='json')
        retry = self.client.post(self.url, body, format='json')
        self.assertEqual((first.status_code, retry.status_code), (200, 200), (first.data, retry.data))
        self.assertEqual(first.data['confirmation_receipt_id'], retry.data['confirmation_receipt_id'])
        self.assertTrue(retry.data['replayed'])
        self.assertEqual(PostedTrialUsage.objects.count(), 1)
        self.assert_cancellation_agreement('fee_free')

    def test_pills_acknowledgement_is_required_and_retry_does_not_debit_twice(self):
        from rewards.models import PillLedgerEntry
        from rewards.services import _create_ledger_entry

        _create_ledger_entry(user=self.owner, rule=None, entry_type=PillLedgerEntry.EntryType.ADJUSTMENT,
                             source=PillLedgerEntry.Source.MANUAL, amount=1000, idempotency_key='acknowledgement-fixture')
        body, versions = self.frozen_cancellation_request()
        body['shift_id'] = self.shift.pk
        url = '/api/v1/pill-rewards/pay-shift/'
        self.assert_cancellation_acknowledgement_required(url, body, versions)
        spends = PillLedgerEntry.objects.filter(shift=self.shift, entry_type=PillLedgerEntry.EntryType.SPEND)
        self.assertFalse(spends.exists())
        body['cancellation_policy_versions'] = versions
        first = self.client.post(url, body, format='json')
        retry = self.client.post(url, body, format='json')
        self.assertEqual((first.status_code, retry.status_code), (200, 200), (first.data, retry.data))
        self.assertEqual(first.data['balance'], retry.data['balance'])
        self.assertEqual(spends.count(), 1)
        self.assert_cancellation_agreement('pills')

    def paid(self, attempt, *, intent, event_id=None):
        event = fixtures._StripeObject(
            id=event_id or f'evt_{intent}', type='checkout.session.completed',
            data=fixtures._StripeObject(object=fixtures._StripeObject(
                id=attempt.stripe_session_id, mode='payment', payment_status='paid',
                amount_total=attempt.expected_amount_cents, currency='aud', payment_intent=intent,
                metadata=attempt.parameters['metadata'],
            )),
        )
        with patch('billing.stripe_support.stripe.Webhook.construct_event', return_value=event):
            response = client_for().post(reverse('api_v1:billing:stripe_webhook'), b'{}', content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)

    def capture_alerts(self):
        from shifts.events import booking_alert
        captured = []
        def receive(sender, **kwargs):
            captured.append(kwargs)
        booking_alert.connect(receive, weak=False)
        self.addCleanup(booking_alert.disconnect, receive)
        return captured

    def assert_local_alert_urls(self, alerts):
        for alert in alerts:
            self.assertTrue(alert['action_url'].startswith('/'))
            self.assertNotIn('://', alert['action_url'])

    def prepare_anonymous_pharmacy_context(self):
        self.shift.visibility = 'PLATFORM'
        self.shift.post_anonymously = True
        self.shift.save(update_fields=['visibility', 'post_anonymously'])
        self.pharmacy.street_address = '15 Private Street'
        self.pharmacy.email = 'private-pharmacy@example.test'
        self.pharmacy.marketplace_business_phone = '0730000000'
        self.pharmacy.services, self.pharmacy.software = ['VACCINATION'], ['FRED']
        self.pharmacy.save(update_fields=['street_address', 'email', 'marketplace_business_phone',
                                         'services', 'software'])

    def worker_pharmacy_detail(self):
        response = client_for(self.worker).get(f'/api/v1/shift-offers/{self.offer.pk}/')
        self.assertEqual(response.status_code, 200, response.data)
        detail = response.data['shift_detail']['pharmacy_detail']
        self.assertEqual(detail.get('services'), ['VACCINATION'])
        self.assertEqual(detail.get('software'), ['FRED'])
        return detail

    def assert_waiting_pharmacy_identity_hidden(self):
        detail = self.worker_pharmacy_detail()
        self.assertEqual(detail['name'], 'Anonymous Pharmacy')
        for field in ('street_address', 'email', 'phone', 'abn', 'logo', 'latitude', 'longitude',
                      'google_place_id', 'owner', 'proprietor'):
            self.assertNotIn(field, detail)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.assertFalse(self.shift.slot_assignments.exists())

    def assert_booked_pharmacy_identity_revealed(self):
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED)
        detail = self.worker_pharmacy_detail()
        self.assertEqual(detail['name'], self.pharmacy.name)
        self.assertEqual(detail['street_address'], self.pharmacy.street_address)
        self.assertEqual(self.shift.slot_assignments.get().source_offer_id, self.offer.pk)

    def test_anonymous_context_stays_visible_while_identity_waits_for_verified_payment(self):
        self.prepare_anonymous_pharmacy_context()
        self.assert_waiting_pharmacy_identity_hidden()
        attempt = self.checkout_for(self.offer, session_id='cs_anonymous_context')
        self.assert_waiting_pharmacy_identity_hidden()
        self.paid(attempt, intent='pi_anonymous_context')
        self.assertTrue(ShiftPayment.objects.filter(stripe_payment_intent_id='pi_anonymous_context', status='paid').exists())
        self.assert_booked_pharmacy_identity_revealed()

    def test_anonymous_context_stays_visible_while_identity_waits_for_explicit_trial_confirmation(self):
        self.prepare_anonymous_pharmacy_context()
        self.owner.date_joined = timezone.now() - timedelta(days=1)
        self.owner.save(update_fields=['date_joined'])
        self.assert_waiting_pharmacy_identity_hidden()
        confirmed = self.client.post(self.url, {
            'offer_ids': [self.offer.pk], 'confirmation_method': 'trial',
        }, format='json')
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        self.checkout.assert_not_called()
        self.assertEqual(PostedTrialUsage.objects.filter(pharmacy=self.pharmacy).count(), 1)
        self.assert_booked_pharmacy_identity_revealed()

    def test_two_date_paid_booking_sends_one_confirmation_per_recipient(self):
        from shifts.engagement import shift_engagement_terms_version
        from shifts.notifications import shift_manager_recipients
        later = self.next_slot()
        self.shift.single_user_only = True
        self.shift.save(update_fields=['single_user_only'])
        self.offer.slot = None
        self.offer.save(update_fields=['slot'])
        self.terms(self.offer, self.slot, later)
        attempt = self.checkout_for(self.offer, session_id='cs_alert_two_dates')
        alerts = self.capture_alerts()
        with self.captureOnCommitCallbacks(execute=True):
            self.paid(attempt, intent='pi_alert_two_dates')
        confirmed = [a for a in alerts if a['kind'] == 'booking_confirmed']
        expected = {self.worker.pk, *(u.pk for u in shift_manager_recipients(self.shift))}
        self.assertCountEqual([pk for a in confirmed for pk in a['recipient_ids']], expected)
        key = f"booking:{self.offer.pk}:confirmed:{shift_engagement_terms_version(self.offer.engagement_terms_snapshot)}"
        self.assertTrue(all(a['event_key'] == key for a in confirmed))
        self.assert_local_alert_urls(alerts)

    def test_catalogue_notifies_applicants_only_when_their_scope_is_filled(self):
        from notifications.models import AlertEvent, AlertPreference
        from shifts.finalize import publish_filled_application_alerts
        from shifts.pricing import expand_shift_slots

        later = self.next_slot()
        later_offer = self.competing_offer(later)
        first_applicant = make_verified_pharmacist()
        whole_applicant = make_verified_pharmacist()
        opted_out = make_verified_pharmacist()
        competitor = self.competing_offer(self.slot)
        ShiftInterest.objects.create(shift=self.shift, slot=self.slot, user=first_applicant)
        ShiftInterest.objects.create(shift=self.shift, user=whole_applicant)
        ShiftInterest.objects.create(shift=self.shift, slot=self.slot, user=opted_out)
        ShiftInterest.objects.create(shift=self.shift, slot=self.slot, user=competitor.user)
        AlertPreference.objects.create(user=opted_out, category='offers',
                                       app_enabled=False, email_enabled=False)
        first_checkout = self.checkout_for(self.offer, session_id='cs_first_applicant')
        second_checkout = self.checkout_for(later_offer, session_id='cs_whole_applicant')
        kind = 'application_not_selected'
        self.assertFalse(AlertEvent.objects.filter(kind=kind).exists())

        with patch('notifications.alerts.queue_alert_email') as queued, \
                patch('notifications.alerts.deliver_created_notification'), \
                self.captureOnCommitCallbacks(execute=True):
            self.paid(first_checkout, intent='pi_first_applicant')
        notice = AlertEvent.objects.get(user=first_applicant, kind=kind)
        self.assertIsNotNone(notice.notification_id)
        self.assertEqual(notice.notification.payload, {
            'kind': kind, 'category': 'offers', 'important': False,
        })
        self.assertEqual(notice.notification.title, 'A shift you applied for was filled')
        self.assertTrue(notice.notification.action_url.startswith('/dashboard/'))
        self.assertNotIn(self.pharmacy.name, notice.notification.title + notice.notification.body)
        self.assertNotIn(self.worker.email, notice.notification.title + notice.notification.body)
        self.assertIn(notice.pk, [call.args[0] for call in queued.call_args_list])
        muted = AlertEvent.objects.get(user=opted_out, kind=kind)
        self.assertIsNone(muted.notification_id)
        self.assertEqual(muted.email_status, 'skipped')
        self.assertFalse(AlertEvent.objects.filter(user=whole_applicant, kind=kind).exists())
        self.assertFalse(AlertEvent.objects.filter(user=competitor.user, kind=kind).exists())
        self.assertEqual(AlertEvent.objects.filter(user=competitor.user, kind='competing_offer_displaced').count(), 1)
        self.assertEqual(AlertEvent.objects.filter(user=self.worker, kind='booking_confirmed').count(), 1)

        # Duplicate Stripe events and independent repeated publication must not
        # duplicate delivery; the second date is still open until its payment.
        with patch('notifications.alerts.queue_alert_email') as queued, \
                patch('notifications.alerts.deliver_created_notification'), \
                self.captureOnCommitCallbacks(execute=True):
            self.paid(first_checkout, intent='pi_first_applicant', event_id='evt_first_applicant_replay')
            publish_filled_application_alerts(self.shift, expand_shift_slots(self.shift),
                                             {(self.slot.pk, self.slot.date)})
        queued.assert_not_called()
        self.assertEqual(AlertEvent.objects.filter(user=first_applicant, kind=kind).count(), 1)
        with patch('notifications.alerts.queue_alert_email'), \
                patch('notifications.alerts.deliver_created_notification'), \
                self.captureOnCommitCallbacks(execute=True):
            self.paid(second_checkout, intent='pi_whole_applicant')
        self.assertEqual(AlertEvent.objects.filter(user=whole_applicant, kind=kind).count(), 1)
        self.assertEqual(AlertEvent.objects.filter(user=first_applicant, kind=kind).count(), 1)
        self.assertEqual(self.shift.slot_assignments.count(), 2)

    def test_expired_pending_offer_sends_alert(self):
        self.offer.status = ShiftOffer.Status.PENDING
        self.offer.expires_at = timezone.now() - timedelta(minutes=1)
        self.offer.save(update_fields=['status', 'expires_at'])
        alerts = self.capture_alerts()
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.get('/api/v1/shift-offers/')
        self.assertEqual(response.status_code, 200)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.EXPIRED)
        self.assertTrue(any(a['kind'] == 'offer_expired' for a in alerts))
        self.assert_local_alert_urls(alerts)

    def test_first_successful_checkout_wins_and_replay_never_refunds_it(self):
        winner = self.competing_offer(self.slot)
        older = self.checkout_for(self.offer, session_id='cs_older')
        newer = self.checkout_for(winner, session_id='cs_newer')
        with patch('billing.stripe_support.stripe.Refund.create', return_value={'id': 're_lost', 'status': 'succeeded'}) as refund:
            self.paid(newer, intent='pi_winner')
            self.paid(newer, intent='pi_winner', event_id='evt_same_paid_intent_different_delivery')
            refund.assert_not_called()
            self.paid(older, intent='pi_lost')
            self.paid(older, intent='pi_lost', event_id='evt_loser_retry')
            refund.assert_called_once_with(payment_intent='pi_lost', idempotency_key='shift-booking-refund:pi_lost')
        self.assertEqual(self.shift.slot_assignments.get().source_offer_id, winner.pk)
        self.assertEqual(ShiftPayment.objects.get(stripe_payment_intent_id='pi_lost').stripe_refund_id, 're_lost')

    def test_distinct_intent_on_the_winning_session_is_refunded(self):
        checkout = self.checkout_for(self.offer, session_id='cs_same_session')
        with patch('billing.stripe_support.stripe.Refund.create', return_value={'id': 're_duplicate'}) as refund:
            self.paid(checkout, intent='pi_first')
            self.paid(checkout, intent='pi_actual_duplicate')
            refund.assert_called_once_with(
                payment_intent='pi_actual_duplicate', idempotency_key='shift-booking-refund:pi_actual_duplicate',
            )
        self.assertEqual(self.shift.slot_assignments.count(), 1)
        self.assertFalse(ShiftPayment.objects.get(stripe_payment_intent_id='pi_first').reconciliation_required)

    def test_one_stale_occurrence_rolls_back_entire_paid_selection(self):
        later_slot = self.next_slot()
        later = self.competing_offer(later_slot)
        attempt = self.checkout_for(self.offer, later, session_id='cs_both')
        # Two workers on one post are two one-day bookings: $30 each, not one two-day $50 booking.
        self.assertEqual(attempt.expected_amount_cents, 6000)
        # The worker takes an overlapping assignment on a separate roster after checkout opens.
        roster = Shift.objects.create(
            pharmacy=self.pharmacy, role_needed='PHARMACIST', is_roster_container=True,
        )
        overlap = ShiftSlot.objects.create(
            shift=roster, date=later_slot.date, start_time=time(10), end_time=time(15),
        )
        ShiftSlotAssignment.objects.create(shift=roster, slot=overlap, slot_date=overlap.date, user=later.user)
        with patch('billing.stripe_support.stripe.Refund.create', return_value={'id': 're_stale'}) as refund:
            self.paid(attempt, intent='pi_atomic')
            refund.assert_called_once()
        self.assertFalse(self.shift.slot_assignments.exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)

    def test_explicitly_requested_identity_is_refused_before_any_provider_charge(self):
        from uuid import uuid4
        self.shift.visibility = 'PLATFORM'
        self.shift.save(update_fields=['visibility'])
        requested = self.client.post(f'/api/v1/shift-offers/{self.offer.pk}/requirements/', {
            'request_id': str(uuid4()), 'expected_version': 0,
            'requirements': [{'code': 'ID', 'mode': 'VERIFIED'}],
        }, format='json')
        self.assertEqual(requested.status_code, 201, requested.data)
        reviewed = client_for(self.worker).post(f'/api/v1/shift-offers/{self.offer.pk}/review-requirements/',
            {'version': 1}, format='json')
        self.assertEqual(reviewed.status_code, 200, reviewed.data)
        response = self.client.post(self.url, {'offer_ids': [self.offer.pk]}, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(response.data['code'], 'worker_requirements_unmet')
        self.checkout.assert_not_called()
        self.assertFalse(FulfillmentCheckout.objects.filter(shift=self.shift).exists())
        self.assertFalse(self.shift.slot_assignments.exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)

    def test_verified_paid_fulfillment_rechecks_requested_evidence_and_keeps_existing_refund_replay(self):
        from uuid import uuid4
        from onboarding.models import PharmacistOnboarding

        self.shift.visibility = 'PLATFORM'
        self.shift.save(update_fields=['visibility'])
        profile = PharmacistOnboarding.objects.get(user=self.worker)
        profile.gov_id_verified = True
        profile.save(update_fields=['gov_id_verified'])
        requested = self.client.post(f'/api/v1/shift-offers/{self.offer.pk}/requirements/', {
            'request_id': str(uuid4()), 'expected_version': 0,
            'requirements': [{'code': 'ID', 'mode': 'VERIFIED'}],
        }, format='json')
        self.assertEqual(requested.status_code, 201, requested.data)
        reviewed = client_for(self.worker).post(f'/api/v1/shift-offers/{self.offer.pk}/review-requirements/',
            {'version': 1}, format='json')
        self.assertEqual(reviewed.status_code, 200, reviewed.data)
        attempt = self.checkout_for(self.offer, session_id='cs_requested_identity')
        frozen_terms = self.offer.engagement_terms_snapshot

        # Evidence may change after checkout creation. The signed paid event must
        # recheck it at fulfillment and reuse the existing reconciliation policy.
        profile.gov_id_verified = False
        profile.save(update_fields=['gov_id_verified'])
        with patch('billing.stripe_support.stripe.Refund.create', return_value={'id': 're_identity_changed'}) as refund:
            self.paid(attempt, intent='pi_identity_changed')
            self.paid(attempt, intent='pi_identity_changed', event_id='evt_identity_changed_replay')
            refund.assert_called_once_with(payment_intent='pi_identity_changed',
                idempotency_key='shift-booking-refund:pi_identity_changed')
        payment = ShiftPayment.objects.get(stripe_payment_intent_id='pi_identity_changed')
        self.assertTrue(payment.reconciliation_required)
        self.assertEqual(payment.reconciliation_reason, 'paid_work_unavailable')
        self.assertEqual(payment.stripe_refund_id, 're_identity_changed')
        self.assertEqual(ShiftPayment.objects.filter(stripe_payment_intent_id='pi_identity_changed').count(), 1)
        self.assertFalse(self.shift.slot_assignments.exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.assertEqual(self.offer.engagement_terms_snapshot, frozen_terms)

    def test_mixed_legacy_and_modern_selection_is_refused_without_charge(self):
        later = self.next_slot()
        legacy = ShiftOffer.objects.create(
            shift=self.shift, slot=later, user=make_verified_pharmacist(),
            status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT, offered_slot_date=later.date,
        )
        response = self.client.post(self.url, {'offer_ids': [legacy.pk, self.offer.pk]}, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('separately', str(response.data))
        self.checkout.assert_not_called()
        self.assertFalse(self.shift.slot_assignments.exists())

    def test_changed_frozen_occurrence_is_refused_before_checkout_even_with_smaller_request(self):
        later = self.next_slot()
        self.shift.single_user_only = True
        self.shift.save(update_fields=['single_user_only'])
        self.offer.slot = None
        self.offer.save(update_fields=['slot'])
        self.terms(self.offer, self.slot, later)
        # Simulate a stale or externally modified historical post. No request
        # may pay for a subset of the frozen terms without fresh worker consent.
        ShiftSlot.objects.filter(pk=later.pk).update(date=later.date + timedelta(days=3))
        for payload in ({'offer_ids': [self.offer.pk]},
                        {'offer_ids': [self.offer.pk], 'occurrence_ids': {
                            str(self.offer.pk): [f'{self.slot.pk}:{self.slot.date}'],
                        }}):
            response = self.client.post(self.url, payload, format='json')
            self.assertEqual(response.status_code, 400, response.data)
            self.assertEqual(response.data['code'], 'booking_selection_unavailable')
        self.checkout.assert_not_called()
        self.assertFalse(self.shift.slot_assignments.exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)

    def test_deleted_frozen_occurrences_cannot_turn_into_slotless_booking(self):
        from rest_framework.exceptions import ValidationError
        from shifts.finalize import finalize_shift_offer

        self.shift.single_user_only = True
        self.shift.save(update_fields=['single_user_only'])
        self.offer.slot = None
        self.offer.save(update_fields=['slot'])
        self.terms(self.offer, self.slot)
        self.slot.delete()
        with self.assertRaises(ValidationError):
            finalize_shift_offer(self.offer)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.assertFalse(self.shift.slot_assignments.exists())

    def test_reduced_dates_require_worker_consent_and_decline_keeps_original(self):
        later = self.next_slot()
        self.shift.single_user_only = True
        self.shift.save(update_fields=['single_user_only'])
        self.offer.slot = None
        self.offer.save(update_fields=['slot'])
        self.terms(self.offer, self.slot, later)
        original = self.offer.engagement_terms_snapshot
        occurrence = f'{later.pk}:{later.date}'
        refused = self.client.post(self.url, {
            'offer_ids': [self.offer.pk], 'occurrence_ids': {str(self.offer.pk): [occurrence]},
        }, format='json')
        self.assertEqual(refused.status_code, 400)
        self.assertEqual(refused.data['code'], 'worker_date_consent_required')
        self.checkout.assert_not_called()
        base = f'/api/v1/shift-offers/{self.offer.pk}'
        proposed = self.client.post(f'{base}/propose-reduced-dates/', {'occurrence_ids': [occurrence]}, format='json')
        self.assertEqual(proposed.status_code, 200, proposed.data)
        version = proposed.data['reduced_date_proposal']['version']
        declined = client_for(self.worker).post(
            f'{base}/decide-reduced-dates/', {'version': version, 'decision': 'decline'}, format='json',
        )
        self.assertEqual(declined.status_code, 200, declined.data)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.engagement_terms_snapshot, original)
        proposed = self.client.post(f'{base}/propose-reduced-dates/', {'occurrence_ids': [occurrence]}, format='json')
        revised = client_for(self.worker).post(f'{base}/decide-reduced-dates/', {
            'version': proposed.data['reduced_date_proposal']['version'], 'decision': 'accept',
        }, format='json')
        self.assertEqual(revised.status_code, 200, revised.data)
        self.offer.refresh_from_db()
        paid = self.checkout_for(self.offer, session_id='cs_consented')
        self.assertEqual(paid.expected_amount_cents, 3000)
        self.paid(paid, intent='pi_consented')
        self.assertEqual(list(self.shift.slot_assignments.values_list('slot_id', flat=True)), [later.pk])

    def test_manager_can_book_original_dates_while_reduction_is_pending(self):
        later = self.next_slot()
        self.shift.single_user_only = True
        self.shift.save(update_fields=['single_user_only'])
        self.offer.slot = None
        self.offer.save(update_fields=['slot'])
        self.terms(self.offer, self.slot, later)
        _, cancellation_versions = self.frozen_cancellation_request()
        base = f'/api/v1/shift-offers/{self.offer.pk}'
        reduced = f'{later.pk}:{later.date}'
        manager = make_verified_pharmacist()
        membership = Membership.objects.create(
            user=manager, pharmacy=self.pharmacy, role='PHARMACIST', status='ACCEPTED',
            employment_type='CASUAL', is_active=True,
        )
        PharmacyAdmin.objects.create(
            user=manager, pharmacy=self.pharmacy, membership=membership, admin_level='MANAGER',
            staff_role='PHARMACIST', created_by=self.owner,
        )
        proposal_url = f'{base}/propose-reduced-dates/'
        self.assertEqual(client_for(self.worker).post(
            proposal_url, {'occurrence_ids': [reduced]}, format='json',
        ).status_code, 404)
        proposed = client_for(manager).post(proposal_url, {'occurrence_ids': [reduced]}, format='json')
        self.assertEqual(proposed.status_code, 200, proposed.data)
        version = proposed.data['reduced_date_proposal']['version']

        refused = self.client.post(self.url, {
            'offer_ids': [self.offer.pk],
            'occurrence_ids': {str(self.offer.pk): [reduced]},
            'cancellation_policy_versions': cancellation_versions,
        }, format='json')
        self.assertEqual(refused.status_code, 400, refused.data)
        self.assertEqual(refused.data['code'], 'worker_date_consent_required')
        self.checkout.assert_not_called()

        self.offer.refresh_from_db()
        attempt = self.checkout_for(self.offer, session_id='cs_original_dates')
        self.paid(attempt, intent='pi_original_dates')
        self.assertSetEqual(set(self.shift.slot_assignments.values_list('slot_id', flat=True)),
                            {self.slot.pk, later.pk})
        stale = client_for(self.worker).post(f'{base}/decide-reduced-dates/',
                                             {'version': version, 'decision': 'accept'}, format='json')
        self.assertEqual(stale.status_code, 400, stale.data)

    def test_one_worker_pays_one_tiered_fee_for_all_their_days(self):
        second = self.next_slot()
        third = ShiftSlot.objects.create(
            shift=self.shift, date=second.date + timedelta(days=1), start_time=time(9), end_time=time(17),
        )
        self.shift.single_user_only = True
        self.shift.save(update_fields=['single_user_only'])
        self.offer.slot = None
        self.offer.save(update_fields=['slot'])
        self.terms(self.offer, self.slot, second, third)
        attempt = self.checkout_for(self.offer, session_id='cs_three_days')
        self.assertEqual(attempt.expected_amount_cents, 7000)  # $30 + $20 + $20

    def test_pre_expiry_publication_uses_final_trial_quota_even_after_expiry(self):
        self.owner.date_joined = timezone.now() - timedelta(days=100)
        self.owner.save(update_fields=['date_joined'])
        Shift.objects.filter(pk=self.shift.pk).update(created_at=self.owner.date_joined + timedelta(days=20))
        PostedTrialUsage.objects.bulk_create([
            PostedTrialUsage(pharmacy=self.pharmacy, original_shift_id=self.shift.pk + index + 1,
                             work_date=self.slot.date)
            for index in range(9)
        ])
        confirmed = self.client.post(self.url, {
            'offer_ids': [self.offer.pk], 'confirmation_method': 'trial',
        }, format='json')
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        self.assertEqual(PostedTrialUsage.objects.filter(pharmacy=self.pharmacy).count(), 10)
        self.assertEqual(self.shift.slot_assignments.get().source_offer_id, self.offer.pk)
        self.checkout.assert_not_called()


    def test_confirmation_on_disjoint_dates_keeps_both_bookings(self):
        later = self.competing_offer(self.next_slot())
        early_checkout = self.checkout_for(self.offer, session_id='cs_early')
        late_checkout = self.checkout_for(later, session_id='cs_late')
        with patch('billing.stripe_support.stripe.Refund.create') as refund:
            self.paid(late_checkout, intent='pi_late')
            self.paid(early_checkout, intent='pi_early')
            refund.assert_not_called()
        self.assertCountEqual(self.shift.slot_assignments.values_list('source_offer_id', flat=True), [
            self.offer.pk, later.pk,
        ])

    @override_settings(AHPRA_ENFORCEMENT_ENABLED=False)
    def test_replacement_credit_is_exact_and_consumed_without_trial_or_provider(self):
        credit = SuspensionRepostCredit.objects.create(
            pharmacy_id=self.pharmacy.pk, shift_id=self.shift.pk, slot_id=self.slot.pk,
            work_date=self.slot.date, cancelled_assignment_id=123,
        )
        other = self.competing_offer(self.next_slot())
        mixed = self.client.post(self.url, {'offer_ids': [self.offer.pk, other.pk]}, format='json')
        self.assertEqual(mixed.status_code, 400, mixed.data)
        confirmed = self.client.post(self.url, {
            'offer_ids': [self.offer.pk], 'confirmation_method': 'suspension_repost',
        }, format='json')
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        credit.refresh_from_db()
        self.assertIsNotNone(credit.used_at)
        self.assertFalse(PostedTrialUsage.objects.exists())
        self.checkout.assert_not_called()
        self.assertEqual(self.shift.slot_assignments.get().source_offer_id, self.offer.pk)

    @override_settings(AHPRA_ENFORCEMENT_ENABLED=True)
    def test_suspension_cancels_confirmed_locum_casual_booking_and_grants_one_credit(self):
        self.offer.status = ShiftOffer.Status.ACCEPTED
        self.offer.save(update_fields=['status'])
        assignment = ShiftSlotAssignment.objects.create(
            shift=self.shift, slot=self.slot, slot_date=self.slot.date, user=self.worker, source_offer=self.offer,
        )

        self.assertEqual(cancel_upcoming_assignments(self.worker), {'cancelled': [
            {'id': self.shift.pk, 'date': self.slot.date.isoformat(), 'pharmacy': self.pharmacy.name,
             'pharmacy_id': self.pharmacy.pk},
        ], 'retained': []})
        self.assertFalse(ShiftSlotAssignment.objects.filter(pk=assignment.pk).exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.DECLINED)
        self.assertEqual(cancel_upcoming_assignments(self.worker), {'cancelled': [], 'retained': []})
        self.assertEqual(list(SuspensionRepostCredit.objects.values_list(
            'cancelled_assignment_id', 'pharmacy_id', 'shift_id', 'slot_id', 'work_date',
        )), [(assignment.pk, self.pharmacy.pk, self.shift.pk, self.slot.pk, self.slot.date)])

    @override_settings(AHPRA_ENFORCEMENT_ENABLED=True)
    def test_suspension_keeps_roster_booking_without_public_source(self):
        self.shift.is_roster_container = True
        self.shift.visibility = 'PLATFORM'
        self.shift.save(update_fields=['is_roster_container', 'visibility'])
        self.offer.status = ShiftOffer.Status.ACCEPTED
        self.offer.save(update_fields=['status'])
        assignment = ShiftSlotAssignment.objects.create(
            shift=self.shift, slot=self.slot, slot_date=self.slot.date, user=self.worker, source_offer=self.offer,
        )

        self.assertEqual(cancel_upcoming_assignments(self.worker), {'cancelled': [], 'retained': []})
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=assignment.pk).exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED)
        self.assertFalse(SuspensionRepostCredit.objects.exists())

    def test_booking_amendment_notifies_only_current_counterparty_and_deduplicates_retries(self):
        from client_profile.characterization_support import make_user
        from notifications.models import AlertEvent
        from organizations.models import PharmacyAdmin
        checkout = self.checkout_for(self.offer, session_id='cs_amendment_alerts')
        self.paid(checkout, intent='pi_amendment_alerts')
        assignment = self.shift.slot_assignments.get()
        endpoint = f'/api/v1/shift-offers/{self.offer.pk}/booked-occurrences/{assignment.pk}'
        unrelated = make_user('OWNER')
        communications = make_user('OWNER')
        PharmacyAdmin.objects.create(user=communications, pharmacy=self.shift.pharmacy,
                                     admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)

        worker_api = client_for(self.worker)
        with patch('notifications.alerts.queue_alert_email'), \
                patch('notifications.alerts.deliver_created_notification'), \
                self.captureOnCommitCallbacks(execute=True):
            refused = client_for(unrelated).post(f'{endpoint}/propose-amendment/',
                                                 {'notes': 'Foreign change'}, format='json')
            self.assertIn(refused.status_code, (403, 404))
            first = self.client.post(f'{endpoint}/propose-amendment/',
                                     {'notes': 'Bring a badge.'}, format='json')
            self.assertEqual(first.status_code, 200, first.data)
            retry = self.client.post(f'{endpoint}/propose-amendment/',
                                     {'notes': 'Bring a badge.'}, format='json')
            self.assertEqual(retry.status_code, 200, retry.data)
            self.assertEqual(retry.data['proposal'], first.data['proposal'])
            version = first.data['proposal']['version']
            refused = client_for(unrelated).post(f'{endpoint}/decide-amendment/',
                                                  {'version': version, 'decision': 'accept'}, format='json')
            self.assertIn(refused.status_code, (403, 404))
            declined = worker_api.post(f'{endpoint}/decide-amendment/',
                                       {'version': version, 'decision': 'decline'}, format='json')
            self.assertEqual(declined.status_code, 200, declined.data)
            replay = worker_api.post(f'{endpoint}/decide-amendment/',
                                     {'version': version, 'decision': 'decline'}, format='json')
            self.assertEqual(replay.status_code, 400, replay.data)

        self.assertCountEqual(AlertEvent.objects.filter(kind__in=('amendment_proposed', 'amendment_declined'))
                              .values_list('user_id', 'kind'), [
                                  (self.worker.pk, 'amendment_proposed'),
                                  (self.owner.pk, 'amendment_declined'),
                              ])
        assignment.refresh_from_db()
        self.assertEqual(assignment.booking_amendment, {})
        self.assertFalse(assignment.engagement_terms_snapshot.get('agreed_booking_changes'))

        with patch('notifications.alerts.queue_alert_email'), \
                patch('notifications.alerts.deliver_created_notification'), \
                self.captureOnCommitCallbacks(execute=True):
            worker_proposal = worker_api.post(f'{endpoint}/propose-amendment/',
                                              {'notes': 'Worker request'}, format='json')
        self.assertEqual(worker_proposal.status_code, 200, worker_proposal.data)
        version = worker_proposal.data['proposal']['version']
        recipients = AlertEvent.objects.filter(
            kind='amendment_proposed', event_key=f'booking:{assignment.pk}:amendment:{version}:proposed',
        ).values_list('user_id', flat=True)
        self.assertIn(self.owner.pk, recipients)
        self.assertNotIn(communications.pk, recipients)
        self.assertNotIn(unrelated.pk, recipients)
        self.assertNotIn(self.worker.pk, recipients)

    def test_mutual_changes_keep_existing_terms_until_other_party_agrees(self):
        checkout = self.checkout_for(self.offer, session_id='cs_amendment')
        self.paid(checkout, intent='pi_amendment')
        assignment = self.shift.slot_assignments.get()
        endpoint = f'/api/v1/shift-offers/{self.offer.pk}/booked-occurrences/{assignment.pk}'
        revision = self.client.post(f'{endpoint}/propose-amendment/', {
            'start_time': '10:00', 'end_time': '16:00', 'break_minutes': 30, 'notes': 'Bring a badge.',
        }, format='json')
        self.assertEqual(revision.status_code, 200, revision.data)
        self.assertEqual(revision.data['proposal']['estimated_base_pay'], '385.00')
        self.assertNotEqual(revision.data['estimated_base_pay'], revision.data['proposal']['estimated_base_pay'])
        self.slot.refresh_from_db()
        self.assertEqual(self.slot.start_time, time(9))
        version = revision.data['proposal']['version']
        spoof = self.client.post(f'{endpoint}/decide-amendment/', {
            'version': version, 'decision': 'accept',
        }, format='json')
        self.assertEqual(spoof.status_code, 403)
        agreed = client_for(self.worker).post(f'{endpoint}/decide-amendment/', {
            'version': version, 'decision': 'accept',
        }, format='json')
        self.assertEqual(agreed.status_code, 200, agreed.data)
        self.slot.refresh_from_db()
        self.assertEqual(self.slot.start_time, time(10))
        self.assertEqual(self.slot.planned_break_minutes, 30)
        self.assertEqual(agreed.data['notes'], 'Bring a badge.')
        self.assertEqual(agreed.data['version'], version)
        self.assertEqual(agreed.data['estimated_base_pay'], '385.00')
        self.assertIsNone(agreed.data['proposal'])
        assignment.refresh_from_db()
        schedule = assignment.engagement_terms_snapshot['reminder_schedule']
        self.assertEqual(schedule['version'], version)
        self.assertIn('confirmed_at', schedule)
        note = self.client.post(f'{endpoint}/propose-amendment/', {'notes': 'Use the side entrance.'}, format='json')
        self.assertEqual(note.status_code, 200, note.data)
        decided = client_for(self.worker).post(f'{endpoint}/decide-amendment/', {
            'version': note.data['proposal']['version'], 'decision': 'accept',
        }, format='json')
        self.assertEqual(decided.status_code, 200, decided.data)
        assignment.refresh_from_db()
        self.assertEqual(assignment.engagement_terms_snapshot['reminder_schedule'], schedule)

    @override_settings(AHPRA_ENFORCEMENT_ENABLED=False)
    def test_talent_reference_creates_offer_without_revealing_author_to_manager(self):
        from organizations.proprietor_test_support import verified_publication_proprietor
        from talent.models import ExplorerPost

        verified_publication_proprietor(self.pharmacy, self.owner)
        self.shift.visibility = 'PLATFORM'
        self.shift.save(update_fields=['visibility'])
        candidate = make_verified_pharmacist()
        post = ExplorerPost.objects.create(
            author_user=candidate, headline='Casual pharmacist', reference_code='M1TEST',
            is_anonymous=True,
        )
        endpoint = '/api/v1/explorer-posts/offer-by-reference/'
        body = {'reference_code': post.reference_code, 'shift_id': self.shift.pk,
                'slot_id': self.slot.pk, 'slot_date': str(self.slot.date)}
        denied = client_for(self.worker).post(endpoint, body, format='json')
        self.assertEqual(denied.status_code, 403)
        sent = self.client.post(endpoint, body, format='json')
        self.assertEqual(sent.status_code, 200, sent.data)
        self.assertEqual(set(sent.data), {'offer_id', 'detail'})
        offer = ShiftOffer.objects.get(pk=sent.data['offer_id'])
        self.assertEqual(offer.user_id, candidate.pk)
        self.assertEqual(offer.offered_slot_date, self.slot.date)
        self.assertEqual(offer.status, ShiftOffer.Status.PENDING)
        replay = self.client.post(endpoint, body, format='json')
        self.assertEqual(replay.status_code, 200, replay.data)
        self.assertEqual(replay.data['offer_id'], offer.pk)
        self.assertEqual(self.shift.offers.filter(user=candidate).count(), 1)

        post.hidden_at = timezone.now()
        post.save(update_fields=['hidden_at'])
        hidden = self.client.post(endpoint, body, format='json')
        self.assertEqual(hidden.status_code, 404)
        self.assertEqual(self.shift.offers.filter(user=candidate).count(), 1)

        self.shift.visibility = 'LOCUM_CASUAL'
        self.shift.save(update_fields=['visibility'])
        denied_non_public = self.client.post(endpoint, body, format='json')
        self.assertEqual(denied_non_public.status_code, 403)
        self.assertEqual(self.shift.offers.filter(user=candidate).count(), 1)
