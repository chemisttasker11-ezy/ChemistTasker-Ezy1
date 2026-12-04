"""Single cancellation-bound command for the approved first bundle reduction."""
from uuid import uuid4

from django.db import models


class BookingCancellationRefund(models.Model):
    class State(models.TextChoices):
        PREPARED = 'prepared', 'Prepared'
        UNKNOWN = 'unknown', 'Provider outcome unknown'
        SUBMITTED = 'submitted', 'Awaiting provider settlement'
        SUCCEEDED = 'succeeded', 'Verified provider settlement'
        REVIEW = 'review', 'Support review'
        NOT_REFUNDED = 'not_refunded', 'Definitively not refunded'

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    case = models.OneToOneField('shifts.BookingCancellation', on_delete=models.PROTECT,
                                related_name='bundle_refund')
    checkout = models.OneToOneField('billing.FulfillmentCheckout', on_delete=models.PROTECT,
                                    related_name='bundle_refund')
    payment_intent = models.CharField(max_length=255)
    provider_mode = models.CharField(max_length=8)
    amount_cents = models.PositiveIntegerField()
    original_dates = models.JSONField()
    cancelled_date = models.DateField()
    state = models.CharField(max_length=16, choices=State.choices, default=State.PREPARED)
    stripe_refund_id = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(amount_cents__gt=0), name='billing_bundle_refund_positive'),
            models.UniqueConstraint(fields=['stripe_refund_id'], condition=~models.Q(stripe_refund_id=''),
                                    name='billing_bundle_refund_provider'),
        ]
