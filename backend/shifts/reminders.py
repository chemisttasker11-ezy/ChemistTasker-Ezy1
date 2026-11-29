"""Eligibility and UTC scheduling for confirmed outside-worker occurrences."""
from datetime import datetime, timedelta, timezone as dt_timezone
import logging

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime, parse_time

from organizations.timezone import get_booking_timezone
from shifts.emails import worker_offer_url
from shifts.engagement import KIND_INDEPENDENT_CONTRACTOR, KIND_SHIFT_EMPLOYMENT
from shifts.events import local_path
from shifts.models import ShiftOffer, ShiftSlotAssignment

logger = logging.getLogger(__name__)
OUTSIDE_KINDS = (KIND_INDEPENDENT_CONTRACTOR, KIND_SHIFT_EMPLOYMENT)


def reminder_due(assignment, now):
    """Return one due window, or None; never use current membership to infer scope."""
    offer = assignment.source_offer
    if (assignment.cover_released_at or assignment.shift.is_roster_container
            or assignment.engagement_kind not in OUTSIDE_KINDS
            or not offer or offer.status != ShiftOffer.Status.ACCEPTED
            or offer.user_id != assignment.user_id or offer.shift_id != assignment.shift_id):
        return None
    snapshot = assignment.engagement_terms_snapshot
    # Only the absence of a legacy snapshot permits fallback. Explicitly
    # malformed modern values must not silently schedule an incorrect time.
    if snapshot is None:
        snapshot = {}
    if not isinstance(snapshot, dict):
        return None
    if 'booking_site' in snapshot and not isinstance(snapshot['booking_site'], dict):
        return None
    day = assignment.slot_date or assignment.slot.date
    if not day:
        return None
    change = snapshot.get('agreed_booking_changes', {})
    if not isinstance(change, dict):
        return None
    local_start = None
    if 'start_time' in change:
        agreed_start = change['start_time']
        try:
            local_start = parse_time(agreed_start) if isinstance(agreed_start, str) else None
        except ValueError:
            return None
        if local_start is None:
            return None
    if local_start is None:
        # Modern accepted terms freeze each occurrence, including whole-post
        # offers with no offered_start_time. Do not derive their reminder from
        # a subsequently edited slot or another date in the same offer.
        if 'occurrences' in snapshot:
            occurrences = snapshot['occurrences']
            if not isinstance(occurrences, list):
                return None
            occurrence = next((
                row for row in occurrences
                if isinstance(row, dict)
                and str(row.get('slot_id')) == str(assignment.slot_id)
                and str(row.get('date')) == str(day)
            ), None)
            if not occurrence or not isinstance(occurrence.get('start_time'), str):
                return None
            try:
                local_start = parse_time(occurrence['start_time'])
            except ValueError:
                return None
            if local_start is None:
                return None
        else:
            # Pre-snapshot bookings retain their existing legacy fallback.
            local_start = offer.offered_start_time or assignment.slot.start_time
    if local_start is None:
        return None
    zone = get_booking_timezone(assignment.shift.pharmacy, snapshot)
    start = datetime.combine(day, local_start, zone).astimezone(dt_timezone.utc)
    now = now.astimezone(dt_timezone.utc)
    if start <= now:
        return None
    schedule = snapshot.get('reminder_schedule', {})
    if not isinstance(schedule, dict):
        return None
    version = schedule.get('version', 'initial')
    if not isinstance(version, str) or not version or len(version) > 100:
        return None
    if 'confirmed_at' in schedule:
        raw_confirmed = schedule['confirmed_at']
        try:
            confirmed_at = parse_datetime(raw_confirmed) if isinstance(raw_confirmed, str) else None
        except ValueError:
            return None
    else:
        confirmed_at = assignment.assigned_at
    if not confirmed_at or timezone.is_naive(confirmed_at):
        return None
    # When a late confirmation misses its due time, do not send it immediately.
    due_24h = start - timedelta(hours=24)
    due_2h = start - timedelta(hours=2)
    if due_2h <= now and confirmed_at <= due_2h:
        return version, '2h'
    if due_24h <= now < due_2h and confirmed_at <= due_24h:
        return version, '24h'
    return None


def emit_due_booking_reminders():
    """Re-read locked, current rows before recording one idempotent reminder.

    The event is stored before releasing the lock, so a competing cancellation
    cannot leave an uncommitted reminder event. Delivery remains catalogue-owned.
    """
    from notifications.alerts import emit_alert
    now = timezone.now()
    nearby = [now.date() + timedelta(days=d) for d in (-1, 0, 1, 2)]
    candidates = ShiftSlotAssignment.objects.filter(
        Q(slot_date__in=nearby) | Q(slot_date__isnull=True, slot__date__in=nearby),
        shift__is_roster_container=False,
        cover_released_at__isnull=True,
        engagement_kind__in=OUTSIDE_KINDS, source_offer__status=ShiftOffer.Status.ACCEPTED,
        user__is_active=True,
    ).order_by('pk').values_list('pk', 'source_offer_id')
    processed = 0
    for assignment_id, offer_id in candidates.iterator(chunk_size=250):
        try:
            with transaction.atomic():
                # Use the same offer-before-assignment ordering as cancellation.
                offer = ShiftOffer.objects.select_for_update().filter(pk=offer_id).first()
                if not offer or offer.status != ShiftOffer.Status.ACCEPTED:
                    continue
                assignment = ShiftSlotAssignment.objects.select_for_update(of=('self',)).select_related(
                    'shift__pharmacy', 'slot', 'user', 'source_offer',
                ).filter(pk=assignment_id, source_offer_id=offer_id, user__is_active=True, cover_released_at__isnull=True).first()
                if not assignment:
                    continue
                due = reminder_due(assignment, timezone.now())
                if not due:
                    continue
                version, window = due
                emit_alert(
                    event_key=f'reminder:{assignment.pk}:{version}:{window}',
                    kind=f'booking_reminder_{window}', recipient_ids=[assignment.user_id],
                    action_url=local_path(worker_offer_url(assignment.user, assignment.shift, offer)),
                )
                processed += 1
        except Exception:
            logger.exception('Could not process a booking reminder (assignment %s)', assignment_id)
    return processed
