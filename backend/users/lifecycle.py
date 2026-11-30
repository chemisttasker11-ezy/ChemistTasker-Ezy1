"""GM-26-Q40 / confirmed decision 59: pause, resolve bookings, wait 30 days.

Identity never cancels a booking or refunds a payment. New participation changes
share the existing User row lock; read-only M8 preflight does not acquire Shift
locks. Intent closure runs after that lock is released through its owning domain.
"""
import logging
import uuid
from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import APIException, ValidationError

from users.account_deletion import _anonymize_user, _revoke_user_sessions
from users.device_sessions import revoke_user_tokens
from users.lifecycle_port import account_lifecycle_services, LifecycleUnavailable
from users.models import AccountLifecycle, AccountLifecycleAction, User
from users.delivery import deliver_email_best_effort
from users.task_dispatch import async_task

logger = logging.getLogger(__name__)
WAITING_DAYS = 30
FINANCIAL_RETENTION_YEARS = 7


class BookingsMustBeResolved(APIException):
    status_code = 409
    default_code = 'account_bookings_outstanding'


def _obligations(user):
    rows = account_lifecycle_services().booking_obligations(user)
    if not isinstance(rows, list) or any(not isinstance(row, dict) or row.get('kind') not in ('BOOKING', 'INTERNAL_ROSTER') for row in rows):
        raise LifecycleUnavailable()
    return rows


def _status(user, lifecycle, obligations=None):
    state = lifecycle.state if lifecycle else AccountLifecycle.State.ACTIVE
    return {
        'state': state,
        'can_participate': bool(user.is_active and not user.deleted_at and state == AccountLifecycle.State.ACTIVE),
        'waiting_days': WAITING_DAYS,
        'financial_retention_years': FINANCIAL_RETENTION_YEARS,
        'paused_at': lifecycle.paused_at if lifecycle else None,
        'requested_at': lifecycle.requested_at if lifecycle else None,
        'deletion_due_at': lifecycle.deletion_due_at if lifecycle else None,
        'erased_at': lifecycle.erased_at if lifecycle else None,
        'cleanup_pending': bool(lifecycle and state == AccountLifecycle.State.DELETION_PENDING and not lifecycle.intents_closed_at),
        'booking_obligations': obligations if obligations is not None else [],
        'cancellation_path': '/dashboard/booking-cancellations',
        'detail': ('Sign in normally to resume a paused account or cancel a deletion request. '
                   'Confirmed bookings must first be resolved through the normal cancellation workflow. '
                   'Internal roster assignments remain part of your employment history; tell your pharmacy about any availability change.'),
    }


def account_status(user):
    user = User.objects.get(pk=user.pk)
    lifecycle = AccountLifecycle.objects.filter(user=user).first()
    return _status(user, lifecycle, [] if user.deleted_at else _obligations(user))


def _history(user, lifecycle, action, previous):
    system = action == 'ERASE_PERSONAL_DATA'
    AccountLifecycleAction.objects.create(subject_reference=user.pk, request_id=lifecycle.request_id,
        actor_reference=None if system else user.pk,
        reason_code='WAITING_PERIOD_COMPLETE' if system else 'SELF_REQUEST',
        action=action, previous_state=previous, next_state=lifecycle.state)


def _queue_confirmation(user, lifecycle, *, erased=False):
    email, name = user.email, user.get_full_name() or 'there'
    template = 'account_deleted' if erased else 'account_deletion_requested'
    context = {'name': name, 'support_email': 'info@chemisttasker.com',
               'deletion_due_at': lifecycle.deletion_due_at}
    transaction.on_commit(lambda: deliver_email_best_effort(
        async_task, 'users.tasks.send_async_email', subject='Your ChemistTasker account deletion',
        recipient_list=[email], template_name=f'emails/{template}.html', text_template=f'emails/{template}.txt',
        context=context, event=template, user_id=user.pk, suppress_auto_notification=True,
    ), robust=True)


def account_lifecycle_history(subject_reference):
    """Minimal domain projection; support applies its case/export authorization."""
    return list(AccountLifecycleAction.objects.filter(subject_reference=subject_reference).values(
        'subject_reference', 'actor_reference', 'reason_code', 'action', 'previous_state', 'next_state', 'created_at',
    ))


def _revoke_access(user):
    revoke_user_tokens(user)
    user.device_tokens.all().delete()
    user.ws_tickets.all().delete()
    _revoke_user_sessions(user)
    account_lifecycle_services().revoke_calendars(user)


def change_account_state(user, action):
    if action == 'retry_cleanup':
        lifecycle = AccountLifecycle.objects.filter(user=user, state=AccountLifecycle.State.DELETION_PENDING).first()
        if lifecycle is None:
            raise ValidationError({'detail': 'There is no pending deletion request to recover.'})
        try:
            close_pending_account_intents(user.pk, lifecycle.request_id)
        except Exception:
            raise LifecycleUnavailable({'detail': 'Your request remains saved. Closing interests and offers is still pending.',
                                        'code': 'account_cleanup_pending'})
        return account_status(user)
    if action not in ('pause', 'resume', 'cancel_deletion'):
        raise ValidationError({'action': 'Choose pause, resume, cancel_deletion or retry_cleanup.'})
    with transaction.atomic():
        user = User.objects.select_for_update().get(pk=user.pk)
        lifecycle, _ = AccountLifecycle.objects.get_or_create(user=user)
        if user.deleted_at or not user.is_active:
            raise ValidationError({'detail': 'This account has already been deleted.'})
        previous = lifecycle.state
        obligations = _obligations(user)
        if action == 'pause':
            if previous == AccountLifecycle.State.DELETION_PENDING:
                raise ValidationError({'detail': 'Cancel the deletion request before choosing a pause.'})
            if previous != AccountLifecycle.State.PAUSED:
                lifecycle.state, lifecycle.paused_at = AccountLifecycle.State.PAUSED, timezone.now()
                lifecycle.request_id = uuid.uuid4()
                lifecycle.save()
                _revoke_access(user)
                _history(user, lifecycle, 'PAUSE', previous)
        else:
            if action == 'resume' and previous == AccountLifecycle.State.DELETION_PENDING:
                raise ValidationError({'detail': 'Explicitly cancel the deletion request to keep this account.'})
            if action == 'cancel_deletion' and previous == AccountLifecycle.State.PAUSED:
                raise ValidationError({'detail': 'Choose resume to activate this paused account.'})
            if previous != AccountLifecycle.State.ACTIVE:
                lifecycle.state = AccountLifecycle.State.ACTIVE
                # Fences a delayed attempt to close the previous request's offers.
                lifecycle.request_id = uuid.uuid4()
                lifecycle.reason = ''
                lifecycle.paused_at = lifecycle.requested_at = lifecycle.deletion_due_at = lifecycle.intents_closed_at = None
                lifecycle.save()
                _history(user, lifecycle, action.upper(), previous)
        return _status(user, lifecycle, obligations)


def close_pending_account_intents(user_id, request_id):
    current = AccountLifecycle.objects.filter(user_id=user_id, request_id=request_id,
        state=AccountLifecycle.State.DELETION_PENDING, intents_closed_at__isnull=True).first()
    if current is None:
        return True
    user = User.objects.get(pk=user_id)
    # No identity-held User lock while the canonical Shift -> offers -> User
    # transaction closes interests and offers for this exact lifecycle request.
    completed = account_lifecycle_services().close_account_intents(user, request_id)
    if completed is not True:
        if AccountLifecycle.objects.filter(user_id=user_id, request_id=request_id, state=AccountLifecycle.State.DELETION_PENDING).exists():
            raise LifecycleUnavailable()
        return False
    with transaction.atomic():
        User.objects.select_for_update().get(pk=user_id)
        AccountLifecycle.objects.filter(user_id=user_id, request_id=request_id,
            state=AccountLifecycle.State.DELETION_PENDING, intents_closed_at__isnull=True).update(intents_closed_at=timezone.now())
    return True


def request_account_deletion(user, *, reason, pause_offered):
    if not isinstance(reason, str) or not reason.strip() or len(reason.strip()) > 1000:
        raise ValidationError({'reason': 'Tell us why you are leaving (up to 1,000 characters).'})
    if pause_offered is not True:
        raise ValidationError({'pause_offered': 'Review the option to pause before requesting deletion.'})
    with transaction.atomic():
        user = User.objects.select_for_update().get(pk=user.pk)
        lifecycle, _ = AccountLifecycle.objects.get_or_create(user=user)
        if user.deleted_at:
            return _status(user, lifecycle)
        if not user.is_active:
            raise ValidationError({'detail': 'This account is not active.'})
        obligations = _obligations(user)
        bookings = [row for row in obligations if row['kind'] == 'BOOKING']
        if bookings:
            raise BookingsMustBeResolved({
                'detail': 'Resolve your confirmed bookings through the normal cancellation workflow before requesting deletion.',
                'code': 'account_bookings_outstanding', 'booking_obligations': bookings,
                'cancellation_path': '/dashboard/booking-cancellations',
            })
        if lifecycle.state != AccountLifecycle.State.DELETION_PENDING:
            previous, now = lifecycle.state, timezone.now()
            lifecycle.state, lifecycle.request_id = AccountLifecycle.State.DELETION_PENDING, uuid.uuid4()
            lifecycle.reason = reason.strip()
            lifecycle.requested_at, lifecycle.deletion_due_at = now, now + timedelta(days=WAITING_DAYS)
            lifecycle.intents_closed_at = None
            lifecycle.next_attempt_at = now
            lifecycle.save()
            _revoke_access(user)
            _history(user, lifecycle, 'REQUEST_DELETION', previous)
            _queue_confirmation(user, lifecycle)
        request_id = lifecycle.request_id
    try:
        close_pending_account_intents(user.pk, request_id)
    except Exception:
        # The request survives interruption; the due-task and the same request
        # retry closure. Do not log reason text, names or provider credentials.
        logger.warning('Account intent cleanup remains pending for subject=%s.', user.pk)
        # The request is already durable. A verified accepted-state response
        # distinguishes this from an unsaved failure without exposing a 5xx
        # exception body through the transport's deliberate redaction boundary.
        lifecycle.refresh_from_db()
        result = _status(user, lifecycle, obligations)
        result['detail'] = 'Your deletion request is saved. Closing your interests and offers is still pending; retry to recover.'
        return result
    return account_status(user)


def finalize_account_deletion(user_id, *, now=None):
    now = now or timezone.now()
    with transaction.atomic():
        user = User.objects.select_for_update().get(pk=user_id)
        lifecycle = AccountLifecycle.objects.select_for_update().filter(user=user).first()
        if (lifecycle is None or lifecycle.state != AccountLifecycle.State.DELETION_PENDING
                or lifecycle.deletion_due_at is None or lifecycle.deletion_due_at > now or not lifecycle.intents_closed_at):
            return False
        if any(row['kind'] == 'BOOKING' for row in _obligations(user)):
            return False
        # Financial ownership preserves existing invoice/assignment snapshots.
        # Its retention clock remains an explicit owner decision; identity does
        # not erase a financial record or fabricate a seven-year start date.
        account_lifecycle_services().preserve_financial_records(user)
        _revoke_access(user)
        account_lifecycle_services().erase_feature_data(user)
        _queue_confirmation(user, lifecycle, erased=True)
        _anonymize_user(user)
        previous = lifecycle.state
        lifecycle.state, lifecycle.erased_at, lifecycle.reason = AccountLifecycle.State.DELETED, now, ''
        lifecycle.save(update_fields=['state', 'erased_at', 'reason', 'updated_at'])
        _history(user, lifecycle, 'ERASE_PERSONAL_DATA', previous)
    return True


def process_due_account_deletions(*, limit=100, now=None):
    now = now or timezone.now()
    from django.db.models import Q
    pending = AccountLifecycle.objects.filter(state=AccountLifecycle.State.DELETION_PENDING, next_attempt_at__lte=now).filter(
        Q(intents_closed_at__isnull=True) | Q(deletion_due_at__lte=now),
    )
    attempts = list(pending.order_by('next_attempt_at', 'pk').values_list('user_id', 'request_id')[:limit])
    erased = 0
    for user_id, request_id in attempts:
        try:
            close_pending_account_intents(user_id, request_id)
            erased += int(finalize_account_deletion(user_id, now=now))
        except Exception:
            logger.warning('Account deletion remains recoverable for subject=%s.', user_id)
        finally:
            AccountLifecycle.objects.filter(user_id=user_id, request_id=request_id,
                state=AccountLifecycle.State.DELETION_PENDING).update(next_attempt_at=now + timedelta(minutes=15))
    return erased
