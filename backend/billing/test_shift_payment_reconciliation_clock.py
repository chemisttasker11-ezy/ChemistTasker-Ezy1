"""Synthetic coverage of the existing payment flag writers; no provider calls."""
from datetime import datetime, timedelta, timezone as utc
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, override_settings
from django.utils import timezone

from billing.models import PostingPurchase, ShiftPayment
from billing.payment_events import handle_charge_refunded, handle_payment_checkout
from billing.posting_purchase_events import handle_posting_payment, handle_posting_refund
from billing.test_posting_purchases import PostingPurchaseFixtures, ProviderObject
from client_profile.characterization_support import make_owner_with_pharmacy


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class ShiftPaymentReconciliationClockTests(TestCase):
    opened = datetime(2026, 12, 1, 12, tzinfo=utc.utc)

    def setUp(self):
        self.owner, _ = make_owner_with_pharmacy('Synthetic reconciliation clock')

    def payment(self, **extra):
        fields = dict(owner=self.owner, amount_aud=Decimal('30'), payment_type='fulfillment',
                      payment_method='card', status='paid', stripe_payment_intent_id='pi_' + uuid4().hex)
        return ShiftPayment.objects.create(**(fields | extra))

    def test_reason_change_does_not_change_first_opened_and_new_episode_does(self):
        payment = self.payment()
        self.assertIsNone(payment.reconciliation_opened_at)
        with patch('billing.models.timezone.now', return_value=self.opened):
            payment.flag_for_reconciliation('locked_payroll_period')
        payment.refresh_from_db()
        self.assertEqual(payment.reconciliation_opened_at, self.opened)
        later = self.opened + timedelta(days=1)
        with patch('billing.models.timezone.now', return_value=later):
            payment.flag_for_reconciliation('paid_work_unavailable')
        payment.refresh_from_db()
        self.assertEqual(payment.reconciliation_reason, 'paid_work_unavailable')
        self.assertEqual(payment.reconciliation_opened_at, self.opened)

        for amount, expected_required in [(600, True), (3000, False)]:
            with patch('billing.payment_events.timezone.now', return_value=later):
                handle_charge_refunded(ProviderObject(data=ProviderObject(object=ProviderObject(
                    payment_intent=payment.stripe_payment_intent_id, amount_refunded=amount,
                ))))
            payment.refresh_from_db()
            self.assertEqual(payment.reconciliation_required, expected_required)
            self.assertEqual(payment.reconciliation_opened_at, self.opened)

        with patch('billing.models.timezone.now', return_value=later):
            payment.flag_for_reconciliation('paid_work_unavailable')
        payment.refresh_from_db()
        self.assertTrue(payment.reconciliation_required)
        self.assertEqual(payment.reconciliation_opened_at, later)

    def test_legacy_active_flag_remains_unknown_even_when_reason_changes(self):
        payment = self.payment(reconciliation_required=True, reconciliation_reason='locked_payroll_period')
        with patch('billing.models.timezone.now', return_value=self.opened):
            payment.flag_for_reconciliation('paid_work_unavailable')
        payment.refresh_from_db()
        self.assertTrue(payment.reconciliation_required)
        self.assertEqual(payment.reconciliation_reason, 'paid_work_unavailable')
        self.assertIsNone(payment.reconciliation_opened_at)

    def test_real_unmatched_checkout_handler_records_start_not_provider_time_or_replay(self):
        metadata = {'shift_id': '99999', 'type': 'fulfillment', 'owner_user_id': str(self.owner.pk),
                    'fulfillment_checkout_id': 'invalid-checkout-id'}
        session = ProviderObject(payment_intent='pi_syntheticclock', amount_total=3000)
        first_provider_timestamp = int((self.opened - timedelta(days=2)).timestamp())
        with patch('billing.payment_events.timezone.now', return_value=self.opened):
            handle_payment_checkout(session, metadata, completed_at=first_provider_timestamp)
        later = self.opened + timedelta(days=1)
        with patch('billing.payment_events.timezone.now', return_value=later):
            handle_payment_checkout(session, metadata, completed_at=first_provider_timestamp)
        payment = ShiftPayment.objects.get(stripe_payment_intent_id='pi_syntheticclock')
        self.assertTrue(payment.reconciliation_required)
        self.assertEqual(payment.reconciliation_reason, 'invalid_checkout_identity')
        self.assertEqual(payment.reconciliation_opened_at, self.opened)


class PostingReconciliationClockTests(PostingPurchaseFixtures, TestCase):
    def test_bulk_flag_opens_primary_once_and_retry_or_refund_reason_never_restarts_it(self):
        self.prepare()
        self.assertEqual(self.resume().status_code, 200)
        purchase = PostingPurchase.objects.get()
        old = purchase.attempts.get()
        root = self.path + str(purchase.pk)
        self.assertEqual(self.client.post(root + '/expire/', {'attempt_id': str(old.pk)}, format='json').status_code, 200)
        response = self.client.post(root + '/attempts/', {'expired_attempt_id': str(old.pk),
            'request_key': str(uuid4()), 'reviewed_policy_hash': purchase.policy_hash}, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        new = purchase.attempts.get(pk=response.data['attempt']['id'])
        self.assertEqual(self.resume(purchase, new).status_code, 200)
        old.refresh_from_db()
        new.refresh_from_db()
        handle_posting_payment(self.paid_session(new))
        new.refresh_from_db()
        self.assertFalse(new.payment.reconciliation_required)
        self.assertIsNone(new.payment.reconciliation_opened_at)

        opened = timezone.now()
        old_paid = self.paid_session(old)
        with patch('billing.posting_purchase_events.timezone.now', return_value=opened):
            second_payment = handle_posting_payment(old_paid)
        primary = ShiftPayment.objects.get(pk=new.payment_id)
        self.assertEqual(second_payment.reconciliation_opened_at, opened)
        self.assertEqual(primary.reconciliation_opened_at, opened)
        self.assertTrue(primary.reconciliation_required)
        self.assertEqual(primary.reconciliation_reason, 'POSTING_PAID_AFTER_CONFIRMED_EXPIRY')

        later = opened + timedelta(days=1)
        with patch('billing.posting_purchase_events.timezone.now', return_value=later):
            handle_posting_payment(old_paid)
            self.assertTrue(handle_posting_refund(ProviderObject(data=ProviderObject(object=ProviderObject(
                payment_intent=primary.stripe_payment_intent_id, amount=12345, currency='aud', amount_refunded=2345,
            )))))
        primary.refresh_from_db()
        second_payment.refresh_from_db()
        self.assertEqual(primary.reconciliation_reason, 'POSTING_REFUND_POLICY_REVIEW')
        self.assertEqual(primary.reconciliation_opened_at, opened)
        self.assertEqual(second_payment.reconciliation_opened_at, opened)
        self.assertEqual(primary.refunded_amount_aud, Decimal('23.45'))
        self.assertEqual(primary.status, 'partially_refunded')
