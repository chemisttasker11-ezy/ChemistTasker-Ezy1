"""Canonical locks, immutable receipts and exact balance projections."""
from datetime import date, timezone as datetime_timezone
from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import connection, transaction
from django.db.models import Q, Sum
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from memberships.models import Membership
from organizations.models import Pharmacy
from organizations.identity_reads import lock_admin_foundations
from users.authority_lock import lock_authority_users
from .leave_balance_models import LeaveBalanceAccount, LeaveBalanceEntry, LeaveBalancePolicy, LeaveBalanceScope
from .leave_balance_authorization import require_write_authority
from .leave_balance_policy import (LeaveBalanceConflict, decimal_text, fingerprint, quantity,
                                  required_text, validate_policy)


def aware_time(value, label):
    try:
        result = value if hasattr(value, 'tzinfo') else parse_datetime(str(value or ''))
    except (TypeError, ValueError, OverflowError) as exc:
        raise ValidationError(f'{label} must be an ISO datetime with an offset.') from exc
    if result is None or timezone.is_naive(result):
        raise ValidationError(f'{label} must be an ISO datetime with an offset.')
    return result.astimezone(datetime_timezone.utc)


def policy_date(value, label):
    try:
        return date.fromisoformat(str(value))
    except (TypeError, ValueError) as exc:
        raise ValidationError(f'{label} must be an ISO calendar date.') from exc


def lock_policy_gates(pharmacy_ids):
    """Policy activation/coverage mutex; never acquires a foundation or User row.

    PostgreSQL provides the actual transaction-wide lock. SQLite contracts are
    sequential and make no claim to validate concurrency. Every caller obtains
    its complete User set before this gate and takes scope/account rows after it.
    The namespace has no business meaning; a hash collision only serializes two
    unrelated pharmacies, never combines their data or authority.
    """
    if not connection.in_atomic_block:
        raise RuntimeError('Leave policy gates require a transaction.')
    if connection.vendor == 'postgresql':
        for pharmacy_id in sorted({value for value in pharmacy_ids if value is not None}):
            key = int(fingerprint({'namespace': 'workforce.leave-policy.v1',
                                   'pharmacy_id': pharmacy_id})[:16], 16) & ((1 << 63) - 1)
            with connection.cursor() as cursor:
                cursor.execute('SELECT pg_advisory_xact_lock(%s)', [key])


def lock_members(member_ids, *, participant_ids=()):
    """All participants in one sorted User set, then memberships; no later User lock."""
    member_ids = sorted(set(member_ids))
    observed = list(Membership.objects.filter(pk__in=member_ids).order_by('pk'))
    if len(observed) != len(member_ids):
        raise ValidationError('A valid employment membership is required.')
    worker_ids = {m.pk: m.user_id for m in observed}
    lock_authority_users([*worker_ids.values(), *participant_ids])
    members = {m.pk: m for m in Membership.objects.select_for_update(of=('self',))
               .select_related('pharmacy').filter(pk__in=member_ids).order_by('pk')}
    if len(members) != len(member_ids) or any(m.user_id != worker_ids[m.pk] for m in members.values()):
        raise LeaveBalanceConflict('Employment identity changed while waiting. Refresh the source mapping.')
    return members


def lock_scoped_accounts(members, pairs, *, create=False):
    """Internal continuation: all Users, memberships and policy gates are held."""
    pairs = sorted(set(pairs))
    scopes = {s.pk: s for s in LeaveBalanceScope.objects.select_for_update(of=('self',))
              .select_related('current_policy', 'pharmacy').filter(pk__in={s for _, s in pairs}).order_by('pk')}
    if len(scopes) != len({s for _, s in pairs}):
        raise ValidationError('A configured entitlement account is required.')
    result = {}
    for member_id, scope_id in pairs:
        member, scope = members[member_id], scopes[scope_id]
        if member.pharmacy_id != scope.pharmacy_id or scope.current_policy_id is None:
            raise ValidationError('Employment and entitlement policy must share a pharmacy.')
        account = LeaveBalanceAccount.objects.select_for_update().filter(membership=member, scope=scope).first()
        if account is None and create:
            account = LeaveBalanceAccount.objects.create(membership=member, scope=scope, unit=scope.current_policy.inputs['unit'])
        if account is not None and account.unit != scope.current_policy.inputs['unit']:
            raise LeaveBalanceConflict('Account units require an explicit authorized conversion.')
        result[(member_id, scope_id)] = (member, scope, account)
    return result


def lock_accounts(pairs, *, create=False, actor=None):
    """Trusted writes: foundations -> all Users -> members -> gates -> scopes/accounts.

    Read/approval callers omit actor and never take foundation rows after Users.
    Actual write authority is still rechecked by each caller after all waits.
    """
    pairs = sorted(set(pairs))
    pharmacies = set(LeaveBalanceScope.objects.filter(pk__in={s for _, s in pairs})
                     .values_list('pharmacy_id', flat=True))
    if actor is not None:
        lock_admin_foundations([], pharmacies)
    elif create:
        raise ValidationError('Account creation requires the authorized opening service.')
    members = lock_members([m for m, _ in pairs], participant_ids=[actor.pk] if actor else [])
    lock_policy_gates(pharmacies | {m.pharmacy_id for m in members.values()})
    return lock_scoped_accounts(members, pairs, create=create)


def lock_account(account_id, *, actor=None):
    ref = LeaveBalanceAccount.objects.filter(pk=account_id).values('membership_id', 'scope_id').first()
    if ref is None:
        raise ValidationError('Leave balance account not found.')
    return lock_accounts([(ref['membership_id'], ref['scope_id'])], actor=actor)[(ref['membership_id'], ref['scope_id'])]


@transaction.atomic
def configure_policy(actor, pharmacy, account_code, *, expected_version, effective_from, effective_to, inputs):
    """Explicit adapter authority is required even for an owner/superuser."""
    account_code = required_text(account_code, 'Account code', 64)
    inputs = validate_policy(inputs)
    start = policy_date(effective_from, 'Policy start')
    end = policy_date(effective_to, 'Policy end') if effective_to is not None else None
    if end and end < start:
        raise ValidationError('Policy effective dates are reversed.')
    if isinstance(expected_version, bool) or not isinstance(expected_version, int) or expected_version < 0:
        raise ValidationError('An exact nonnegative policy revision is required.')
    lock_admin_foundations([], [pharmacy.pk])
    lock_authority_users([actor.pk])
    pharmacy = Pharmacy.objects.get(pk=pharmacy.pk)
    require_write_authority(actor, pharmacy, 'CONFIGURE_POLICY')
    lock_policy_gates([pharmacy.pk])
    scope, _ = LeaveBalanceScope.objects.get_or_create(pharmacy=pharmacy, account_code=account_code)
    scope = LeaveBalanceScope.objects.select_for_update(of=('self',)).select_related('current_policy', 'pharmacy').get(pk=scope.pk)
    scope.pharmacy.refresh_from_db()
    actor, authority = require_write_authority(actor, scope.pharmacy, 'CONFIGURE_POLICY')
    payload = {'version': expected_version + 1, 'effective_from': str(start), 'effective_to': str(end) if end else None,
               'inputs': inputs, 'recorded_by': actor.pk, 'authority_reference': authority}
    digest = fingerprint(payload)
    existing = scope.policies.filter(version=expected_version + 1).first()
    if existing:
        if existing.content_hash != digest:
            raise LeaveBalanceConflict('Policy revision was already recorded with different inputs.')
        return existing
    current = scope.current_policy.version if scope.current_policy_id else 0
    if current != expected_version:
        raise LeaveBalanceConflict('Policy changed. Refresh the current version.')
    if scope.accounts.exclude(unit=inputs['unit']).exists():
        raise ValidationError('Existing account units cannot be changed implicitly.')
    policy = LeaveBalancePolicy.objects.create(scope=scope, version=expected_version + 1,
        effective_from=start, effective_to=end, inputs=inputs, content_hash=digest,
        recorded_by=actor, authority_reference=authority)
    scope.current_policy = policy
    scope.save(update_fields=['current_policy'])
    return policy


def balance(account, *, history=False, history_before=None, history_limit=100):
    entries = account.entries.select_related('reverses', 'policy')
    result = {'account_id': account.pk, 'membership_id': account.membership_id,
              'pharmacy_id': account.scope.pharmacy_id, 'account_code': account.scope.account_code,
              'unit': account.unit, 'revision': account.revision,
              'status': 'READY' if account.initialized_at else 'UNINITIALIZED',
              'as_of': account.last_posted_at.isoformat() if account.last_posted_at else None,
              'opening_as_of': account.opening_as_of.isoformat() if account.opening_as_of else None,
              'posted': None, 'approved_commitments': None, 'available': None}
    if account.initialized_at:
        totals = entries.aggregate(total=Sum('quantity'), reserved=Sum('quantity', filter=(
            Q(kind='COMMITMENT') | Q(kind='REVERSAL', reverses__kind='COMMITMENT'))))
        committed = -(totals['reserved'] or Decimal('0'))
        total = totals['total'] or Decimal('0')
        result.update(posted=decimal_text(total + committed), approved_commitments=decimal_text(committed), available=decimal_text(total))
    if history:
        if history_before is not None:
            entries = entries.filter(pk__lt=history_before)
        page = list(entries.order_by('-id')[:history_limit + 1])
        result['history_has_more'] = len(page) > history_limit
        page = page[:history_limit]
        result['history_before'] = page[-1].pk if result['history_has_more'] else None
        result['history'] = [{'id': e.pk, 'kind': e.kind, 'quantity': decimal_text(e.quantity),
            'policy_version': e.policy.version, 'source_type': e.source_type,
            'source_key': e.source_key, 'source_version': e.source_version,
            'effective_at': e.effective_at.isoformat(), 'recorded_at': e.created_at.isoformat(),
            'reverses_id': e.reverses_id, 'leave_id': e.leave_id} for e in reversed(page)]
    return result


def require_initialized(account):
    if account is None or account.initialized_at is None:
        raise LeaveBalanceConflict('A certified opening balance has not been recorded.', 'LEAVE_BALANCE_UNINITIALIZED')


def uninitialized_balance(member, scope):
    """A read projection only: no account creation or assumed opening quantity."""
    return {'account_id': None, 'membership_id': member.pk, 'pharmacy_id': scope.pharmacy_id,
            'account_code': scope.account_code, 'unit': scope.current_policy.inputs['unit'],
            'revision': 0, 'status': 'UNINITIALIZED', 'as_of': None, 'opening_as_of': None,
            'posted': None, 'approved_commitments': None, 'available': None, 'history': []}


def require_member_eligibility(member, policy):
    if member.status not in policy.inputs['membership_statuses'] or (policy.inputs['require_active_membership'] and not member.is_active):
        raise LeaveBalanceConflict('Employment membership no longer meets the supplied entitlement policy.', 'LEAVE_BALANCE_MEMBERSHIP_CHANGED')


def post_entry(account, policy, actor, authority, *, kind, amount, source_type, source_key,
               source_version, evidence, effective_at, reverses=None, leave=None, allow_projected=False):
    """Internal: caller owns the worker, membership, scope and account locks."""
    amount = quantity(amount, signed=True)
    source_type = required_text(source_type, 'Source type', 32)
    source_key = required_text(source_key, 'Source event identity', 255)
    source_version = required_text(source_version, 'Source revision', 64)
    payload = {'policy_id': policy.pk, 'policy_hash': policy.content_hash, 'kind': kind,
        'quantity': decimal_text(amount), 'source_type': source_type, 'source_key': source_key,
        'source_version': source_version, 'evidence': evidence, 'effective_at': effective_at.isoformat(),
        'reverses_id': reverses.pk if reverses else None, 'leave_id': leave.pk if leave else None,
        'recorded_by': actor.pk, 'authority_reference': authority}
    digest = fingerprint(payload)
    existing = account.entries.filter(source_type=source_type, source_key=source_key, source_version=source_version).first()
    if existing:
        if existing.request_hash != digest:
            raise LeaveBalanceConflict('This source revision was already posted with different inputs.')
        return existing, False
    if account.initialized_at:
        current = balance(account)
        total = quantity(quantity(current['available'], signed=True) + amount, signed=True)
        if total < 0 and not (allow_projected and policy.inputs['approval_basis'] == 'ELIGIBLE_PROJECTED_AT_LEAVE_DATE'):
            raise LeaveBalanceConflict('This posting would consume unavailable entitlement.')
        commitment = kind == 'COMMITMENT' or (kind == 'REVERSAL' and reverses.kind == 'COMMITMENT')
        if commitment:
            quantity(quantity(current['approved_commitments']) - amount)
        else:
            quantity(quantity(current['posted'], signed=True) + amount, signed=True)
    entry = LeaveBalanceEntry.objects.create(account=account, policy=policy, recorded_by=actor,
        authority_reference=authority, kind=kind, quantity=amount, source_type=source_type,
        source_key=source_key, source_version=source_version, request_hash=digest, evidence=evidence,
        effective_at=effective_at, reverses=reverses, leave=leave)
    account.revision += 1
    account.last_posted_at = timezone.now()
    account.save(update_fields=['revision', 'last_posted_at'])
    return entry, True
