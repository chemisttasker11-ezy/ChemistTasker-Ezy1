"""Append-only informational notes attached to a particular confirmed booking."""
import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models


class BookingInformationNote(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    shift = models.ForeignKey('client_profile.Shift', null=True, on_delete=models.SET_NULL,
                              related_name='information_notes')
    assignment = models.ForeignKey('client_profile.ShiftSlotAssignment', null=True,
                                   on_delete=models.SET_NULL, related_name='information_notes')
    worker = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
                               related_name='booking_information_notes')
    author = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL,
                               related_name='written_booking_information_notes')
    shift_reference = models.PositiveBigIntegerField(editable=False)
    assignment_reference = models.PositiveBigIntegerField(editable=False)
    pharmacy_reference = models.PositiveBigIntegerField(editable=False)
    author_reference = models.PositiveBigIntegerField(editable=False)
    request_id = models.UUIDField(editable=False)
    request_fingerprint = models.CharField(max_length=64, editable=False)
    integrity_hash = models.CharField(max_length=64, editable=False)
    booking_version = models.CharField(max_length=64, editable=False)
    context = models.JSONField(editable=False)
    body = models.TextField(max_length=2000, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = 'client_profile'
        constraints = [models.UniqueConstraint(fields=['author', 'request_id'], name='unique_booking_note_request')]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValidationError('Recorded booking notes cannot be edited. Add a new note for a correction.')
        return super().save(*args, **kwargs)

