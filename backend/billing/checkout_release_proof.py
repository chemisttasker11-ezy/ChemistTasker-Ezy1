"""Proven cancelled occurrences for a previously paid checkout."""
from datetime import datetime

from django.db.models import Prefetch
from shifts.models import CancellationAction, CancellationOccurrence, SuspensionRepostCredit


def _release_action_kinds(case):
    if case.kind == 'cancel':
        if case.initiator == 'pharmacy':
            return ('requested',)
        if case.initiator == 'worker':
            return ('worker_request_approved',)
    if case.kind == 'mutual':
        return ('mutual_agreed',)
    if case.kind == 'no_show':
        # An attested cover release is operational, not a finding or a charge.
        return ('no_show_cover', 'resolution_uphold', 'resolution_waive')
    return ()


def _has_recorded_release(case):
    kinds = _release_action_kinds(case)
    for action in case.potential_release_actions:
        if (action.kind not in kinds or not isinstance(action.before, dict)
                or not isinstance(action.after, dict) or action.before.get('cancelled_at')):
            continue
        try:
            release_time = datetime.fromisoformat(action.after.get('cancelled_at'))
        except (TypeError, ValueError):
            continue
        if release_time.utcoffset() is not None and release_time == case.cancelled_at:
            return True
    return False


def recorded_release_keys(shift_id, pharmacy_id, offer_ids):
    """Only booked dates with evidence bound to the checkout's original offers."""
    if not offer_ids or not pharmacy_id:
        return set()
    keys = {
        f'{shift_id}:{slot_id}:{day}'
        for slot_id, day in SuspensionRepostCredit.objects.filter(
            shift_id=shift_id, pharmacy_id=pharmacy_id, suspension_source_offer_id__in=offer_ids,
        ).values_list('slot_id', 'work_date')
    }
    potential_actions = CancellationAction.objects.filter(kind__in=(
        'requested', 'worker_request_approved', 'mutual_agreed', 'no_show_cover', 'resolution_uphold', 'resolution_waive',
    )).only('case_id', 'kind', 'before', 'after')
    occurrences = CancellationOccurrence.objects.filter(
        case__shift_id=shift_id, case__pharmacy_id=pharmacy_id, case__cancelled_at__isnull=False,
        active=True, snapshot__source_offer_id__in=offer_ids,
    ).select_related('case').prefetch_related(
        Prefetch('case__actions', queryset=potential_actions, to_attr='potential_release_actions'),
    )
    for occurrence in occurrences:
        facts = occurrence.snapshot
        if (not isinstance(facts, dict) or facts.get('assignment_id') != occurrence.original_assignment_id
                or facts.get('shift_id') != shift_id or type(facts.get('slot_id')) is not int
                or not isinstance(facts.get('date'), str) or not _has_recorded_release(occurrence.case)):
            continue
        keys.add(f"{shift_id}:{facts['slot_id']}:{facts['date']}")
    return keys
