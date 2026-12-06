"""Cancellation remedies reuse paid checkouts, M1 refunds and exact-day credits.

An entirely cancelled checkout has an unambiguous full refund. Only the
approved, opt-in ordinary pharmacy bundle has an automatic partial amount.
Requesting a remedy never calls a real provider inline.
"""
import os
from datetime import datetime, timedelta
from uuid import NAMESPACE_URL, uuid5

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from billing.models import BookingCancellationRefund, FulfillmentCheckout, ShiftPayment
from billing.payment_events import BOOKING_REFUND_FAILED, REFUND_RETRY_PENDING, request_booking_refund
from billing.checkout_reservations import release_cancelled_paid_work
from billing.release_guards import get_stripe_mode
from billing.utils import user_can_pay_shift_charge_for_pharmacy
from shifts.cancellation_models import BookingCancellation
from shifts.models import Shift, ShiftSlotAssignment, SuspensionRepostCredit


from billing.cancellation_eligibility import complete_cancelled_payment as _complete_cancelled_payment, unreversed_remaining_payment


def whole_post_checkout_review_scope(shift):
    """Read recorded ownership only; no reconciliation, amounts or provider data."""
    attempts = list(FulfillmentCheckout.objects.filter(original_shift_id=shift.pk).prefetch_related('reservations'))
    dated_keys = set()
    mapped_payments = set()
    unknown_scope = False
    for attempt in attempts:
        if attempt.payment_id is not None:
            mapped_payments.add(attempt.payment_id)
        if attempt.state == FulfillmentCheckout.State.EXPIRED and attempt.payment_id is None:
            continue
        reservations = list(attempt.reservations.all())
        if attempt.state in (FulfillmentCheckout.State.PREPARED, FulfillmentCheckout.State.OPEN,
                             FulfillmentCheckout.State.UNKNOWN):
            # Reclaiming a provider-uncertain attempt can leave only a subset
            # active. The original recorded selection still needs review.
            dated_keys.update(row.occurrence_key for row in reservations)
            unknown_scope = unknown_scope or not reservations
        else:
            active_keys = {row.occurrence_key for row in reservations if row.active}
            dated_keys.update(active_keys)
            # A completed attempt can have all existing reservations correctly
            # released after recorded cancellation.
            if not active_keys and (not reservations or attempt.state != FulfillmentCheckout.State.COMPLETE):
                unknown_scope = True
    unattributed = shift.payments.filter(payment_type='fulfillment').exclude(pk__in=mapped_payments).filter(
        Q(status__in=('pending', 'paid', 'partially_refunded')) | Q(reconciliation_required=True),
    ).exists()
    return dated_keys, unknown_scope or unattributed


def pharmacy_bundle_refund_preview(case, *, actor):
    """Read only an available pharmacy quote; the remedy route rechecks it under lock."""
    from billing.cancellation_bundle_refunds import available_mode, enabled
    from billing.cancellation_eligibility import confirmed_standard_bundle_refund_cents

    if (not enabled() or case.platform_remedy != 'not_requested' or not case.pharmacy_id
            or actor.pk == case.worker_id or not user_can_pay_shift_charge_for_pharmacy(actor, case.pharmacy)
            or not available_mode()):
        return None
    return confirmed_standard_bundle_refund_cents(case) or None


def auto_prepare_pharmacy_bundle_refund(case, *, actor):
    """Queue only an eligible original card refund under the cancellation locks."""
    from billing.cancellation_bundle_refunds import prepare_pharmacy_bundle_refund

    if (case.pharmacy_id and actor.pk != case.worker_id
            and user_can_pay_shift_charge_for_pharmacy(actor, case.pharmacy)):
        prepare_pharmacy_bundle_refund(case, automatic=True)


def request_platform_remedy(case, *, actor, remedy):
    """Caller holds the shift/case locks; canonical checkout owns the money."""
    if not case.pharmacy_id or not user_can_pay_shift_charge_for_pharmacy(actor, case.pharmacy):
        raise PermissionDenied('Current pharmacy payment authority is required.')
    if case.initiator == 'pharmacy' and case.kind == 'cancel' and remedy == 'refund':
        from billing.cancellation_bundle_refunds import enabled, prepare_pharmacy_bundle_refund

        if enabled():
            return prepare_pharmacy_bundle_refund(case)
    if not case.cancelled_at or not (case.initiator == 'worker' or case.kind == 'no_show') or case.kind == 'mutual':
        raise ValidationError({'remedy': 'Automatic remedies apply to confirmed worker cancellations only.'})
    if remedy not in ('refund', 'repost'):
        raise ValidationError({'remedy': 'Choose a refund or an urgent replacement posting.'})
    if case.kind == 'no_show' and case.state != 'resolved':
        if remedy != 'repost' or case.platform_remedy not in ('no_show_pending', 'no_show_repost'):
            raise ValidationError({'remedy': 'The no-show must be reviewed before a financial refund or credit is approved.'})
        case.platform_remedy = 'no_show_repost'
        case.save(update_fields=['platform_remedy', 'updated_at'])
        return case.platform_remedy
    if case.platform_remedy == 'pills_returned' and remedy == 'repost':
        # The actual debit has already been returned. Creating another free
        # credit would grant the same benefit twice. The returned balance can
        # fund the normal booking pathway after an urgent repost.
        case.platform_remedy = 'repost_pills'
        case.save(update_fields=['platform_remedy', 'updated_at'])
        return case.platform_remedy
    if case.platform_remedy != 'choice_required':
        if case.platform_remedy.startswith(remedy):
            return case.platform_remedy
        raise ValidationError({'remedy': 'A remedy has already been requested. Ask support before changing it.'})
    if remedy == 'repost':
        from shifts.cancellation_replacements import replacement_mapping, replacement_target
        mapping = replacement_mapping(case)
        if mapping and not unreversed_remaining_payment(case):
            case.platform_remedy = 'repost_review'
            case.state = 'disputed'
            due = timezone.now() + timedelta(days=5)
            case.support_due_at = min(case.support_due_at, due) if case.support_due_at else due
            case.save(update_fields=['platform_remedy', 'state', 'support_due_at', 'updated_at'])
            return case.platform_remedy
        for item in case.occurrences.all():
            facts = replacement_target(case, item)
            SuspensionRepostCredit.objects.get_or_create(cancelled_assignment_id=item.original_assignment_id,
                defaults={'pharmacy_id': case.pharmacy_id, 'shift_id': case.shift_id,
                          'slot_id': facts['slot_id'], 'work_date': facts['date']})
        case.platform_remedy = 'repost_credit'
    else:
        payment = _complete_cancelled_payment(case)
        case.platform_remedy = 'refund_pending' if payment else 'refund_review'
        if payment and payment.status == 'refunded':
            case.platform_remedy = 'refund_confirmed'
        if case.platform_remedy == 'refund_review':
            case.state = 'disputed'
            case.support_due_at = min(case.support_due_at, timezone.now() + timedelta(days=5)) \
                if case.support_due_at else timezone.now() + timedelta(days=5)
    case.save(update_fields=['platform_remedy', 'state', 'support_due_at', 'updated_at'])
    release_cancelled_paid_work(case.shift_id)
    return case.platform_remedy


def retry_cancellation_refund(case_id):
    if getattr(settings, 'BILLING_CANCELLATION_REFUNDS_ENABLED', False) is not True:
        return 'disabled'
    command_id = BookingCancellationRefund.objects.filter(case_id=case_id).values_list('pk', flat=True).first()
    if command_id:
        from billing.cancellation_bundle_refunds import retry_bundle_refund

        return retry_bundle_refund(command_id)
    return _retry_full_cancellation_refund(case_id)


@transaction.atomic
def _retry_full_cancellation_refund(case_id):
    """Recover a persisted full-refund request using M1 provider idempotency.

    Deployment explicitly enables this consumer. A returned refund identifier
    means submitted, never settled; canonical webhook facts confirm settlement.
    """
    mode = get_stripe_mode()
    environment = os.environ.get('APP_ENV', '').strip().lower()
    if ((mode == 'test' and environment not in ('test', 'local', 'dev', 'development', 'staging'))
            or (mode == 'live' and environment != 'production') or mode not in ('test', 'live')):
        return 'provider_unavailable'
    preliminary = BookingCancellation.objects.get(pk=case_id)
    if preliminary.shift_id:
        Shift.objects.select_for_update().get(pk=preliminary.shift_id)
    # Provider reversal also takes Payment before Case. This matters when
    # historical rows no longer have a live Shift to serialize both paths.
    payment = _complete_cancelled_payment(preliminary)
    locked_payment_id = payment.pk if payment else None
    if payment:
        ShiftPayment.objects.select_for_update().get(pk=payment.pk)
    case = BookingCancellation.objects.select_for_update().get(pk=case_id)
    if case.platform_remedy not in ('refund_pending', 'refund_submitted'):
        return case.platform_remedy
    if case.kind == 'no_show' and case.state != 'resolved':
        return 'awaiting_review'
    payment = _complete_cancelled_payment(case)
    if payment is None or payment.pk != locked_payment_id:
        case.platform_remedy = 'refund_review'
    else:
        if payment.status == 'refunded':
            case.platform_remedy = 'refund_confirmed'
        else:
            result = request_booking_refund(payment)
            if result == BOOKING_REFUND_FAILED:
                from billing.cancellation_bundle_refunds import _case_state

                _case_state(case, 'refund_review')
                return case.platform_remedy
            if result != REFUND_RETRY_PENDING:
                case.platform_remedy = 'refund_submitted'
    case.save(update_fields=['platform_remedy', 'updated_at'])
    return case.platform_remedy


@transaction.atomic
def settle_due_repost(case_id, *, now=None):
    """GM17-Q02: retaining the original fee requires completed replacement work.

    Attendance is optional for locums, so a missing stamp is not a no-show.
    A reported unresolved incident remains reviewable; partial multi-day
    fulfillment is held for support instead of manufacturing a refund amount.
    """
    from shifts.booking_cancellation import _action, audit_state
    from shifts.cancellation_models import CancellationOccurrence
    from shifts.cancellation_policy import cancellable_posted_assignment, occurrence_time_facts
    from shifts.cancellation_replacements import replacement_mapping, replacement_target, replacement_slot_matches
    now = now or timezone.now()
    preliminary = BookingCancellation.objects.get(pk=case_id)
    if preliminary.shift_id:
        Shift.objects.select_for_update().get(pk=preliminary.shift_id)
    case = BookingCancellation.objects.select_for_update().get(pk=case_id)
    if case.platform_remedy != 'repost_credit':
        return case.platform_remedy
    occurrences = list(case.occurrences.all())
    if any(datetime.fromisoformat(row.snapshot['end_at']) > now for row in occurrences):
        return case.platform_remedy
    before = audit_state(case)
    mapping = replacement_mapping(case)
    completed, unresolved = 0, False
    if mapping and (not unreversed_remaining_payment(case) or not replacement_slot_matches(mapping)):
        unresolved = True
    for row in occurrences:
        target = replacement_target(case, row)
        candidates = ShiftSlotAssignment.objects.filter(shift_id=case.shift_id,
            slot_id=target['slot_id'], slot_date=target['date'],
            cover_released_at__isnull=True).exclude(pk=row.original_assignment_id).select_related('source_offer', 'slot', 'shift__pharmacy')
        matches = [candidate for candidate in candidates if cancellable_posted_assignment(candidate)
            and datetime.fromisoformat(occurrence_time_facts(candidate)['start_at']) <= datetime.fromisoformat(target['start_at'])
            and datetime.fromisoformat(occurrence_time_facts(candidate)['end_at']) >= datetime.fromisoformat(target['end_at'])]
        if mapping and matches:
            # used_at identifies the single benefit, not every later booking
            # on this slot. A replacement chain needs allocation review.
            if (ShiftSlotAssignment.objects.filter(slot_id=mapping.slot_id).count() != 1
                    or not SuspensionRepostCredit.objects.filter(
                        cancelled_assignment_id=row.original_assignment_id, used_at__isnull=False).exists()):
                unresolved = True
        if any(CancellationOccurrence.objects.filter(original_assignment_id=candidate.pk, active=True,
                case__cancelled_at__isnull=True).exists() for candidate in matches):
            unresolved = True
        elif any(datetime.fromisoformat(occurrence_time_facts(candidate)['end_at']) <= now for candidate in matches):
            completed += 1
    if completed == len(occurrences) and not unresolved:
        case.platform_remedy = 'repost_completed'
        summary = 'The replacement completed the cancelled work. The original platform fee is retained.'
    elif completed or unresolved:
        case.platform_remedy = 'repost_review'
        summary = 'Replacement completion needs support review. No partial refund amount was assumed.'
    else:
        payment = _complete_cancelled_payment(case)
        case.platform_remedy = 'refund_pending' if payment else 'refund_review'
        summary = 'The urgent repost did not produce completed replacement work. The platform refund was requested.'
    if case.platform_remedy.endswith('_review'):
        case.state = 'disputed'
        case.support_due_at = min(case.support_due_at, now + timedelta(days=5)) if case.support_due_at else now + timedelta(days=5)
    case.save(update_fields=['platform_remedy', 'state', 'support_due_at', 'updated_at'])
    _action(case, None, 'repost_settled', summary,
        key=uuid5(NAMESPACE_URL, f'chemisttasker:repost-settled:{case.pk}'), before=before)
    return case.platform_remedy
