"""Adapter orchestration kept separate from model validation and exact arithmetic."""
from django.conf import settings
from django.core.exceptions import PermissionDenied
from django.utils.module_loading import import_string

from .leave_balance_policy import LeaveBalanceConflict, required_text

def configured_adapter(setting):
    path = getattr(settings, setting, None)
    if path is None and setting == 'LEAVE_BALANCE_AUTHORITY_ADAPTER':
        # Owner decision 2026-12-01 authorizes standalone certification. This
        # does not select a legal entitlement policy or fabricate opening facts.
        path = 'workforce.leave_authority.standalone_leave_authority'
    if not isinstance(path, str) or not path:
        raise LeaveBalanceConflict('The authoritative leave balance source is not configured.', 'LEAVE_BALANCE_SOURCE_REQUIRED')
    return import_string(path)


def require_write_authority(actor, pharmacy, operation):
    """Use current explicit leave authority, independent of payroll adoption."""
    from users.models import User
    from users.lifecycle_policy import current_account_can_participate
    actor = User.objects.filter(pk=getattr(actor, 'pk', None), is_active=True, deleted_at__isnull=True).first()
    if actor is None or not current_account_can_participate(actor.pk):
        raise PermissionDenied('A current active account is required.')
    adapter = configured_adapter('LEAVE_BALANCE_AUTHORITY_ADAPTER')
    result = adapter(actor=actor, pharmacy=pharmacy, operation=operation)
    if not isinstance(result, dict) or result.get('allowed') is not True:
        raise PermissionDenied('No configured authority permits this leave balance operation.')
    return actor, required_text(result.get('authority_reference'), 'Authority reference', 500)


def leave_capabilities(actor, pharmacy):
    from .leave_administration_models import LEAVE_ADMIN_OPERATIONS
    capabilities = []
    for operation in sorted(LEAVE_ADMIN_OPERATIONS):
        try:
            require_write_authority(actor, pharmacy, operation)
        except PermissionDenied:
            continue
        capabilities.append(operation)
    return capabilities
