"""Durable cancellation support reminders and explicitly requested match alerts."""
import hashlib
import json
from datetime import datetime, timedelta, timezone as utc
from uuid import NAMESPACE_URL, uuid5

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as ModelValidationError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied

from notifications.alerts import emit_alert
from shifts.cancellation_models import BookingCancellation
from shifts.models import Shift


def support_url(case):
    return '/' + settings.ADMIN_URL.strip('/') + f'/shifts/bookingcancellation/{case.pk}/change/'


_SUPPORT_CLOCKS = {
    'operational': ('support_due_at', None),
    'first-review': ('support_first_review_due_at', 'support_first_reviewed_at'),
    'appeal-answer': ('appeal_response_due_at', 'appeal_responded_at'),
}


def _overdue(case, clock, now):
    deadline, completed = _SUPPORT_CLOCKS[clock]
    due = getattr(case, deadline)
    return (due is not None and due <= now and not (completed and getattr(case, completed) is not None)
            and case.state not in ('declined', 'withdrawn')
            and not (clock == 'first-review' and case.state == 'resolved'))


def due_key(case, clock='operational'):
    deadline, _ = _SUPPORT_CLOCKS[clock]
    digest = hashlib.sha256(getattr(case, deadline).isoformat().encode()).hexdigest()[:16]
    scope = '' if clock == 'operational' else f'{clock}:'
    return f'cancellation-support:{case.pk}:{scope}{digest}'


def authorize_support_alert(event):
    actor = event.user
    if not actor.is_active or not actor.is_staff or not actor.has_perm('shifts.change_bookingcancellation'):
        return False
    try:
        prefix, case_id, *parts = event.event_key.split(':')
        if prefix != 'cancellation-support' or len(parts) not in (1, 2):
            return False
        clock = 'operational' if len(parts) == 1 else parts[0]
        if clock not in _SUPPORT_CLOCKS:
            return False
        case = BookingCancellation.objects.filter(pk=case_id).first()
    except (ValueError, TypeError, ModelValidationError):
        return False
    return bool(case and _overdue(case, clock, timezone.now()) and due_key(case, clock) == event.event_key
                and event.action_url == support_url(case) and _independent_reviewer(actor, case))


def _independent_reviewer(actor, case):
    from shifts.booking_cancellation import require_independent_support_reviewer
    try:
        require_independent_support_reviewer(actor, case)
    except PermissionDenied:
        return False
    return True


def emit_due_support_reminders(*, now=None):
    now = now or timezone.now()
    reviewers = list(get_user_model().objects.filter(is_active=True, is_staff=True, deleted_at__isnull=True).exclude(role='EXPLORER').filter(
        Q(is_superuser=True)
        | Q(user_permissions__content_type__app_label='shifts', user_permissions__codename='change_bookingcancellation')
        | Q(groups__permissions__content_type__app_label='shifts', groups__permissions__codename='change_bookingcancellation')
    ).distinct())
    count = 0
    due = (Q(support_due_at__lte=now)
           | (Q(support_first_review_due_at__lte=now, support_first_reviewed_at__isnull=True) & ~Q(state='resolved'))
           | Q(appeal_response_due_at__lte=now, appeal_responded_at__isnull=True))
    ids = BookingCancellation.objects.filter(due).exclude(state__in=('declined', 'withdrawn')).values_list('pk', flat=True)
    for case_id in ids.iterator():
        with transaction.atomic():
            case = BookingCancellation.objects.select_for_update().filter(pk=case_id).first()
            if not case:
                continue
            recipients = [reviewer.pk for reviewer in reviewers if _independent_reviewer(reviewer, case)]
            for clock in _SUPPORT_CLOCKS:
                if _overdue(case, clock, now):
                    emit_alert(event_key=due_key(case, clock), kind='booking_cancellation_support_due',
                               recipient_ids=recipients, action_url=support_url(case))
                    count += 1
    return count


def emit_pending_worker_request_notices(*, now=None):
    """GM15-05/06/07: actionable escalation, never deadline-based release.

    Use the existing five-minute M14 task and current recipient authorization.
    The owner chose the poster/current managers, not the research proposal's
    unapproved repeating 15-minute push cadence. Each stage has one receipt.
    """
    from shifts.booking_cancellation import lock_cancellation_case, audit_state, _action
    now = now or timezone.now()
    ids = BookingCancellation.objects.filter(state='awaiting_approval', kind='cancel', initiator='worker').values_list('pk', flat=True)
    count = 0
    for case_id in ids.iterator():
        with transaction.atomic():
            case = lock_cancellation_case(case_id)
            if case.state != 'awaiting_approval' or not case.shift_id:
                continue
            start = min(datetime.fromisoformat(row['start_at']).astimezone(utc.utc) for row in case.snapshot['occurrences'])
            if start <= now:
                stage, field = 'start_reached', 'request_start_reached_at'
                summary = ('The booking start passed with the worker request unanswered. The booking remains confirmed. '
                           'A manager must review the request; any reported non-attendance is reviewed as a late cancellation, '
                           'not automatically recorded as a no-show.')
            elif start - now.astimezone(utc.utc) < timedelta(days=7) and case.snapshot.get('approval_mode') == 'standard':
                stage, field = 'urgent', 'request_escalated_at'
                summary = ('The unanswered worker cancellation request is now within seven days of the booked start. '
                           'The poster and current pharmacy managers have been reminded; the booking remains confirmed.')
            else:
                continue
            key = uuid5(NAMESPACE_URL, f'chemisttasker:cancellation:{case.pk}:worker-request:{stage}')
            if case.actions.filter(kind=f'worker_request_{stage}', request_key=key).exists():
                continue
            before = audit_state(case)
            case.snapshot[field] = now.isoformat()
            if stage == 'start_reached':
                # Recover against the actual event time. A scheduler outage
                # must not grant a new five-day window whenever it restarts.
                requested = datetime.fromisoformat(case.snapshot.get('requested_at') or case.created_at.isoformat())
                due = max(start, requested) + timedelta(days=5)
                case.support_due_at = min(case.support_due_at, due) if case.support_due_at else due
            case.save(update_fields=['snapshot', 'support_due_at', 'updated_at'])
            _action(case, None, f'worker_request_{stage}', summary, key=key, before=before)
            count += 1
    return count


def replacement_match_scope(case):
    from shifts.cancellation_replacements import replacement_projection, replacement_target
    prepared = replacement_projection(case)
    suffix = ':' + hashlib.sha256(json.dumps(prepared, sort_keys=True).encode()).hexdigest()[:16] if prepared else ''
    return f'cancellation-match:{case.pk}{suffix}', {
        f"{target['slot_id']}:{target['date']}" for row in case.occurrences.all()
        for target in [replacement_target(case, row)]}


def authorize_match_alert(event):
    from shifts.announcements import find_availability_matched_shifts
    from shifts.emails import build_shift_email_context
    from shifts.events import local_path
    try:
        prefix, case_id, *_ = event.event_key.split(':')
        if prefix != 'cancellation-match':
            return False
        case = BookingCancellation.objects.select_related('shift').filter(pk=case_id,
            platform_remedy__in=('repost_credit', 'repost_pills', 'no_show_repost', 'repost_review')).first()
    except (ValueError, TypeError, ModelValidationError):
        return False
    if (not case or not case.shift_id or not event.user.is_active or event.user_id == case.worker_id
            or case.shift.visibility != 'PLATFORM' or case.shift.public_hidden_at is not None):
        return False
    key, occurrences = replacement_match_scope(case)
    if event.event_key != key:
        return False
    if case.platform_remedy == 'repost_review':
        from shifts.cancellation_replacements import replacement_mapping, replacement_slot_matches
        mapping = replacement_mapping(case)
        if not mapping or not replacement_slot_matches(mapping) or mapping.slot.unpublished_at is not None:
            return False
    return bool(find_availability_matched_shifts(event.user, Shift.objects.filter(pk=case.shift_id),
                limit=1, notification_only=True, occurrence_ids=occurrences)) and event.action_url == local_path(
                build_shift_email_context(case.shift, user=event.user)['shift_link'])


def emit_replacement_matches(case):
    from shifts.announcements import find_availability_matched_shifts
    from shifts.emails import build_shift_email_context
    from shifts.events import local_path
    from talent.models import UserAvailability
    if case.shift.visibility != 'PLATFORM' or case.shift.public_hidden_at is not None:
        return 0
    ids = UserAvailability.objects.filter(notify_new_shifts=True, user__is_active=True).exclude(
        user_id__in=[case.worker_id, case.shift.created_by_id]).values_list('user_id', flat=True).distinct()
    count = 0
    key, occurrences = replacement_match_scope(case)
    for worker in get_user_model().objects.filter(pk__in=ids).iterator():
        if find_availability_matched_shifts(worker, Shift.objects.filter(pk=case.shift_id), limit=1,
                                           notification_only=True, occurrence_ids=occurrences):
            emit_alert(event_key=key, kind='urgent_replacement_match', recipient_ids=[worker.pk],
                       action_url=local_path(build_shift_email_context(case.shift, user=worker)['shift_link']))
            count += 1
    return count
