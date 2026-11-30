"""Fresh identity-owned eligibility; signing in never silently resumes a pause."""
from django.db.models import Q
from rest_framework.exceptions import PermissionDenied

from users.models import AccountLifecycle, User


def current_account_can_participate(user_id):
    return User.objects.filter(pk=user_id, is_active=True, deleted_at__isnull=True).filter(
        Q(account_lifecycle__isnull=True) | Q(account_lifecycle__state=AccountLifecycle.State.ACTIVE),
    ).exists()


def require_current_account_participation(user):
    if not current_account_can_participate(getattr(user, 'pk', None)):
        raise PermissionDenied({'detail': 'Resume your account before starting new work or connections.',
                                'code': 'account_participation_paused'})
