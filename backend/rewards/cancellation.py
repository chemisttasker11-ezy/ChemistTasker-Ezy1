"""GM-16-Q17: return the actual spent Pills through the canonical ledger."""
from rewards.models import PillLedgerEntry
from rewards.services import _create_ledger_entry
from shifts.models import ShiftSlotAssignment


def _debits(shift_id):
    return PillLedgerEntry.objects.filter(shift_id=shift_id, source=PillLedgerEntry.Source.SHIFT_POST,
        entry_type=PillLedgerEntry.EntryType.SPEND, delta__lt=0).select_related('user', 'rule')


def cancellation_payer_ids(shift_id):
    """Read before taking the sorted M1 user locks; never invert payer/worker locks."""
    return set(_debits(shift_id).values_list('user_id', flat=True))


def return_cancelled_booking_pills(case):
    """Caller holds Shift → offers → all affected payer/worker locks.

    The original debit is authoritative, even if a reward rule has since changed.
    No partial multi-day allocation is invented. Once every occurrence covered
    by that debit is cancelled, its entire debit can be returned exactly once.
    """
    offer_ids = {row.snapshot.get('source_offer_id') for row in case.occurrences.all()}
    returned, review = 0, False
    for debit in _debits(case.shift_id).order_by('pk'):
        offer_id = debit.metadata.get('offer_id')
        if offer_id is not None and offer_id not in offer_ids:
            continue
        assignments = ShiftSlotAssignment.objects.filter(shift_id=case.shift_id)
        if offer_id is not None:
            assignments = assignments.filter(source_offer_id=offer_id)
        if not assignments.exists() or assignments.filter(cover_released_at__isnull=True).exists():
            review = True
            continue
        entry = _create_ledger_entry(user=debit.user, rule=debit.rule,
            entry_type=PillLedgerEntry.EntryType.REVERSAL, source=PillLedgerEntry.Source.SHIFT_POST,
            amount=-debit.delta, shift=case.shift, idempotency_key=f'booking-cancellation:pill-return:{debit.pk}',
            description=f'Pills returned for cancelled booking #{case.shift_id}',
            metadata={'original_debit_id': debit.pk, 'cancellation_id': str(case.pk),
                      'offer_id': offer_id, 'policy': 'GM-16-Q17'})
        returned += entry.delta
    return {'returned': returned, 'review_required': review}
