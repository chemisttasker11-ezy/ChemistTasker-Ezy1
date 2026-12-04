"""Bounded scheduled accrual, with current authority and recorded review outcomes."""
import logging
from datetime import datetime, time

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.utils import timezone

from organizations.timezone import get_pharmacy_timezone
from users.models import User
from .leave_accrual import post_certified_accrual_locked
from .leave_accrual_run_models import LeaveAccrualRun
from .leave_balance_authorization import require_write_authority
from .leave_balance_budget import require_funded_obligations
from .leave_balance_ledger import lock_account
from .leave_balance_models import LeaveBalanceAccount
from .leave_entitlement_catalog import CATALOG_VERSION
from .leave_source_state import source_state


logger = logging.getLogger(__name__)


def _record(account_id, through, status, *, entry=None, error=None):
    code = (getattr(error, 'code', None) or ('LEAVE_ADMIN_FORBIDDEN' if isinstance(error, PermissionDenied) else 'LEAVE_ACCRUAL_REVIEW_REQUIRED')) if error else ''
    detail = '; '.join(error.messages) if isinstance(error, ValidationError) else str(error or '')
    row = LeaveAccrualRun.objects.create(account_id=account_id, through=through, status=status,
        entry=entry, code=str(code)[:80], detail=detail[:1000])
    if error:
        logger.warning('standalone_leave_accrual_review account_id=%s run_id=%s code=%s', account_id, row.pk, row.code)
    return {'account_id': account_id, 'run_id': row.pk, 'status': status,
            'entry_id': entry.pk if entry else None, 'through': through.isoformat(), 'code': row.code}


@transaction.atomic
def _review_account(account_id, actor, now):
    member, scope, account = lock_account(account_id, actor=actor)
    scope.pharmacy.refresh_from_db()
    actor, _authority = require_write_authority(actor, scope.pharmacy, 'POST_ACCRUAL')
    end = datetime.combine(now.astimezone(get_pharmacy_timezone(scope.pharmacy)).date(), time.min,
                           get_pharmacy_timezone(scope.pharmacy))
    source, cursor, _carry = source_state(account)
    if source.mode == 'EXTERNAL':
        return _record(account_id, end, 'EXTERNAL')
    entry = None
    if cursor < end:
        entry = post_certified_accrual_locked(actor, member, scope, account, through=end,
            request_key=f'scheduled:{source.pk}:{end.isoformat()}')
    # Earned credit is retained even when a later protected/unpaid absence has
    # reduced a forecast for an existing promise. That legal absence is not denied.
    try:
        require_funded_obligations(account)
    except ValidationError as error:
        return _record(account_id, end, 'REVIEW_REQUIRED', entry=entry, error=error)
    return _record(account_id, end, 'POSTED' if entry else 'UP_TO_DATE', entry=entry)


def run_standalone_accrual_batch(*, after_account_id=0, limit=100, now=None):
    if type(after_account_id) is not int or after_account_id < 0 or type(limit) is not int or not 1 <= limit <= 100:
        raise ValueError('A bounded account cursor and batch size from 1 to 100 are required.')
    now = now or timezone.now()
    if timezone.is_naive(now) or now > timezone.now():
        raise ValueError('Scheduled accrual cannot run at an unknown or future instant.')
    accounts = list(LeaveBalanceAccount.objects.filter(pk__gt=after_account_id, initialized_at__isnull=False,
        scope__current_policy__inputs__source=CATALOG_VERSION)
        .select_related('scope__pharmacy__owner').order_by('pk')[:limit + 1])
    results = []
    for account in accounts[:limit]:
        owner = account.scope.pharmacy.owner
        actor = User.objects.filter(pk=owner.user_id).first() if owner else None
        try:
            if actor is None:
                raise PermissionDenied('A current authorized pharmacy owner is required before scheduled accrual can post.')
            result = _review_account(account.pk, actor, now)
        except (ValidationError, PermissionDenied) as error:
            # A separate transaction records a review result after any failed
            # entitlement write rolled back. No guessed zero/default is posted.
            result = _record(account.pk, now, 'REVIEW_REQUIRED', error=error)
        results.append(result)
    return {'processed': len(results), 'posted': sum(row['entry_id'] is not None for row in results),
            'review_required': sum(row['status'] == 'REVIEW_REQUIRED' for row in results),
            'next_cursor': accounts[limit - 1].pk if len(accounts) > limit else None, 'results': results}
