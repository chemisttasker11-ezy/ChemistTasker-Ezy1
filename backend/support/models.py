"""Minimal permanent administration history (GM26-Q38).

Identifiers are retained without a user FK, names, request bodies or credentials.
Deleting an account or the target object cannot cascade-delete its audit record.
"""
import uuid

from django.db import models
from django.utils import timezone


class AppendOnlyActions(models.QuerySet):
    def update(self, **kwargs):
        raise ValueError("Administration history cannot be changed.")

    def delete(self):
        raise ValueError("Administration history cannot be deleted.")


class AdminAction(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    occurred_at = models.DateTimeField(default=timezone.now, editable=False, db_index=True)
    actor_reference = models.CharField(max_length=64, db_index=True)
    actor_was_superuser = models.BooleanField(default=False)
    operation = models.CharField(max_length=160)
    target_type = models.CharField(max_length=160, blank=True)
    target_reference = models.CharField(max_length=160, blank=True, db_index=True)
    action_name = models.CharField(max_length=160, blank=True)
    selected_count = models.PositiveIntegerField(default=0)
    selected_references = models.JSONField(default=list)
    selection_truncated = models.BooleanField(default=False)
    select_across = models.BooleanField(default=False)
    response_status = models.PositiveSmallIntegerField()

    objects = AppendOnlyActions.as_manager()

    class Meta:
        ordering = ("-occurred_at", "-id")
        default_permissions = ("view",)

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValueError("Administration history cannot be changed.")
        if kwargs.get("force_update"):
            raise ValueError("Administration history cannot be changed.")
        kwargs["force_insert"] = True
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Administration history cannot be deleted.")

    def __str__(self):
        return f"{self.operation} ({self.response_status})"


class DomainAction(models.Model):
    """Permanent minimal facts about an authorized domain action.

    No cascade foreign keys, document bodies, contact details or provider tokens.
    Native domain histories remain authoritative; this records actual admin
    adapters, not a second lifecycle, booking or financial state machine.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event_key = models.CharField(max_length=160, unique=True)
    occurred_at = models.DateTimeField(default=timezone.now, editable=False, db_index=True)
    actor_reference = models.CharField(max_length=64)
    category = models.CharField(max_length=32, db_index=True)
    operation = models.CharField(max_length=80)
    reason_code = models.CharField(max_length=48)
    target_type = models.CharField(max_length=100)
    target_reference = models.CharField(max_length=64)
    subject_references = models.JSONField(default=list)
    before = models.JSONField(default=dict)
    after = models.JSONField(default=dict)
    changed_fields = models.JSONField(default=list)

    objects = AppendOnlyActions.as_manager()

    class Meta:
        ordering = ("occurred_at", "id")
        default_permissions = ("view",)
        permissions = (("export_domainaction", "Export affected account case history"),)
        indexes = [models.Index(fields=("target_type", "target_reference"), name="support_domain_case_idx")]

    def save(self, *args, **kwargs):
        if not self._state.adding or kwargs.get("force_update"):
            raise ValueError("Administration history cannot be changed.")
        kwargs["force_insert"] = True
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Administration history cannot be deleted.")
