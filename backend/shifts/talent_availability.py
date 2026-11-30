"""Read confirmed commitments without exposing them to opportunity or talent readers.

Public listing dates are claims in the listing's location time zone. Confirmed
assignment occurrences remain authoritative for busy time; their frozen booking
site and times take precedence over a subsequently edited store or template.
This projection never changes availability or reserves a booking.
"""
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from django.db.models import Q

from organizations.timezone import get_location_timezone, get_pharmacy_timezone
from shifts.models import ShiftSlotAssignment
from shifts.occurrences import assignment_occurrence
from talent.personal_calendar import busy_intervals_for_workers


def _interval(day, start, end, zone):
    day = date.fromisoformat(str(day))
    start, end = time.fromisoformat(str(start)), time.fromisoformat(str(end))
    # Times in a public slot or accepted occurrence are local wall times.
    if start.tzinfo is not None or end.tzinfo is not None:
        raise ValueError('A local wall time cannot include an offset.')
    first = datetime.combine(day, start, zone)
    last = datetime.combine(day, end, zone)
    if last <= first:
        last += timedelta(days=1)
    return first.astimezone(timezone.utc), last.astimezone(timezone.utc)


def _claimed_interval(slot, zone):
    if isinstance(slot, str):
        return _interval(slot, time.min, time.min, zone)
    start = slot.get('start_time') or slot.get('startTime')
    end = slot.get('end_time') or slot.get('endTime')
    if slot.get('is_all_day') or slot.get('isAllDay') or not start or not end:
        start = end = time.min
    return _interval(slot['date'], start, end, zone)


def available_talent_ids(candidates):
    """Return IDs with at least one claimed interval free of confirmed work.

    Fetch all relevant assignments together, before the caller paginates. A
    released cover assignment is retained history and no longer occupies time.
    Invalid legacy commitments fail closed for that worker in this date window.
    """
    claims = []
    days = []
    for candidate in candidates:
        if not candidate['user_id']:
            continue
        zone = get_location_timezone(state=candidate.get('state'), postcode=candidate.get('postcode'))
        intervals = []
        for slot in candidate['slots']:
            try:
                interval = _claimed_interval(slot, zone)
                day = date.fromisoformat(slot if isinstance(slot, str) else slot['date'])
            except (KeyError, TypeError, ValueError, OverflowError):
                continue
            intervals.append(interval)
            days.append(day)
        if intervals:
            claims.append((candidate['id'], candidate['user_id'], intervals))
    return _available_claim_ids(claims, days)


def unbooked_shift_occurrences(user, shift, rows):
    """Keep proposed pharmacy-local occurrences free of this worker's commitments.

    Use the same frozen assignment read projection as talent discovery. Pending
    offers do not reserve work, and released cover remains historical evidence.
    """
    rows = list(rows)
    claims, days = [], []
    zone = get_pharmacy_timezone(shift.pharmacy)
    for index, row in enumerate(rows):
        try:
            interval = _interval(row['date'], row['start_time'], row['end_time'], zone)
            day = date.fromisoformat(str(row['date']))
        except (KeyError, TypeError, ValueError, OverflowError):
            continue
        claims.append((index, user.pk, [interval]))
        days.append(day)
    available = _available_claim_ids(claims, days)
    return [row for index, row in enumerate(rows) if index in available]


def _available_claim_ids(claims, days):
    if not claims:
        return set()

    # Match the canonical booking guard's overnight/date-line search window.
    nearby = (date.fromordinal(max(date.min.toordinal(), min(days).toordinal() - 3)),
              date.fromordinal(min(date.max.toordinal(), max(days).toordinal() + 3)))
    assignments = ShiftSlotAssignment.objects.filter(
        user_id__in={worker for _, worker, _ in claims}, cover_released_at__isnull=True,
    ).filter(Q(slot_date__range=nearby) | Q(slot_date__isnull=True, slot__date__range=nearby)).select_related(
        'slot', 'shift__pharmacy', 'source_offer',
    )
    busy = defaultdict(list)
    invalid_workers = set()
    lower = min(first for _, _, intervals in claims for first, _ in intervals)
    upper = max(last for _, _, intervals in claims for _, last in intervals)
    for worker_id, first, last in busy_intervals_for_workers({worker for _, worker, _ in claims}, lower, upper):
        busy[worker_id].append((first, last))
    for assignment in assignments:
        try:
            row = assignment_occurrence(assignment)
            busy[assignment.user_id].append(_interval(
                row['date'], row['start_time'], row['end_time'], ZoneInfo(row['timezone']),
            ))
        except (AttributeError, KeyError, TypeError, ValueError, OverflowError):
            invalid_workers.add(assignment.user_id)
    return {
        post_id for post_id, worker_id, intervals in claims
        if worker_id not in invalid_workers and any(
            not any(start < booked_end and booked_start < end for booked_start, booked_end in busy[worker_id])
            for start, end in intervals
        )
    }
