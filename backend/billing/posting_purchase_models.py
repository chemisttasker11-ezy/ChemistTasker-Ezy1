"""Durable posting-purchase identities, separate from accepted-work checkout.

Commercial terms come from an explicitly configured server policy. No price,
refund decision, trial consumption or publication entitlement is inferred here.
"""
import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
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
    advertised_vacancies = models.PositiveIntegerField(null=True, blank=True)
    published_at = models.DateTimeField(null=True, blank=True)
    advertising_expires_at = models.DateTimeField(null=True, blank=True)
    reconciliation_reason = models.CharField(max_length=160, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['draft_id', 'draft_revision'], name='billing_posting_one_entitlement'),
            models.CheckConstraint(condition=models.Q(amount_cents__gt=0, amount_cents__lte=9999999999),
                                   name='billing_posting_positive_amount'),
            models.CheckConstraint(condition=models.Q(currency='aud'), name='billing_posting_aud'),
            models.CheckConstraint(condition=(models.Q(advertised_vacancies__isnull=True)
                | models.Q(advertised_vacancies__gte=1, advertised_vacancies__lte=1000)),
                name='billing_recruitment_vacancy_bound'),
            models.CheckConstraint(condition=(models.Q(published_at__isnull=True, advertising_expires_at__isnull=True)
                | models.Q(published_at__isnull=False, advertising_expires_at__isnull=False,
                           advertising_expires_at__gt=models.F('published_at'))),
                name='billing_recruitment_validity_order'),
            models.UniqueConstraint(fields=['original_published_shift_id'],
                condition=models.Q(original_published_shift_id__isnull=False),
                name='billing_posting_original_shift_unique'),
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


class RecruitmentClaimQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise ValidationError('A consumed recruitment vacancy is an immutable receipt.')

    def delete(self):
        raise ValidationError('A consumed recruitment vacancy cannot be deleted.')


class RecruitmentVacancyClaim(models.Model):
    """One successful candidate consumes one paid vacancy, never another fee.

    Cancellation does not delete this fact or silently restore an entitlement.
    Nullable current references preserve account erasure without erasing the
    commercial identity or manufacturing an employment/worker payment record.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    purchase = models.ForeignKey(PostingPurchase, on_delete=models.PROTECT, related_name='vacancy_claims')
    original_shift_id = models.PositiveBigIntegerField()
    worker = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                               null=True, related_name='+')
    original_worker_id = models.PositiveBigIntegerField()
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                                    null=True, related_name='+')
    original_actor_id = models.PositiveBigIntegerField()
    offer_ids = models.JSONField()
    policy_hash = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)
    objects = RecruitmentClaimQuerySet.as_manager()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['purchase', 'original_worker_id'], name='billing_one_claim_per_candidate'),
            models.CheckConstraint(condition=models.Q(original_worker_id__gt=0, original_shift_id__gt=0,
                                                       original_actor_id__gt=0), name='billing_vacancy_claim_identity'),
        ]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValidationError('A consumed recruitment vacancy is an immutable receipt.')
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValidationError('A consumed recruitment vacancy cannot be deleted.')


class PostingPublicationRefund(models.Model):
    """One durable full-refund instruction for an unpublished system failure."""
    class State(models.TextChoices):
        PREPARED = 'prepared', 'Prepared'
        UNKNOWN = 'unknown', 'Provider outcome uncertain'
        SUBMITTED = 'submitted', 'Awaiting provider reconciliation'
        SUCCEEDED = 'succeeded', 'Verified refunded'
        REVIEW = 'review', 'Provider response requires review'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    purchase = models.OneToOneField(PostingPurchase, on_delete=models.PROTECT, related_name='publication_refund')
    requested_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
                                     null=True, related_name='+')
    original_actor_id = models.PositiveBigIntegerField()
    request_key = models.UUIDField()
    request_hash = models.CharField(max_length=64)
    parameters = models.JSONField()
    parameter_hash = models.CharField(max_length=64)
    amount_cents = models.PositiveBigIntegerField()
    reason = models.CharField(max_length=1000)
    state = models.CharField(max_length=16, choices=State.choices, default=State.PREPARED)
    stripe_refund_id = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['original_actor_id', 'request_key'], name='billing_posting_refund_request'),
            models.UniqueConstraint(fields=['stripe_refund_id'], condition=~models.Q(stripe_refund_id=''),
                                    name='billing_posting_refund_provider'),
            models.CheckConstraint(condition=models.Q(amount_cents__gt=0), name='billing_posting_refund_positive'),
        ]
