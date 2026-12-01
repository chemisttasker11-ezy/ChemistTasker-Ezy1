"""Preview and atomically import certified opening facts with durable row receipts."""
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone

from memberships.models import Membership
from .leave_balance_models import LeaveBalanceImport, LeaveBalanceScope
from .leave_balance_ledger import aware_time, lock_accounts, post_entry
from .leave_balance_authorization import require_write_authority
from .leave_balance_policy import (LeaveBalanceConflict, decimal_text, fingerprint,
                                  quantity, required_text)


def normalized_import(rows, *, source_reference, cutover_policy):
    if not isinstance(rows, list) or not rows or len(rows) > 1000:
        raise ValidationError('An import requires between one and 1000 explicit opening rows.')
    normalized, seen = [], set()
    required = {'membership_id', 'account_code', 'policy_version', 'expected_revision', 'quantity', 'unit', 'as_of'}
    for row in rows:
        if not isinstance(row, dict) or set(row) != required:
            raise ValidationError('Every opening row must contain the exact documented import fields.')
        for field in ('membership_id', 'policy_version', 'expected_revision'):
            if isinstance(row[field], bool) or not isinstance(row[field], int) or row[field] < (0 if field == 'expected_revision' else 1):
                raise ValidationError(f'{field} must be an explicit integer.')
        code = required_text(row['account_code'], 'Account code', 64)
        identity = (row['membership_id'], code)
        if identity in seen:
            raise ValidationError('An import cannot contain the same account twice.')
        seen.add(identity)
        at = aware_time(row['as_of'], 'Opening as-of date')
        if at > timezone.now():
            raise ValidationError('Opening facts cannot be future projections.')
        normalized.append({**row, 'account_code': code, 'unit': required_text(row['unit'], 'Unit', 32),
                           'quantity': decimal_text(quantity(row['quantity'])), 'as_of': at.isoformat()})
    return {'source_reference': required_text(source_reference, 'Certified opening source', 500),
            'cutover_policy': required_text(cutover_policy, 'Selected cutover policy', 500),
            'rows': sorted(normalized, key=lambda row: (row['membership_id'], row['account_code']))}


def mapped_rows(pharmacy, payload):
    scopes = {s.account_code: s for s in LeaveBalanceScope.objects.filter(pharmacy=pharmacy).select_related('current_policy')}
    members = {m.pk: m for m in Membership.objects.filter(pk__in=[r['membership_id'] for r in payload['rows']], pharmacy=pharmacy)}
    result = []
    for row in payload['rows']:
        scope = scopes.get(row['account_code'])
        if row['membership_id'] not in members or scope is None or scope.current_policy_id is None:
            raise ValidationError('Every opening row must map to this pharmacy and a configured account policy.')
        result.append((row, scope))
    return result


def validate_locked(mapped, locked):
    for row, scope_ref in mapped:
        _member, scope, account = locked[(row['membership_id'], scope_ref.pk)]
        if row['policy_version'] != scope.current_policy.version or row['unit'] != scope.current_policy.inputs['unit']:
            raise LeaveBalanceConflict('Opening policy or unit changed. Review the import again.')
        revision = account.revision if account else 0
        if revision != row['expected_revision']:
            raise LeaveBalanceConflict('An opening account changed. Review the import again.')
        if account and account.initialized_at:
            raise LeaveBalanceConflict('A certified opening is already recorded; use an authorized linked correction.')


@transaction.atomic
def preview_openings(actor, pharmacy, rows, *, source_reference, cutover_policy):
    require_write_authority(actor, pharmacy, 'IMPORT_OPENINGS')
    payload = normalized_import(rows, source_reference=source_reference, cutover_policy=cutover_policy)
    mapped = mapped_rows(pharmacy, payload)
    locked = lock_accounts([(r['membership_id'], s.pk) for r, s in mapped], actor=actor)
    pharmacy.refresh_from_db()
    require_write_authority(actor, pharmacy, 'IMPORT_OPENINGS')
    validate_locked(mapped, locked)
    return {**payload, 'preview_hash': fingerprint(payload), 'row_count': len(mapped)}


@transaction.atomic
def import_openings(actor, pharmacy, batch_key, rows, *, source_reference, cutover_policy, preview_hash):
    batch_key = required_text(batch_key, 'Import batch identity', 255)
    actor, authority = require_write_authority(actor, pharmacy, 'IMPORT_OPENINGS')
    payload = normalized_import(rows, source_reference=source_reference, cutover_policy=cutover_policy)
    request_hash = fingerprint({'payload': payload, 'actor_id': actor.pk, 'authority_reference': authority})
    if fingerprint(payload) != preview_hash:
        raise LeaveBalanceConflict('The opening import no longer matches its preview.')
    existing = LeaveBalanceImport.objects.filter(pharmacy=pharmacy, batch_key=batch_key).first()
    if existing:
        if existing.request_hash != request_hash:
            raise LeaveBalanceConflict('This import batch already has different opening facts.')
        return existing
    mapped = mapped_rows(pharmacy, payload)
    pairs = [(row['membership_id'], scope.pk) for row, scope in mapped]
    locked = lock_accounts(pairs, create=True, actor=actor)
    pharmacy.refresh_from_db()
    actor, current_authority = require_write_authority(actor, pharmacy, 'IMPORT_OPENINGS')
    if current_authority != authority:
        raise LeaveBalanceConflict('Import authority changed during validation.')
    existing = LeaveBalanceImport.objects.filter(pharmacy=pharmacy, batch_key=batch_key).first()
    if existing:
        if existing.request_hash != request_hash:
            raise LeaveBalanceConflict('This import batch already has different opening facts.')
        return existing
    validate_locked(mapped, locked)
    receipts = []
    for row, scope_ref in mapped:
        _member, scope, account = locked[(row['membership_id'], scope_ref.pk)]
        at = aware_time(row['as_of'], 'Opening as-of date')
        entry, created = post_entry(account, scope.current_policy, actor, authority, kind='OPENING',
            amount=row['quantity'], source_type='OPENING_IMPORT', source_key=fingerprint({'batch': batch_key, 'member': row['membership_id'], 'scope': scope.pk}),
            source_version=str(row['policy_version']), effective_at=at,
            evidence={'source_reference': payload['source_reference'], 'cutover_policy': payload['cutover_policy'], 'row': row})
        if created:
            account.initialized_at = timezone.now()
            account.opening_as_of = at
            account.save(update_fields=['initialized_at', 'opening_as_of'])
        receipts.append({'account_id': account.pk, 'entry_id': entry.pk, 'revision': account.revision,
                         'membership_id': account.membership_id, 'quantity': decimal_text(entry.quantity), 'unit': account.unit})
    try:
        with transaction.atomic():
            return LeaveBalanceImport.objects.create(pharmacy=pharmacy, batch_key=batch_key,
                request_hash=request_hash, evidence=payload, receipts=receipts,
                recorded_by=actor, authority_reference=authority)
    except IntegrityError as exc:
        raise LeaveBalanceConflict('Another import claimed this batch identity; refresh its receipt.') from exc
