"""Shared User-row mutex for authority changes and committed domain actions.

Call inside the caller's transaction, before locking any membership/admin row.
Sorting affected account IDs prevents reciprocal administrator changes from
taking user locks in opposite order. M6's durable delivery uses the same User
mutex before Invoice; M8 locks every participant before changing case policy.
"""
from django.contrib.auth import get_user_model
from rest_framework.exceptions import PermissionDenied


def lock_authority_users(user_ids):
    ids = sorted({int(value) for value in user_ids if value is not None})
    return {user.pk: user for user in get_user_model().objects.select_for_update(no_key=True)
            .filter(pk__in=ids).order_by('pk')}


def current_authority_actor(locked_users, actor):
    current = locked_users.get(getattr(actor, 'pk', None))
    if current is None or not current.is_active or getattr(current, 'deleted_at', None) is not None:
        raise PermissionDenied('This account can no longer change access.')
    return current
