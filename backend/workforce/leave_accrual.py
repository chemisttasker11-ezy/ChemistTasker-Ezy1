"""Post certified ordinary-time accrual into the existing append-only ledger."""
from fractions import Fraction

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from .leave_balance_authorization import require_write_authority
from .leave_balance_ledger import aware_time, lock_account, post_entry, require_member_eligibility
from .leave_balance_policy import LeaveBalanceConflict, decimal_text, fingerprint, required_text
from .leave_ordinary_time import accrual_evidence, rational, rounded
from .leave_source_state import source_state


def post_certified_accrual_locked(actor, member, scope, account, *, through, request_key):
    actor, authority = require_write_authority(actor, scope.pharmacy, 'POST_ACCRUAL')
    request_key = required_text(request_key, 'Accrual request identity', 255)
    end = aware_time(through, 'Accrual through date')
    if end > timezone.now():
        raise ValidationError('Only completed eligible service can be posted. Future service remains a projection.')
    request = {'through': end.isoformat(), 'actor_id': actor.pk}
    existing = account.entries.filter(source_type='STANDALONE_ACCRUAL', source_key=request_key, source_version='1').first()
    if existing:
        if existing.evidence.get('source_request') != request:
            raise LeaveBalanceConflict('This accrual request already recorded a different completed period.')
        return existing
    require_member_eligibility(member, scope.current_policy)
    source, cursor, carry = source_state(account)
    if source.mode != 'STANDALONE':
        raise LeaveBalanceConflict('The external source owns this account period; standalone accrual is disabled.', 'LEAVE_EXTERNAL_SOURCE_ACTIVE')
    if end <= cursor:
        raise LeaveBalanceConflict('This service period is already accrued or precedes the certified source cutover.')
    exact, calculation = accrual_evidence(account, cursor, end)
    amount = rounded(exact + carry)
    remainder = exact + carry - Fraction(amount)
    evidence = {'source_request': request, 'period_start': cursor.isoformat(), 'period_end': end.isoformat(),
                'source_revision': source.version, 'calculation': calculation,
                'rounding': {'method': 'CUMULATIVE_HALF_EVEN_6DP', 'carry_before': rational(carry),
                             'exact_entitlement': rational(exact), 'posted_quantity': decimal_text(amount),
                             'carry_after': rational(remainder)}}
    entry, _ = post_entry(account, scope.current_policy, actor, authority, kind='ACCRUAL', amount=amount,
        source_type='STANDALONE_ACCRUAL', source_key=request_key, source_version='1', evidence=evidence,
        effective_at=end, allow_projected=True)
    return entry


@transaction.atomic
def post_certified_accrual(actor, account_id, *, through, request_key):
    member, scope, account = lock_account(account_id, actor=actor)
    return post_certified_accrual_locked(actor, member, scope, account, through=through, request_key=request_key)
