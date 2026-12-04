"""Withdraw a reviewed approval and its reservations in one canonical transaction.

Existing shift/slot/booking and payroll history remain facts. An optional corrected
request is pending and must pass the existing approval workflow again.
"""
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.utils import timezone

from .models import WorkforceLeaveRequest, RosterCoverVacancy
from .leave_authority import current_leave_actor
from .leave_balance_authorization import require_write_authority
from .leave_balance_ledger import aware_time, post_entry
from .leave_balance_models import LeaveBalanceEntry
from .leave_balance_policy import LeaveBalanceConflict, fingerprint, required_text
from .leave_certification import lock_certification_member, recheck_certified_accounts
from .leave_entitlement_models import LeaveApprovalCorrection
from .leave_staffing import affected_leave_assignments
from .permissions import can_manage_pharmacy


def _authority(actor, pharmacy):
    actor = current_leave_actor(actor)
    actor, authority = require_write_authority(actor, pharmacy, 'REVERSE_APPROVED_COMMITMENT')
    if not can_manage_pharmacy(actor, pharmacy):
        raise PermissionDenied('Current roster-management authority is also required to correct an approved absence.')
    return actor, authority


def _snapshot(leave, *, lock=False):
    assignments = affected_leave_assignments(leave, lock=lock)
    vacancies = RosterCoverVacancy.objects.filter(original_assignment_id__in=[row.pk for row, _, _ in assignments])
    if lock:
        vacancies = vacancies.select_for_update()
    by_assignment = {row.original_assignment_id: row for row in vacancies}
    staffing = []
    for row, start, end in assignments:
        vacancy = by_assignment.get(row.pk)
        staffing.append({'assignment_id': row.pk, 'worker_id': row.user_id, 'shift_id': row.shift_id,
            'slot_id': row.slot_id, 'start_at': start.isoformat(), 'end_at': end.isoformat(),
            'source_offer_id': row.source_offer_id,
            'cover_released_at': row.cover_released_at.isoformat() if row.cover_released_at else None,
            'cover_vacancy': {'id': vacancy.pk, 'status': vacancy.status, 'audience': vacancy.audience,
                              'filled_assignment_id': vacancy.filled_assignment_id} if vacancy else None,
            'result': 'RETAIN_RELEASED_OR_BOOKED_COVER' if row.cover_released_at else 'REMOVE_LEAVE_UNAVAILABILITY'})
    entries = list(LeaveBalanceEntry.objects.filter(leave=leave, kind__in=['COMMITMENT', 'TAKEN'],
        reversal__isnull=True).order_by('pk').values('id', 'account_id', 'account__revision', 'kind', 'quantity'))
    return {'leave_id': leave.pk, 'membership_id': leave.membership_id, 'pharmacy_id': leave.pharmacy_id,
        'status': leave.status, 'leave_type': leave.leave_type, 'start_at': aware_time(leave.start_at, 'Leave start').isoformat(),
        'end_at': aware_time(leave.end_at, 'Leave end').isoformat(), 'updated_at': aware_time(leave.updated_at, 'Leave revision').isoformat(),
        'pay_treatment': leave.pay_treatment_snapshot, 'staffing_decisions': leave.staffing_decisions,
        'staffing': staffing, 'entries': [{**row, 'quantity': str(row['quantity'])} for row in entries]}


def correction_preview(actor, leave):
    _authority(actor, leave.pharmacy)
    if leave.status != 'APPROVED':
        raise ValidationError('Only an approved request has an approval to correct.')
    snapshot = _snapshot(leave)
    return {'review_hash': fingerprint(snapshot), 'staffing': snapshot['staffing'],
            'entry_ids': [row['id'] for row in snapshot['entries']],
            'retains_cover_and_payroll': True}


def _replacement(payload):
    if payload is None:
        return None
    if not isinstance(payload, dict) or set(payload) != {'leave_type', 'start_at', 'end_at', 'note'}:
        raise ValidationError('A replacement needs only its leave type, exact dates and employee-visible note.')
    if payload['leave_type'] not in {value for value, _ in WorkforceLeaveRequest.LEAVE_TYPES} or not isinstance(payload['note'], str) or len(payload['note']) > 2000:
        raise ValidationError('Select a supported replacement type and bounded note.')
    start, end = aware_time(payload['start_at'], 'Replacement start'), aware_time(payload['end_at'], 'Replacement end')
    if end <= start:
        raise ValidationError('Replacement leave must end after it starts.')
    return {**payload, 'start_at': start.isoformat(), 'end_at': end.isoformat()}


@transaction.atomic
def correct_approved_leave(actor, pharmacy, *, leave_id, request_key, review_hash, reason,
                           source_reference, replacement=None):
    # Same leave-first ordering as approval, advance and taken reconciliation.
    leave = WorkforceLeaveRequest.objects.select_for_update(of=('self',)).select_related(
        'pharmacy', 'membership', 'user').filter(pk=leave_id, pharmacy=pharmacy).first()
    if leave is None:
        raise ValidationError('The leave request is unavailable in this pharmacy.')
    actor, authority, member, accounts = lock_certification_member(actor, pharmacy,
        leave.membership_id, 'REVERSE_APPROVED_COMMITMENT')
    actor, authority = _authority(actor, pharmacy)
    request_key = required_text(request_key, 'Correction request identity', 255)
    reason = required_text(reason, 'Correction reason', 1000)
    source_reference = required_text(source_reference, 'Agreed correction evidence', 1000)
    replacement = _replacement(replacement)
    digest = fingerprint({'leave_id': leave.pk, 'request_key': request_key, 'review_hash': review_hash,
        'reason': reason, 'source_reference': source_reference, 'replacement': replacement, 'actor_id': actor.pk})
    old = LeaveApprovalCorrection.objects.filter(leave=leave).first()
    if old:
        if old.request_key != request_key or old.request_hash != digest:
            raise LeaveBalanceConflict('This approval already has a different recorded correction.')
        return old
    if leave.status != 'APPROVED':
        raise LeaveBalanceConflict('Only a currently approved request can be withdrawn or corrected.')
    snapshot = _snapshot(leave, lock=True)
    if not isinstance(review_hash, str) or fingerprint(snapshot) != review_hash:
        raise LeaveBalanceConflict('The approval, balance or staffing changed. Refresh and review its current effect.')
    # Withdrawing unpaid service changes accrual eligibility. Correct its frozen
    # source first instead of silently changing already posted service.
    if leave.leave_type in {'UNPAID', 'OTHER', 'STUDY'}:
        for account in accounts:
            for entry in account.entries.filter(kind='ACCRUAL', reversal__isnull=True):
                low, high = entry.evidence.get('period_start'), entry.evidence.get('period_end')
                if low and high and aware_time(low, 'Accrued start') < leave.end_at and leave.start_at < aware_time(high, 'Accrued end'):
                    raise LeaveBalanceConflict('Accrued service includes this absence. Reverse that source before correcting its service treatment.')
    by_id = {account.pk: account for account in accounts}
    reversals = []
    for source in LeaveBalanceEntry.objects.select_related('policy').filter(
            pk__in=[row['id'] for row in snapshot['entries']]).order_by('pk'):
        account = by_id.get(source.account_id)
        if account is None:
            raise LeaveBalanceConflict('The approved reservation has an unavailable account scope.')
        reversal, _ = post_entry(account, source.policy, actor, authority, kind='REVERSAL',
            amount=-source.quantity, source_type='LEAVE_APPROVAL_CORRECTION', source_key=request_key,
            source_version=str(source.pk), evidence={'leave_id': leave.pk, 'review_hash': review_hash,
                'reason': reason, 'source_reference': source_reference}, effective_at=source.effective_at,
            reverses=source, leave=leave, allow_projected=True)
        reversals.append(reversal.pk)
    leave.status = WorkforceLeaveRequest.Status.CANCELLED
    # Original approver, classification, staffing decision and approval date stay
    # intact; this receipt records the later authorized correction separately.
    leave.save(update_fields=['status', 'updated_at'])
    corrected = None
    if replacement is not None:
        from .leave_service import create_leave
        corrected = create_leave(leave.user, {'membership_id': member.pk, **replacement})
    row = LeaveApprovalCorrection.objects.create(leave=leave, replacement=corrected,
        request_key=request_key, request_hash=digest, reason=reason, source_reference=source_reference,
        original_snapshot=snapshot, staffing_snapshot=snapshot['staffing'], reversal_ids=reversals,
        recorded_by=actor, authority_reference=authority)
    recheck_certified_accounts(accounts)
    return row
