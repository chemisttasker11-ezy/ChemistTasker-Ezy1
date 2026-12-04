"""Decision 29: same-day contact warning and an elapsed-time request cutoff."""
from datetime import date, datetime, time, timedelta, timezone as dt_timezone

from django.core.exceptions import ValidationError
from django.utils import timezone

from organizations.timezone import get_booking_timezone
from shifts.occurrences import assignment_occurrence

LATE_MESSAGE = 'This shift is today or has already started. Contact your pharmacy manager directly as well as sending this request.'
CLOSED_MESSAGE = 'Cover and swap requests close 24 hours after the shift ends. Contact your pharmacy manager directly.'


def worker_request_window(pharmacy, work_date, start_time, end_time, *, terms=None, now=None):
    zone = get_booking_timezone(pharmacy, terms if isinstance(terms, dict) else {})
    if isinstance(work_date, str):
        work_date = date.fromisoformat(work_date)
    if isinstance(start_time, str):
        start_time = time.fromisoformat(start_time)
    if isinstance(end_time, str):
        end_time = time.fromisoformat(end_time)
    start = datetime.combine(work_date, start_time, zone)
    end = datetime.combine(work_date, end_time, zone)
    if end <= start:
        end += timedelta(days=1)
    late_at = datetime.combine(work_date, time.min, zone).astimezone(dt_timezone.utc)
    # Add elapsed hours in UTC: a daylight-saving transition must not move the
    # cutoff by an hour, and overnight shifts close after their actual end date.
    closes_at = end.astimezone(dt_timezone.utc) + timedelta(hours=24)
    instant = (now or timezone.now()).astimezone(dt_timezone.utc)
    state = 'CLOSED' if instant >= closes_at else 'LATE' if instant >= late_at else 'OPEN'
    return {'state': state, 'can_submit': state != 'CLOSED',
        'message': CLOSED_MESSAGE if state == 'CLOSED' else LATE_MESSAGE if state == 'LATE' else '',
        'timezone': str(zone), 'starts_at': start.isoformat(), 'ends_at': end.isoformat(),
        'late_at': late_at.isoformat(), 'closes_at': closes_at.isoformat()}


def assignment_request_window(assignment, *, now=None):
    occurrence = assignment_occurrence(assignment)
    return worker_request_window(assignment.shift.pharmacy, occurrence['date'],
        occurrence['start_time'], occurrence['end_time'], terms=assignment.engagement_terms_snapshot, now=now)


def request_window(request, *, now=None):
    if request.shift_id:
        return assignment_request_window(request.shift, now=now)
    return worker_request_window(request.pharmacy, request.slot_date, request.start_time, request.end_time, now=now)


def require_open_request(window):
    if not window['can_submit']:
        raise ValidationError({'request_timing': window['message']})
    return window
