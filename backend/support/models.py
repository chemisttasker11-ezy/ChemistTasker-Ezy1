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
