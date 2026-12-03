"""Read the unique complete checkout bound to a whole cancelled booking."""
from billing.models import FulfillmentCheckout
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
