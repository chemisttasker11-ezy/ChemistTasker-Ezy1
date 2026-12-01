"""Durable posting-purchase identities, separate from accepted-work checkout.

Commercial terms come from an explicitly configured server policy. No price,
refund decision, trial consumption or publication entitlement is inferred here.
"""
import uuid

from django.conf import settings
from django.db import models


class PostingPurchase(models.Model):
    class Publication(models.TextChoices):
        PENDING = 'pending', 'Awaiting verified payment'
        PUBLISHED = 'published', 'Published'
        RECONCILIATION = 'reconciliation', 'Payment received; publication needs review'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    requested_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                                     null=True, related_name='posting_purchases')
    original_actor_id = models.PositiveBigIntegerField()
    pharmacy = models.ForeignKey('client_profile.Pharmacy', on_delete=models.SET_NULL,
                                 null=True, related_name='posting_purchases')
    original_pharmacy_id = models.PositiveBigIntegerField()
    billing_scope = models.CharField(max_length=16, choices=[('owner', 'Owner'), ('organization', 'Organization')])
    billing_owner_id_snapshot = models.PositiveBigIntegerField(null=True)
    billing_organization_id_snapshot = models.PositiveBigIntegerField(null=True)
    billing_contact = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                                        null=True, related_name='posting_purchase_receipts')
    draft_id = models.UUIDField()
    draft_revision = models.PositiveIntegerField()
    posting_payload = models.JSONField()
    payload_hash = models.CharField(max_length=64)
    policy = models.JSONField()
    policy_hash = models.CharField(max_length=64)
    policy_version = models.CharField(max_length=80)
    quote_hash = models.CharField(max_length=64)
    quote_expires_at = models.DateTimeField()
    amount_cents = models.PositiveBigIntegerField()
    currency = models.CharField(max_length=3)
    payment = models.OneToOneField('billing.ShiftPayment', on_delete=models.PROTECT,
                                   null=True, blank=True, related_name='posting_purchase')
    paid_at = models.DateTimeField(null=True, blank=True)
    publication_state = models.CharField(max_length=20, choices=Publication.choices, default=Publication.PENDING)
    published_shift = models.OneToOneField('client_profile.Shift', on_delete=models.SET_NULL,
                                           null=True, blank=True, related_name='posting_purchase')
    original_published_shift_id = models.PositiveBigIntegerField(null=True, blank=True)
    reconciliation_reason = models.CharField(max_length=160, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['draft_id', 'draft_revision'], name='billing_posting_one_entitlement'),
            models.CheckConstraint(condition=models.Q(amount_cents__gt=0, amount_cents__lte=9999999999),
                                   name='billing_posting_positive_amount'),
            models.CheckConstraint(condition=models.Q(currency='aud'), name='billing_posting_aud'),
            models.CheckConstraint(condition=(
                models.Q(billing_scope='owner', billing_owner_id_snapshot__isnull=False,
                         billing_organization_id_snapshot__isnull=True)
                | models.Q(billing_scope='organization', billing_organization_id_snapshot__isnull=False)
            ), name='billing_posting_account_identity'),
        ]
        indexes = [models.Index(fields=['publication_state', 'paid_at'], name='billing_posting_recovery')]


class PostingPurchaseAttempt(models.Model):
    class State(models.TextChoices):
        PREPARED = 'prepared', 'Prepared'
        OPEN = 'open', 'Open'
        UNKNOWN = 'unknown', 'Provider result uncertain'
        EXPIRED = 'expired', 'Verified expired and unpaid'
        PAID = 'paid', 'Verified payment received'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    purchase = models.ForeignKey(PostingPurchase, on_delete=models.PROTECT, related_name='attempts')
    parameters = models.JSONField()
    parameter_hash = models.CharField(max_length=64)
    state = models.CharField(max_length=12, choices=State.choices, default=State.PREPARED)
    stripe_session_id = models.CharField(max_length=255, blank=True)
    checkout_url = models.URLField(max_length=2048, blank=True)
    provider_expires_at = models.DateTimeField(null=True, blank=True)
    payment = models.OneToOneField('billing.ShiftPayment', on_delete=models.PROTECT,
                                   null=True, blank=True, related_name='posting_purchase_attempt')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['purchase'], condition=models.Q(state__in=['prepared', 'open', 'unknown']),
                                    name='billing_posting_active_attempt'),
            models.UniqueConstraint(fields=['stripe_session_id'], condition=~models.Q(stripe_session_id=''),
                                    name='billing_posting_session_identity'),
        ]


class PostingPurchaseRequest(models.Model):
    """An exact actor/request receipt can never be rebound to another purchase."""
    original_actor_id = models.PositiveBigIntegerField()
    request_key = models.UUIDField()
    fingerprint = models.CharField(max_length=64)
    purchase = models.ForeignKey(PostingPurchase, on_delete=models.PROTECT, related_name='request_receipts')
    attempt = models.ForeignKey(PostingPurchaseAttempt, on_delete=models.PROTECT, related_name='request_receipts')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['original_actor_id', 'request_key'],
                                               name='billing_posting_exact_request')]
