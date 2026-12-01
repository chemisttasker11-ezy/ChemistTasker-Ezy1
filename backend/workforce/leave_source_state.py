"""Read the exact append-only accrual cursor; no provider or payroll prerequisite."""
from fractions import Fraction

from .leave_balance_policy import LeaveBalanceConflict
from .leave_balance_ledger import aware_time, require_initialized
from .leave_entitlement_models import LeaveSourceRevision
from .leave_ordinary_time import fraction
from .leave_entitlement_catalog import ACCOUNT_TYPES, CATALOG_VERSION


def source_state(account):
    require_initialized(account)
    if (account.scope.account_code not in ACCOUNT_TYPES or account.unit != 'hours'
            or account.scope.current_policy.inputs.get('source') != CATALOG_VERSION
            or account.scope.current_policy.inputs.get('approval_basis') != 'ELIGIBLE_PROJECTED_AT_LEAVE_DATE'):
        raise LeaveBalanceConflict('This account requires its explicit supported ordinary-time source catalog.', 'LEAVE_BALANCE_SOURCE_REQUIRED')
    source = LeaveSourceRevision.objects.filter(account=account).order_by('-version').first()
    if source is None:
        raise LeaveBalanceConflict('Choose and certify the standalone or external balance source after recording the opening.', 'LEAVE_SOURCE_MODE_REQUIRED')
    cursor, carry = source.cutover_at, Fraction(0)
    if source.mode == 'STANDALONE':
        entries = account.entries.filter(source_type='STANDALONE_ACCRUAL', reversal__isnull=True,
            effective_at__gt=cursor).order_by('effective_at', 'pk')
        for entry in entries:
            start = aware_time(entry.evidence['period_start'], 'Recorded accrual start')
            end = aware_time(entry.evidence['period_end'], 'Recorded accrual end')
            if start != cursor:
                raise LeaveBalanceConflict('The accrual history has a corrected gap. Reconcile its exact source period before continuing.')
            cursor, carry = end, fraction(entry.evidence['rounding']['carry_after'])
    return source, cursor, carry
