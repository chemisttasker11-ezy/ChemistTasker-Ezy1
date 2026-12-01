"""Support contact edits share the identity erasure mutex."""
from django.core.exceptions import PermissionDenied
from django.db import transaction

from support.admin_history import require_admin_permission
from users.authority_lock import lock_authority_users


class ContactPrivacyAdminMixin:
    def save_model(self, request, obj, form, change):
        with transaction.atomic():
            previous = type(obj).objects.filter(pk=obj.pk).values('user_id').first() if change else None
            previous_id = previous['user_id'] if previous is not None else None
            locked = lock_authority_users([request.user.pk, previous_id, obj.user_id])
            require_admin_permission(request, f'{self.opts.app_label}.{"change" if change else "add"}_{self.opts.model_name}')
            current = type(obj).objects.select_for_update().filter(pk=obj.pk).first() if change else None
            if change and (current is None or current.user_id != previous_id):
                raise PermissionDenied('This contact changed or was erased. Reload it before saving.')
            for user_id in {previous_id, obj.user_id} - {None}:
                user = locked.get(user_id)
                if user is None or user.deleted_at is not None:
                    raise PermissionDenied('An erased account cannot receive new contact information.')
            if obj.user_id is not None:
                obj.user = locked[obj.user_id]
            super().save_model(request, obj, form, change)
