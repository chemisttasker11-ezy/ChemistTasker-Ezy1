"""Read canonical checkout facts without inventing partial refund allocations."""
from datetime import timedelta
from decimal import Decimal, InvalidOperation

from django.utils import timezone

from billing.models import FulfillmentCheckout
from shifts.cancellation_models import BookingCancellation, CancellationReplacementOccurrence
from shifts.models import ShiftSlotAssignment


def complete_cancelled_payment(case):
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


def unreversed_remaining_payment(case):
    """Only the existing full-checkout benefit may fund one remaining window."""
    if case.kind != 'cancel' or case.initiator != 'worker' or case.occurrences.count() != 1:
        return None
    mapping = CancellationReplacementOccurrence.objects.filter(case=case).select_related(
        'original_occurrence__assignment').first()
    if mapping:
        from shifts.booking_cancellation import _hash
        assignment = mapping.original_occurrence.assignment
        if assignment is None:
            return None
        terms = assignment.engagement_terms_snapshot or {}
        original = mapping.original_occurrence.snapshot
        if original.get('terms_fingerprint') != _hash(terms):
            return None
        accepted = next((row for row in terms.get('occurrences', [])
            if str(row.get('slot_id')) == str(original['slot_id']) and str(row.get('date')) == original['date']), {})
        changes = terms.get('agreed_booking_changes') or {}
        unpaid = changes.get('break_minutes', changes.get('unpaid_break_minutes', accepted.get('unpaid_break_minutes', 0)))
        if type(unpaid) is not int or mapping.snapshot['unpaid_break_minutes'] > unpaid:
            return None  # Added break deductions change the originally paid basis.
    payment = complete_cancelled_payment(case)
    return payment if payment and payment.status == 'paid' and not payment.refunded_amount_aud \
        and not payment.stripe_refund_id and not payment.reconciliation_required else None


def credit_matches_replacement(credit, offers):
    mapping = CancellationReplacementOccurrence.objects.filter(
        original_occurrence__original_assignment_id=credit.cancelled_assignment_id,
    ).select_related('case', 'slot', 'original_occurrence').first()
    if mapping is None:
        return True  # Existing suspension/full-occurrence credit contract.
    from shifts.cancellation_replacements import replacement_slot_matches
    if not unreversed_remaining_payment(mapping.case) or not replacement_slot_matches(mapping):
        return False
    facts = mapping.snapshot
    matching = [row for offer in offers for row in (offer.engagement_terms_snapshot or {}).get('occurrences', [])
                if str(row.get('slot_id')) == str(mapping.slot_id) and str(row.get('date')) == facts['date']]
    if not matching:
        return False
    try:
        return all(row.get('start_time') == facts['start_time'] and row.get('end_time') == facts['end_time']
            and type(row.get('unpaid_break_minutes')) is int
            and row['unpaid_break_minutes'] == facts['unpaid_break_minutes']
            and Decimal(str(row.get('agreed_rate'))) == Decimal(facts['agreed_rate']) for row in matching)
    except (InvalidOperation, ValueError, TypeError):
        return False


def record_cancellation_reversal(payment):
    """The caller holds Shift then Payment locks; never release new work here."""
    if not payment.refunded_amount_aud:
        return
    offers = {offer_id for attempt in FulfillmentCheckout.objects.filter(payment=payment)
              for offer_id in attempt.offer_ids}
    ids = BookingCancellation.objects.filter(cancelled_at__isnull=False,
        occurrences__snapshot__source_offer_id__in=offers).values_list('pk', flat=True).distinct()
    for case in BookingCancellation.objects.select_for_update().filter(pk__in=ids).order_by('pk'):
        from shifts.booking_cancellation import _action, audit_state
        from uuid import NAMESPACE_URL, uuid5
        before = audit_state(case)
        mapping = CancellationReplacementOccurrence.objects.filter(case=case).first()
        replacement_exists = bool(mapping and ShiftSlotAssignment.objects.filter(
            slot_id=mapping.slot_id, cover_released_at__isnull=True).exists())
        # A provider reversal can arrive after the one-use benefit was consumed.
        # Retain the confirmed replacement and surface the money conflict.
        complete = complete_cancelled_payment(case)
        case.platform_remedy = 'repost_review' if replacement_exists else \
            'refund_confirmed' if payment.status == 'refunded' and complete and complete.pk == payment.pk else 'refund_review'
        case.snapshot = {**case.snapshot, 'platform_refund': {
            'payment_id': payment.pk, 'refunded_amount_aud': format(payment.refunded_amount_aud, '.2f'),
            'payment_status': payment.status}}
        if case.platform_remedy.endswith('_review'):
            case.state = 'disputed'
            due = timezone.now() + timedelta(days=5)
            case.support_due_at = min(case.support_due_at, due) if case.support_due_at else due
        case.save(update_fields=['platform_remedy', 'snapshot', 'state', 'support_due_at', 'updated_at'])
        _action(case, None, 'provider_refund_recorded',
            'The provider recorded a platform fee reversal. Confirmed replacement work is retained.',
            key=uuid5(NAMESPACE_URL, f'chemisttasker:cancellation-refund:{case.pk}:{payment.pk}:{payment.refunded_amount_aud}'),
            before=before)
