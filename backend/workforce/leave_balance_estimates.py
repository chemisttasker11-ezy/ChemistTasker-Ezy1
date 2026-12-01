"""Server-sourced request quantities and mandatory atomic approval enforcement."""
from datetime import timedelta
from decimal import Decimal

from django.core import signing
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.utils import timezone

from organizations.models import Pharmacy
from organizations.timezone import get_pharmacy_timezone
from users.lifecycle_policy import current_account_can_participate
from users.models import User
from .leave_balance_models import LeaveBalanceScope
from .leave_balance_ledger import (aware_time, balance, lock_account, lock_members,
                                  lock_policy_gates, lock_scoped_accounts, post_entry,
                                  require_initialized, require_member_eligibility)
from .leave_balance_policy import (LeaveBalanceConflict, calculate, configured_adapter,
                                  decimal_text, fingerprint, quantity, required_text)
from .leave_balance_posting import employment_evidence
from .permissions import can_manage_pharmacy


TOKEN_SALT = 'workforce.leave-balance-estimate.v1'


def _context(leave):
    members = lock_members([leave.membership_id] if leave.membership_id else [], participant_ids=[leave.user_id])
    member = members.get(leave.membership_id)
    if member and (member.user_id != leave.user_id or member.pharmacy_id != leave.pharmacy_id):
        raise LeaveBalanceConflict('The leave employment scope changed. Refresh the request.')
    lock_policy_gates([leave.pharmacy_id])
    # No foundation row is acquired after the existing canonical worker mutex.
    pharmacy = Pharmacy.objects.get(pk=leave.pharmacy_id)
    scopes = [s for s in LeaveBalanceScope.objects.filter(pharmacy=pharmacy).select_related('current_policy')
              if s.current_policy_id and leave.leave_type in s.current_policy.inputs['leave_types']]
    if not scopes:
        return None
    if len(scopes) != 1:
        raise LeaveBalanceConflict('Multiple account policies cover this request; an authoritative mapping is required.')
    if member is None:
        raise LeaveBalanceConflict('A dated employment membership is required for this entitlement account.')
    member, scope, account = lock_scoped_accounts(members, [(member.pk, scopes[0].pk)])[(member.pk, scopes[0].pk)]
    return member, scope, account


def _work_evidence(leave, member, policy):
    """The configured adapter returns explicit work quantities, including zero-work gaps.

    It must read immutable/versioned evidence or follow the existing worker mutex.
    This function never substitutes elapsed leave duration, wages or a guessed pattern.
    """
    provider = configured_adapter('LEAVE_BALANCE_WORK_EVIDENCE_ADAPTER')
    result = provider(leave=leave, policy=policy)
    required = {'source', 'revision', 'work_unit', 'segments'}
    if not isinstance(result, dict) or set(result) != required:
        raise LeaveBalanceConflict('Complete authoritative work-time evidence is required.')
    source = required_text(result['source'], 'Work evidence source', 500)
    revision = required_text(result['revision'], 'Work evidence revision', 128)
    if result['work_unit'] != policy.inputs['work_unit']:
        raise LeaveBalanceConflict('Work-time evidence uses a different policy unit.')
    if not isinstance(result['segments'], list) or not result['segments']:
        raise LeaveBalanceConflict('The work source must cover the complete requested interval.')
    zone = get_pharmacy_timezone(leave.pharmacy)
    segments, total, cursor = [], Decimal('0'), leave.start_at
    for segment in result['segments']:
        if not isinstance(segment, dict) or set(segment) != {'start_at', 'end_at', 'basis_quantity', 'engagement_id'}:
            raise LeaveBalanceConflict('Each work segment requires boundaries, quantity and employment evidence.')
        start, end = aware_time(segment['start_at'], 'Work start'), aware_time(segment['end_at'], 'Work end')
        if start != cursor or end <= start or end > leave.end_at:
            raise LeaveBalanceConflict('Work evidence must cover the request exactly without gaps or overlapping segments.')
        basis = quantity(segment['basis_quantity'])
        employment = employment_evidence(member, policy, segment['engagement_id'],
            start.astimezone(zone).date(), (end - timedelta(microseconds=1)).astimezone(zone).date())
        segments.append({'start_at': start.isoformat(), 'end_at': end.isoformat(),
                         'basis_quantity': decimal_text(basis), 'employment': employment})
        total += basis
        cursor = end
    if cursor != leave.end_at:
        raise LeaveBalanceConflict('Work evidence does not cover the complete request.')
    if leave.slot_assignment_id:
        assignment = leave.slot_assignment
        if (assignment.user_id != leave.user_id or assignment.engagement_kind != 'STAFF_EMPLOYMENT'
            or assignment.settlement_channel not in {'PAYROLL', 'TIMESHEET_ONLY'}
            or assignment.payment_preference_snapshot == 'ABN' or assignment.source_offer_id):
            raise LeaveBalanceConflict('This assigned occurrence is not covered employee work.')
    return {'source': source, 'revision': revision, 'work_unit': result['work_unit'],
            'segments': segments, 'basis_quantity': decimal_text(total)}


def _estimate(leave, context):
    member, scope, account = context
    policy = scope.current_policy
    require_member_eligibility(member, policy)
    require_initialized(account)
    evidence = _work_evidence(leave, member, policy)
    requested = calculate(policy.inputs, evidence['basis_quantity'])
    current = balance(account)
    payload = {'version': 1, 'account_id': account.pk, 'account_revision': account.revision,
        'policy_id': policy.pk, 'policy_version': policy.version, 'policy_hash': policy.content_hash,
        'unit': account.unit, 'requested_quantity': decimal_text(requested),
        'available': current['available'], 'as_of': current['as_of'], 'evidence': evidence,
        'request': {'id': leave.pk, 'membership_id': leave.membership_id, 'user_id': leave.user_id,
                    'pharmacy_id': leave.pharmacy_id, 'slot_assignment_id': leave.slot_assignment_id,
                    'leave_type': leave.leave_type, 'start_at': leave.start_at.isoformat(),
                    'end_at': leave.end_at.isoformat(), 'updated_at': leave.updated_at.isoformat()}}
    return payload, current


@transaction.atomic
def leave_balance_projection(leave):
    """Called only after existing leave-read authorization; it creates no account."""
    if leave.status == 'APPROVED':
        entry = leave.balance_entries.filter(kind='COMMITMENT').select_related('account__scope', 'policy').first()
        if entry:
            _member, _scope, account = lock_account(entry.account_id)
            return {'status': 'COMMITTED', 'account': balance(account), 'unit': account.unit,
                    'requested_quantity': decimal_text(-entry.quantity), 'policy_version': entry.policy.version,
                    'commitment_id': entry.pk, 'reversed': hasattr(entry, 'reversal'), 'approval_token': None}
        return {'status': 'HISTORICAL_NOT_RECORDED', 'account': None, 'requested_quantity': None, 'approval_token': None}
    try:
        context = _context(leave)
        if context is None:
            return {'status': 'NOT_CONFIGURED', 'account': None, 'requested_quantity': None,
                    'approval_token': None, 'message': 'An authoritative balance policy has not been configured.'}
        payload, current = _estimate(leave, context)
        enough = quantity(payload['available'], signed=True) >= quantity(payload['requested_quantity'])
        return {'status': 'READY' if enough else 'INSUFFICIENT', 'account': current,
                'unit': payload['unit'], 'requested_quantity': payload['requested_quantity'],
                'policy_version': payload['policy_version'], 'evidence_revision': payload['evidence']['revision'],
                'approval_token': signing.dumps(payload, salt=TOKEN_SALT, compress=True)}
    except ValidationError as exc:
        return {'status': getattr(exc, 'code', None) or 'EVIDENCE_REQUIRED', 'account': None,
                'requested_quantity': None, 'approval_token': None, 'message': '; '.join(exc.messages)}


def _current_approver(actor, pharmacy):
    # Preserve canonical lock order while refreshing authority after new waits.
    pharmacy.refresh_from_db()
    current = User.objects.filter(pk=actor.pk, is_active=True, deleted_at__isnull=True).first()
    if (current is None or not current_account_can_participate(current.pk)
            or not can_manage_pharmacy(current, pharmacy)):
        raise PermissionDenied('Not authorized to approve this leave request.')
    return current


def reserve_leave_balance(actor, leave, token):
    """Inside canonical decide_leave; any failure rolls back staffing and approval too."""
    context = _context(leave)
    # The policy gate can wait even when this category has no configured account.
    current_actor = _current_approver(actor, leave.pharmacy)
    if context is None:
        # Preparatory mechanics do not invent entitlement coverage. Launch B is
        # incomplete until selected policy/authority adapters and openings exist.
        return None
    member, scope, account = context
    payload, current = _estimate(leave, context)
    # A configured work source may also wait while collecting versioned evidence.
    # Do not introduce a late actor/foundation lock after the canonical worker lock.
    current_actor = _current_approver(actor, scope.pharmacy)
    if not isinstance(token, str) or not token:
        raise LeaveBalanceConflict('Review the current balance and requested quantity before approval.')
    try:
        supplied = signing.loads(token, salt=TOKEN_SALT)
    except signing.BadSignature as exc:
        raise LeaveBalanceConflict('The balance estimate is invalid. Refresh and review it again.') from exc
    if fingerprint(supplied) != fingerprint(payload):
        raise LeaveBalanceConflict('Policy, work evidence, request or balance changed. Refresh before approval.')
    requested = quantity(payload['requested_quantity'])
    if quantity(current['available'], signed=True) < requested:
        raise LeaveBalanceConflict('Available entitlement is insufficient for this request.', 'LEAVE_BALANCE_INSUFFICIENT')
    entry, _ = post_entry(account, scope.current_policy, current_actor, 'EXISTING_CANONICAL_LEAVE_APPROVAL',
        kind='COMMITMENT', amount=-requested, source_type='LEAVE_APPROVAL', source_key=str(leave.pk),
        source_version='1', evidence=payload, effective_at=aware_time(current['as_of'], 'Balance observation'), leave=leave)
    return entry
