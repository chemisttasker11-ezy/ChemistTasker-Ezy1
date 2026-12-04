"""Opt-in, amount-bound platform fee refunds for an eligible pharmacy bundle."""
from datetime import timedelta
from decimal import Decimal
import logging
import os
import re
from uuid import UUID

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from billing.cancellation_eligibility import (
    APPROVED_STANDARD_BUNDLE_REFUND_CENTS, ORIGINAL_STANDARD_BUNDLE_CENTS,
    confirmed_standard_bundle_refund_quote,
)
from billing.models import BookingCancellationRefund, ShiftPayment
from billing.money_alerts import record_refund_notice
from billing.release_guards import get_stripe_mode
from billing.stripe_support import stripe, stripe_object_value as value
from shifts.cancellation_models import BookingCancellation
from shifts.models import Shift


logger = logging.getLogger(__name__)
PURPOSE = 'booking_cancellation_bundle_refund'
RETRY_LIMIT = timedelta(hours=23)
State = BookingCancellationRefund.State
_NOT_WEBHOOK = object()


def enabled():
    return (getattr(settings, 'BILLING_CANCELLATION_REFUNDS_ENABLED', False) is True
            and getattr(settings, 'BILLING_BUNDLE_CANCELLATION_REFUNDS_ENABLED', False) is True)


def available_mode():
    mode = get_stripe_mode()
    environment = os.environ.get('APP_ENV', '').strip().lower()
    if ((mode == 'test' and environment in ('test', 'local', 'dev', 'development', 'staging'))
            or (mode == 'live' and environment == 'production')):
        return mode
    return None


def _metadata(command):
    return {'type': PURPOSE, 'booking_cancellation_refund_id': str(command.pk),
            'provider_mode': command.provider_mode}


def _case_state(case, remedy):
    case.platform_remedy = remedy
    fields = ['platform_remedy', 'updated_at']
    if remedy == 'refund_review':
        due = timezone.now() + timedelta(days=5)
        case.support_due_at = min(case.support_due_at, due) if case.support_due_at else due
        # A platform-balance review is not a dispute of the worker's invoice.
        fields.append('support_due_at')
    case.save(update_fields=fields)


def prepare_pharmacy_bundle_refund(case, *, automatic=False):
    """Caller holds canonical shift/case locks and has verified payer authority."""
    if automatic and (not enabled() or case.platform_remedy != 'not_requested'):
        return case.platform_remedy
    if not enabled():
        raise ValidationError({'remedy': 'The pharmacy platform refund is not available.'})
    if case.platform_remedy != 'not_requested':
        if case.platform_remedy.startswith('refund'):
            return case.platform_remedy
        raise ValidationError({'remedy': 'A remedy is already recorded and requires review.'})
    quote = confirmed_standard_bundle_refund_quote(case)
    if automatic and (not quote or not quote['amount_cents']):
        return case.platform_remedy
    if quote is None:
        _case_state(case, 'refund_review')
        return case.platform_remedy
    if not quote['amount_cents']:
        raise ValidationError({'remedy': 'There is no platform booking-fee refund within the final 24 hours.'})
    mode = available_mode()
    if not mode:
        if automatic:
            return case.platform_remedy
        raise ValidationError({'remedy': 'The booking-fee refund provider is unavailable.'})
    attempt = quote['checkout']
    BookingCancellationRefund.objects.create(case=case, checkout=attempt,
        payment_intent=attempt.payment.stripe_payment_intent_id, provider_mode=mode,
        amount_cents=quote['amount_cents'], original_dates=quote['original_dates'],
        cancelled_date=quote['cancelled_date'])
    _case_state(case, 'refund_pending')
    return case.platform_remedy


def _lock(command_id):
    seed = BookingCancellationRefund.objects.select_related('checkout').get(pk=command_id)
    Shift.objects.select_for_update().filter(pk=seed.checkout.original_shift_id).first()
    payment = ShiftPayment.objects.select_for_update().get(pk=seed.checkout.payment_id)
    case = BookingCancellation.objects.select_for_update().get(pk=seed.case_id)
    command = BookingCancellationRefund.objects.select_for_update().get(pk=command_id)
    return command, case, payment


def _review(command, case, *, no_refund=False):
    command.state = State.NOT_REFUNDED if no_refund else State.REVIEW
    command.save(update_fields=['state', 'stripe_refund_id', 'updated_at'])
    _case_state(case, 'refund_review')
    return case.platform_remedy


def _expected_amount(command, payment):
    return (command.amount_cents == APPROVED_STANDARD_BUNDLE_REFUND_CENTS
            and payment.amount_aud * 100 == ORIGINAL_STANDARD_BUNDLE_CENTS
            and command.provider_mode in ('test', 'live') and payment.payment_type == 'fulfillment'
            and payment.payment_method == 'card' and payment.stripe_payment_intent_id == command.payment_intent
            and not payment.stripe_refund_id)


def _exact_provider_refund(refund, command, payment):
    refund_id = value(refund, 'id')
    intent = value(refund, 'payment_intent')
    if not isinstance(intent, str):
        intent = value(intent or {}, 'id')
    metadata = value(refund, 'metadata') or {}
    if (not _expected_amount(command, payment) or value(refund, 'object') != 'refund'
            or not isinstance(refund_id, str) or not re.fullmatch(r're_[A-Za-z0-9_]{1,252}', refund_id)
            or command.stripe_refund_id and refund_id != command.stripe_refund_id
            or intent != command.payment_intent or value(refund, 'currency') != 'aud'
            or type(value(refund, 'amount')) is not int or value(refund, 'amount') != command.amount_cents
            or any(value(metadata, key) != expected for key, expected in _metadata(command).items())):
        raise ValueError('Provider refund does not match the retained cancellation instruction.')
    return refund_id


@transaction.atomic
def reconcile_bundle_refund(refund, *, webhook_livemode=_NOT_WEBHOOK):
    """Reconcile an exact refund object, never infer command success from a charge total."""
    metadata = value(refund, 'metadata') or {}
    if value(metadata, 'type') != PURPOSE:
        return False
    command_id = UUID(str(value(metadata, 'booking_cancellation_refund_id')))
    command, case, payment = _lock(command_id)
    if (webhook_livemode is not _NOT_WEBHOOK and (type(webhook_livemode) is not bool
            or webhook_livemode != (command.provider_mode == 'live'))):
        raise ValueError('Provider webhook mode does not match the retained cancellation instruction.')
    command.stripe_refund_id = _exact_provider_refund(refund, command, payment)
    if command.state == State.SUCCEEDED:
        return True
    provider_status = value(refund, 'status')
    amount = Decimal(command.amount_cents) / 100
    if payment.refunded_amount_aud not in (0, amount) or payment.reconciliation_required:
        _review(command, case)
    elif provider_status == 'succeeded' and command.state != State.NOT_REFUNDED:
        from shifts.booking_cancellation import _action, audit_state

        before = audit_state(case)
        command.state = State.SUCCEEDED
        command.save(update_fields=['state', 'stripe_refund_id', 'updated_at'])
        payment.refunded_amount_aud = amount
        payment.status = 'partially_refunded'
        payment.save(update_fields=['refunded_amount_aud', 'status'])
        # The command and billing receipt retain the amount. The shared case
        # and its public-to-participants audit do not expose the payer ledger.
        _case_state(case, 'refund_confirmed')
        _action(case, None, 'provider_refund_recorded',
                'The provider confirmed the exact platform booking-fee refund for this cancellation.',
                key=command.pk, before=before)
        record_refund_notice(payment)
    elif provider_status in ('pending', 'requires_action') and command.state not in (State.REVIEW, State.NOT_REFUNDED):
        command.state = State.SUBMITTED
        command.save(update_fields=['state', 'stripe_refund_id', 'updated_at'])
        _case_state(case, 'refund_submitted')
    elif provider_status in ('failed', 'canceled') and payment.refunded_amount_aud == 0:
        _review(command, case, no_refund=True)
    elif command.state != State.NOT_REFUNDED or provider_status == 'succeeded':
        _review(command, case)
    return True


def record_bundle_charge(case, payment):
    """Called under the existing charge callback locks, after the cumulative ledger update."""
    command = BookingCancellationRefund.objects.select_for_update(of=('self',)).filter(
        case=case, checkout__payment=payment).first()
    if command is None:
        return False
    if (command.state == State.NOT_REFUNDED or not _expected_amount(command, payment)
            or payment.refunded_amount_aud * 100 != command.amount_cents):
        if command.state == State.SUCCEEDED:
            # A later unrelated reversal changes the case balance, not the
            # independently proven outcome of this specific refund command.
            _case_state(case, 'refund_review')
        else:
            _review(command, case)
    return True


def retry_bundle_refund(command_id):
    """Submit or retrieve with no provider I/O inside a database transaction."""
    if not enabled():
        return 'disabled'
    if transaction.get_connection().in_atomic_block:
        raise RuntimeError('Bundle refund provider I/O must run outside a database transaction.')
    with transaction.atomic():
        command, case, payment = _lock(command_id)
        if command.state in (State.SUCCEEDED, State.REVIEW, State.NOT_REFUNDED):
            return case.platform_remedy
        if available_mode() != command.provider_mode:
            return 'provider_unavailable'
        provider_id = command.stripe_refund_id
        if not _expected_amount(command, payment) or payment.reconciliation_required:
            return _review(command, case, no_refund=command.state == State.PREPARED and not payment.refunded_amount_aud)
        if not provider_id:
            if timezone.now() - command.created_at >= RETRY_LIMIT:
                return _review(command, case, no_refund=command.state == State.PREPARED and not payment.refunded_amount_aud)
            if payment.refunded_amount_aud:
                # Exact aggregate alone is not proof that our request succeeded.
                if payment.refunded_amount_aud * 100 != command.amount_cents:
                    return _review(command, case)
                return case.platform_remedy
            quote = confirmed_standard_bundle_refund_quote(case)
            if (not quote or quote['checkout'].pk != command.checkout_id or quote['amount_cents'] != command.amount_cents
                    or quote['original_dates'] != command.original_dates
                    or quote['cancelled_date'] != command.cancelled_date.isoformat()):
                return _review(command, case, no_refund=command.state == State.PREPARED)
            if command.state == State.PREPARED:
                command.state = State.UNKNOWN  # Persist possible provider submission before leaving the lock.
                command.save(update_fields=['state', 'updated_at'])
        kwargs = {'payment_intent': command.payment_intent, 'amount': command.amount_cents,
                  'metadata': _metadata(command), 'idempotency_key': f'booking-bundle-refund:{command.pk}'}
    try:
        refund = (stripe.Refund.retrieve(provider_id, api_key=settings.STRIPE_SECRET_KEY) if provider_id
                  else stripe.Refund.create(**kwargs, api_key=settings.STRIPE_SECRET_KEY))
        reconcile_bundle_refund(refund)
    except Exception:
        logger.warning('Booking cancellation refund command %s needs recovery.', command_id)
    return BookingCancellation.objects.get(pk=case.pk).platform_remedy
