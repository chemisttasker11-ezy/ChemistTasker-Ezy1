"""GM-11-Q10: remind current managers before an unfilled posted occurrence."""
from datetime import datetime, timedelta, timezone as dt_timezone
import hashlib
import json
import logging
import re

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from organizations.access import user_can_manage_pharmacy
from organizations.timezone import get_pharmacy_timezone
from shifts.emails import active_shift_url_for_user
from shifts.engagement import open_posted_occurrences
from shifts.escalation import _has_open_posted_work
from shifts.events import local_path
from shifts.models import Shift
from shifts.notifications import shift_manager_recipients
from shifts.pricing import expand_shift_slots
from users.models import User

logger = logging.getLogger(__name__)
KIND = 'unfilled_shift_reminder_48h'


def _due_occurrences(shift, now):
    if shift.public_hidden_at or not _has_open_posted_work(shift, now):
        return []
    zone = get_pharmacy_timezone(shift.pharmacy)
    due = []
    for row in open_posted_occurrences(shift, expand_shift_slots(shift), now=now):
        start = datetime.combine(row['date'], row['start_time'], zone).astimezone(dt_timezone.utc)
        due_at = start - timedelta(hours=48)
        # A posting made after the reminder time does not immediately remind
        # its author about the posting they just created.
        if now < due_at or (shift.created_at and shift.created_at > due_at):
            continue
        schedule = {'slot': row['slot'].pk, 'date': str(row['date']),
                    'start': str(row['start_time']), 'end': str(row['end_time']), 'timezone': str(zone)}
        version = hashlib.sha256(json.dumps(schedule, sort_keys=True).encode()).hexdigest()[:16]
        key = f'unfilled:{shift.pk}:{row["slot"].pk}:{row["date"]}:{version}'
        due.append((key, row, zone))
    return due


def _current_receipt(*, kind, event_key, user_id):
    if kind != KIND:
        return None
    match = re.fullmatch(r'unfilled:([1-9][0-9]*):([1-9][0-9]*):\d{4}-\d{2}-\d{2}:[a-f0-9]{16}', event_key or '')
    if not match:
        return None
    shift = Shift.objects.select_related('pharmacy__owner__user').filter(pk=int(match[1])).first()
    user = User.objects.filter(pk=user_id, is_active=True, deleted_at__isnull=True).first()
    if shift is None or user is None or not user_can_manage_pharmacy(user, shift.pharmacy):
        return None
    for key, row, zone in _due_occurrences(shift, timezone.now()):
        if key == event_key:
            return shift, user, row, zone
    return None


def authorize_unfilled_alert(event):
    current = _current_receipt(kind=event.kind, event_key=event.event_key, user_id=event.user_id)
    if current is None:
        return False
    shift, user, _row, _zone = current
    return event.action_url == local_path(active_shift_url_for_user(user, shift))


def unfilled_alert_content(*, kind, event_key, user_id):
    current = _current_receipt(kind=kind, event_key=event_key, user_id=user_id)
    if current is None:
        return None
    shift, _user, row, zone = current
    return (f'{shift.pharmacy.name}: the shift on {row["date"]} from '
            f'{row["start_time"].strftime("%H:%M")} to {row["end_time"].strftime("%H:%M")} '
            f'({zone}) still needs cover. Review whether to widen its audience, '
            'or remove the posting if it has been filled elsewhere. '
            'The posting and its audience have not been changed by this reminder.')


def emit_due_unfilled_reminders():
    from notifications.alerts import emit_alert

    now = timezone.now()
    first, last = now.date() - timedelta(days=1), now.date() + timedelta(days=3)
    candidates = Shift.objects.filter(is_roster_container=False, dedicated_user__isnull=True,
        public_hidden_at__isnull=True).filter(
        Q(slots__date__range=(first, last)) |
        Q(slots__is_recurring=True, slots__date__lte=last, slots__recurring_end_date__gte=first),
    ).values_list('pk', flat=True).distinct()
    processed = 0
    for shift_id in candidates.iterator(chunk_size=250):
        try:
            with transaction.atomic():
                # Final confirmation takes the same Shift lock before filling
                # an occurrence. Re-read vacancy and rights after acquiring it.
                shift = Shift.objects.select_for_update(of=('self',)).select_related(
                    'pharmacy__owner__user').filter(pk=shift_id).first()
                if shift is None:
                    continue
                for key, _row, _zone in _due_occurrences(shift, timezone.now()):
                    for user in shift_manager_recipients(shift):
                        if user_can_manage_pharmacy(user, shift.pharmacy):
                            emit_alert(event_key=key, kind=KIND, recipient_ids=[user.pk],
                                action_url=local_path(active_shift_url_for_user(user, shift)))
                    processed += 1
        except Exception:
            logger.exception('Could not process unfilled shift reminder (shift %s)', shift_id)
    return processed
