"""Retained identities for unconfirmed post and application decisions."""
import uuid

from django.conf import settings
from django.db import models


class ShiftPostTransition(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    shift = models.ForeignKey('client_profile.Shift', null=True, on_delete=models.SET_NULL,
                              related_name='posting_transitions')
    shift_reference = models.PositiveBigIntegerField()
    pharmacy_reference = models.PositiveBigIntegerField()
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    request_id = models.UUIDField()
    action = models.CharField(max_length=10, choices=(('withdraw', 'Withdraw'), ('reopen', 'Reopen')))
    revision = models.PositiveIntegerField()
    fingerprint = models.CharField(max_length=64)
    reason = models.TextField(blank=True)
    snapshot = models.JSONField(default=dict)
    affected_workers = models.ManyToManyField(settings.AUTH_USER_MODEL, related_name='shift_posting_receipts')
    closed_interest_ids = models.JSONField(default=list)
    closed_offer_ids = models.JSONField(default=list)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = 'client_profile'
        constraints = [
            models.UniqueConstraint(fields=['actor', 'request_id'], name='shift_post_actor_request_unique'),
            models.UniqueConstraint(fields=['shift', 'revision'], name='shift_post_revision_unique'),
        ]


class ShiftInterestWithdrawal(models.Model):
    interest_reference = models.PositiveBigIntegerField(unique=True)
    shift = models.ForeignKey('client_profile.Shift', null=True, on_delete=models.SET_NULL,
                              related_name='interest_withdrawals')
    shift_reference = models.PositiveBigIntegerField()
    pharmacy_reference = models.PositiveBigIntegerField()
    worker = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    snapshot = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = 'client_profile'
