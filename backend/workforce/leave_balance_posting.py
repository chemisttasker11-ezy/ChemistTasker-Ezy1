"""Authorized source posting and compensating entries; no provider/payroll writes."""
from datetime import timedelta
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from organizations.timezone import get_pharmacy_timezone

from .models import EmploymentEngagement
from .leave_balance_models import LeaveBalanceEntry
from .leave_balance_budget import require_funded_obligations
from .leave_balance_ledger import (aware_time, balance, lock_account, post_entry,
                                  require_initialized, require_member_eligibility)
from .leave_balance_authorization import require_write_authority
from .leave_balance_policy import (LeaveBalanceConflict, calculate, decimal_text,
                                  quantity, required_text)


def employment_evidence(member, policy, engagement_id, start, end):
    if isinstance(engagement_id, bool) or not isinstance(engagement_id, int) or engagement_id < 1:
        raise LeaveBalanceConflict('A positive employment evidence identity is required.')
    row = EmploymentEngagement.objects.select_for_update(of=('self',)).filter(pk=engagement_id, membership=member).first()
    if row is None or row.employment_type not in policy.inputs['employment_types']:
        raise LeaveBalanceConflict('The selected employment evidence is missing or outside this policy.')
    # The caller supplies exact dated source boundaries; no elapsed-hours conversion.
    if start < row.effective_from or (row.effective_to and end > row.effective_to):
        raise LeaveBalanceConflict('Employment evidence does not cover the supplied source period.')
    if EmploymentEngagement.objects.filter(membership=member, effective_from__lte=end).exclude(pk=row.pk).filter(
        Q(effective_to__isnull=True) | Q(effective_to__gte=start)
    ).exists():
        raise LeaveBalanceConflict('Employment evidence overlaps another dated engagement; review the authoritative terms.')
    if start < policy.effective_from or (policy.effective_to and end > policy.effective_to):
        raise LeaveBalanceConflict('Policy evidence does not cover the supplied source period.')
    return {'id': row.pk, 'public_id': str(row.public_id), 'membership_id': member.pk,
            'employment_type': row.employment_type, 'effective_from': str(row.effective_from),
            'effective_to': str(row.effective_to) if row.effective_to else None,
            'ordinary_hours_pattern': row.ordinary_hours_pattern}


@transaction.atomic
def post_accrual(actor, account_id, *, source_key, source_version, policy_version, period_start,
                 period_end, basis_quantity, work_unit, engagement_id, source_reference):
    source_key = required_text(source_key, 'Source event identity', 255)
    source_version = required_text(source_version, 'Source revision', 64)
    if isinstance(policy_version, bool) or not isinstance(policy_version, int) or policy_version < 1:
        raise ValidationError('An exact positive policy version is required.')
    if isinstance(engagement_id, bool) or not isinstance(engagement_id, int) or engagement_id < 1:
        raise ValidationError('A positive employment evidence identity is required.')
    member, scope, account = lock_account(account_id, actor=actor)
    scope.pharmacy.refresh_from_db()
    actor, authority = require_write_authority(actor, scope.pharmacy, 'POST_ACCRUAL')
    require_initialized(account)
    if scope.current_policy.inputs['approval_basis'] == 'ELIGIBLE_PROJECTED_AT_LEAVE_DATE':
        raise ValidationError('This account uses certified ordinary-time accrual and explicit source cutovers; arbitrary basis quantities cannot credit it.')
    start, end = aware_time(period_start, 'Period start'), aware_time(period_end, 'Period end')
    if end <= start or end > timezone.now() or start < account.opening_as_of:
        raise ValidationError('Accrual requires a completed source period after the certified cutover.')
    basis = quantity(basis_quantity)
    source_request = {'source_key': source_key, 'source_version': source_version,
                      'policy_version': policy_version, 'period_start': start.isoformat(),
                      'period_end': end.isoformat(), 'basis_quantity': decimal_text(basis),
                      'work_unit': work_unit, 'engagement_id': engagement_id,
                      'source_reference': required_text(source_reference, 'Work source reference', 500),
                      'actor_id': actor.pk}
    old = account.entries.filter(source_type='ACCRUAL', source_key=source_key, source_version=source_version).first()
    if old:
        if old.evidence.get('source_request') != source_request:
            raise LeaveBalanceConflict('This source revision was already posted with different inputs.')
        return old
    policy = scope.current_policy
    if policy.version != policy_version:
        raise LeaveBalanceConflict('The accrual policy revision changed.')
    require_member_eligibility(member, policy)
    if work_unit != policy.inputs['work_unit']:
        raise ValidationError('Accrual input unit does not match the supplied policy.')
    zone = get_pharmacy_timezone(scope.pharmacy)
    employment = employment_evidence(member, policy, engagement_id, start.astimezone(zone).date(),
                                     (end - timedelta(microseconds=1)).astimezone(zone).date())
    evidence = {'period_start': start.isoformat(), 'period_end': end.isoformat(),
                'basis_quantity': decimal_text(basis), 'work_unit': work_unit,
                'source_reference': source_request['source_reference'],
                'employment': employment, 'source_request': source_request}
    for previous in account.entries.filter(kind='ACCRUAL', reversal__isnull=True):
        if previous.source_key == source_key or (
            aware_time(previous.evidence['period_start'], 'Stored start') < end
            and start < aware_time(previous.evidence['period_end'], 'Stored end')
        ):
            raise LeaveBalanceConflict('This source period already accrued; reverse its prior revision before correcting it.')
    entry, _ = post_entry(account, policy, actor, authority, kind='ACCRUAL',
        amount=calculate(policy.inputs, basis, accrual=True), source_type='ACCRUAL',
        source_key=source_key, source_version=source_version, evidence=evidence, effective_at=end)
    return entry


@transaction.atomic
def post_adjustment(actor, account_id, *, source_key, source_version, expected_revision,
                    amount, effective_at, reason, source_reference):
    source_key = required_text(source_key, 'Source event identity', 255)
    source_version = required_text(source_version, 'Source revision', 64)
    if isinstance(expected_revision, bool) or not isinstance(expected_revision, int) or expected_revision < 0:
        raise ValidationError('An exact nonnegative account revision is required.')
    member, scope, account = lock_account(account_id, actor=actor)
    scope.pharmacy.refresh_from_db()
    actor, authority = require_write_authority(actor, scope.pharmacy, 'CORRECT_BALANCE')
    require_initialized(account)
    amount = quantity(amount, signed=True)
    at = aware_time(effective_at, 'Correction effective date')
    if at > timezone.now() or at < account.opening_as_of:
        raise ValidationError('Correction date must be within the certified account period.')
    evidence = {'reason': required_text(reason, 'Correction reason', 1000),
                'source_reference': required_text(source_reference, 'Correction authority source', 500),
                'expected_revision': expected_revision}
    old = account.entries.filter(source_type='ADJUSTMENT', source_key=source_key, source_version=source_version).first()
    if not old:
        if account.revision != expected_revision:
            raise LeaveBalanceConflict('The account changed. Review the correction again.')
        if scope.current_policy.inputs['approval_basis'] != 'ELIGIBLE_PROJECTED_AT_LEAVE_DATE' and quantity(balance(account)['available'], signed=True) + amount < 0:
            raise LeaveBalanceConflict('The correction would consume an existing approved commitment.')
    entry, _ = post_entry(account, old.policy if old else scope.current_policy, actor, authority,
        kind='ADJUSTMENT', amount=amount, source_type='ADJUSTMENT', source_key=source_key,
        source_version=source_version, evidence=evidence, effective_at=at,
        allow_projected=scope.current_policy.inputs['approval_basis'] == 'ELIGIBLE_PROJECTED_AT_LEAVE_DATE')
    if not old and scope.current_policy.inputs['approval_basis'] == 'ELIGIBLE_PROJECTED_AT_LEAVE_DATE':
        require_funded_obligations(account)
    return entry


@transaction.atomic
def reverse_entry(actor, entry_id, *, source_key, source_version, reason, source_reference):
    source_key = required_text(source_key, 'Source event identity', 255)
    source_version = required_text(source_version, 'Source revision', 64)
    ref = LeaveBalanceEntry.objects.filter(pk=entry_id).values('account_id').first()
    if ref is None:
        raise ValidationError('Leave balance entry not found.')
    _member, scope, account = lock_account(ref['account_id'], actor=actor)
    original = account.entries.select_for_update(of=('self',)).get(pk=entry_id)
    scope.pharmacy.refresh_from_db()
    operation = 'REVERSE_APPROVED_COMMITMENT' if original.kind == 'COMMITMENT' else 'CORRECT_BALANCE'
    actor, authority = require_write_authority(actor, scope.pharmacy, operation)
    if original.kind in {'COMMITMENT', 'TAKEN'} and scope.current_policy.inputs['approval_basis'] == 'ELIGIBLE_PROJECTED_AT_LEAVE_DATE':
        raise LeaveBalanceConflict('An approved or taken leave fact cannot be released independently of its canonical leave decision. Use the reviewed leave reconciliation workflow.')
    evidence = {'reason': required_text(reason, 'Reversal reason', 1000),
                'source_reference': required_text(source_reference, 'Reversal authority source', 500)}
    old = account.entries.filter(source_type='REVERSAL', source_key=source_key, source_version=source_version).first()
    if not old:
        if original.kind == 'REVERSAL' or account.entries.filter(reverses=original).exists():
            raise LeaveBalanceConflict('This fact cannot be reversed again.')
        require_initialized(account)
        if original.kind == 'OPENING' and account.entries.exclude(pk=original.pk).exists():
            raise LeaveBalanceConflict('An opening with later history requires an explicit certified adjustment, not a cutover reset.')
        if scope.current_policy.inputs['approval_basis'] != 'ELIGIBLE_PROJECTED_AT_LEAVE_DATE' and quantity(balance(account)['available'], signed=True) - original.quantity < 0:
            raise LeaveBalanceConflict('This reversal would consume an existing approved commitment.')
    entry, created = post_entry(account, original.policy, actor, authority, kind='REVERSAL',
        amount=-original.quantity, source_type='REVERSAL', source_key=source_key,
        source_version=source_version, evidence=evidence, effective_at=original.effective_at,
        reverses=original, allow_projected=scope.current_policy.inputs['approval_basis'] == 'ELIGIBLE_PROJECTED_AT_LEAVE_DATE')
    if created and original.kind != 'OPENING' and scope.current_policy.inputs['approval_basis'] == 'ELIGIBLE_PROJECTED_AT_LEAVE_DATE':
        require_funded_obligations(account)
    if created and original.kind == 'OPENING':
        account.initialized_at = None
        account.opening_as_of = None
        account.save(update_fields=['initialized_at', 'opening_as_of'])
    return entry
