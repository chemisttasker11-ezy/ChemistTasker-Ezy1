"""Reviewed public-origin incidents and the confirmed three/six-month warning.

No suspension duration or ban threshold has been approved here. Warnings never
silently create restrictions. Waived/mutual/disputed incidents do not count.
"""
from calendar import monthrange
from datetime import datetime
from django.utils import timezone
from shifts.cancellation_models import BookingCancellation


def calendar_months(value, months):
    year, month = divmod(value.year * 12 + value.month - 1 + months, 12)
    month += 1
    return value.replace(year=year, month=month, day=min(value.day, monthrange(year, month)[1]))


def reliability_summary(worker_id, *, now=None):
    now = now or timezone.now()
    instants = []
    for case in BookingCancellation.objects.filter(worker_id=worker_id, public_origin=True,
            incident_state='counted').exclude(cancelled_at=None):
        instant = min(datetime.fromisoformat(row['start_at']) for row in case.snapshot['occurrences']) \
            if case.kind == 'no_show' else case.cancelled_at
        if instant <= now:
            instants.append(instant)
    instants.sort()
    active = False
    warning_since = None
    clear_at = None
    for index, instant in enumerate(instants):
        if clear_at is not None and instant >= clear_at:
            active, warning_since = False, None
        cutoff = calendar_months(instant, -6)
        count = sum(previous >= cutoff for previous in instants[:index + 1])
        if count >= 3 and not active:
            active, warning_since = True, instant
        if active:
            clear_at = calendar_months(instant, 6)
    if active and now >= clear_at:
        active, warning_since = False, None
    cutoff = calendar_months(now, -6)
    return {'qualifying_incidents': sum(instant >= cutoff for instant in instants),
            'warning_active': active,
            'warning_since': warning_since.isoformat() if warning_since else None,
            'clears_at': clear_at.isoformat() if active else None,
            'pending_reviews': BookingCancellation.objects.filter(worker_id=worker_id,
                public_origin=True, incident_state='pending').count(),
            'restriction': None}
