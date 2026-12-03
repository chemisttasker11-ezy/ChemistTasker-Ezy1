"""Dated roster eligibility and expiring-term notices owned by workforce."""
from datetime import date, timedelta
import logging
import re

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from memberships.models import Membership, PHARMACY_STAFF_EMPLOYMENT_TYPES
from organizations.models import PharmacyAdmin
from organizations.timezone import get_pharmacy_timezone
from users.models import OrganizationMembership, User
from users.presentation import user_display_name
from workforce.models import EmploymentEngagement
from workforce.permissions import can_manage_workforce_pharmacy


logger = logging.getLogger(__name__)
KIND = 'employment_terms_expiring'
REMINDER_DAYS = 7
JUNIOR_RATE_REVIEW_REMINDER_DAYS = 14


def uncovered_employment_date(memberships, start, end):
    """Return the first uncovered local work date, if this worker has dated terms.

    Existing non-payroll staff without dated agreements keep their established
    path. Once terms are recorded, a future start, expiry or gap cannot be
    bypassed by disabling payroll or by publishing an old saved draft. An end
    date is inclusive; a shift ending exactly at midnight does not work the
    following date. Consecutive successor terms may cover an overnight shift.
    """
    ids = [member.pk for member in memberships
           if member.is_active and member.status == Membership.Status.ACCEPTED
           and member.employment_type in PHARMACY_STAFF_EMPLOYMENT_TYPES]
    if not ids:
        return None
    terms = list(EmploymentEngagement.objects.filter(membership_id__in=ids)
                 .values_list('effective_from', 'effective_to'))
    if not terms:
        return None
    day, last = start.date(), (end - timedelta(microseconds=1)).date()
    while day <= last:
        if not any(first <= day and (final is None or day <= final) for first, final in terms):
            return day
        day += timedelta(days=1)
    return None


def _action_url(row):
    return f'/dashboard/workforce/settings?pharmacy_id={row.membership.pharmacy_id}&tab=employment'


def _event_key(row):
    return f'employment-expiry:{row.pk}:{row.effective_to}'


def _junior_rate_review_date(row):
    """Use frozen Award terms, never the worker's birth date or intern classification."""
    if row.role != 'ASSISTANT' or not isinstance(row.award_rate_snapshot, dict):
        return None
    resolved = row.award_rate_snapshot.get('award_floor') or row.award_rate_snapshot
    if not isinstance(resolved, dict) or resolved.get('rate_scope') != 'junior':
        return None
    try:
        review = date.fromisoformat(resolved.get('next_rate_review_date'))
    except (TypeError, ValueError):
        return None
    # A shorter agreement still expires in its own right, not at the rate review.
    return review if row.effective_to and review - row.effective_to == timedelta(days=1) else None


def _is_due(row, now):
    member = row.membership
    if (row.effective_to is None or not member.pharmacy_id or not member.is_active
            or member.status != Membership.Status.ACCEPTED
            or member.employment_type not in PHARMACY_STAFF_EMPLOYMENT_TYPES
            or not member.user.is_active or member.user.deleted_at is not None):
        return False
    today = now.astimezone(get_pharmacy_timezone(member.pharmacy)).date()
    if not row.effective_from <= today <= row.effective_to:
        return False
    review = _junior_rate_review_date(row)
    reminder_start = (review - timedelta(days=JUNIOR_RATE_REVIEW_REMINDER_DAYS) if review else
                      row.effective_to - timedelta(days=REMINDER_DAYS))
    if today < reminder_start:
        return False
    # A recorded successor already covers the day after this period. A later
    # successor with a gap still needs review; no pay/rate snapshot is changed.
    next_day = row.effective_to + timedelta(days=1)
    return not EmploymentEngagement.objects.filter(membership_id=row.membership_id,
        effective_from__lte=next_day).exclude(pk=row.pk).filter(
        Q(effective_to__isnull=True) | Q(effective_to__gte=next_day)).exists()


def _current_receipt(*, kind, event_key, user_id):
    if kind != KIND:
        return None
    match = re.fullmatch(r'employment-expiry:([1-9][0-9]*):\d{4}-\d{2}-\d{2}', event_key or '')
    if match is None:
        return None
    row = EmploymentEngagement.objects.select_related(
        'membership__pharmacy__owner__user', 'membership__user').filter(pk=int(match[1])).first()
    user = User.objects.filter(pk=user_id, is_active=True, deleted_at__isnull=True).first()
    if (row is None or user is None or _event_key(row) != event_key or not _is_due(row, timezone.now())
            or not can_manage_workforce_pharmacy(user, row.membership.pharmacy)):
        return None
    return row


def authorize_expiry_alert(event):
    row = _current_receipt(kind=event.kind, event_key=event.event_key, user_id=event.user_id)
    return row is not None and event.action_url == _action_url(row)


def expiry_alert_content(*, kind, event_key, user_id):
    row = _current_receipt(kind=kind, event_key=event_key, user_id=user_id)
    if row is None:
        return None
    member = row.membership
    review = _junior_rate_review_date(row)
    review_note = f'The junior Award rate is due for review on {review}. ' if review else ''
    return (f'{user_display_name(member.user)}\'s employment terms at {member.pharmacy.name} '
            f'end on {row.effective_to}. {review_note}Review or renew the dated terms before rostering work '
            'beyond that date. Existing assignments and their agreed pay are retained.')


def _manager_users(pharmacy):
    ids = set(PharmacyAdmin.objects.filter(pharmacy=pharmacy, is_active=True).values_list('user_id', flat=True))
    owner_id = getattr(getattr(pharmacy, 'owner', None), 'user_id', None)
    if owner_id:
        ids.add(owner_id)
    if pharmacy.organization_id:
        ids.update(OrganizationMembership.objects.filter(organization_id=pharmacy.organization_id)
                   .values_list('user_id', flat=True))
    return [user for user in User.objects.filter(pk__in=ids, is_active=True, deleted_at__isnull=True)
            if can_manage_workforce_pharmacy(user, pharmacy)]


def send_due_employment_expiry_reminders():
    """Daily, idempotent through the existing AlertEvent delivery chain."""
    from notifications.alerts import emit_alert

    today = timezone.now().date()
    candidates = EmploymentEngagement.objects.filter(
        # The review is one day after inclusive expiry. Include the longest
        # horizon and allow for the pharmacy date differing from UTC by a day.
        effective_to__range=(today - timedelta(days=1), today + timedelta(days=JUNIOR_RATE_REVIEW_REMINDER_DAYS)))
    processed = 0
    for row_id, membership_id, worker_id in candidates.values_list('pk', 'membership_id', 'membership__user_id').iterator(chunk_size=250):
        try:
            with transaction.atomic():
                # Employment writers take this same membership lock. Read the
                # current term/end date only after it, including a new successor.
                User.objects.select_for_update(no_key=True).only('pk').get(pk=worker_id)
                member = Membership.objects.select_for_update(of=('self',)).only('pk').filter(pk=membership_id).first()
                if member is None:
                    continue
                row = EmploymentEngagement.objects.select_related(
                    'membership__pharmacy__owner__user', 'membership__user').filter(pk=row_id).first()
                if row is None or not _is_due(row, timezone.now()):
                    continue
                emit_alert(event_key=_event_key(row), kind=KIND,
                           recipient_ids=[user.pk for user in _manager_users(row.membership.pharmacy)],
                           action_url=_action_url(row))
                processed += 1
        except Exception:
            logger.exception('Could not process employment expiry reminder (engagement %s)', row_id)
    return processed
