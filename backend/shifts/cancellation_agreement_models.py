"""Append-only evidence of manager assent within an actual booking operation."""
import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models


class BookingCancellationConsentQuerySet(models.QuerySet):
    def update(self, **kwargs):
        if kwargs and all(key in ('actor', 'actor_id', 'shift', 'shift_id') and value is None
                          for key, value in kwargs.items()):
            return super().update(**kwargs)
        raise ValidationError('Recorded cancellation consent cannot be rewritten.')

    def delete(self):
        raise ValidationError('Recorded cancellation consent cannot be deleted.')


class BookingCancellationConsent(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    operation_key = models.CharField(max_length=72, unique=True, editable=False)
    shift = models.ForeignKey('client_profile.Shift', on_delete=models.SET_NULL, null=True,
                              related_name='cancellation_consent_receipts')
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True,
                              related_name='booking_cancellation_consents')
    original_shift_id = models.PositiveBigIntegerField(editable=False)
    original_pharmacy_id = models.PositiveBigIntegerField(editable=False)
    review_digest = models.CharField(max_length=64, editable=False)
    snapshot = models.JSONField(editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    objects = BookingCancellationConsentQuerySet.as_manager()

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValidationError('Recorded cancellation consent cannot be rewritten.')
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValidationError('Recorded cancellation consent cannot be deleted.')
