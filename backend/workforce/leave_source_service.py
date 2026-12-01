"""Certified source cutover/reconciliation; external balances never overwrite facts."""
from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from .leave_balance_authorization import require_write_authority
from .leave_balance_budget import require_funded_obligations
from .leave_balance_ledger import aware_time, balance, lock_account, post_entry, require_initialized
from .leave_balance_policy import LeaveBalanceConflict, decimal_text, fingerprint, quantity, required_text
from .leave_entitlement_models import LeaveSourceRevision
from .leave_ordinary_time import rational
from .leave_source_state import source_state


@transaction.atomic
def configure_source(actor, account_id, *, expected_revision, expected_source_version, mode,
                     cutover_at, target_posted, source_reference, request_key):
    if mode not in {'STANDALONE', 'EXTERNAL'}:
        raise ValidationError('Choose the standalone or certified external balance source.')
    if any(type(value) is not int or value < 0 for value in (expected_revision, expected_source_version)):
        raise ValidationError('Exact account and source revisions are required.')
    at = aware_time(cutover_at, 'Certified source cutover')
    source_reference = required_text(source_reference, 'Source reconciliation evidence', 1000)
    request_key = required_text(request_key, 'Source request identity', 255)
    target = quantity(target_posted, signed=True) if target_posted is not None else None
    member, scope, account = lock_account(account_id, actor=actor)
    actor, authority = require_write_authority(actor, scope.pharmacy, 'RECONCILE_EXTERNAL_SOURCE')
    require_initialized(account)
    request = {'expected_revision': expected_revision, 'expected_source_version': expected_source_version,
               'mode': mode, 'cutover_at': at.isoformat(), 'target_posted': decimal_text(target) if target is not None else None,
               'source_reference': source_reference, 'actor_id': actor.pk}
    digest = fingerprint(request)
    existing = LeaveSourceRevision.objects.filter(account=account, request_key=request_key).first()
    if existing:
        if existing.request_hash != digest:
            raise LeaveBalanceConflict('This source identity has already recorded different reconciliation instructions.')
        return existing
    if at > timezone.now() or at < account.opening_as_of:
        raise ValidationError('A source cutover must be a completed date within the certified account period.')
    if account.revision != expected_revision:
        raise LeaveBalanceConflict('The account changed. Review its balance and source cutover again.')
    prior = LeaveSourceRevision.objects.filter(account=account).order_by('-version').first()
    if (prior.version if prior else 0) != expected_source_version:
        raise LeaveBalanceConflict('The current balance source changed.')
    evidence = {'source_request': request, 'previous_source_id': prior.pk if prior else None,
                'posted_before': balance(account)['posted'], 'adjustment_entry_id': None}
    if prior:
        _, cursor, carry = source_state(account)
        evidence.update(previous_accrued_through=cursor.isoformat(), residual_at_cutover=rational(carry))
        if mode == 'STANDALONE':
            if prior.mode == 'STANDALONE' or at != cursor or target is not None:
                raise ValidationError('Resume standalone accrual exactly at the certified external cutover without a second balance credit.')
        elif at < cursor or target is None:
            raise ValidationError('External reconciliation needs its certified posted balance at or after the current accrual cursor.')
    elif at != account.opening_as_of or target is not None:
        raise ValidationError('The initial source starts at the certified opening without crediting it again.')
    if mode == 'EXTERNAL' and prior:
        if account.entries.filter(kind='COMMITMENT', reversal__isnull=True, leave__end_at__lte=at).exists():
            raise LeaveBalanceConflict('Settle completed approved leave before certifying a balance that includes those taken hours.')
        delta = target - quantity(balance(account)['posted'], signed=True)
        entry, _ = post_entry(account, scope.current_policy, actor, authority,
            kind='ADJUSTMENT', amount=delta, source_type='EXTERNAL_RECONCILIATION',
            source_key=request_key, source_version='1', evidence={**evidence, 'certified_posted': decimal_text(target)},
            effective_at=at, allow_projected=True)
        evidence['adjustment_entry_id'] = entry.pk
    row = LeaveSourceRevision.objects.create(account=account, version=expected_source_version + 1,
        mode=mode, cutover_at=at, source_reference=source_reference, evidence=evidence,
        request_key=request_key, request_hash=digest, recorded_by=actor, authority_reference=authority)
    account.revision += 1
    account.last_posted_at = timezone.now()
    account.save(update_fields=['revision', 'last_posted_at'])
    require_funded_obligations(account)
    return row
