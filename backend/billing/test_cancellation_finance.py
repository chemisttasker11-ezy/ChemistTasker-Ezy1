"""Only synthetic provider objects are used by M8 financial tests."""
from datetime import timedelta
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, override_settings
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from billing.models import ShiftPayment, FulfillmentCheckout, FulfillmentReservation
from billing.cancellation_finance import retry_cancellation_refund, settle_due_repost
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
