"""Current private delivery of recorded post/application decisions."""
import re

from django.contrib.auth import get_user_model
from django.utils import timezone

from organizations.access import user_can_manage_pharmacy
from shifts.models import ShiftInterestWithdrawal, ShiftPostTransition
from shifts.post_lifecycle import can_receive_reopening, source_snapshot


KINDS = frozenset({'shift_post_withdrawn', 'shift_post_reopened', 'shift_interest_withdrawn'})
ACTION_URL = '/dashboard/alerts'


def _record(kind, key, user_id):
    user = get_user_model().objects.filter(pk=user_id, is_active=True, deleted_at__isnull=True).first()
    if user is None:
        return None
    if kind == 'shift_interest_withdrawn':
        match = re.fullmatch(r'interest-withdrawal:([1-9][0-9]*)', key or '')
        row = ShiftInterestWithdrawal.objects.select_related('shift__pharmacy').filter(pk=match[1]).first() if match else None
        if (row and row.shift_id == row.shift_reference and row.shift.pharmacy_id == row.pharmacy_reference
                and user_can_manage_pharmacy(user, row.shift.pharmacy)):
            return row
        return None
    match = re.fullmatch(r'post:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})', key or '')
    if kind not in ('shift_post_withdrawn', 'shift_post_reopened') or match is None:
        return None
    row = ShiftPostTransition.objects.select_related('shift__pharmacy').filter(pk=match[1]).first()
    action = 'withdraw' if kind == 'shift_post_withdrawn' else 'reopen'
    if (row is None or row.action != action or row.shift_id != row.shift_reference
            or row.shift.pharmacy_id != row.pharmacy_reference or row.shift.posting_revision != row.revision
            or (action == 'withdraw') != bool(row.shift.withdrawn_at)
            or not row.affected_workers.filter(pk=user.pk).exists()):
        return None
    if action == 'reopen':
        from shifts.engagement import open_posted_occurrences
        from shifts.escalation import _has_open_posted_work
        from shifts.pricing import expand_shift_slots

        if not can_receive_reopening(user, row.shift) or source_snapshot(row.shift) != row.snapshot:
            return None
        if row.shift.slots.filter(unpublished_at__isnull=False).exists():
            return None
        if not row.shift.dedicated_user_id and not _has_open_posted_work(row.shift, timezone.now()):
            return None
        expanded = expand_shift_slots(row.shift)
        if expanded and not open_posted_occurrences(row.shift, expanded, now=timezone.now()):
            return None
        if not expanded and row.shift.offers.filter(status='ACCEPTED').exists():
            return None
    return row


def authorize_posting_alert(event):
    return (event.action_url == ACTION_URL
            and _record(event.kind, event.event_key, event.user_id) is not None)


def posting_alert_content(*, kind, event_key, user_id):
    row = _record(kind, event_key, user_id)
    if row is None:
        return None
    occurrences = row.snapshot.get('occurrences', [])
    if kind == 'shift_interest_withdrawn' and (slot_id := row.snapshot.get('slot_id')) is not None:
        occurrences = [item for item in occurrences if item.get('slot_id') == slot_id]
    dates = sorted({item['date'] for item in occurrences})
    scope = ', '.join(dates[:5]) + (' and later dates' if len(dates) > 5 else '')
    scope = f' ({scope})' if scope else ''
    if kind == 'shift_interest_withdrawn':
        return (f"{row.snapshot.get('worker_label', 'A candidate')} withdrew application "
                f'#{row.interest_reference} for shift #{row.shift_reference}{scope}. '
                'This does not cancel an existing booking or close the post. You can review remaining applicants or widen its audience.')
    if kind == 'shift_post_reopened':
        return (f'Shift post #{row.shift_reference}{scope} is open again. '
                'Review its current details and apply again if you are interested. Your earlier application or offer has not been restored.')
    note = f'\n\nNote from the manager:\n{row.reason}' if row.reason else ''
    return (f'Shift post #{row.shift_reference}{scope} was withdrawn before confirmation. '
            f'Its pending applications and offers are closed.{note}')
