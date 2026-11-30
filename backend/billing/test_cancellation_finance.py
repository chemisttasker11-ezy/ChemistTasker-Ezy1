"""Only synthetic provider objects are used by M8 financial tests."""
from datetime import timedelta
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, override_settings
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from billing.models import ShiftPayment, FulfillmentCheckout, FulfillmentReservation
from billing.cancellation_finance import retry_cancellation_refund
from shifts.booking_cancellation import choose_platform_remedy, prepare_cancellation_invoice, resolve_cancellation_case, submit_case_response
from shifts.models import SuspensionRepostCredit
from shifts.test_booking_cancellation import CancellationFixture
from worker_finance.models import Delivery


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
                    RuntimeError('synthetic timeout'), SimpleNamespace(id='re_synthetic', status='pending')]) as provider:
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

    def test_worker_cancellation_invoice_uses_pharmacy_identity_and_never_manager_personal_bank(self):
        case = self.cancel()
        case = prepare_cancellation_invoice(self.owner, case_id=case.pk, request_key=uuid4())
        invoice = case.invoice
        self.assertEqual(invoice.issuer_first_name, self.pharmacy.name)
        self.assertEqual(invoice.custom_bill_to_name, self.worker.get_full_name() or self.worker.email)
        self.assertEqual(invoice.bank_account_name, '')
        self.assertEqual(invoice.super_amount, 0)
        case = submit_case_response(self.worker, case_id=case.pk, kind='dispute', message='Evidence',
            evidence='Private proof', request_key=uuid4(), now=self.now)
        case = resolve_cancellation_case(self.support, case_id=case.pk, outcome='waive', summary='Waiver approved',
            request_key=uuid4(), now=self.now)
        invoice.refresh_from_db()
        self.assertEqual(invoice.total, Decimal('72.00'))
        self.assertEqual(case.fee_state, 'review')
        self.assertEqual(case.incident_state, 'waived')
