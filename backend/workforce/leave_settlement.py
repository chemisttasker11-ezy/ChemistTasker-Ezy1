"""Specific signed annual advances and append-only conversion to taken leave."""
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from .models import WorkforceLeaveRequest
from .leave_balance_authorization import require_write_authority
from .leave_balance_budget import leave_identity, require_funded_obligations
from .leave_balance_ledger import aware_time, lock_account, post_entry, require_initialized
from .leave_balance_policy import LeaveBalanceConflict, decimal_text, fingerprint, quantity, required_text
from .leave_balance_models import LeaveBalanceAccount
from .leave_entitlement_models import LeaveAdvanceAgreement
from .leave_ordinary_time import terms_for_day
from organizations.timezone import get_pharmacy_timezone


@transaction.atomic
def certify_advance(actor, account_id, *, leave_id, amount, employee_signed_at, employer_signed_at,
                    employee_under_18, guardian_signed_at, document_reference, request_key):
    ref = LeaveBalanceAccount.objects.filter(pk=account_id).values('membership_id', 'scope__pharmacy_id').first()
    if ref is None:
        raise ValidationError('The selected leave account is unavailable.')
    leave = WorkforceLeaveRequest.objects.select_for_update(no_key=True).filter(pk=leave_id,
        membership_id=ref['membership_id'], pharmacy_id=ref['scope__pharmacy_id']).first()
    if leave is None:
        raise ValidationError('The selected leave request is unavailable in this account.')
    member, scope, account = lock_account(account_id, actor=actor)
    actor, authority = require_write_authority(actor, scope.pharmacy, 'CERTIFY_ADVANCE_AGREEMENT')
    require_initialized(account)
    if leave.membership_id != member.pk or leave.pharmacy_id != scope.pharmacy_id or leave.leave_type != 'ANNUAL':
        raise ValidationError('The written advance must cover this employee annual leave request.')
    amount = quantity(amount)
    if amount <= 0 or type(employee_under_18) is not bool:
        raise ValidationError('A written advance needs a positive exact amount and explicit age-category certification.')
    employee_at, employer_at = aware_time(employee_signed_at, 'Employee signature date'), aware_time(employer_signed_at, 'Employer signature date')
    guardian_at = aware_time(guardian_signed_at, 'Parent/guardian signature date') if guardian_signed_at else None
    if employee_under_18 and guardian_at is None:
        raise ValidationError('The parent or guardian signature is required for an employee under 18.')
    if any(at > timezone.now() or at > leave.start_at for at in (employee_at, employer_at, guardian_at) if at):
        raise ValidationError('The actual signed agreement must predate the annual leave and cannot be future-dated.')
    document_reference = required_text(document_reference, 'Retained signed agreement reference', 1000)
    request_key = required_text(request_key, 'Advance agreement request identity', 255)
    payload = {'leave': leave_identity(leave), 'quantity': decimal_text(amount),
        'employee_signed_at': employee_at.isoformat(), 'employer_signed_at': employer_at.isoformat(),
        'employee_under_18': employee_under_18, 'guardian_signed_at': guardian_at.isoformat() if guardian_at else None,
        'document_reference': document_reference, 'actor_id': actor.pk}
    digest = fingerprint(payload)
    existing = LeaveAdvanceAgreement.objects.filter(leave=leave).first()
    if existing:
        if existing.request_key != request_key or existing.request_hash != digest:
            raise LeaveBalanceConflict('This request already has a different retained advance agreement.')
        return existing
    if leave.status != 'PENDING':
        raise ValidationError('Certify the signed agreement before approving the annual leave request.')
    terms = terms_for_day(member, leave.start_at.astimezone(get_pharmacy_timezone(scope.pharmacy)).date())
    if terms.coverage['instrument'] != 'PHARMACY_AWARD_MA000012':
        raise ValidationError('This advance path implements Pharmacy Award clause 23.4. Another instrument requires its own verified advance terms.')
    row = LeaveAdvanceAgreement.objects.create(leave=leave, account=account, quantity=amount,
        leave_snapshot=payload['leave'], employee_signed_at=employee_at, employer_signed_at=employer_at,
        employee_under_18=employee_under_18, guardian_signed_at=guardian_at,
        document_reference=document_reference, request_key=request_key, request_hash=digest,
        recorded_by=actor, authority_reference=authority)
    account.revision += 1
    account.save(update_fields=['revision'])
    return row


@transaction.atomic
def settle_completed_leave(actor, account_id, *, leave_id, request_key, source_reference):
    ref = LeaveBalanceAccount.objects.filter(pk=account_id).values('membership_id', 'scope__pharmacy_id').first()
    if ref is None:
        raise ValidationError('The selected leave account is unavailable.')
    leave = WorkforceLeaveRequest.objects.select_for_update(no_key=True).filter(pk=leave_id,
        membership_id=ref['membership_id'], pharmacy_id=ref['scope__pharmacy_id']).first()
    if leave is None:
        raise ValidationError('The selected leave request is unavailable in this account.')
    member, scope, account = lock_account(account_id, actor=actor)
    actor, authority = require_write_authority(actor, scope.pharmacy, 'CORRECT_BALANCE')
    source_reference = required_text(source_reference, 'Completed leave reconciliation evidence', 1000)
    request_key = required_text(request_key, 'Taken-leave request identity', 255)
    if leave.membership_id != member.pk or leave.pharmacy_id != scope.pharmacy_id:
        raise ValidationError('The leave request belongs to another account.')
    request = {'leave': leave_identity(leave), 'source_reference': source_reference, 'actor_id': actor.pk}
    old = account.entries.filter(kind='TAKEN', source_key=request_key, source_version='1').first()
    if old:
        if old.evidence['source_request'] != request:
            raise LeaveBalanceConflict('This taken-leave identity has already recorded different facts.')
        return old
    if leave.status != 'APPROVED' or leave.end_at > timezone.now():
        raise ValidationError('Only completed approved leave can be reconciled as taken.')
    commitment = account.entries.filter(kind='COMMITMENT', leave=leave).first()
    if commitment is None or hasattr(commitment, 'reversal'):
        raise LeaveBalanceConflict('This request has no active approved reservation to settle.')
    release, _ = post_entry(account, commitment.policy, actor, authority, kind='REVERSAL',
        amount=-commitment.quantity, source_type='TAKEN_RELEASE', source_key=request_key, source_version='1',
        evidence={'source_request': request}, effective_at=leave.start_at, reverses=commitment, leave=leave,
        allow_projected=True)
    taken, _ = post_entry(account, commitment.policy, actor, authority, kind='TAKEN',
        amount=commitment.quantity, source_type='LEAVE_TAKEN', source_key=request_key, source_version='1',
        evidence={'source_request': request, 'commitment_id': commitment.pk, 'release_id': release.pk,
                  'advance_used': commitment.evidence.get('advance_used', '0')}, effective_at=leave.start_at,
        leave=leave, allow_projected=True)
    require_funded_obligations(account)
    return taken
