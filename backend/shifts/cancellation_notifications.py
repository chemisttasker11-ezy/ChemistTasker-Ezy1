"""Durable cancellation support reminders and explicitly requested match alerts."""
import hashlib

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as ModelValidationError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from notifications.alerts import emit_alert
from shifts.cancellation_models import BookingCancellation
from shifts.models import Shift


def support_url(case):
    return '/' + settings.ADMIN_URL.strip('/') + f'/shifts/bookingcancellation/{case.pk}/change/'


def due_key(case):
    digest = hashlib.sha256(case.support_due_at.isoformat().encode()).hexdigest()[:16]
    return f'cancellation-support:{case.pk}:{digest}'


def authorize_support_alert(event):
    actor = event.user
    if not actor.is_active or not actor.is_staff or not actor.has_perm('shifts.change_bookingcancellation'):
        return False
    try:
        prefix, case_id, _ = event.event_key.split(':')
        if prefix != 'cancellation-support':
            return False
        case = BookingCancellation.objects.filter(pk=case_id, support_due_at__lte=timezone.now()).first()
    except (ValueError, TypeError, ModelValidationError):
        return False
    return bool(case and case.state not in ('resolved', 'declined') and due_key(case) == event.event_key
                and event.action_url == support_url(case))


def emit_due_support_reminders(*, now=None):
    now = now or timezone.now()
    reviewers = list(get_user_model().objects.filter(is_active=True, is_staff=True).filter(
        Q(is_superuser=True)
        | Q(user_permissions__content_type__app_label='shifts', user_permissions__codename='change_bookingcancellation')
        | Q(groups__permissions__content_type__app_label='shifts', groups__permissions__codename='change_bookingcancellation')
    ).values_list('pk', flat=True).distinct())
    count = 0
    ids = BookingCancellation.objects.filter(support_due_at__lte=now).exclude(state__in=('resolved', 'declined')).values_list('pk', flat=True)
    for case_id in ids.iterator():
        with transaction.atomic():
            case = BookingCancellation.objects.select_for_update().filter(pk=case_id, support_due_at__lte=now).exclude(state__in=('resolved', 'declined')).first()
            if case:
                emit_alert(event_key=due_key(case), kind='booking_cancellation_support_due', recipient_ids=reviewers,
                           action_url=support_url(case))
                count += 1
    return count


def authorize_match_alert(event):
    from shifts.announcements import find_availability_matched_shifts
    from shifts.emails import build_shift_email_context
    from shifts.events import local_path
    try:
        prefix, case_id = event.event_key.split(':')
        if prefix != 'cancellation-match':
            return False
        case = BookingCancellation.objects.select_related('shift').filter(pk=case_id, platform_remedy='repost_credit').first()
    except (ValueError, TypeError, ModelValidationError):
        return False
    if (not case or not case.shift_id or not event.user.is_active or event.user_id == case.worker_id
            or case.shift.visibility != 'PLATFORM' or case.shift.public_hidden_at is not None):
        return False
    return bool(find_availability_matched_shifts(event.user, Shift.objects.filter(pk=case.shift_id),
                limit=1, notification_only=True)) and event.action_url == local_path(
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
    for worker in get_user_model().objects.filter(pk__in=ids).iterator():
        if find_availability_matched_shifts(worker, Shift.objects.filter(pk=case.shift_id), limit=1, notification_only=True):
            emit_alert(event_key=f'cancellation-match:{case.pk}', kind='urgent_replacement_match', recipient_ids=[worker.pk],
                       action_url=local_path(build_shift_email_context(case.shift, user=worker)['shift_link']))
            count += 1
    return count
