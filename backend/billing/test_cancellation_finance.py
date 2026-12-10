"""Only synthetic provider objects are used by M8 financial tests."""
from datetime import datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.db import connection, transaction
from django.test import SimpleTestCase, TestCase, TransactionTestCase, override_settings
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from billing.models import BookingCancellationRefund, ShiftPayment, FulfillmentCheckout, FulfillmentReservation
from billing.cancellation_eligibility import confirmed_standard_bundle_refund_cents, standard_two_to_one_refund_cents
from billing.cancellation_finance import retry_cancellation_refund, settle_due_repost
from shifts.booking_cancellation import choose_platform_remedy, prepare_cancellation_invoice, resolve_cancellation_case, submit_case_response
from shifts.models import SuspensionRepostCredit
from shifts.test_booking_cancellation import CancellationFixture
from worker_finance.models import Delivery


class CancellationBundleRepricingTests(SimpleTestCase):
    def setUp(self):
        self.bundle = dict(paid_cents=5000, original_day_count=2, surviving_day_count=1,
                           is_subscriber=False, prior_day_count=0, already_refunded_cents=0,
                           initiator='pharmacy', kind='cancel', notice=timedelta(hours=72))

    def test_two_paid_days_reprice_to_one_day_instead_of_an_equal_share(self):
        refund = standard_two_to_one_refund_cents(**self.bundle)
        self.assertEqual(refund, 2000)
        self.assertEqual(self.bundle['paid_cents'] - refund, 3000)

    def test_platform_refund_uses_only_the_24_hour_boundary_not_worker_pay_bands(self):
        for notice, expected in (
            (timedelta(hours=72), 2000),
            (timedelta(hours=49), 2000),
            (timedelta(hours=25), 2000),
            (timedelta(hours=24), 2000),
            (timedelta(hours=24) - timedelta(microseconds=1), 0),
            (timedelta(0), 0),
            (-timedelta(seconds=1), 0),
        ):
            with self.subTest(notice=notice):
                self.assertEqual(standard_two_to_one_refund_cents(**{**self.bundle, 'notice': notice}), expected)

    def test_unapproved_or_inconsistent_inputs_do_not_return_an_automatic_quote(self):
        for changes in (
            {'already_refunded_cents': 1000},
            {'prior_day_count': 1},
            {'is_subscriber': True, 'paid_cents': 2500},
            {'is_subscriber': None},
            {'paid_cents': 4500},
            {'original_day_count': 3, 'surviving_day_count': 2, 'paid_cents': 7000},
            {'surviving_day_count': 0},
            {'surviving_day_count': 2},
            {'notice': 86400},
            {'initiator': 'worker'},
            {'kind': 'no_show'},
            {'kind': 'mutual'},
            {'paid_cents': Decimal('5000')},
        ):
            with self.subTest(changes=changes):
                self.assertIsNone(standard_two_to_one_refund_cents(**{**self.bundle, **changes}))


class StandardBundleFixture(CancellationFixture):
    def bundle(self, *, duplicate_date=False, cancel_extra=False, notice=timedelta(hours=24), automatic=False):
        from billing.checkout_reservations import BOOKING_POLICY
        from billing.locum_fees import LOCUM_FEE_POLICY
        from shifts.booking_cancellation import cancellation_preview, request_cancellation
        from shifts.cancellation_policy import occurrence_time_facts

        first = self.assignment
        start = datetime.fromisoformat(occurrence_time_facts(first)['start_at'])
        last = self.book(start + timedelta(days=3))
        effective_cancel = start - notice
        assignments = [first, last]
        if duplicate_date:
            extra_start = start if cancel_extra else start + (
                timedelta(minutes=15) if start.hour < 23 else -timedelta(minutes=15))
            extra = self.book(extra_start)
            assignments.append(extra)
        for row in assignments:
            row.engagement_terms_snapshot = {**row.engagement_terms_snapshot,
                'booking_site': {'timezone': self.pharmacy.timezone}}
            row.save(update_fields=['engagement_terms_snapshot'])
        dates = sorted({row.slot_date.isoformat() for row in assignments})
        payment = ShiftPayment.objects.create(owner=self.owner, shift=self.shift, payment_type='fulfillment',
            payment_method='card', status='paid', amount_aud='50.00', stripe_payment_intent_id=f'pi_synthetic_{uuid4().hex}',
            paid_at=effective_cancel - timedelta(hours=2))
        attempt = FulfillmentCheckout.objects.create(shift=self.shift, original_shift_id=self.shift.pk,
            actor=self.owner, offer_ids=sorted(row.source_offer_id for row in assignments), parameter_hash='synthetic',
            expected_amount_cents=5000, state='complete', payment=payment,
            stripe_session_id=f'cs_synthetic_{uuid4().hex}', parameters={
                'metadata': {'booking_policy': BOOKING_POLICY},
                'locum_fee_confirmed_at': (effective_cancel - timedelta(hours=1)).isoformat(),
                'locum_fee_snapshot': {
                    'version': LOCUM_FEE_POLICY, 'currency': 'AUD', 'gross_cents': 5000,
                    'original_shift_id': self.shift.pk, 'subscriber': {'eligible': False},
                    'workers': [{'worker_id': self.worker.pk, 'gross_cents': 5000,
                        'selected_dates': dates, 'new_dates': dates, 'prior_dates': [],
                        'prior_day_count': 0, 'new_day_count': 2, 'total_day_count': 2}],
                },
            })
        for row in assignments:
            FulfillmentReservation.objects.create(checkout=attempt,
                occurrence_key=f'{row.shift_id}:{row.slot_id}:{row.slot_date}')
        change = [first.pk, extra.pk] if duplicate_date and cancel_extra else [first.pk]
        preview = cancellation_preview(self.owner, shift_id=self.shift.pk, assignment_ids=change, now=effective_cancel)
        with override_settings(BILLING_BUNDLE_CANCELLATION_REFUNDS_ENABLED=automatic):
            case = request_cancellation(self.owner, shift_id=self.shift.pk, assignment_ids=change,
                preview_token=preview['preview_token'], reason='Synthetic pharmacy cancellation',
                request_key=uuid4(), now=effective_cancel)
        return case, attempt, payment


@override_settings(CELERY_TASK_ALWAYS_EAGER=False, STRIPE_SECRET_KEY='sk_test_CancellationSyntheticOnly',
                   BILLING_CANCELLATION_REFUNDS_ENABLED=False)
class StandardBundleEligibilityTests(StandardBundleFixture, TestCase):
    def test_exact_24_hour_platform_refund_is_not_reduced_by_worker_fee(self):
        case, attempt, payment = self.bundle()
        self.assertEqual(case.fee_amount, Decimal('48.00'))
        with patch('billing.payment_events.stripe.Refund.create') as provider:
            self.assertEqual(confirmed_standard_bundle_refund_cents(case), 2000)
        provider.assert_not_called()
        case.refresh_from_db()
        payment.refresh_from_db()
        self.assertEqual(case.platform_remedy, 'not_requested')
        self.assertEqual(payment.refunded_amount_aud, 0)
        self.assertEqual(attempt.reservations.filter(active=True).count(), 1)

    def test_retaining_any_occurrence_on_the_date_does_not_remove_a_booked_day(self):
        case, _, _ = self.bundle(duplicate_date=True)
        self.assertIsNone(confirmed_standard_bundle_refund_cents(case))

    def test_cancelling_two_same_day_occurrences_counts_as_one_day(self):
        case, _, _ = self.bundle(duplicate_date=True, cancel_extra=True)
        self.assertEqual(case.occurrences.count(), 2)
        self.assertEqual(confirmed_standard_bundle_refund_cents(case), 2000)

    def test_inside_final_24_hours_returns_zero_platform_refund(self):
        case, _, _ = self.bundle(notice=timedelta(hours=24) - timedelta(microseconds=1))
        self.assertEqual(case.fee_amount, Decimal('72.00'))
        self.assertEqual(confirmed_standard_bundle_refund_cents(case), 0)

    def test_unallocated_earlier_worker_payment_requires_review(self):
        case, attempt, _ = self.bundle()
        FulfillmentCheckout.objects.create(shift=self.shift, original_shift_id=self.shift.pk,
            actor=self.owner, offer_ids=attempt.offer_ids, parameter_hash='synthetic_prior',
            expected_amount_cents=3000, state='complete')
        self.assertIsNone(confirmed_standard_bundle_refund_cents(case))

    def test_unallocated_legacy_payment_without_checkout_requires_review(self):
        case, _, _ = self.bundle()
        ShiftPayment.objects.create(owner=self.owner, shift=self.shift, payment_type='fulfillment',
            payment_method='card', status='paid', amount_aud='30.00')
        self.assertIsNone(confirmed_standard_bundle_refund_cents(case))

    def test_paid_basis_prior_day_discount_missing_quote_and_prior_refund_remain_review(self):
        from copy import deepcopy
        case, attempt, payment = self.bundle()
        original = deepcopy(attempt.parameters)
        for changes in ({'prior_day_count': 1}, {'prior_dates': ['2000-01-01']},
                        {'selected_dates': []}, {'gross_cents': 2500}):
            with self.subTest(changes=changes):
                attempt.parameters = deepcopy(original)
                attempt.parameters['locum_fee_snapshot']['workers'][0].update(changes)
                attempt.save(update_fields=['parameters'])
                self.assertIsNone(confirmed_standard_bundle_refund_cents(case))
        for key, value in (('subscriber', {'eligible': True}), ('version', 'legacy'), ('currency', None)):
            with self.subTest(key=key):
                attempt.parameters = deepcopy(original)
                attempt.parameters['locum_fee_snapshot'][key] = value
                attempt.save(update_fields=['parameters'])
                self.assertIsNone(confirmed_standard_bundle_refund_cents(case))
        attempt.parameters = {}
        attempt.save(update_fields=['parameters'])
        self.assertIsNone(confirmed_standard_bundle_refund_cents(case))
        attempt.parameters = original
        attempt.save(update_fields=['parameters'])
        for changes in ({'amount_aud': Decimal('45.00')}, {'stripe_refund_id': 're_synthetic_prior'},
                        {'refunded_amount_aud': Decimal('5.00')}, {'reconciliation_required': True}):
            with self.subTest(changes=changes):
                ShiftPayment.objects.filter(pk=payment.pk).update(amount_aud=Decimal('50.00'),
                    stripe_refund_id='', refunded_amount_aud=0, reconciliation_required=False)
                ShiftPayment.objects.filter(pk=payment.pk).update(**changes)
                self.assertIsNone(confirmed_standard_bundle_refund_cents(case))


@override_settings(CELERY_TASK_ALWAYS_EAGER=False, STRIPE_SECRET_KEY='sk_test_CancellationSyntheticOnly',
                   BILLING_CANCELLATION_REFUNDS_ENABLED=True, BILLING_BUNDLE_CANCELLATION_REFUNDS_ENABLED=True)
class BundleRefundCommandTests(StandardBundleFixture, TransactionTestCase):
    def setUp(self):
        super().setUp()
        queue_email = patch('notifications.alerts.queue_alert_email')
        queue_email.start()
        self.addCleanup(queue_email.stop)

    def test_eligible_cancellation_queues_the_original_refund_without_provider_io(self):
        with patch('billing.cancellation_bundle_refunds.stripe.Refund.create') as provider:
            case, checkout, payment = self.bundle(automatic=True)
            command = BookingCancellationRefund.objects.get(case=case)
            self.assertEqual((command.checkout_id, command.amount_cents), (checkout.pk, 2000))
            self.assertEqual(case.platform_remedy, 'refund_pending')
            payment.refresh_from_db()
            self.assertEqual(payment.refunded_amount_aud, 0)
            self.assertEqual(choose_platform_remedy(
                self.owner, case_id=case.pk, remedy='refund', request_key=uuid4()).platform_remedy,
                'refund_pending')
            self.assertEqual(BookingCancellationRefund.objects.filter(case=case).count(), 1)
            provider.assert_not_called()

    def test_automatic_path_leaves_late_cancellation_without_a_refund(self):
        case, _, _ = self.bundle(automatic=True, notice=timedelta(hours=23))
        self.assertEqual(case.platform_remedy, 'not_requested')
        self.assertFalse(BookingCancellationRefund.objects.filter(case=case).exists())

    def prepare(self):
        case, attempt, payment = self.bundle()
        key = uuid4()
        result = choose_platform_remedy(self.owner, case_id=case.pk, remedy='refund', request_key=key)
        self.assertEqual(result.platform_remedy, 'refund_pending')
        choose_platform_remedy(self.owner, case_id=case.pk, remedy='refund', request_key=key)
        command = BookingCancellationRefund.objects.get(case=case)
        self.assertEqual(command.checkout_id, attempt.pk)
        self.assertEqual(command.amount_cents, 2000)
        return case, command, payment

    def provider_refund(self, command, *, status='succeeded', **changes):
        from billing.cancellation_bundle_refunds import PURPOSE

        return {'object': 'refund', 'id': 're_bundle_synthetic', 'payment_intent': command.payment_intent,
                'amount': 2000, 'currency': 'aud', 'status': status, 'metadata': {'type': PURPOSE,
                    'booking_cancellation_refund_id': str(command.pk), 'provider_mode': 'test'}, **changes}

    def refund_event(self, command, *, livemode=False, status='succeeded', **changes):
        from billing.tests import _StripeObject
        from billing.webhooks import _process_stripe_event

        _process_stripe_event(_StripeObject(type='refund.updated', livemode=livemode,
            data=SimpleNamespace(object=self.provider_refund(command, status=status, **changes))))

    def charge_event(self, payment, *, cumulative=2000):
        from billing.payment_events import handle_charge_refunded

        with transaction.atomic():
            handle_charge_refunded(SimpleNamespace(data=SimpleNamespace(object={
                'payment_intent': payment.stripe_payment_intent_id, 'amount_refunded': cumulative})))

    def test_opt_in_is_required_and_no_refund_is_available_inside_final_24_hours(self):
        case, _, _ = self.bundle(notice=timedelta(hours=23))
        with patch('billing.cancellation_bundle_refunds.stripe.Refund.create') as provider:
            with override_settings(BILLING_BUNDLE_CANCELLATION_REFUNDS_ENABLED=False), self.assertRaises(ValidationError):
                choose_platform_remedy(self.owner, case_id=case.pk, remedy='refund', request_key=uuid4())
            with self.assertRaisesMessage(ValidationError, 'final 24 hours'):
                choose_platform_remedy(self.owner, case_id=case.pk, remedy='refund', request_key=uuid4())
            provider.assert_not_called()
        self.assertFalse(BookingCancellationRefund.objects.exists())

    def test_private_case_and_list_advertise_only_exact_authorized_early_amount(self):
        from client_profile.characterization_support import client_for

        case, _, payment = self.bundle()
        listing = '/api/v1/booking-cancellations/'
        path = f'{listing}{case.pk}/'
        field = 'platform_booking_fee_refund_amount_cents'
        owner = client_for(self.owner)
        with patch('billing.cancellation_bundle_refunds.stripe.Refund.create') as provider:
            for value in (owner.get(path).data,
                          next(row for row in owner.get(listing).data['cases'] if row['id'] == str(case.pk))):
                self.assertEqual(value[field], 2000)
                self.assertEqual(value['available_remedies'], ['refund'])
                self.assertEqual(value['fee_amount'], '48.00')
            worker = client_for(self.worker).get(path).data
            self.assertNotIn(field, worker)
            self.assertEqual(worker['available_remedies'], [])
            with override_settings(BILLING_BUNDLE_CANCELLATION_REFUNDS_ENABLED=False):
                hidden = owner.get(path).data
                self.assertNotIn(field, hidden)
                self.assertEqual(hidden['available_remedies'], [])
            with override_settings(STRIPE_SECRET_KEY='unavailable'):
                self.assertNotIn(field, owner.get(path).data)
            with patch('billing.cancellation_finance.user_can_pay_shift_charge_for_pharmacy', return_value=False):
                denied = owner.get(path)
                self.assertEqual(denied.status_code, 200)
                self.assertNotIn(field, denied.data)
                self.assertEqual(denied.data['available_remedies'], [])
            queued = owner.post(path, {'action': 'refund', 'request_key': str(uuid4())}, format='json')
            self.assertEqual(queued.status_code, 200, queued.data)
            self.assertEqual(queued.data['platform_remedy'], 'refund_pending')
            self.assertNotIn(field, queued.data)
            provider.assert_not_called()
        self.assertEqual(payment.refunded_amount_aud, 0)

    def test_private_case_hides_late_or_ambiguous_amount(self):
        from client_profile.characterization_support import client_for

        case, attempt, _ = self.bundle(notice=timedelta(hours=23))
        path = f'/api/v1/booking-cancellations/{case.pk}/'
        field = 'platform_booking_fee_refund_amount_cents'
        owner = client_for(self.owner)
        self.assertNotIn(field, owner.get(path).data)
        attempt.parameters = {}
        attempt.save(update_fields=['parameters'])
        self.assertNotIn(field, owner.get(path).data)

    def test_organization_bundle_refund_receipts_exclude_the_booked_worker(self):
        from billing.money_alerts import PATH, authorize_money_alert, money_alert, money_alert_content
        from client_profile.characterization_support import make_user
        from notifications.models import AlertEvent
        from organizations.models import Organization
        from users.models import OrganizationMembership

        organization = Organization.objects.create(name='Bundle payer organization')
        self.pharmacy.organization = organization
        self.pharmacy.save(update_fields=['organization'])
        admin = make_user('ORG_STAFF')
        for user in (self.owner, admin, self.worker):
            OrganizationMembership.objects.create(organization=organization, user=user, role='ORG_ADMIN')
        _, command, payment = self.prepare()
        checkout = command.checkout
        checkout.parameters['metadata'].update(billing_scope='organization', organization_id=str(organization.pk))
        checkout.save(update_fields=['parameters'])
        with patch.object(money_alert, 'send', wraps=money_alert.send) as emit:
            self.refund_event(command)
        kind, key = 'platform_refund_recorded', f'billing-payment:{payment.pk}:refund:2000'
        with self.subTest(stage='creation'):
            self.assertEqual(set(emit.call_args.kwargs['recipient_ids']), {self.owner.pk, admin.pk})
            self.assertEqual(set(AlertEvent.objects.filter(kind=kind).values_list('user_id', flat=True)),
                             {self.owner.pk, admin.pk})
        with self.subTest(stage='delivery'):
            queued = SimpleNamespace(kind=kind, event_key=key, user_id=self.worker.pk, action_url=PATH)
            self.assertFalse(authorize_money_alert(queued))
            self.assertIsNone(money_alert_content(kind=kind, event_key=key, user_id=self.worker.pk))
        for user in (self.owner, admin):
            event = AlertEvent.objects.get(kind=kind, user=user)
            self.assertTrue(authorize_money_alert(event))
            self.assertIn('AUD 20.00 of AUD 50.00', event.notification.body)

    def test_amount_bound_retry_and_retrieve_run_outside_locks_then_callback_confirms(self):
        from notifications.models import AlertEvent

        with patch('billing.cancellation_bundle_refunds.stripe.Refund.create') as create:
            case, command, payment = self.prepare()
            create.assert_not_called()
            calls = []

            def provider(**kwargs):
                self.assertFalse(transaction.get_connection().in_atomic_block)
                calls.append(kwargs['idempotency_key'])
                self.assertEqual(kwargs['amount'], 2000)
                self.assertEqual(kwargs['payment_intent'], command.payment_intent)
                if len(calls) == 1:
                    raise RuntimeError('synthetic timeout')
                return self.provider_refund(command, status='pending')

            create.side_effect = provider
            self.assertEqual(retry_cancellation_refund(case.pk), 'refund_pending')
            command.refresh_from_db()
            self.assertEqual(command.state, command.State.UNKNOWN)
            self.assertEqual(retry_cancellation_refund(case.pk), 'refund_submitted')
            payment.refresh_from_db()
            self.assertEqual(payment.refunded_amount_aud, 0)
            self.assertEqual(calls, [f'booking-bundle-refund:{command.pk}'] * 2)
            with patch('billing.cancellation_bundle_refunds.stripe.Refund.retrieve') as retrieve:
                def read(provider_id, **kwargs):
                    self.assertFalse(transaction.get_connection().in_atomic_block)
                    self.assertEqual(provider_id, 're_bundle_synthetic')
                    return self.provider_refund(command)

                retrieve.side_effect = read
                self.assertEqual(retry_cancellation_refund(case.pk), 'refund_confirmed')
            self.assertEqual(create.call_count, 2)
        self.refund_event(command)
        self.refund_event(command, status='pending')
        self.charge_event(payment)
        payment.refresh_from_db()
        self.assertEqual(payment.refunded_amount_aud, Decimal('20.00'))
        self.assertEqual(payment.status, 'partially_refunded')
        self.assertEqual(payment.stripe_refund_id, '')
        self.assertEqual(case.actions.filter(kind='provider_refund_recorded').count(), 1)
        self.assertEqual(AlertEvent.objects.filter(kind='platform_refund_recorded', user=self.owner).count(), 1)

    def test_charge_before_refund_is_not_settlement_and_signed_mode_and_amount_must_match(self):
        from notifications.models import AlertEvent

        case, command, payment = self.prepare()
        self.charge_event(payment)
        case.refresh_from_db()
        self.assertEqual(case.platform_remedy, 'refund_pending')
        with patch('billing.cancellation_bundle_refunds.stripe.Refund.create') as create:
            self.assertEqual(retry_cancellation_refund(case.pk), 'refund_pending')
            create.assert_not_called()
        for changes in ({'livemode': True}, {'livemode': None}, {'amount': 2500},
                        {'payment_intent': 'pi_other'}, {'currency': 'usd'}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                self.refund_event(command, **changes)
        command.refresh_from_db()
        self.assertEqual(command.stripe_refund_id, '')
        self.refund_event(command)
        case.refresh_from_db()
        self.assertEqual(case.platform_remedy, 'refund_confirmed')
        self.assertEqual(case.actions.filter(kind='provider_refund_recorded').count(), 1)
        self.assertEqual(AlertEvent.objects.filter(kind='platform_refund_recorded', user=self.owner).count(), 1)

    def test_excess_cumulative_payment_refund_stays_in_review(self):
        case, command, payment = self.prepare()
        self.charge_event(payment, cumulative=2500)
        self.refund_event(command)
        payment.refresh_from_db()
        case.refresh_from_db()
        command.refresh_from_db()
        self.assertEqual(payment.refunded_amount_aud, Decimal('25.00'))
        self.assertEqual((case.platform_remedy, command.state), ('refund_review', command.State.REVIEW))
        self.assertFalse(case.actions.filter(kind='provider_refund_recorded').exists())
        self.assertIsNotNone(case.support_due_at)
        self.assertEqual(case.state, 'cancelled')
        invoice_case = prepare_cancellation_invoice(self.worker, case_id=case.pk, request_key=uuid4())
        self.assertEqual(invoice_case.invoice.total, Decimal('48.00'))

    def test_later_independent_refund_preserves_exact_success_and_case_stays_in_review(self):
        case, command, payment = self.prepare()
        self.refund_event(command)
        self.charge_event(payment, cumulative=2500)
        self.refund_event(command)
        payment.refresh_from_db()
        case.refresh_from_db()
        command.refresh_from_db()
        self.assertEqual(payment.refunded_amount_aud, Decimal('25.00'))
        self.assertEqual((case.platform_remedy, command.state), ('refund_review', command.State.SUCCEEDED))
        self.assertEqual(command.stripe_refund_id, 're_bundle_synthetic')
        self.assertEqual(case.actions.filter(kind='provider_refund_recorded').count(), 1)

    def test_pending_unknown_and_indeterminate_review_fence_only_affected_worker_and_post(self):
        from billing.locum_fees import LocumFeeHistoryReview, prior_worker_dates
        from shifts.models import Shift

        _, command, _ = self.prepare()
        other_worker = self.support.pk
        other_shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            visibility='PLATFORM', role_needed='PHARMACIST', employment_type='LOCUM')
        for state in (command.State.PREPARED, command.State.UNKNOWN, command.State.SUBMITTED, command.State.REVIEW):
            BookingCancellationRefund.objects.filter(pk=command.pk).update(state=state)
            with self.subTest(state=state), self.assertRaises(LocumFeeHistoryReview):
                prior_worker_dates(self.shift, {self.worker.pk})
            self.assertEqual(prior_worker_dates(self.shift, {other_worker})[0][other_worker], set())
            self.assertEqual(prior_worker_dates(other_shift, {self.worker.pk})[0][self.worker.pk], set())
        self.refund_event(command, status='failed')
        command.refresh_from_db()
        self.assertEqual(command.state, command.State.NOT_REFUNDED)
        self.assertEqual(len(prior_worker_dates(self.shift, {self.worker.pk})[0][self.worker.pk]), 2)

    def test_new_same_worker_reservation_before_preparation_is_review_only(self):
        case, attempt, _ = self.bundle()
        FulfillmentCheckout.objects.create(shift=self.shift, original_shift_id=self.shift.pk,
            actor=self.owner, offer_ids=attempt.offer_ids, parameter_hash='synthetic_pending',
            expected_amount_cents=2000, state=FulfillmentCheckout.State.PREPARED)
        result = choose_platform_remedy(self.owner, case_id=case.pk, remedy='refund', request_key=uuid4())
        self.assertEqual(result.platform_remedy, 'refund_review')
        self.assertFalse(BookingCancellationRefund.objects.exists())

    @skipUnless(connection.vendor == 'postgresql', 'Requires real PostgreSQL refund serialization.')
    def test_simultaneous_exact_case_requests_share_one_command(self):
        from billing.test_subscription_grace_postgres import SubscriptionGraceConcurrencyTests as threads

        case, _, _ = self.bundle()
        key = uuid4()

        def request():
            return choose_platform_remedy(self.owner, case_id=case.pk, remedy='refund',
                                          request_key=key).platform_remedy

        with transaction.atomic():
            self.assertEqual(request(), 'refund_pending')
            worker, pid, results = threads.worker(self, request)
            threads.assert_waiting_for_lock(self, pid)
        worker.join(15)
        self.assertFalse(worker.is_alive(), 'Shift and cancellation locks must not deadlock.')
        self.assertEqual(results.get(timeout=2), ('ok', 'refund_pending'))
        self.assertEqual(BookingCancellationRefund.objects.filter(case=case).count(), 1)
        self.assertEqual(case.actions.filter(kind='remedy_refund').count(), 1)

    @skipUnless(connection.vendor == 'postgresql', 'Requires real PostgreSQL refund serialization.')
    def test_waiting_charge_and_exact_refund_share_a_safe_lock_order(self):
        from billing.test_subscription_grace_postgres import SubscriptionGraceConcurrencyTests as threads

        case, command, payment = self.prepare()
        with transaction.atomic():
            self.refund_event(command)
            worker, pid, results = threads.worker(self, lambda: self.charge_event(payment))
            threads.assert_waiting_for_lock(self, pid)
        worker.join(15)
        self.assertFalse(worker.is_alive(), 'Shift and payment locks must not deadlock.')
        self.assertEqual(results.get(timeout=2), ('ok', None))
        case.refresh_from_db()
        payment.refresh_from_db()
        self.assertEqual(case.platform_remedy, 'refund_confirmed')
        self.assertEqual(payment.refunded_amount_aud, Decimal('20.00'))
        self.assertEqual(case.actions.filter(kind='provider_refund_recorded').count(), 1)


@override_settings(CELERY_TASK_ALWAYS_EAGER=False, STRIPE_SECRET_KEY='sk_test_CancellationSyntheticOnly',
                   BILLING_CANCELLATION_REFUNDS_ENABLED=False)
class CancellationFinanceTests(CancellationFixture, TestCase):
    def paid(self, assignments=None):
        rows = assignments or [self.assignment]
        payment = ShiftPayment.objects.create(owner=self.owner, shift=self.shift, payment_type='fulfillment',
            payment_method='card', status='paid', amount_aud='45.00', stripe_payment_intent_id=f'pi_synthetic_{uuid4().hex}')
        attempt = FulfillmentCheckout.objects.create(shift=self.shift, original_shift_id=self.shift.pk,
            actor=self.owner, offer_ids=[row.source_offer_id for row in rows], parameter_hash='synthetic',
            expected_amount_cents=4500, state='complete', payment=payment)
        for row in rows:
            FulfillmentReservation.objects.create(checkout=attempt,
                occurrence_key=f'{row.shift_id}:{row.slot_id}:{row.slot_date}')
        return payment, attempt

    @override_settings(BILLING_CANCELLATION_REFUNDS_ENABLED=True)
    def test_failed_full_booking_refund_enters_review_from_webhook_or_retrieval(self):
        from billing.payment_reconciliation import decision_details
        from billing.tests import _StripeObject
        from billing.webhooks import _process_stripe_event

        for source in ('webhook', 'retrieval'):
            with self.subTest(source=source), transaction.atomic():
                payment, _ = self.paid()
                case = self.cancel()
                choose_platform_remedy(self.owner, case_id=case.pk, remedy='refund', request_key=uuid4())
                refund = {'id': 're_synthetic_failed', 'payment_intent': payment.stripe_payment_intent_id}
                with patch('billing.payment_events.stripe.Refund.create', return_value={**refund, 'status': 'pending'}) as create, patch(
                        'billing.payment_events.stripe.Refund.retrieve', return_value={**refund, 'status': 'failed'}) as retrieve:
                    self.assertEqual(retry_cancellation_refund(case.pk), 'refund_submitted')
                    if source == 'webhook':
                        event = _StripeObject(type='refund.failed', data=SimpleNamespace(object=retrieve.return_value))
                        _process_stripe_event(event)
                        retrieve.assert_not_called()
                    else:
                        self.assertEqual(retry_cancellation_refund(case.pk), 'refund_review')
                        retrieve.assert_called_once_with(refund['id'])
                    self.assertEqual(retry_cancellation_refund(case.pk), 'refund_review')
                    create.assert_called_once()
                payment.refresh_from_db()
                self.assertEqual(payment.stripe_refund_id, refund['id'])
                self.assertEqual((payment.status, payment.refunded_amount_aud), ('paid', 0))
                self.assertTrue(payment.reconciliation_required)
                self.assertEqual(decision_details(payment).refund_state, 'refund_in_review')
                transaction.set_rollback(True)

    def test_full_refund_persisted_before_provider_retry_and_not_claimed_settled_on_submission(self):
        payment, attempt = self.paid()
        case = self.cancel()
        key = uuid4()
        with patch('billing.payment_events.stripe.Refund.create') as provider:
            choose_platform_remedy(self.owner, case_id=case.pk, remedy='refund', request_key=key)
            choose_platform_remedy(self.owner, case_id=case.pk, remedy='refund', request_key=key)
            self.assertEqual(retry_cancellation_refund(case.pk), 'disabled')
            provider.assert_not_called()
        self.assertFalse(attempt.reservations.filter(active=True).exists())
        with override_settings(BILLING_CANCELLATION_REFUNDS_ENABLED=True), patch(
                'billing.payment_events.stripe.Refund.create', side_effect=[
                    RuntimeError('synthetic timeout'), SimpleNamespace(id='re_synthetic', status='pending')]) as provider, patch(
                'billing.payment_events.stripe.Refund.retrieve', return_value=SimpleNamespace(
                    id='re_synthetic', payment_intent=payment.stripe_payment_intent_id, status='pending')):
            self.assertEqual(retry_cancellation_refund(case.pk), 'refund_pending')
            self.assertEqual(retry_cancellation_refund(case.pk), 'refund_submitted')
            self.assertEqual(retry_cancellation_refund(case.pk), 'refund_submitted')
            self.assertEqual(provider.call_count, 2)
            keys = [call.kwargs['idempotency_key'] for call in provider.call_args_list]
            self.assertEqual(keys, [f'shift-booking-refund:{payment.stripe_payment_intent_id}'] * 2)
        payment.refresh_from_db()
        self.assertEqual(payment.status, 'paid')
        self.assertEqual(payment.refunded_amount_aud, 0)
        self.assertEqual(payment.stripe_refund_id, 're_synthetic')
        payment.status, payment.refunded_amount_aud = 'refunded', Decimal('45.00')
        payment.save(update_fields=['status', 'refunded_amount_aud'])
        with override_settings(BILLING_CANCELLATION_REFUNDS_ENABLED=True), patch('billing.payment_events.stripe.Refund.create') as provider:
            self.assertEqual(retry_cancellation_refund(case.pk), 'refund_confirmed')
            provider.assert_not_called()

    def test_partial_bundle_enters_review_without_invented_allocation(self):
        later = self.book(self.now + timedelta(days=4))
        self.paid([self.assignment, later])
        case = self.cancel()
        with patch('billing.payment_events.stripe.Refund.create') as provider:
            case = choose_platform_remedy(self.owner, case_id=case.pk, remedy='refund', request_key=uuid4())
            self.assertEqual(case.platform_remedy, 'refund_review')
            provider.assert_not_called()

    def test_repost_reuses_exact_date_credit_and_never_charges_or_creates_another_shift(self):
        self.paid()
        case = self.cancel()
        key = uuid4()
        with patch('billing.payment_events.stripe.Refund.create') as provider:
            case = choose_platform_remedy(self.owner, case_id=case.pk, remedy='repost', request_key=key)
            choose_platform_remedy(self.owner, case_id=case.pk, remedy='repost', request_key=key)
            provider.assert_not_called()
        credit = SuspensionRepostCredit.objects.get()
        self.assertEqual((credit.shift_id, credit.slot_id, credit.work_date),
                         (self.shift.pk, self.assignment.slot_id, self.assignment.slot_date))
        self.assertIsNone(credit.used_at)
        self.shift.refresh_from_db()
        self.assertTrue(self.shift.is_urgent)
        self.assertEqual(type(self.shift).objects.count(), 1)
        with self.assertRaises(ValidationError):
            choose_platform_remedy(self.owner, case_id=case.pk, remedy='refund', request_key=uuid4())

    def test_refund_requires_current_pharmacy_payer_not_worker_or_other_tenant(self):
        case = self.cancel()
        for actor, refusal in ((self.worker, PermissionDenied), (self.other_owner, NotFound)):
            with self.subTest(actor=actor.pk), self.assertRaises(refusal):
                choose_platform_remedy(actor, case_id=case.pk, remedy='refund', request_key=uuid4())

    def test_pharmacy_cancellation_prepares_one_worker_invoice_with_no_super_or_delivery(self):
        case = self.cancel(actor=self.owner)
        with self.assertRaises(PermissionDenied):
            prepare_cancellation_invoice(self.owner, case_id=case.pk, request_key=uuid4())
        key = uuid4()
        case = prepare_cancellation_invoice(self.worker, case_id=case.pk, request_key=key)
        repeat = prepare_cancellation_invoice(self.worker, case_id=case.pk, request_key=key)
        self.assertEqual(repeat.invoice_id, case.invoice_id)
        invoice = case.invoice
        self.assertEqual(invoice.user_id, self.worker.pk)
        self.assertEqual(invoice.total, Decimal('72.00'))
        self.assertEqual(invoice.super_amount, 0)
        self.assertIn('Cancellation pay', invoice.line_items.get().description)
        self.assertEqual(invoice.revisions.get().source_snapshot['cancellation_id'], str(case.pk))
        self.assertFalse(Delivery.objects.exists())

    def test_worker_cancellation_cannot_create_a_monetary_penalty_invoice(self):
        case = self.cancel()
        self.assertEqual(case.fee_amount, 0)
        for actor in (self.owner, self.worker):
            with self.subTest(actor=actor.pk), self.assertRaises(ValidationError):
                prepare_cancellation_invoice(actor, case_id=case.pk, request_key=uuid4())
        self.assertIsNone(case.invoice_id)

    def test_owner_fee_dispute_preserves_original_invoice_financial_history(self):
        case = self.cancel(actor=self.owner)
        case = prepare_cancellation_invoice(self.worker, case_id=case.pk, request_key=uuid4())
        invoice = case.invoice
        self.assertEqual(invoice.user_id, self.worker.pk)
        self.assertEqual(invoice.pharmacy_id, self.pharmacy.pk)
        self.assertEqual(invoice.super_amount, 0)
        case = submit_case_response(self.owner, case_id=case.pk, kind='dispute', message='Evidence',
            evidence='Private proof', request_key=uuid4(), now=self.now)
        case = resolve_cancellation_case(self.support, case_id=case.pk, outcome='waive', summary='Waiver approved',
            request_key=uuid4(), now=self.now)
        invoice.refresh_from_db()
        self.assertEqual(invoice.total, Decimal('72.00'))
        self.assertEqual(case.fee_state, 'review')
        self.assertEqual(case.incident_state, 'waived')

    def test_pharmacy_cancellation_releases_paid_reservation_without_refunding_platform_fee(self):
        payment, attempt = self.paid()
        case = self.cancel(actor=self.owner)
        self.assertFalse(attempt.reservations.filter(active=True).exists())
        self.assertEqual(case.platform_remedy, 'not_requested')
        payment.refresh_from_db()
        self.assertEqual(payment.refunded_amount_aud, 0)

    def test_unfilled_urgent_repost_requests_one_full_refund_after_end_and_invalidates_unused_credit(self):
        self.paid()
        case = self.cancel()
        choose_platform_remedy(self.owner, case_id=case.pk, remedy='repost', request_key=uuid4())
        after = self.now + timedelta(days=2)
        with patch('billing.payment_events.stripe.Refund.create') as provider:
            self.assertEqual(settle_due_repost(case.pk, now=after), 'refund_pending')
            self.assertEqual(settle_due_repost(case.pk, now=after), 'refund_pending')
            provider.assert_not_called()
        self.assertEqual(case.actions.filter(kind='repost_settled').count(), 1)
        from billing.posted_trial import _replacement_credits
        credits, _ = _replacement_credits(self.shift, [self.assignment.source_offer])
        self.assertEqual(credits, [])

    def test_completed_replacement_retains_original_fee_but_unreviewed_no_show_does_not(self):
        from shifts.models import ShiftOffer, ShiftSlotAssignment
        from shifts.booking_cancellation import cancellation_preview, request_cancellation
        self.paid()
        case = self.cancel()
        choose_platform_remedy(self.owner, case_id=case.pk, remedy='repost', request_key=uuid4())
        candidate = type(self.worker).objects.create_user(email='replacement@example.test', role='PHARMACIST')
        offer = ShiftOffer.objects.create(shift=self.shift, slot=self.assignment.slot, user=candidate, status='ACCEPTED')
        row = ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.assignment.slot, slot_date=self.assignment.slot_date,
            user=candidate, source_offer=offer, unit_rate=self.assignment.unit_rate,
            engagement_terms_snapshot=self.assignment.engagement_terms_snapshot, engagement_terms_accepted_at=self.now)
        after = self.now + timedelta(days=2)
        preview = cancellation_preview(self.owner, shift_id=self.shift.pk, assignment_ids=[row.pk], kind='no_show', now=after)
        report = request_cancellation(self.owner, shift_id=self.shift.pk, assignment_ids=[row.pk], kind='no_show',
            reason='Reported absence', request_key=uuid4(), preview_token=preview['preview_token'], now=after)
        self.assertEqual(settle_due_repost(case.pk, now=after), 'repost_review')
        self.assertEqual(report.state, 'response_due')

    def test_completed_replacement_needs_no_optional_attendance_stamp(self):
        from shifts.models import ShiftOffer, ShiftSlotAssignment
        self.paid()
        case = self.cancel()
        choose_platform_remedy(self.owner, case_id=case.pk, remedy='repost', request_key=uuid4())
        candidate = type(self.worker).objects.create_user(email='replacement-done@example.test', role='PHARMACIST')
        offer = ShiftOffer.objects.create(shift=self.shift, slot=self.assignment.slot, user=candidate, status='ACCEPTED')
        ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.assignment.slot, slot_date=self.assignment.slot_date,
            user=candidate, source_offer=offer, unit_rate=self.assignment.unit_rate,
            engagement_terms_snapshot=self.assignment.engagement_terms_snapshot, engagement_terms_accepted_at=self.now)
        self.assertEqual(settle_due_repost(case.pk, now=self.now + timedelta(days=2)), 'repost_completed')

    def seed_pill_payment(self):
        from rewards.models import PillLedgerEntry
        from rewards.services import seed_default_reward_rules, _create_ledger_entry, spend_pills_for_shift_post
        seed_default_reward_rules()
        _create_ledger_entry(user=self.owner, rule=None, entry_type=PillLedgerEntry.EntryType.ADJUSTMENT,
            source=PillLedgerEntry.Source.MANUAL, amount=1000, idempotency_key=f'synthetic-credit:{self.owner.pk}')
        return spend_pills_for_shift_post(user=self.owner, shift=self.shift, offer=self.assignment.source_offer)

    def test_cancellation_returns_original_pills_once_despite_later_price_change_without_extra_free_credit(self):
        from rewards.models import PillLedgerEntry
        from rewards.services import get_pill_balance
        debit = self.seed_pill_payment()
        debit.rule.pill_amount = 999
        debit.rule.save(update_fields=['pill_amount'])
        key = uuid4()
        case = self.cancel(key=key)
        self.assertEqual(case.platform_remedy, 'pills_returned')
        self.assertEqual(get_pill_balance(self.owner), 1000)
        entry = PillLedgerEntry.objects.get(entry_type='REVERSAL')
        self.assertEqual(entry.delta, -debit.delta)
        self.assertEqual(entry.metadata['original_debit_id'], debit.pk)
        with self.assertRaises(ValidationError):
            choose_platform_remedy(self.owner, case_id=case.pk, remedy='refund', request_key=uuid4())
        case = choose_platform_remedy(self.owner, case_id=case.pk, remedy='repost', request_key=uuid4())
        self.assertEqual(case.platform_remedy, 'repost_pills')
        self.assertFalse(SuspensionRepostCredit.objects.exists())
        from rewards.cancellation import return_cancelled_booking_pills
        return_cancelled_booking_pills(case)
        self.assertEqual(PillLedgerEntry.objects.filter(entry_type='REVERSAL').count(), 1)

    def test_partial_offer_pills_return_waits_until_all_its_dates_are_cancelled(self):
        from rewards.models import PillLedgerEntry
        from rewards.services import get_pill_balance
        later = self.book(self.now + timedelta(days=4))
        later.source_offer = self.assignment.source_offer
        later.save(update_fields=['source_offer'])
        debit = self.seed_pill_payment()
        first = self.cancel()
        self.assertEqual(first.platform_remedy, 'pills_review')
        self.assertEqual(get_pill_balance(self.owner), 1000 + debit.delta)
        self.assertFalse(PillLedgerEntry.objects.filter(entry_type='REVERSAL').exists())
        second = self.cancel(assignment=later)
        self.assertEqual(second.platform_remedy, 'pills_returned')
        self.assertEqual(get_pill_balance(self.owner), 1000)
        self.assertEqual(PillLedgerEntry.objects.filter(entry_type='REVERSAL').count(), 1)
