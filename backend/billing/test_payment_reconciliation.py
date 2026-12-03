"""Synthetic tests for support's decision log, with no provider interactions."""
from datetime import datetime, timezone
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.core.exceptions import PermissionDenied, ValidationError
from django.test import TestCase, override_settings

from billing.models import PostingPublicationRefund, PostingPurchase, ShiftPayment
from billing.payment_reconciliation import (
    decision_details, decision_details_many, reconciliation_queue, record_decision,
    require_payment_queue_access,
)
from support.models import DomainAction


class PaymentReconciliationDecisionTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        self.support = users.create_user(email='support@example.test', role='OWNER', is_staff=True)
        self.owner = users.create_user(email='payer-private@example.test', role='OWNER')
        self.support.user_permissions.add(*Permission.objects.filter(
            content_type__app_label='billing', codename__in=('view_shiftpayment', 'change_shiftpayment'),
        ))
        self.support.is_verified = lambda: True
        self.request = SimpleNamespace(user=self.support)
        self.opened_at = datetime(2026, 12, 24, 1, 30, tzinfo=timezone.utc)

    def payment(self, **fields):
        defaults = dict(
            owner=self.owner, payment_type='fulfillment', payment_method='card',
            status='paid', amount_aud=Decimal('50.00'), reconciliation_required=True,
            reconciliation_reason='locked_payroll_period', reconciliation_opened_at=self.opened_at,
        )
        return ShiftPayment.objects.create(**(defaults | fields))

    def test_paid_unresolved_priority_and_batched_distinct_sources(self):
        pending = self.payment(status='pending', payment_type='posting')
        settled = self.payment(stripe_refund_id='re_synthetic')
        flagged = self.payment(reconciliation_reason='payer-private@example.test')
        self.payment(reconciliation_required=False)
        result = list(reconciliation_queue())
        self.assertEqual([p.pk for p in result], [flagged.pk, pending.pk, settled.pk])
        with self.assertNumQueries(1):
            details = decision_details_many(result)
        self.assertEqual(details[flagged.pk].reason, 'Other flagged issue')
        self.assertEqual(details[pending.pk].source_code, 'posting')
        self.assertEqual(details[flagged.pk].source_code, 'fulfillment')
        self.assertEqual(details[settled.pk].state, 'refund_submitted')
        self.assertFalse(details[settled.pk].can_record)

    def test_canonical_open_timestamp_deadline_excludes_weekend_and_qld_full_day_holidays(self):
        payment = self.payment()
        result = decision_details(payment)
        self.assertEqual(result.opened_at, self.opened_at)
        self.assertEqual(result.deadline, datetime(2026, 12, 30, 1, 30, tzinfo=timezone.utc))
        no_proof = self.payment(reconciliation_opened_at=None, paid_at=self.opened_at)
        self.assertIsNone(decision_details(no_proof).deadline)
        unconfigured = self.payment(reconciliation_opened_at=datetime(2030, 1, 1, tzinfo=timezone.utc))
        self.assertIsNone(decision_details(unconfigured).deadline)

    def test_records_bounded_immutable_evidence_without_mutating_payment(self):
        payment = self.payment(stripe_payment_intent_id='pi_not_for_history')
        before = ShiftPayment.objects.filter(pk=payment.pk).values().get()
        original = decision_details(payment)
        self.assertEqual(original.state, 'decision_pending')
        row = record_decision(self.request, payment.pk, original.version, 'REFUND')
        self.assertEqual(row.target_reference, str(payment.pk))
        self.assertEqual(row.actor_reference, str(self.support.pk))
        self.assertEqual(row.subject_references, [])
        self.assertEqual(row.after, {
            'state': 'decision_recorded', 'reconciliation_required': True, 'decision': 'REFUND',
            'support_first_review_opened_at': '2026-12-24 01:30:00+00:00',
        })
        self.assertNotIn('pi_not_for_history', str(row.before) + str(row.after) + row.event_key)
        self.assertEqual(ShiftPayment.objects.filter(pk=payment.pk).values().get(), before)
        review = decision_details(payment)
        self.assertEqual(review.decision, 'REFUND')
        self.assertEqual(review.history[0].occurred_at, row.occurred_at)
        self.assertEqual(review.history[0].actor_reference, str(self.support.pk))
        self.assertFalse(review.can_record)
        with self.assertRaisesMessage(ValidationError, 'already recorded'):
            record_decision(self.request, payment.pk, review.version, 'RETRY')
        self.assertEqual(DomainAction.objects.count(), 1)

    def test_secret_rotation_invalidates_the_form_not_the_durable_decision(self):
        payment = self.payment()
        original = decision_details(payment).version
        record_decision(self.request, payment.pk, original, 'RETRY')
        with override_settings(SECRET_KEY='rotated-synthetic-key'):
            current = decision_details(payment)
            self.assertNotEqual(current.version, original)
            self.assertEqual(current.decision, 'RETRY')
            with self.assertRaisesMessage(ValidationError, 'already recorded'):
                record_decision(self.request, payment.pk, current.version, 'REFUND')
        self.assertEqual(DomainAction.objects.count(), 1)

    def test_source_mutation_stales_form_but_reason_edit_does_not_create_new_episode(self):
        payment = self.payment()
        source = decision_details(payment)
        payment.reconciliation_reason = 'paid_work_unavailable'
        payment.save(update_fields=['reconciliation_reason'])
        with self.assertRaisesMessage(ValidationError, 'changed'):
            record_decision(self.request, payment.pk, source.version, 'RETRY')
        self.assertFalse(DomainAction.objects.exists())
        record_decision(self.request, payment.pk, decision_details(payment).version, 'RETRY')
        payment.reconciliation_reason = 'deleted_shift'
        payment.save(update_fields=['reconciliation_reason'])
        self.assertEqual(decision_details(payment).decision, 'RETRY')
        with self.assertRaisesMessage(ValidationError, 'already recorded'):
            record_decision(self.request, payment.pk, decision_details(payment).version, 'REFUND')

    def test_reopened_episode_can_be_decided_but_history_stays_bounded(self):
        payment = self.payment()
        for minute in range(8):
            payment.reconciliation_opened_at = self.opened_at.replace(minute=minute)
            payment.save(update_fields=['reconciliation_opened_at'])
            review = decision_details(payment)
            self.assertTrue(review.can_record)
            record_decision(self.request, payment.pk, review.version, 'MANUAL_RESOLUTION')
        review = decision_details(payment)
        self.assertEqual(review.state, 'decision_recorded')
        self.assertEqual(len(review.history), 5)
        self.assertEqual(DomainAction.objects.count(), 8)
        # Correct even if the current episode is not in the five most recent
        # audit rows (for instance, a historical ledger restoration).
        payment.reconciliation_opened_at = self.opened_at.replace(minute=0)
        payment.save(update_fields=['reconciliation_opened_at'])
        review = decision_details(payment)
        self.assertEqual(review.decision, 'MANUAL_RESOLUTION')
        self.assertFalse(review.can_record)
        self.assertEqual(len(review.history), 5)

    def test_refund_submission_or_confirmation_is_read_only_in_the_queue(self):
        payment = self.payment(reconciliation_reason='duplicate_paid_checkout_intent')
        pending = decision_details(payment)
        payment.stripe_refund_id = 're_synthetic_existing'
        payment.save(update_fields=['stripe_refund_id'])
        with self.assertRaisesMessage(ValidationError, 'changed'):
            record_decision(self.request, payment.pk, pending.version, 'REFUND')
        submitted = decision_details(payment)
        self.assertEqual(submitted.state, 'refund_submitted')
        with self.assertRaisesMessage(ValidationError, 'already has refund'):
            record_decision(self.request, payment.pk, submitted.version, 'REFUND')
        payment.status = 'partially_refunded'
        payment.refunded_amount_aud = Decimal('20')
        payment.save(update_fields=['status', 'refunded_amount_aud'])
        partial = decision_details(payment)
        self.assertEqual(partial.refund_state, 'refund_partially_confirmed')
        self.assertFalse(partial.can_record)
        payment.status = 'refunded'
        payment.refunded_amount_aud = Decimal('50')
        payment.save(update_fields=['status', 'refunded_amount_aud'])
        self.assertEqual(decision_details(payment).refund_state, 'refund_confirmed')
        self.assertFalse(DomainAction.objects.exists())

    def test_an_exact_posting_refund_command_is_read_only_until_ledger_confirmation(self):
        payment = self.payment(payment_type='posting')
        other = self.payment(payment_type='posting')
        purchase = PostingPurchase.objects.create(
            original_actor_id=self.owner.pk, original_pharmacy_id=1, billing_scope='owner',
            billing_owner_id_snapshot=self.owner.pk, draft_id=uuid4(), draft_revision=1,
            posting_payload={}, policy={}, quote_expires_at=self.opened_at, amount_cents=5000,
            currency='aud', payment=payment,
        )
        command = PostingPublicationRefund.objects.create(
            purchase=purchase, original_actor_id=self.support.pk, request_key=uuid4(), parameters={},
            amount_cents=5000, state=PostingPublicationRefund.State.PREPARED,
        )
        self.assertEqual(decision_details(payment).refund_state, 'refund_in_review')
        self.assertTrue(decision_details(other).can_record)
        command.state = PostingPublicationRefund.State.SUBMITTED
        command.save(update_fields=['state'])
        review = decision_details(payment)
        self.assertEqual(review.refund_state, 'refund_submitted')
        with self.assertRaisesMessage(ValidationError, 'already has refund'):
            record_decision(self.request, payment.pk, review.version, 'MANUAL_RESOLUTION')
        command.state = PostingPublicationRefund.State.SUCCEEDED
        command.save(update_fields=['state'])
        self.assertEqual(decision_details(payment).refund_state, 'refund_in_review')
        payment.status = 'refunded'
        payment.refunded_amount_aud = Decimal('50.00')
        payment.save(update_fields=['status', 'refunded_amount_aud'])
        self.assertEqual(decision_details(payment).refund_state, 'refund_confirmed')

    def test_flagged_partial_posting_refund_allows_only_manual_resolution(self):
        payment = self.payment(
            reconciliation_reason='POSTING_REFUND_POLICY_REVIEW', payment_type='posting',
            status='partially_refunded', refunded_amount_aud=Decimal('20'),
        )
        review = decision_details(payment)
        self.assertEqual(review.state, 'decision_pending')
        self.assertEqual(review.refund_state, 'refund_partially_confirmed')
        self.assertEqual(review.allowed_decisions, (('MANUAL_RESOLUTION', 'Manual resolution'),))
        for invalid in ('RETRY', 'REFUND'):
            with self.assertRaisesMessage(ValidationError, 'Only a manual resolution'):
                record_decision(self.request, payment.pk, review.version, invalid)
        record_decision(self.request, payment.pk, review.version, 'MANUAL_RESOLUTION')
        self.assertEqual(decision_details(payment).state, 'decision_recorded')
        payment.refresh_from_db()
        self.assertEqual(payment.refunded_amount_aud, Decimal('20'))
        self.assertEqual(payment.status, 'partially_refunded')

    def test_fully_refunded_posting_policy_review_still_accepts_a_manual_decision(self):
        existing = self.payment(status='paid', stripe_refund_id='re_synthetic_earlier')
        payment = self.payment(
            reconciliation_reason='POSTING_REFUND_POLICY_REVIEW', payment_type='posting',
            status='refunded', refunded_amount_aud=Decimal('50'),
        )
        self.assertEqual(list(reconciliation_queue().values_list('pk', flat=True)), [payment.pk, existing.pk])
        review = decision_details(payment)
        self.assertEqual(review.state, 'decision_pending')
        self.assertEqual(review.refund_state, 'refund_confirmed')
        self.assertEqual(review.allowed_decisions, (('MANUAL_RESOLUTION', 'Manual resolution'),))
        for invalid in ('RETRY', 'REFUND'):
            with self.assertRaisesMessage(ValidationError, 'Only a manual resolution'):
                record_decision(self.request, payment.pk, review.version, invalid)
        record_decision(self.request, payment.pk, review.version, 'MANUAL_RESOLUTION')
        updated = decision_details(payment)
        self.assertEqual((updated.state, updated.refund_state), ('decision_recorded', 'refund_confirmed'))
        self.assertEqual(list(reconciliation_queue().values_list('pk', flat=True)), [existing.pk, payment.pk])

    def test_unpaid_or_uncertain_rows_do_not_suggest_refund_or_retry(self):
        for values in (
            {'status': 'pending'}, {'status': 'failed'}, {'status': 'unrecognized'},
            {'amount_aud': Decimal('0')}, {'payment_type': 'unrecognized'},
            {'refunded_amount_aud': Decimal('-1')}, {'payment_method': 'unrecognized'},
            {'reconciliation_reason': 'unrecognized'},
            {'reconciliation_reason': 'checkout_amount_mismatch'},
            {'reconciliation_reason': 'duplicate_paid_checkout_intent'},
        ):
            with self.subTest(fields=values):
                payment = self.payment(**values)
                review = decision_details(payment)
                self.assertEqual(review.allowed_decisions, (('MANUAL_RESOLUTION', 'Manual resolution'),))
                for decision in ('REFUND', 'RETRY'):
                    with self.assertRaisesMessage(ValidationError, 'Only a manual resolution'):
                        record_decision(self.request, payment.pk, review.version, decision)
        self.assertFalse(DomainAction.objects.exists())

    def test_queue_prioritizes_only_the_exact_open_episode_without_a_decision(self):
        first = self.payment(reconciliation_opened_at=self.opened_at.replace(microsecond=123456))
        second = self.payment(reconciliation_opened_at=self.opened_at.replace(microsecond=123457))
        record_decision(self.request, first.pk, decision_details(first).version, 'RETRY')
        self.assertEqual(list(reconciliation_queue().values_list('pk', flat=True)), [second.pk, first.pk])
        first.reconciliation_opened_at = self.opened_at.replace(microsecond=123455)
        first.save(update_fields=['reconciliation_opened_at'])
        self.assertEqual(list(reconciliation_queue().values_list('pk', flat=True)), [first.pk, second.pk])

    def test_verified_current_staff_permissions_are_required_for_a_write(self):
        payment = self.payment()
        version = decision_details(payment).version
        self.support.is_verified = lambda: False
        with self.assertRaisesMessage(PermissionDenied, 'verified'):
            record_decision(self.request, payment.pk, version, 'MANUAL_RESOLUTION')
        self.support.is_verified = lambda: True
        self.support.user_permissions.remove(Permission.objects.get(
            content_type__app_label='billing', codename='change_shiftpayment',
        ))
        self.assertEqual(require_payment_queue_access(self.request).pk, self.support.pk)
        with self.assertRaises(PermissionDenied):
            record_decision(self.request, payment.pk, version, 'MANUAL_RESOLUTION')
        self.assertFalse(DomainAction.objects.exists())

    def test_cleared_decisions_remain_visible_in_audit_history_only(self):
        decided = self.payment()
        record_decision(self.request, decided.pk, decision_details(decided).version, 'RETRY')
        decided.reconciliation_required = False
        decided.save(update_fields=['reconciliation_required'])
        self.payment(reconciliation_required=False)
        self.assertFalse(reconciliation_queue().exists())
        self.assertEqual(list(reconciliation_queue(include_history=True)), [decided])
        historical = decision_details(decided)
        self.assertEqual(historical.state, 'not_flagged')
        self.assertFalse(historical.can_record)
        self.assertEqual(historical.history[0].decision, 'RETRY')

    def test_authority_is_rechecked_after_the_payment_lock(self):
        payment = self.payment()
        version = decision_details(payment).version
        with patch('billing.payment_reconciliation.require_payment_queue_access',
                   side_effect=[self.support, PermissionDenied('synthetic revoked authority')]) as authority:
            with self.assertRaisesMessage(PermissionDenied, 'revoked authority'):
                record_decision(self.request, payment.pk, version, 'RETRY')
        self.assertEqual(authority.call_count, 2)
        self.assertFalse(DomainAction.objects.exists())

    def test_cleared_or_unavailable_and_evidence_failure_do_not_create_a_decision(self):
        payment = self.payment()
        details = decision_details(payment)
        with patch('billing.payment_reconciliation.record_domain_action', side_effect=RuntimeError('synthetic')):
            with self.assertRaisesRegex(RuntimeError, 'synthetic'):
                record_decision(self.request, payment.pk, details.version, 'RETRY')
        payment.reconciliation_required = False
        payment.save(update_fields=['reconciliation_required'])
        with self.assertRaisesMessage(ValidationError, 'no longer flagged'):
            record_decision(self.request, payment.pk, details.version, 'RETRY')
        self.assertFalse(DomainAction.objects.exists())
