"""Minimal identity for financial records whose owner exists only by User FK."""
from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models

from infrastructure.encrypted_fields import EncryptedTextField


class AccountFinancialIdentity(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.PROTECT,
                               related_name='retained_financial_identity')
    identity_json = EncryptedTextField(editable=False)
    record_classes = models.JSONField(default=list, editable=False)
    basis = models.CharField(max_length=24, default='D59_GM26_Q40', editable=False)
    required_years = models.PositiveSmallIntegerField(default=7, editable=False)
    clock_status = models.CharField(max_length=32, default='OWNER_DECISION_PENDING', editable=False)
    captured_at = models.DateTimeField(auto_now_add=True)

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValidationError('A retained financial identity cannot be rewritten.')
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValidationError('Financial disposal requires an approved retention clock and workflow.')
