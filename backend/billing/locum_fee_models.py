"""Canonical receipts for explicit locum confirmations with no provider charge."""
import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models


class LocumFeeConfirmationQuerySet(models.QuerySet):
    def update(self, **kwargs):
        if kwargs and all(key in ('actor', 'actor_id', 'shift', 'shift_id') and value is None
                          for key, value in kwargs.items()):
            return super().update(**kwargs)
        raise ValidationError('Locum confirmation history cannot be rewritten.')

    def delete(self):
        raise ValidationError('Locum confirmation history cannot be deleted.')


class LocumFeeConfirmation(models.Model):
    """One immutable reviewed selection; this records no payment or refund."""

    class Method(models.TextChoices):
        COVERED_DAYS = 'covered_days', 'Previously covered booking days'
        TRIAL = 'trial', 'Trial booking days'
        OWN_STAFF = 'own_staff', 'Own staff'
        PRE_LIVE = 'pre_live', 'Platform fee waived'
        SUSPENSION_REPOST = 'suspension_repost', 'Authorized replacement credit'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    shift = models.ForeignKey('client_profile.Shift', on_delete=models.SET_NULL, null=True,
                              related_name='locum_fee_confirmations')
    original_shift_id = models.PositiveBigIntegerField()
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True,
                              related_name='locum_fee_confirmations')
    offer_ids = models.JSONField()
    selection_hash = models.CharField(max_length=64)
    method = models.CharField(max_length=24, choices=Method.choices)
    snapshot = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)
    objects = LocumFeeConfirmationQuerySet.as_manager()

    class Meta:
        constraints = [models.UniqueConstraint(
            fields=['original_shift_id', 'selection_hash'], name='billing_locum_free_selection')]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValidationError('Locum confirmation history cannot be rewritten.')
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValidationError('Locum confirmation history cannot be deleted.')
