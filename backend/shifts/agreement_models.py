"""Immutable accepted booking documents and durable per-recipient email claims."""
import uuid

from django.conf import settings
from django.db import models


class BookingAgreement(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    offer = models.ForeignKey('client_profile.ShiftOffer', on_delete=models.CASCADE, related_name='agreements')
    source_key = models.CharField(max_length=200)
    version = models.CharField(max_length=64)
    snapshot = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = 'client_profile'
        constraints = [models.UniqueConstraint(fields=['offer', 'source_key'], name='unique_booking_agreement_source')]


class BookingAgreementDelivery(models.Model):
    agreement = models.ForeignKey(BookingAgreement, on_delete=models.CASCADE, related_name='deliveries')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    recipient = models.EmailField()
    status = models.CharField(max_length=16, default='pending', db_index=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    claim = models.UUIDField(null=True, blank=True)
    claimed_at = models.DateTimeField(null=True, blank=True)
    retry_at = models.DateTimeField(null=True, blank=True)
    sent_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        app_label = 'client_profile'
        constraints = [models.UniqueConstraint(fields=['agreement', 'user'], name='unique_booking_agreement_recipient')]
