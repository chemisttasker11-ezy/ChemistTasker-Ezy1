"""Reviewed public-origin incidents and the confirmed three/six-month warning.

The historical P10 restriction durations are retained in the owner register,
but their incident thresholds conflict with the later warning-at-three answer.
That mapping remains an explicit policy gate. Warnings never silently create
restrictions. Waived/mutual/disputed incidents do not count.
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
            if case.kind == 'no_show' else datetime.fromisoformat(case.snapshot['requested_at']) \
            if case.snapshot.get('manager_approval_required') and case.snapshot.get('requested_at') else case.cancelled_at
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


def public_reliability_summary(worker_id, *, now=None):
    """GM15-42: reviewed aggregate counts, separate from stars and private cases."""
    from ratings.policy import completed_posted_assignments, occurrence_key
    summary = reliability_summary(worker_id, now=now)
    return {'qualifying_incidents': summary['qualifying_incidents'], 'warning_active': summary['warning_active'],
            'completed_bookings': len({occurrence_key(row) for row in completed_posted_assignments(user_id=worker_id, now=now)})}


def _warning_key(worker_id, summary):
    return f'reliability-warning:{worker_id}:{summary["warning_since"]}'


def notify_reliability_warning(worker_id, *, now=None):
    from notifications.alerts import emit_alert
    summary = reliability_summary(worker_id, now=now)
    if summary['warning_active']:
        emit_alert(event_key=_warning_key(worker_id, summary), kind='booking_reliability_warning',
            recipient_ids=[worker_id], action_url='/dashboard/booking-cancellations/')


def authorize_reliability_warning(event):
    if not event.user.is_active or getattr(event.user, 'deleted_at', None):
        return False
    summary = reliability_summary(event.user_id)
    return (summary['warning_active'] and event.event_key == _warning_key(event.user_id, summary)
            and event.action_url == '/dashboard/booking-cancellations/')
