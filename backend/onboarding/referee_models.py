"""Revocable referee invitations, owned by onboarding rather than the legacy kernel."""
import uuid
from django.conf import settings
from django.db import models


class RefereeRequest(models.Model):
    class State(models.TextChoices):
        OPEN = 'OPEN', 'Open'
        SUBMITTED = 'SUBMITTED', 'Submitted'
        DECLINED = 'DECLINED', 'Declined'
        REVOKED = 'REVOKED', 'Revoked'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    candidate = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='issued_reference_requests')
    referee = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='received_reference_requests')
    referee_index = models.PositiveSmallIntegerField(choices=[(1, 'Referee 1'), (2, 'Referee 2')])
    recipient_email = models.EmailField()
    contact_fingerprint = models.CharField(max_length=64)
    state = models.CharField(max_length=12, choices=State.choices, default=State.OPEN)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        app_label = 'onboarding'
        constraints = [
            models.UniqueConstraint(fields=['candidate', 'referee_index'], condition=models.Q(state='OPEN'), name='referee_one_open_request'),
            models.CheckConstraint(condition=models.Q(referee_index__in=[1, 2]), name='referee_valid_index'),
        ]
