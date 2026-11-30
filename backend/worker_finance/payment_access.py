"""Account lock shared by canonical and legacy payment-status commands."""
from django.contrib.auth import get_user_model
from django.shortcuts import get_object_or_404
from rest_framework.exceptions import PermissionDenied


def lock_payment_actor(actor):
    # Match Save/migration's User -> Invoice order. NO KEY allows another
    # transaction to record a receipt addressed to this same account.
    user = get_object_or_404(get_user_model().objects.select_for_update(no_key=True),
                            pk=getattr(actor, 'pk', None))
    if (not user.is_active or getattr(user, 'deleted_at', None) is not None
            or getattr(user, 'role', None) == 'EXPLORER'):
        raise PermissionDenied('You can no longer record a payment for this invoice.')
    return user
