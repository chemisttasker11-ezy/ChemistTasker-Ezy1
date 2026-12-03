"""Current eligibility for queued new-work email, using the existing mail worker."""
from django.contrib.auth import get_user_model
from django.utils import timezone

from shifts.announcements import (
    PUBLIC_AVAILABILITY_EVENT_PREFIX, availability_match_path, public_availability_shift,
    _get_location_line_for_email, _get_pharmacy_display_name, _posted_shift_recipients,
    find_availability_matched_shifts,
)
from shifts.models import Shift
from shifts.escalation import _has_open_posted_work
from shifts.private_blocks import filter_shift_opportunities
from shifts.rate_visibility import published_rates_visible


AUDIENCES = frozenset({'notify_pharmacy_staff', 'notify_favorite_staff', 'notify_chain_members'})


def authorize_public_availability_alert(event):
    if not event.event_key.startswith(PUBLIC_AVAILABILITY_EVENT_PREFIX):
        return False
    raw_id = event.event_key[len(PUBLIC_AVAILABILITY_EVENT_PREFIX):]
    if not raw_id.isascii() or not raw_id.isdecimal() or len(raw_id) > 19 or raw_id.startswith('0'):
        return False
    shift = public_availability_shift(int(raw_id))
    user = event.user
    return (shift is not None and user.is_active and user.deleted_at is None
            and user.pk != shift.created_by_id and event.action_url == availability_match_path(shift, user)
            and bool(find_availability_matched_shifts(user, Shift.objects.filter(pk=shift.pk),
                                                     limit=1, notification_only=True)))


def authorize_shift_update_email(*, template_name, recipient_list, context, cc=None):
    """Keep queued edit notices behind the current post lifecycle boundary.

    Existing booking update recipients keep their current behavior; only a
    withdrawn or deleted post suppresses this established template.
    """
    if template_name != 'emails/shift_updated.html' or not isinstance(context, dict):
        return False
    shift_id = context.get('shift_id')
    return (type(shift_id) is int and shift_id > 0
            and Shift.objects.filter(pk=shift_id, withdrawn_at__isnull=True).exists())


def authorize_opportunity_email(*, template_name, recipient_list, context, cc=None):
    if not isinstance(context, dict) or cc:
        return False
    scope = context.get('opportunity_scope')
    if not isinstance(scope, dict) or any(type(value) is not int or value <= 0 for value in (
        scope.get('recipient_id'), scope.get('pharmacy_id'), context.get('shift_id'),
    )):
        # Older jobs have no trustworthy account binding. Never guess the old
        # recipient from a recycled email address or a captured display name.
        return False
    worker = get_user_model().objects.filter(pk=scope['recipient_id'], is_active=True).first()
    if worker is None or not worker.email or list(recipient_list or []) != [worker.email]:
        return False
    shifts = filter_shift_opportunities(Shift.objects.filter(
        pk=context['shift_id'], pharmacy_id=scope['pharmacy_id'], dedicated_user__isnull=True,
    ), worker)
    shift = shifts.select_related('pharmacy').first()
    if shift is None or not _has_open_posted_work(shift, timezone.now()):
        return False
    # An old email must not disclose identity/location/rates after its current
    # recipient projection changes, even if some opportunity remains visible.
    if (context.get('pharmacy_name') != _get_pharmacy_display_name(shift, worker)
            or context.get('location_line') != _get_location_line_for_email(shift, worker)
            or scope.get('rates_visible') is not published_rates_visible(worker, shift.pharmacy)):
        return False
    if template_name == 'emails/shift_availability_match.html':
        return (shift.visibility == 'PLATFORM' and shift.public_hidden_at is None
                and worker.pk != shift.created_by_id
                and bool(find_availability_matched_shifts(worker, shifts, limit=1, notification_only=True)))
    if template_name != 'emails/shift_posted.html':
        return False
    audiences = scope.get('audiences')
    if not isinstance(audiences, list) or any(not isinstance(value, str) or value not in AUDIENCES for value in audiences):
        return False
    recipients, _allowed = _posted_shift_recipients(shift, **{name: name in audiences for name in AUDIENCES})
    return any(recipient.pk == worker.pk for recipient in recipients)
