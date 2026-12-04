"""Interpret saved regular hours and explicit whole dates off in one place."""
from datetime import timedelta


def positive_slot_matches(availability, slot_date, slot_start, slot_end):
    if (getattr(availability, 'is_unavailable', False) or not slot_date
            or not slot_start or not slot_end):
        return False
    if availability.is_recurring:
        if (availability.date and slot_date < availability.date
                or availability.recurring_end_date and slot_date > availability.recurring_end_date):
            return False
        days = availability.recurring_days or []
        if (slot_date.weekday() + 1) % 7 not in days:
            return False
    elif slot_date != availability.date:
        return False
    if availability.is_all_day:
        return True
    # Matching is anchored to the advertised start date. With a strictly
    # earlier end clock, that end is tomorrow and follows every start today.
    return bool(availability.start_time is not None and availability.end_time is not None
                and (slot_end < slot_start or availability.start_time <= slot_end)
                and availability.end_time >= slot_start)


def dates_off_conflict(availability_rows, slot_date, slot_start, slot_end):
    """Whether work intersects an explicitly unavailable local calendar date.

    Availability is stated in the advertised shift's local wall dates, as in
    the existing matching contract. Work crossing midnight must not run into
    the next date off. Midnight exactly is an exclusive interval boundary.
    """
    if not slot_date or slot_start is None or slot_end is None:
        return False
    dates_off = {row.date for row in availability_rows if getattr(row, 'is_unavailable', False)}
    if slot_date in dates_off:
        return True
    if slot_end <= slot_start and (slot_end.hour or slot_end.minute or slot_end.second):
        if slot_date + timedelta(days=1) in dates_off:
            return True
    return False


def saved_availability_allows(availability_rows, slot_date, slot_start, slot_end):
    """A date off wins over every regular or individual positive slot."""
    if not slot_date or slot_start is None or slot_end is None:
        return False
    rows = list(availability_rows)
    if dates_off_conflict(rows, slot_date, slot_start, slot_end):
        return False
    return any(positive_slot_matches(row, slot_date, slot_start, slot_end) for row in rows)
