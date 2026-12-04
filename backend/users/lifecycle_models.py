"""Account state and a minimal permanent transition history (owner decision 59)."""
import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone


class AccountLifecycle(models.Model):
    class State(models.TextChoices):
        ACTIVE = 'ACTIVE', 'Active'
        PAUSED = 'PAUSED', 'Paused'
        DELETION_PENDING = 'DELETION_PENDING', 'Deletion requested'
        DELETED = 'DELETED', 'Personal data erased'

    # Keep the anonymized subject row: invoice/booking relations must not cascade.
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='account_lifecycle')
    state = models.CharField(max_length=20, choices=State.choices, default=State.ACTIVE)
    request_id = models.UUIDField(default=uuid.uuid4, editable=False)
    reason = models.CharField(max_length=1000, blank=True)
    paused_at = models.DateTimeField(null=True, blank=True)
    requested_at = models.DateTimeField(null=True, blank=True)
    deletion_due_at = models.DateTimeField(null=True, blank=True, db_index=True)
    intents_closed_at = models.DateTimeField(null=True, blank=True)
    next_attempt_at = models.DateTimeField(default=timezone.now, db_index=True)
    erased_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)


class PermanentActionQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise ValueError('Account transition history is append-only.')

    def delete(self):
        raise ValueError('Account transition history is permanent.')

    def bulk_update(self, *args, **kwargs):
        raise ValueError('Account transition history is append-only.')

    def bulk_create(self, objs, **kwargs):
        if kwargs.get('update_conflicts'):
            raise ValueError('Account transition history is append-only.')
        return super().bulk_create(objs, **kwargs)


class AccountLifecycleAction(models.Model):
    # No email, name, reason text, document key, token or user FK is retained here.
    subject_reference = models.PositiveBigIntegerField(db_index=True)
    actor_reference = models.PositiveBigIntegerField(null=True)
    reason_code = models.CharField(max_length=32)
    request_id = models.UUIDField()
    action = models.CharField(max_length=24)
    previous_state = models.CharField(max_length=20)
    next_state = models.CharField(max_length=20)
    created_at = models.DateTimeField(default=timezone.now, editable=False)
    objects = PermanentActionQuerySet.as_manager()

    class Meta:
        ordering = ('created_at', 'pk')

    def save(self, *args, **kwargs):
        if self.pk:
            raise ValueError('Account transition history is append-only.')
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError('Account transition history is permanent.')
