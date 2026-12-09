"""Payment and refund handlers invoked within the webhook delivery transaction."""
from datetime import datetime, timezone as datetime_timezone
from decimal import Decimal
import logging

from django.db import transaction
from django.utils import timezone

from .fulfillment import _finalize_pending_offers_for_shift
from .paid_fulfillment import finalize_paid_selection, PAYROLL_CORRECTION_PENDING
from .models import ShiftPayment
from .stripe_support import _stripe_object_value, stripe
from .checkout_reservations import BOOKING_POLICY, bind_paid_checkout
from .platform_invoices import object_id, record_checkout_invoice
from .money_alerts import record_payment_notice, record_refund_notice
from .utils import user_can_pay_shift_charge_for_pharmacy


logger = logging.getLogger(__name__)

REFUND_RETRY_PENDING = 'refund_retry_pending'
BOOKING_REFUND_FAILED = 'booking_refund_failed'
AUTOMATIC_REFUND_REASONS = {
    'duplicate_paid_checkout_intent', 'paid_work_unavailable', 'payment_deadline_passed',
    'checkout_actor_no_longer_authorized',
}


def request_booking_refund(payment):
    """A failed submission keeps the ledger and asks Stripe to retry this delivery."""
    if payment.status == 'refunded':
        return None
    if payment.reconciliation_reason == BOOKING_REFUND_FAILED:
        return BOOKING_REFUND_FAILED
    try:
        if payment.stripe_refund_id:
            result = stripe.Refund.retrieve(payment.stripe_refund_id)
            if (_stripe_object_value(result, 'id') != payment.stripe_refund_id
                    or object_id(_stripe_object_value(result, 'payment_intent')) != payment.stripe_payment_intent_id):
                raise ValueError('Provider refund does not match the recorded payment.')
        else:
            result = stripe.Refund.create(
                payment_intent=payment.stripe_payment_intent_id,
                idempotency_key=f'shift-booking-refund:{payment.stripe_payment_intent_id}',
            )
        refund_id = _stripe_object_value(result, 'id')
        if not refund_id:
            raise ValueError('Provider did not accept the refund.')
    except Exception:
        logger.exception('Could not submit the booking refund for payment %s.', payment.pk)
        return REFUND_RETRY_PENDING
    if not payment.stripe_refund_id:
        payment.stripe_refund_id = refund_id
        payment.save(update_fields=['stripe_refund_id'])
    if _stripe_object_value(result, 'status') in ('failed', 'canceled'):
        payment.flag_for_reconciliation(BOOKING_REFUND_FAILED)
        return BOOKING_REFUND_FAILED
    return None


def reconcile_booking_refund(refund):
    from billing.cancellation_bundle_refunds import _case_state
    from billing.cancellation_eligibility import cancelled_payment_cases
    from billing.cancellation_payment_binding import complete_cancelled_payment
    from shifts.models import Shift

    if _stripe_object_value(refund, 'status') not in ('failed', 'canceled'):
        return
    refund_id = _stripe_object_value(refund, 'id')
    intent_id = object_id(_stripe_object_value(refund, 'payment_intent'))
    if not refund_id or not intent_id:
        return
    payments = ShiftPayment.objects.filter(payment_type='fulfillment', payment_method='card',
                                          stripe_payment_intent_id=intent_id, stripe_refund_id=refund_id)
    # Use the same Shift -> Payment -> Case order as charge reconciliation.
    shift_ids = payments.exclude(shift_id=None).values_list('shift_id', flat=True)
    list(Shift.objects.select_for_update().filter(pk__in=shift_ids).order_by('pk'))
    payment = payments.select_for_update().first()
    if not payment or payment.status == 'refunded':
        return
    payment.flag_for_reconciliation(BOOKING_REFUND_FAILED)
    for case in cancelled_payment_cases(payment).select_for_update(of=('self',)).filter(
            platform_remedy__in=('refund_pending', 'refund_submitted'), bundle_refund__isnull=True):
        complete = complete_cancelled_payment(case)
        if complete and complete.pk == payment.pk:
            _case_state(case, 'refund_review')



def handle_payment_checkout(session, metadata, *, completed_at=None):
    result = _handle_payment_checkout(session, metadata, completed_at=completed_at)
    # The webhook transaction commits the financial fact and its durable notice
    # together. Retry also recovers a receipt from an earlier supported handler.
    if session.get('payment_intent'):
        payment = ShiftPayment.objects.filter(stripe_payment_intent_id=session.payment_intent).first()
        if payment:
            record_payment_notice(payment)
    return result


def _handle_payment_checkout(session, metadata, *, completed_at=None):
    shift_id = metadata.get('shift_id')
    payment_type = metadata.get('type')
    if shift_id and payment_type in ('fulfillment', 'cancellation'):
        amount_aud = Decimal('0')
        if session.amount_total is not None:
            amount_aud = Decimal(session.amount_total) / Decimal('100')

        owner_id = metadata.get('owner_user_id') or metadata.get('billing_contact_user_id') or metadata.get('actor_user_id')

        if not session.get('payment_intent'):
            raise ValueError('Paid Stripe checkout missing required payment_intent.')

        from shifts.models import Shift as ShiftModel, ShiftOffer
        shift_obj = ShiftModel.objects.select_for_update().filter(id=shift_id).first()
        # Distinct Stripe webhook event IDs may describe the same
        # payment intent. Never create a second local paid ledger debit.
        payment, created = ShiftPayment.objects.select_for_update().get_or_create(
            stripe_payment_intent_id=session.payment_intent,
            defaults={
                'owner_id': owner_id,
                'shift': shift_obj,
                'amount_aud': amount_aud,
                'payment_type': payment_type,
                'payment_method': 'card',
                'status': 'paid',
                'paid_at': timezone.now(),
            },
        )
        if not created:
            record_checkout_invoice(payment, session)
        if (not created and payment.reconciliation_required and metadata.get('booking_policy') == BOOKING_POLICY
                and payment.reconciliation_reason in AUTOMATIC_REFUND_REASONS):
            return request_booking_refund(payment)
        if not created and not (
            payment.status == 'paid' and payment.reconciliation_required
            and payment.reconciliation_reason == 'locked_payroll_period'
            and metadata.get('fulfillment_checkout_id')
        ):
            # Ordinary paid/refunded replay remains a no-op. A known frozen-payroll
            # refusal may retry the same bound payment after the existing correction.
            return

        attempt, binding_error = bind_paid_checkout(session, metadata, payment)
        if binding_error:
            if not created:
                return PAYROLL_CORRECTION_PENDING
            payment.flag_for_reconciliation(binding_error)
            if binding_error == 'duplicate_paid_checkout_intent' and metadata.get('booking_policy') == BOOKING_POLICY:
                return request_booking_refund(payment)
            from notifications.services import notify_users
            notify_users(
                [payment.owner_id], title="Shift payment needs reconciliation",
                body="A paid checkout did not match its reserved work. Check the payment before retrying or refunding.",
                payload={"notification_kind": "shift_payment_refund_required", "payment_id": payment.pk,
                         "reason": binding_error}, deliver_on_commit=True,
            )
            return

        record_checkout_invoice(payment, session)

        if shift_obj is None:
            payment.flag_for_reconciliation("deleted_shift")
            from notifications.services import notify_users
            logger.error('Paid shift checkout %s refers to deleted shift %s: refund required.', payment.pk, shift_id)
            notify_users(
                [payment.owner_id],
                title='Shift payment needs a refund',
                body='The paid shift no longer exists. The payment needs a refund or manual follow-up.',
                payload={'notification_kind': 'shift_payment_refund_required',
                         'payment_id': payment.pk, 'shift_id': shift_id},
                deliver_on_commit=True,
            )
            return

        # Cancellation penalty payment must not finalize worker offers.
        if payment_type != 'fulfillment':
            return

        posted_attempt = attempt is not None and metadata.get('booking_policy') == BOOKING_POLICY
        if posted_attempt and (
            not attempt.actor or not attempt.actor.is_active
            or not user_can_pay_shift_charge_for_pharmacy(attempt.actor, shift_obj.pharmacy)
        ):
            payment.flag_for_reconciliation('checkout_actor_no_longer_authorized')
            attempt.reservations.filter(active=True).update(active=False)
            return request_booking_refund(payment)

        # Finalize pending offers before updating the shift's payment state.
        try:
            # Use the signed completion event time so late delivery does not invalidate a timely checkout.
            payment_completed_at = (
                datetime.fromtimestamp(completed_at, tz=datetime_timezone.utc)
                if completed_at is not None else timezone.now()
            )
            finalized_count, finalized_offers, correction_pending = finalize_paid_selection(
                shift_obj, payment, attempt, metadata, created=created, finalize=_finalize_pending_offers_for_shift, log=logger,
                payment_completed_at=payment_completed_at,
            )
            from shifts.emails import (
                send_shift_payment_finalized_notifications,
            )
            from users.models import User
            paid_by_user = User.objects.filter(id=metadata.get('actor_user_id')).first()
            # Notifications must see committed payment and offer changes.
            if finalized_count:
                transaction.on_commit(lambda: send_shift_payment_finalized_notifications(
                    shift=shift_obj,
                    offers=finalized_offers,
                    paid_by=paid_by_user or getattr(shift_obj, 'created_by', None),
                    payment_method='stripe',
                ), robust=True)
            has_pending_payment = ShiftOffer.objects.filter(
                shift=shift_obj,
                status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
            ).exists()
            has_booking = shift_obj.offers.filter(status=ShiftOffer.Status.ACCEPTED).exists()
            shift_obj.payment_status = ('PENDING' if has_pending_payment else
                                        'PAID' if has_booking or not posted_attempt else 'NOT_REQUIRED')
            shift_obj.save(update_fields=['payment_status'])
            if correction_pending:
                return PAYROLL_CORRECTION_PENDING
            if posted_attempt and payment.reconciliation_reason in AUTOMATIC_REFUND_REASONS:
                attempt.reservations.filter(active=True).update(active=False)
                return request_booking_refund(payment)
        except Exception as e:
            logger.warning('Could not finalize paid shift offers: %s', e)
            # Roll back payment and offer changes together so Stripe can
            # retry instead of permanently acknowledging partial work.
            raise


def handle_charge_refunded(event):
    from shifts.models import Shift
    charge = event.data.object
    payment_intent_id = charge.get('payment_intent')
    if not payment_intent_id:
        logger.warning('Stripe refund event does not include a payment intent.')
        return
    # Stripe amount_refunded is cumulative in cents for this charge.
    # Never mark a partially reversed payment as fully refunded.
    refunded_cents = charge.get('amount_refunded') or 0
    try:
        refunded_cents = int(refunded_cents)
    except (ValueError, TypeError):
        logger.warning('Stripe refund callback has invalid amount_refunded.')
        return
    if refunded_cents < 0:
        return
    # Confirmation takes Shift before Payment. Serialize refunds in the same
    # order so a remaining-window credit cannot race a provider reversal.
    shift_ids = list(ShiftPayment.objects.filter(stripe_payment_intent_id=payment_intent_id,
        payment_method='card').exclude(shift_id=None).values_list('shift_id', flat=True))
    list(Shift.objects.select_for_update().filter(pk__in=shift_ids).order_by('pk'))
    payments = list(ShiftPayment.objects.select_for_update().filter(
        stripe_payment_intent_id=payment_intent_id, payment_method='card'
    ))
    if not payments:
        # Retry only shift checkout refunds that beat checkout; other charges (e.g. invoices) are not ours.
        sessions = stripe.checkout.Session.list(payment_intent=payment_intent_id, limit=1)
        session = next(iter(_stripe_object_value(sessions, 'data', None) or []), None)
        if _stripe_object_value(_stripe_object_value(session, 'metadata', None) or {}, 'type') in ('fulfillment', 'cancellation', 'posting_purchase'):
            raise ValueError('Stripe refund payment is not recorded yet.')
        logger.info('Ignoring refund for a charge without a shift payment.')
        return
    for payment in payments:
        cumulative = min(payment.amount_aud, Decimal(refunded_cents) / Decimal(100))
        if cumulative <= payment.refunded_amount_aud:
            continue
        payment.refunded_amount_aud = cumulative
        payment.status = (
            'refunded' if cumulative >= payment.amount_aud
            else 'partially_refunded'
        )
        if payment.status == 'refunded':
            payment.reconciliation_required = False
        payment.save(update_fields=['refunded_amount_aud', 'status', 'reconciliation_required'])
        from billing.cancellation_bundle_refunds import record_bundle_charge
        from billing.cancellation_eligibility import record_cancellation_reversal
        record_cancellation_reversal(payment, record_bundle_charge=record_bundle_charge)
        record_refund_notice(payment)
