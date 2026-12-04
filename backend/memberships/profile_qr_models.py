"""Revocable discovery identities and minimal retry receipts, never membership state."""
import uuid

from django.conf import settings
from django.db import models


class ProfileQRCode(models.Model):
    class Kind(models.TextChoices):
        WORKER = "worker", "Worker"
        PHARMACY = "pharmacy", "Pharmacy representative"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="profile_qr_codes")
    kind = models.CharField(max_length=12, choices=Kind.choices)
    token = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    enabled = models.BooleanField(default=True)
    pharmacies = models.ManyToManyField("client_profile.Pharmacy", blank=True, related_name="profile_qr_codes")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "kind"], name="membership_qr_user_kind_unique")]


class ProfileQRActionReceipt(models.Model):
    """Only the request digest and canonical result are retained; no profile/application copy."""
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="profile_qr_receipts")
    request_id = models.UUIDField()
    request_digest = models.CharField(max_length=64)
    result_kind = models.CharField(max_length=12)
    result_id = models.PositiveBigIntegerField()
    pharmacy = models.ForeignKey("client_profile.Pharmacy", on_delete=models.CASCADE, related_name="profile_qr_receipts")
    result_status = models.CharField(max_length=16)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["actor", "request_id"], name="membership_qr_actor_request_unique")]
