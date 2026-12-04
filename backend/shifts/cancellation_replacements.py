"""Explicit remaining-work preparation without editing the cancelled booking."""
from datetime import datetime, timezone as utc
from decimal import Decimal, InvalidOperation
from zoneinfo import ZoneInfo

from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from organizations.timezone import get_pharmacy_timezone
from shifts.cancellation_models import CancellationReplacementOccurrence
from shifts.models import ShiftSlot, ShiftSlotAssignment


def replacement_mapping(case):
    return CancellationReplacementOccurrence.objects.filter(case=case).select_related(
        'slot', 'original_occurrence').first()


def replacement_projection(case):
    mapping = replacement_mapping(case)
    return [{
        'id': mapping.pk, 'original_assignment_id': mapping.original_occurrence.original_assignment_id,
        'slot_id': mapping.slot_id, 'request_key': str(mapping.request_key),
        **{key: mapping.snapshot[key] for key in
           ('date', 'start_at', 'end_at', 'timezone', 'unpaid_break_minutes')},
    }] if mapping else []


def remaining_work_context(case, *, now=None):
    """Describe only the original frozen window; never infer an automatic cutoff."""
    now = now or timezone.now()
    occurrences = list(case.occurrences.all())
    if not occurrences:
        return None
    facts = occurrences[0].snapshot
    context = {'original_assignment_id': occurrences[0].original_assignment_id,
               'original_slot_id': facts['slot_id'],
               **{key: facts[key] for key in ('start_at', 'end_at', 'timezone')}, 'reason': None}
    if len(occurrences) != 1:
        context['reason'] = 'Ask support to review remaining work across multiple booked dates.'
    elif not case.shift_id or not case.pharmacy_id or not occurrences[0].assignment_id:
        context['reason'] = 'The original booking is historical and needs support review.'
    elif get_pharmacy_timezone(case.pharmacy).key != facts['timezone']:
        context['reason'] = 'The pharmacy timezone changed after acceptance and needs support review.'
    elif not case.cancelled_at or case.kind == 'mutual' or not (
            case.initiator == 'worker' or case.kind == 'no_show'):
        context['reason'] = 'The pharmacy must first approve release of the unperformed work.'
    elif not occurrences[0].assignment.cover_released_at:
        context['reason'] = 'The original work has not been released.'
    elif replacement_mapping(case):
        context['reason'] = 'A remaining-work window is already prepared.'
    elif case.platform_remedy not in ('choice_required', 'pills_returned', 'no_show_pending'):
        context['reason'] = 'The financial remedy has already changed and needs support review.'
    elif datetime.fromisoformat(facts['start_at']) > now:
        context['reason'] = 'The original work has not started. Use its existing occurrence for replacement.'
    elif datetime.fromisoformat(facts['end_at']) <= now:
        context['reason'] = 'The original work has ended.'
    return context


def replacement_slot_matches(mapping):
    slot, facts = mapping.slot, mapping.snapshot
    return bool(slot.shift_id == mapping.case.shift_id and str(slot.date) == facts['date']
        and slot.start_time.isoformat() == facts['start_time']
        and slot.end_time.isoformat() == facts['end_time']
        and str(slot.rate) == facts['agreed_rate']
        and slot.planned_break_minutes == facts['unpaid_break_minutes']
        and get_pharmacy_timezone(mapping.case.pharmacy).key == facts['timezone']
        and not slot.planned_breaks and not slot.is_recurring and not slot.recurring_days and not slot.recurring_end_date)


def replacement_target(case, occurrence):
    """Match new work against its protected mapping, otherwise original work."""
    mapping = replacement_mapping(case)
    if mapping and mapping.original_occurrence_id == occurrence.pk:
        return {**mapping.snapshot, 'slot_id': mapping.slot_id}
    return occurrence.snapshot


@transaction.atomic
def prepare_remaining_work(actor, *, case_id, remaining_start_at,
                           remaining_unpaid_break_minutes, attested, request_key, now=None):
    from shifts.booking_cancellation import (lock_cancellation_case, actor_party, case_access,
        _action, _repeat_action, audit_state, request_uuid, _hash)
    now = now or timezone.now()
    case = lock_cancellation_case(case_id, actor)
    actor = type(actor).objects.get(pk=actor.pk)
    if not case_access(actor, case):
        raise NotFound()
    if actor.pk == case.worker_id or not case.shift_id:
        raise PermissionDenied('The current pharmacy manager must prepare replacement work.')
    actor_party(actor, case.shift, case.worker_id, party='pharmacy')
    if attested is not True:
        raise ValidationError({'attested': 'Confirm the remaining work and unpaid break offered to the replacement.'})
    try:
        start = parse_datetime(remaining_start_at) if isinstance(remaining_start_at, str) else remaining_start_at
    except ValueError:
        start = None
    if not isinstance(start, datetime) or start.tzinfo is None or start.second or start.microsecond:
        raise ValidationError({'remaining_start_at': 'Choose an explicit future minute with a timezone.'})
    minutes = remaining_unpaid_break_minutes
    if type(minutes) is not int or minutes < 0:
        raise ValidationError({'remaining_unpaid_break_minutes': 'Specify the remaining unpaid break in whole minutes.'})
    start = start.astimezone(utc.utc)
    summary = f'Prepared remaining work from {start.isoformat()} with {minutes} unpaid break minutes.'
    if _repeat_action(case, actor, request_key, 'remaining_prepared', summary):
        return case
    context = remaining_work_context(case, now=now)
    if context is None or context['reason']:
        raise ValidationError({'detail': context['reason'] if context else 'The original work is unavailable.'})
    occurrence = case.occurrences.select_related('assignment__slot').get()
    original, zone = occurrence.snapshot, ZoneInfo(context['timezone'])
    end = datetime.fromisoformat(original['end_at']).astimezone(utc.utc)
    if start <= now or start < datetime.fromisoformat(original['start_at']) or start >= end:
        raise ValidationError({'remaining_start_at': 'The replacement must start in the future before the original agreed end.'})
    local, local_end = start.astimezone(zone), end.astimezone(zone)
    if (local.replace(fold=0).utcoffset() != local.replace(fold=1).utcoffset()
            or local_end.replace(fold=0).utcoffset() != local_end.replace(fold=1).utcoffset()
            or local.utcoffset() != local_end.utcoffset()):
        raise ValidationError({'remaining_start_at': 'This daylight-saving window needs support review.'})
    if minutes * 60 >= (end - start).total_seconds():
        raise ValidationError({'remaining_unpaid_break_minutes': 'The unpaid break must be shorter than the remaining work.'})
    assignment = occurrence.assignment
    if original.get('terms_fingerprint') != _hash(assignment.engagement_terms_snapshot):
        raise ValidationError({'detail': 'The original accepted terms changed and need support review.'})
    accepted = next((row for row in (assignment.engagement_terms_snapshot or {}).get('occurrences', [])
                     if str(row.get('slot_id')) == str(original['slot_id'])
                     and row.get('date') == original['date']), {})
    try:
        rate = Decimal(str(accepted.get('agreed_rate')))
        if not rate.is_finite() or rate <= 0:
            raise ValueError()
    except (InvalidOperation, TypeError, ValueError):
        raise ValidationError({'detail': 'The original agreed rate needs support review.'})
    before = audit_state(case)
    slot = ShiftSlot.objects.create(shift=case.shift, date=local.date(), start_time=local.time().replace(tzinfo=None),
        end_time=local_end.time().replace(tzinfo=None), rate=rate,
        planned_break_minutes=minutes, unpublished_at=now)
    CancellationReplacementOccurrence.objects.create(case=case, original_occurrence=occurrence,
        slot=slot, actor=actor, original_actor_id=actor.pk, request_key=request_uuid(request_key),
        snapshot={'date': str(local.date()), 'start_time': slot.start_time.isoformat(),
                  'end_time': slot.end_time.isoformat(), 'start_at': local.isoformat(), 'end_at': local_end.isoformat(),
                  'timezone': zone.key, 'agreed_rate': str(rate.quantize(Decimal('.01'))),
                  'unpaid_break_minutes': minutes})
    _action(case, actor, 'remaining_prepared', summary, key=request_key, before=before)
    return case


def publish_remaining_work(case, *, now=None):
    """Caller holds the canonical Shift/case locks and has validated audience."""
    now = now or timezone.now()
    mapping = replacement_mapping(case)
    if not mapping:
        return
    if not replacement_slot_matches(mapping):
        raise ValidationError({'remedy': 'The prepared replacement terms changed and need support review.'})
    if datetime.fromisoformat(mapping.snapshot['start_at']) <= now:
        raise ValidationError({'remedy': 'The prepared start has passed. Ask support to review the remaining work.'})
    if ShiftSlotAssignment.objects.filter(slot=mapping.slot, cover_released_at__isnull=True).exists():
        raise ValidationError({'remedy': 'The prepared replacement work has already been confirmed.'})
    if mapping.slot.unpublished_at is not None:
        mapping.slot.unpublished_at = None
        mapping.slot.save(update_fields=['unpublished_at'])
