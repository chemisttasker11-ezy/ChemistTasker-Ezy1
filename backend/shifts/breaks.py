"""Canonical optional roster break plans; attendance remains separate evidence."""
from datetime import datetime, time, timedelta, timezone as dt_timezone
import re

from django.core.exceptions import ValidationError

from organizations.timezone import get_booking_timezone

BREAK_MINUTES = {'PAID': 10, 'UNPAID': 30}


def normalise_planned_breaks(value, start_time, end_time):
    if not isinstance(value, list) or len(value) > 8:
        raise ValidationError({'planned_breaks': 'Choose at most eight scheduled breaks.'})
    if not value:
        return []
    if not isinstance(start_time, time) or not isinstance(end_time, time):
        raise ValidationError({'planned_breaks': 'Choose valid shift times before scheduling breaks.'})
    start_minutes = start_time.hour * 60 + start_time.minute
    span = (end_time.hour * 60 + end_time.minute - start_minutes) % 1440
    if not span:
        span = 1440
    rows = []
    for raw in value:
        if not isinstance(raw, dict) or set(raw) - {'kind', 'minutes', 'start_time'}:
            raise ValidationError({'planned_breaks': 'Each break needs its kind and scheduled start time.'})
        kind = raw.get('kind')
        if not isinstance(kind, str) or kind not in BREAK_MINUTES:
            raise ValidationError({'planned_breaks': 'Choose PAID (10 minutes) or UNPAID (30 minutes).'})
        minutes = BREAK_MINUTES[kind]
        if 'minutes' in raw and (type(raw['minutes']) is not int or raw['minutes'] != minutes):
            raise ValidationError({'planned_breaks': 'Paid breaks are 10 minutes; unpaid breaks are 30 minutes.'})
        clock = raw.get('start_time')
        if not isinstance(clock, str) or not re.fullmatch(r'(?:[01][0-9]|2[0-3]):[0-5][0-9]', clock):
            raise ValidationError({'planned_breaks': 'Use HH:MM for each scheduled break.'})
        hour, minute = map(int, clock.split(':'))
        offset = (hour * 60 + minute - start_minutes) % 1440
        if offset + minutes > span or minutes >= span:
            raise ValidationError({'planned_breaks': 'Each scheduled break must fit inside the shift.'})
        rows.append((offset, {'kind': kind, 'minutes': minutes, 'start_time': clock}))
    rows.sort(key=lambda item: item[0])
    for previous, current in zip(rows, rows[1:]):
        if previous[0] + previous[1]['minutes'] > current[0]:
            raise ValidationError({'planned_breaks': 'Scheduled breaks cannot overlap.'})
    return [row for _offset, row in rows]


def planned_break_summary(slot, *, work_date=None, terms=None):
    """Project the plan on its pharmacy-local occurrence, with explicit provenance.

    The legacy scalar means unpaid minutes: booking amendments already use it
    as a deduction. A new paid break must never increase that scalar. Empty
    legacy plans retain their duration without inventing a scheduled time.
    """
    plan = slot.planned_breaks or []
    paid = sum(row['minutes'] for row in plan if row['kind'] == 'PAID')
    unpaid = sum(row['minutes'] for row in plan if row['kind'] == 'UNPAID') if plan else int(slot.planned_break_minutes or 0)
    day = work_date or slot.date
    zone = get_booking_timezone(slot.shift.pharmacy, terms)
    start = datetime.combine(day, slot.start_time, tzinfo=zone)
    end = datetime.combine(day, slot.end_time, tzinfo=zone)
    if end <= start:
        end += timedelta(days=1)
    projected = []
    for row in plan:
        clock = time.fromisoformat(row['start_time'])
        break_day = day + timedelta(days=1) if clock < slot.start_time else day
        planned_start = datetime.combine(break_day, clock, tzinfo=zone)
        # Validate nonexistent local times instead of normalizing a DST gap to
        # another scheduled time. Durations are real minutes across a DST fold.
        utc_start = planned_start.astimezone(dt_timezone.utc)
        if utc_start.astimezone(zone).replace(tzinfo=None) != planned_start.replace(tzinfo=None):
            raise ValidationError({'planned_breaks': 'A scheduled break falls in a daylight-saving clock change. Choose another time.'})
        planned_end = (utc_start + timedelta(minutes=row['minutes'])).astimezone(zone)
        if utc_start < start.astimezone(dt_timezone.utc) or planned_end.astimezone(dt_timezone.utc) > end.astimezone(dt_timezone.utc):
            raise ValidationError({'planned_breaks': 'The scheduled break does not fit this dated shift.'})
        projected.append({**row, 'start_at': planned_start.isoformat(), 'end_at': planned_end.isoformat(),
                          'timezone': zone.key, 'source': 'ROSTER_PLAN', 'slot_id': slot.pk})
    return {'planned_breaks': projected, 'planned_paid_break_minutes': paid,
            'planned_unpaid_break_minutes': unpaid, 'planned_total_break_minutes': paid + unpaid,
            'planned_break_minutes': unpaid}
