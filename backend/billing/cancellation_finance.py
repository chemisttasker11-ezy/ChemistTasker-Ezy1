"""Cancellation remedies reuse paid checkouts, M1 refunds and exact-day credits.

An entirely cancelled checkout has an unambiguous full refund. Partial bundled
allocation stays in support review until its commercial policy is approved.
Requesting a remedy never calls a real provider inline.
"""
import os
from datetime import datetime, timedelta
from uuid import NAMESPACE_URL, uuid5

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from billing.models import FulfillmentCheckout, ShiftPayment
from billing.payment_events import request_booking_refund, REFUND_RETRY_PENDING
from billing.checkout_reservations import release_cancelled_paid_work
from billing.release_guards import get_stripe_mode
from billing.utils import user_can_pay_shift_charge_for_pharmacy
from shifts.cancellation_models import BookingCancellation
from shifts.models import Shift, ShiftSlotAssignment, SuspensionRepostCredit


def _complete_cancelled_payment(case):
    occurrences = list(case.occurrences.all())
    ids = {row.original_assignment_id for row in occurrences}
    offers = {row.snapshot.get('source_offer_id') for row in occurrences}
    attempts = list(FulfillmentCheckout.objects.filter(original_shift_id=case.snapshot['shift_id'],
                    state=FulfillmentCheckout.State.COMPLETE, payment__isnull=False).select_related('payment'))
    matches = [attempt for attempt in attempts if set(attempt.offer_ids) & offers]
    if len(matches) != 1:
        return None
    attempt = matches[0]
    booked_ids = set(ShiftSlotAssignment.objects.filter(source_offer_id__in=attempt.offer_ids).values_list('pk', flat=True))
    if not booked_ids or booked_ids != ids:
        return None
    if attempt.payment.status not in ('paid', 'refunded') or attempt.payment.refunded_amount_aud not in (0, attempt.payment.amount_aud):
        return None
    return attempt.payment


def request_platform_remedy(case, *, actor, remedy):
    """Caller holds the shift/case locks; canonical checkout owns the money."""
    if not case.pharmacy_id or not user_can_pay_shift_charge_for_pharmacy(actor, case.pharmacy):
        raise PermissionDenied('Current pharmacy payment authority is required.')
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
        for item in case.occurrences.all():
            facts = item.snapshot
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


@transaction.atomic
def retry_cancellation_refund(case_id):
    """Recover a persisted full-refund request using M1 provider idempotency.

    Deployment explicitly enables this consumer. A returned refund identifier
    means submitted, never settled; canonical webhook facts confirm settlement.
    """
    if getattr(settings, 'BILLING_CANCELLATION_REFUNDS_ENABLED', False) is not True:
        return 'disabled'
    mode = get_stripe_mode()
    environment = os.environ.get('APP_ENV', '').strip().lower()
    if ((mode == 'test' and environment not in ('test', 'local', 'dev', 'development', 'staging'))
            or (mode == 'live' and environment != 'production') or mode not in ('test', 'live')):
        return 'provider_unavailable'
    preliminary = BookingCancellation.objects.get(pk=case_id)
    if preliminary.shift_id:
        Shift.objects.select_for_update().get(pk=preliminary.shift_id)
    case = BookingCancellation.objects.select_for_update().get(pk=case_id)
    if case.platform_remedy not in ('refund_pending', 'refund_submitted'):
        return case.platform_remedy
    if case.kind == 'no_show' and case.state != 'resolved':
        return 'awaiting_review'
    payment = _complete_cancelled_payment(case)
    if payment is None:
        case.platform_remedy = 'refund_review'
    else:
        payment = ShiftPayment.objects.select_for_update().get(pk=payment.pk)
        if payment.status == 'refunded':
            case.platform_remedy = 'refund_confirmed'
        elif request_booking_refund(payment) != REFUND_RETRY_PENDING:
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
    completed, unresolved = 0, False
    for row in occurrences:
        candidates = ShiftSlotAssignment.objects.filter(shift_id=case.shift_id,
            slot_id=row.snapshot['slot_id'], slot_date=row.snapshot['date'],
            cover_released_at__isnull=True).exclude(pk=row.original_assignment_id).select_related('source_offer', 'slot', 'shift__pharmacy')
        matches = [candidate for candidate in candidates if cancellable_posted_assignment(candidate)]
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
