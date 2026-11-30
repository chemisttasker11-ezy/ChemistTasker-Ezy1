"""Time-window filters for the existing, audience-scoped shift discovery queries."""
from datetime import datetime, timedelta, timezone as dt_timezone

from django.db.models import Q
from rest_framework.pagination import PageNumberPagination

from organizations.timezone import get_pharmacy_timezone
from shifts.pricing import expand_shift_slots


class ShiftDiscoveryPagination(PageNumberPagination):
    page_size_query_param = 'page_size'
    max_page_size = 100


def starting_in_next_24_hours(queryset, *, now):
    """Keep shifts with an open occurrence starting in [now, now + 24 hours].

    Recurrence expansion and pharmacy timezone resolution remain canonical. Compare
    absolute instants, including across midnight and daylight-saving changes. The
    coarse date predicate only reduces work; it never decides the time boundary.
    Filter before pagination so page counts describe the matching opportunities.
    """
    start = now.astimezone(dt_timezone.utc)
    end = start + timedelta(hours=24)
    # All supported pharmacy zones are within a day of UTC. Recurring templates
    # can precede this window, so their end date must be considered as well.
    first_date = (start - timedelta(days=1)).date()
    last_date = (end + timedelta(days=1)).date()
    candidates = queryset.filter(
        Q(slots__date__range=(first_date, last_date))
        | Q(slots__is_recurring=True, slots__date__lte=last_date,
            slots__recurring_end_date__gte=first_date)
    ).select_related('pharmacy').prefetch_related('slots', 'slot_assignments').distinct()
    matching_ids = []
    for shift in candidates:
        zone = get_pharmacy_timezone(shift.pharmacy)
        slot_dates = {slot.pk: slot.date for slot in shift.slots.all()}
        booked = {
            (assignment.slot_id, assignment.slot_date or slot_dates.get(assignment.slot_id))
            for assignment in shift.slot_assignments.all()
            if assignment.cover_released_at is None
        }
        for occurrence in expand_shift_slots(shift):
            slot = occurrence['slot']
            if slot.unpublished_at or (slot.pk, occurrence['date']) in booked:
                continue
            begins = datetime.combine(occurrence['date'], occurrence['start_time'], tzinfo=zone)
            if start <= begins.astimezone(dt_timezone.utc) <= end:
                matching_ids.append(shift.pk)
                break
    return queryset.filter(pk__in=matching_ids)
