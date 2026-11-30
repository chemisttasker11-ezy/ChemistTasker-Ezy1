"""Minimal permanent receipts for pending work closed by account deletion."""
import uuid

from django.db import models
from django.utils import timezone


class PermanentIntentClosureQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise ValueError('Account intent closure history is append-only.')

    def delete(self):
        raise ValueError('Account intent closure history is permanent.')

    def bulk_update(self, *args, **kwargs):
        raise ValueError('Account intent closure history is append-only.')

    def bulk_create(self, objs, **kwargs):
        if kwargs.get('update_conflicts'):
            raise ValueError('Account intent closure history is append-only.')
        return super().bulk_create(objs, **kwargs)


class ShiftAccountIntentClosure(models.Model):
    class Kind(models.TextChoices):
        INTEREST = 'INTEREST', 'Application'
        OFFER = 'OFFER', 'Offer'
        COUNTER_OFFER = 'COUNTER_OFFER', 'Counter offer'

    # Numeric references retain the decision without keeping contact details,
    # free-form deletion reasons, or cascade relationships to personal records.
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    request_id = models.UUIDField()
    subject_reference = models.PositiveBigIntegerField(db_index=True)
    worker_reference = models.PositiveBigIntegerField()
    shift_reference = models.PositiveBigIntegerField()
    pharmacy_reference = models.PositiveBigIntegerField()
    intent_kind = models.CharField(max_length=16, choices=Kind.choices)
    intent_reference = models.PositiveBigIntegerField()
    previous_state = models.CharField(max_length=32)
    next_state = models.CharField(max_length=32)
    reason_code = models.CharField(max_length=32, default='ACCOUNT_CLOSURE')
    created_at = models.DateTimeField(default=timezone.now, editable=False)
    objects = PermanentIntentClosureQuerySet.as_manager()

    class Meta:
        ordering = ('created_at', 'pk')
        constraints = [models.UniqueConstraint(fields=['intent_kind', 'intent_reference'],
                                               name='account_intent_closed_once')]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValueError('Account intent closure history is append-only.')
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError('Account intent closure history is permanent.')
