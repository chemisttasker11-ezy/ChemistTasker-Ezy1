from django.db import models
from django.contrib.auth import get_user_model
from django.utils import timezone
import uuid
from billing.retention_models import AccountFinancialIdentity  # noqa: F401
from billing.posting_purchase_models import (  # noqa: F401
    PostingPurchase, PostingPurchaseAttempt, PostingPurchaseRequest,
    RecruitmentVacancyClaim, PostingPublicationRefund,
)
from billing.locum_fee_models import LocumFeeConfirmation  # noqa: F401
from billing.cancellation_refund_models import BookingCancellationRefund  # noqa: F401

User = get_user_model()


class OwnerSubscription(models.Model):
    STATUS_CHOICES = (
        ('active', 'Active'),
        ('inactive', 'Inactive'),
        ('canceled', 'Canceled'),
    )

    owner = models.OneToOneField(
        User,
        on_delete=models.CASCADE,
        related_name='subscription',
        blank=True,
        null=True,
    )
    organization = models.OneToOneField(
        'client_profile.Organization',
        on_delete=models.CASCADE,
        related_name='subscription',
        blank=True,
        null=True,
    )
    billing_contact = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        related_name='billing_contacts',
        blank=True,
        null=True,
    )
    stripe_customer_id = models.CharField(max_length=255, blank=True, null=True)
    stripe_subscription_id = models.CharField(max_length=255, blank=True, null=True)
    stripe_extra_seat_subscription_id = models.CharField(max_length=255, blank=True, null=True)
    status = models.CharField(max_length=50, choices=STATUS_CHOICES, default='inactive')
    staff_count = models.IntegerField(default=5)
    current_period_end = models.DateTimeField(blank=True, null=True)
    extra_seat_period_end = models.DateTimeField(blank=True, null=True)
    base_cancellation_at = models.DateTimeField(blank=True, null=True)
    extra_seat_cancellation_at = models.DateTimeField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                check=(
                    (models.Q(owner__isnull=False) & models.Q(organization__isnull=True))
                    | (models.Q(owner__isnull=True) & models.Q(organization__isnull=False))
                ),
                name='billing_subscription_single_account_owner_or_org',
            ),
        ]

    @property
    def account_label(self):
        if self.organization_id:
            return self.organization.name
        if self.owner_id:
            return self.owner.email
        return 'Unknown billing account'

    def __str__(self):
        return f"{self.account_label} - {self.status} ({self.staff_count} staff)"


class SubscriptionRenewalGrace(models.Model):
    """One immutable deadline for an unpaid renewal, never an initial purchase."""
    subscription = models.ForeignKey(OwnerSubscription, on_delete=models.CASCADE, related_name='renewal_graces')
    component = models.CharField(max_length=12, choices=[('base', 'Base'), ('extra_seats', 'Extra seats')])
    provider_subscription_id = models.CharField(max_length=255)
    invoice_id = models.CharField(max_length=255, unique=True)
    invoice_url = models.URLField(max_length=2048, blank=True)
    due_at = models.DateTimeField()
    grace_until = models.DateTimeField()
    state = models.CharField(max_length=12, default='pending', choices=[
        ('pending', 'Pending'), ('recovered', 'Recovered'), ('expired', 'Expired'), ('cancelled', 'Cancelled')])
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=['state', 'grace_until'], name='billing_grace_due')]


class SubscriptionCancellationRequest(models.Model):
    """Durable, explicit renewal cancellation with independent provider outcomes."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    subscription = models.ForeignKey(OwnerSubscription, on_delete=models.CASCADE, related_name='cancellation_requests')
    requested_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True)
    request_key = models.UUIDField()
    scope = models.CharField(max_length=16, choices=[('subscription', 'Subscription and addons'), ('extra_seats', 'Extra seats')])
    preview_token = models.CharField(max_length=64)
    preview = models.JSONField(default=dict)
    customer_id = models.CharField(max_length=255)
    base_subscription_id = models.CharField(max_length=255, blank=True)
    extra_subscription_id = models.CharField(max_length=255, blank=True)
    base_state = models.CharField(max_length=16, default='not_needed')
    extra_state = models.CharField(max_length=16, default='not_needed')
    base_ends_at = models.DateTimeField(null=True, blank=True)
    extra_ends_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['subscription', 'request_key'], name='billing_cancellation_request_key')]


class SubscriptionPurchase(models.Model):
    """One frozen provider request per account/component until its outcome is known."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    subscription = models.ForeignKey(OwnerSubscription, on_delete=models.CASCADE, related_name='purchases')
    requested_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True)
    component = models.CharField(max_length=12, choices=[('base', 'Base'), ('extra_seats', 'Extra seats')])
    method = models.CharField(max_length=8, choices=[('card', 'Card'), ('invoice', 'Invoice')])
    previous_provider_id = models.CharField(max_length=255, blank=True)
    parameter_hash = models.CharField(max_length=64)
    parameters = models.JSONField()
    customer_parameters = models.JSONField()
    provider_id = models.CharField(max_length=255, blank=True)
    provider_url = models.URLField(max_length=2048, blank=True)
    state = models.CharField(max_length=12, default='prepared', choices=[
        ('prepared', 'Prepared'), ('open', 'Open'), ('complete', 'Complete'), ('expired', 'Expired')])
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['subscription', 'component'],
            condition=models.Q(state__in=['prepared', 'open']), name='billing_active_subscription_buy')]


class SubscriptionPaymentReceipt(models.Model):
    """Immutable paid provider invoice facts; separate from entitlement state."""
    subscription = models.ForeignKey(OwnerSubscription, on_delete=models.CASCADE, related_name='payment_receipts')
    provider_invoice_id = models.CharField(max_length=255, unique=True)
    provider_subscription_id = models.CharField(max_length=255)
    provider_customer_id = models.CharField(max_length=255)
    component = models.CharField(max_length=12)
    amount_paid_cents = models.PositiveBigIntegerField()
    currency = models.CharField(max_length=3, default='aud')
    created_at = models.DateTimeField(auto_now_add=True)


class ShiftPayment(models.Model):
    PAYMENT_TYPE_CHOICES = (
        ('fulfillment', 'Shift Fulfillment Fee'),
        ('cancellation', 'Cancellation Penalty'),
        ('subscription', 'Subscription'),
        ('posting', 'Upfront Posting Purchase'),
    )
    
    PAYMENT_METHOD_CHOICES = (
        ('card', 'Credit Card'),
        ('invoice', 'Invoice / Bank Transfer'),
    )
    
    STATUS_CHOICES = (
        ('pending', 'Pending'),
        ('paid', 'Paid'),
        ('partially_refunded', 'Partially refunded'),
        ('refunded', 'Refunded'),
        ('failed', 'Failed'),
    )

    owner = models.ForeignKey(User, on_delete=models.CASCADE, related_name='payments')
    shift = models.ForeignKey('client_profile.Shift', on_delete=models.SET_NULL, null=True, blank=True, related_name='payments')
    
    stripe_payment_intent_id = models.CharField(max_length=255, blank=True, null=True)
    stripe_invoice_id = models.CharField(max_length=255, blank=True, null=True)
    
    payment_type = models.CharField(max_length=50, choices=PAYMENT_TYPE_CHOICES)
    payment_method = models.CharField(max_length=50, choices=PAYMENT_METHOD_CHOICES)
    status = models.CharField(max_length=50, choices=STATUS_CHOICES, default='pending')
    
    amount_aud = models.DecimalField(max_digits=10, decimal_places=2)
    refunded_amount_aud = models.DecimalField(
        max_digits=10, decimal_places=2, default=0,
        help_text="Cumulative refund confirmed by Stripe for this payment.",
    )
    
    created_at = models.DateTimeField(auto_now_add=True)
    paid_at = models.DateTimeField(blank=True, null=True)
    reconciliation_required = models.BooleanField(default=False)
    reconciliation_reason = models.CharField(max_length=160, blank=True)
    reconciliation_opened_at = models.DateTimeField(
        blank=True, null=True, editable=False,
        help_text="Start of the latest reconciliation episode; unknown on legacy flags.",
    )
    stripe_refund_id = models.CharField(max_length=255, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("stripe_payment_intent_id",),
                condition=models.Q(stripe_payment_intent_id__isnull=False)
                & ~models.Q(stripe_payment_intent_id=""),
                name="billing_unique_nonempty_payment_intent",
            ),
        ]

    def flag_for_reconciliation(self, reason, *, update_fields=()):
        """Record a pending issue under the caller's existing payment lock.

        Retries and reason revisions cannot restart an open episode, even
        when its start predates timestamp tracking. Closing keeps its original
        opening time; the next false-to-true transition records a new start.
        """
        if not self.reconciliation_required:
            self.reconciliation_opened_at = timezone.now()
        self.reconciliation_required = True
        self.reconciliation_reason = reason
        self.save(update_fields=[
            *update_fields, 'reconciliation_required', 'reconciliation_reason', 'reconciliation_opened_at',
        ])

    def __str__(self):
        return f"{self.get_payment_type_display()} - {self.owner.email} - ${self.amount_aud} ({self.status})"


class StripeWebhookEvent(models.Model):
    class Status(models.TextChoices):
        PROCESSING = 'processing', 'Processing'
        PROCESSED = 'processed', 'Processed'
        FAILED = 'failed', 'Failed'

    event_id = models.CharField(max_length=255, unique=True)
    event_type = models.CharField(max_length=120)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PROCESSING)
    received_at = models.DateTimeField(auto_now_add=True)
    processed_at = models.DateTimeField(blank=True, null=True)
    failed_at = models.DateTimeField(blank=True, null=True)

    class Meta:
        ordering = ['-received_at']
        indexes = [
            models.Index(fields=['event_type', 'received_at'], name='billing_event_type_received'),
        ]

    def __str__(self):
        return f"{self.event_type} {self.event_id} ({self.status})"


class FulfillmentCheckout(models.Model):
    """Durable provider attempt; reservations survive ambiguous network outcomes."""
    class State(models.TextChoices):
        PREPARED = "prepared", "Prepared"
        OPEN = "open", "Open"
        UNKNOWN = "unknown", "Provider outcome unknown"
        COMPLETE = "complete", "Paid"
        EXPIRED = "expired", "Confirmed expired and unpaid"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    shift = models.ForeignKey("client_profile.Shift", on_delete=models.SET_NULL, null=True,
                              related_name="fulfillment_checkouts")
    original_shift_id = models.PositiveBigIntegerField()
    actor = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name="fulfillment_checkouts")
    offer_ids = models.JSONField(default=list)
    parameters = models.JSONField(default=dict)
    parameter_hash = models.CharField(max_length=64)
    expected_amount_cents = models.PositiveIntegerField()
    state = models.CharField(max_length=16, choices=State.choices, default=State.PREPARED)
    stripe_session_id = models.CharField(max_length=255, null=True, blank=True, unique=True)
    checkout_url = models.TextField(blank=True)
    provider_expires_at = models.DateTimeField(null=True, blank=True)
    payment = models.OneToOneField(ShiftPayment, on_delete=models.PROTECT, null=True, blank=True,
                                  related_name="fulfillment_checkout")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [models.Index(fields=["original_shift_id", "state"], name="billing_checkout_shift_state")]


class FulfillmentReservation(models.Model):
    checkout = models.ForeignKey(FulfillmentCheckout, on_delete=models.PROTECT, related_name="reservations")
    occurrence_key = models.CharField(max_length=160)
    active = models.BooleanField(default=True)

    class Meta:
        indexes = [models.Index(fields=['occurrence_key', 'active'], name='billing_reservation_occ_active')]


class PostedTrialUsage(models.Model):
    """One consumed shift-day remains counted even if its assignment is cancelled."""
    pharmacy = models.ForeignKey('client_profile.Pharmacy', on_delete=models.CASCADE, related_name='posted_trial_usage')
    original_shift_id = models.PositiveBigIntegerField()
    work_date = models.DateField()
    confirmed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['pharmacy', 'original_shift_id', 'work_date'],
                                    name='billing_trial_shift_work_date'),
        ]
