"""Read-only calendar dates from currently confirmed outside assignments."""
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.db.models import F, Q

from shifts.engagement import KIND_INDEPENDENT_CONTRACTOR, KIND_SHIFT_EMPLOYMENT
from shifts.models import ShiftOffer, ShiftSlotAssignment
from shifts.occurrences import assignment_occurrence


def confirmed_calendar_days(user):
    """A favourite membership or unpaid offer never grants a working day.

    Accepted occurrence times and the booked site timezone remain authoritative;
    a shift ending at midnight does not grant the following calendar day.
    """
    days = defaultdict(set)
    if not user or not user.is_active:
        return days
    assignments = ShiftSlotAssignment.objects.filter(
        user=user, cover_released_at__isnull=True, slot__unpublished_at__isnull=True,
        engagement_kind__in=(KIND_INDEPENDENT_CONTRACTOR, KIND_SHIFT_EMPLOYMENT),
        source_offer__status=ShiftOffer.Status.ACCEPTED,
        source_offer__user_id=F('user_id'), source_offer__shift_id=F('shift_id'),
    ).filter(Q(shift__is_roster_container=False) | Q(
        engagement_terms_snapshot__booking_source__in=('PUBLIC', 'FAVOURITE', 'CHAIN', 'ORGANISATION'),
    )).select_related('slot', 'shift__pharmacy', 'source_offer')
    for assignment in assignments:
        try:
            row = assignment_occurrence(assignment)
            zone = ZoneInfo(row['timezone'])
            day = date.fromisoformat(row['date'])
            start = datetime.combine(day, time.fromisoformat(row['start_time']), zone)
            end = datetime.combine(day, time.fromisoformat(row['end_time']), zone)
            if end <= start:
                end += timedelta(days=1)
            days[assignment.shift.pharmacy_id].add(start.date())
            days[assignment.shift.pharmacy_id].add((end - timedelta(microseconds=1)).date())
        except (AttributeError, KeyError, TypeError, ValueError):
            # Malformed legacy evidence cannot widen communication access.
            continue
    return days
