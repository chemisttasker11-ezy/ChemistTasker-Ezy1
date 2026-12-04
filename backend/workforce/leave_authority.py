"""Approved standalone leave authority; no payroll connection or subscription gate."""
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction

from access_control.admin_roles import can_use_admin_authority
from memberships.models import Membership
from organizations.identity_reads import lock_admin_foundations
from organizations.models import Pharmacy, PharmacyAdmin
from users.authority_lock import lock_authority_users
from users.lifecycle_policy import current_account_can_participate
from users.models import User
from .leave_administration_models import LeaveAdministratorGrant, LEAVE_ADMIN_OPERATIONS
from .leave_balance_policy import LeaveBalanceConflict, fingerprint, required_text


def current_leave_actor(actor):
    current = User.objects.filter(pk=getattr(actor, 'pk', None), is_active=True,
                                  deleted_at__isnull=True).first()
    if not can_use_admin_authority(current) or not current_account_can_participate(current.pk):
        raise PermissionDenied('A current participating account is required for leave administration.')
    return current


def is_leave_owner(actor, pharmacy):
    return bool(can_use_admin_authority(actor) and getattr(pharmacy, 'owner_id', None)
                and pharmacy.owner.user_id == actor.pk)


def _active_pharmacy_relationship(user, pharmacy):
    return (Membership.objects.filter(user=user, pharmacy=pharmacy, status='ACCEPTED', is_active=True).exists()
            or PharmacyAdmin.objects.filter(user=user, pharmacy=pharmacy, is_active=True).exists())


def standalone_leave_authority(*, actor, pharmacy, operation):
    """Called again under canonical participant locks before each fact is posted.

    Grants are issued by this pharmacy's current owner and cease to authorize
    after an ownership change. An unrelated superuser or roster manager does
    not acquire certification authority from that role alone.
    """
    actor = current_leave_actor(actor)
    pharmacy = Pharmacy.objects.select_related('owner').get(pk=pharmacy.pk)
    if operation not in LEAVE_ADMIN_OPERATIONS:
        return {'allowed': False}
    if is_leave_owner(actor, pharmacy):
        return {'allowed': True, 'authority_reference': f'PHARMACY_OWNER:{pharmacy.pk}:{actor.pk}'}
    grant = LeaveAdministratorGrant.objects.filter(pharmacy=pharmacy, user=actor).order_by('-version').first()
    allowed = bool(grant and grant.enabled and operation in grant.operations
                   and pharmacy.owner_id and grant.recorded_by_id == pharmacy.owner.user_id
                   and _active_pharmacy_relationship(actor, pharmacy))
    return {'allowed': allowed, 'authority_reference': f'LEAVE_ADMIN_GRANT:{grant.pk}:{grant.version}' if allowed else ''}



@transaction.atomic
def record_leave_administrator(actor, pharmacy, *, user_id, expected_version, enabled,
                               operations, request_key, reason):
    if (type(user_id) is not int or user_id < 1 or type(expected_version) is not int
            or expected_version < 0 or type(enabled) is not bool):
        raise ValidationError('Supply a valid account, exact revision and explicit enabled state.')
    if (not isinstance(operations, list) or any(not isinstance(value, str) for value in operations)
            or len(operations) != len(set(operations)) or not set(operations) <= LEAVE_ADMIN_OPERATIONS):
        raise ValidationError('Choose explicit supported leave-administration operations.')
    if bool(operations) != enabled:
        raise ValidationError('Enabled grants need operations; revoked grants must have none.')
    request_key = required_text(request_key, 'Grant request identity', 255)
    reason = required_text(reason, 'Designation or revocation reason', 1000)
    lock_admin_foundations([], [pharmacy.pk])
    users = lock_authority_users([actor.pk, user_id])
    actor = current_leave_actor(users.get(actor.pk))
    pharmacy = Pharmacy.objects.select_related('owner').get(pk=pharmacy.pk)
    if not is_leave_owner(actor, pharmacy):
        raise PermissionDenied('Only the current pharmacy owner may designate leave administrators.')
    payload = {'pharmacy_id': pharmacy.pk, 'user_id': user_id, 'expected_version': expected_version,
               'enabled': enabled, 'operations': sorted(operations), 'reason': reason, 'actor_id': actor.pk}
    digest = fingerprint(payload)
    previous_request = LeaveAdministratorGrant.objects.filter(pharmacy=pharmacy, request_key=request_key).first()
    if previous_request:
        if previous_request.request_hash != digest:
            raise LeaveBalanceConflict('This grant request identity has different recorded instructions.')
        return previous_request
    previous = LeaveAdministratorGrant.objects.filter(pharmacy=pharmacy, user_id=user_id).order_by('-version').first()
    if (previous.version if previous else 0) != expected_version:
        raise LeaveBalanceConflict('The leave designation changed. Refresh its current revision.')
    target = users.get(user_id)
    if target is None:
        raise ValidationError('The designated account is unavailable.')
    if enabled:
        current_leave_actor(target)
        if not _active_pharmacy_relationship(target, pharmacy):
            raise ValidationError('Designate an existing active pharmacy staff member or pharmacy administrator.')
    return LeaveAdministratorGrant.objects.create(pharmacy=pharmacy, user=target,
        version=expected_version + 1, enabled=enabled, operations=sorted(operations),
        request_key=request_key, request_hash=digest, reason=reason, recorded_by=actor, supersedes=previous)
