"""Read current recipients under the same key lock their inbox foreign key uses.

Erasure deliberately holds User FOR UPDATE, so it either cleans a committed
receipt or finishes before this read. KEY SHARE remains compatible with the
NO KEY UPDATE actor locks used by financial and roster transactions that notify
one another. Upgrading every recipient to an actor mutex would deadlock those
existing transactions. This helper does not authorize a domain action.
"""
from django.contrib.auth import get_user_model
from django.db import connection
from rest_framework.exceptions import PermissionDenied


def lock_notification_recipients(user_ids):
    if not connection.in_atomic_block:
        raise RuntimeError('Current notification recipients require a transaction.')
    ids = sorted({int(value) for value in user_ids if value is not None})
    if not ids:
        return {}
    model = get_user_model()
    if connection.vendor == 'postgresql':
        table = connection.ops.quote_name(model._meta.db_table)
        key = connection.ops.quote_name(model._meta.pk.column)
        placeholders = ','.join(['%s'] * len(ids))
        with connection.cursor() as cursor:
            cursor.execute(
                f'SELECT {key} FROM {table} WHERE {key} IN ({placeholders}) ORDER BY {key} FOR KEY SHARE', ids)
            locked_ids = [row[0] for row in cursor.fetchall()]
        # A separate READ COMMITTED statement sees an erasure that committed
        # while key-lock acquisition waited; do not reuse the pre-wait snapshot.
        users = model.objects.filter(pk__in=locked_ids).order_by('pk')
    else:
        users = model.objects.select_for_update().filter(pk__in=ids).order_by('pk')
    return {user.pk: user for user in users if user.is_active and user.deleted_at is None}


def require_notification_recipient(user_id):
    user = lock_notification_recipients([user_id]).get(user_id)
    if user is None:
        raise PermissionDenied('This account is no longer active.')
    return user
