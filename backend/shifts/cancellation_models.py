"""Durable cancellation cases owned by shifts, separate from live assignments.

No personal evidence is copied into public history. Nullable relations preserve
the decision and frozen money/occurrence facts when an account is anonymised.
"""
import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models


class BookingCancellation(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    shift = models.ForeignKey('client_profile.Shift', null=True, on_delete=models.SET_NULL,
                              related_name='cancellation_cases')
    pharmacy = models.ForeignKey('client_profile.Pharmacy', null=True, on_delete=models.SET_NULL)
    worker = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL,
                               related_name='booking_cancellation_cases')
    requested_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL,
                                     related_name='requested_booking_cancellations')
    original_actor_id = models.PositiveBigIntegerField()
    request_key = models.UUIDField()
    request_fingerprint = models.CharField(max_length=64)
    initiator = models.CharField(max_length=12, choices=[('worker', 'Worker'), ('pharmacy', 'Pharmacy')])
    kind = models.CharField(max_length=12, choices=[('cancel', 'Cancellation'), ('mutual', 'Mutual agreement'),
                                                   ('no_show', 'Reported no-show')])
    state = models.CharField(max_length=20, default='cancelled', choices=[
        ('awaiting_agreement', 'Awaiting the other party'), ('awaiting_approval', 'Awaiting pharmacy approval'),
        ('response_due', 'Worker response due'), ('cancelled', 'Cancelled'), ('disputed', 'Disputed'),
        ('resolved', 'Resolved'), ('declined', 'Declined'), ('withdrawn', 'Withdrawn by worker')])
    reason = models.TextField()
    snapshot = models.JSONField(default=dict)
    fee_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    fee_state = models.CharField(max_length=16, default='assessed', choices=[
        ('assessed', 'Assessed'), ('waived', 'Waived'), ('review', 'Support review needed')])
    incident_state = models.CharField(max_length=12, default='none', choices=[
        ('none', 'Does not qualify'), ('pending', 'Review pending'), ('counted', 'Qualifying incident'), ('waived', 'Waived')])
    public_origin = models.BooleanField(default=False)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    response_due_at = models.DateTimeField(null=True, blank=True)
    appeal_until = models.DateTimeField(null=True, blank=True)
    support_due_at = models.DateTimeField(null=True, blank=True)
    support_first_review_opened_at = models.DateTimeField(null=True, blank=True)
    support_first_review_due_at = models.DateTimeField(null=True, blank=True)
    support_first_reviewed_at = models.DateTimeField(null=True, blank=True)
    appeal_response_due_at = models.DateTimeField(null=True, blank=True)
    appeal_responded_at = models.DateTimeField(null=True, blank=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolution_summary = models.TextField(blank=True)
    platform_remedy = models.CharField(max_length=20, default='not_requested')
    invoice = models.OneToOneField('invoicing.Invoice', null=True, blank=True,
                                   on_delete=models.PROTECT, related_name='booking_cancellation')
    replacement_worker = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True,
                                           on_delete=models.SET_NULL, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        app_label = 'shifts'
        ordering = ['-created_at', '-pk']
        constraints = [models.UniqueConstraint(fields=['original_actor_id', 'request_key'], name='cancel_actor_request_key')]
        indexes = [models.Index(fields=['worker', 'incident_state', 'created_at'], name='cancel_reliability'),
                   models.Index(fields=['state', 'support_due_at'], name='cancel_support_due'),
                   models.Index(fields=['support_first_review_due_at'], name='cancel_first_review_due',
                                condition=models.Q(support_first_reviewed_at__isnull=True)),
                   models.Index(fields=['appeal_response_due_at'], name='cancel_appeal_answer_due',
                                condition=models.Q(appeal_responded_at__isnull=True))]


class CancellationOccurrence(models.Model):
    case = models.ForeignKey(BookingCancellation, on_delete=models.PROTECT, related_name='occurrences')
    assignment = models.ForeignKey('client_profile.ShiftSlotAssignment', null=True,
                                   on_delete=models.SET_NULL, related_name='cancellation_occurrences')
    original_assignment_id = models.PositiveBigIntegerField()
    # Declined proposals and withdrawn worker requests permit a later request.
    active = models.BooleanField(default=True)
    snapshot = models.JSONField()

    class Meta:
        app_label = 'shifts'
        constraints = [models.UniqueConstraint(fields=['original_assignment_id'], condition=models.Q(active=True),
                                               name='cancel_active_assignment')]


RELIABILITY_REVIEW_ACTIONS = ('reliability_review_referred', 'reliability_review_closed',
                              'reliability_review_recommended')


def is_payer_refund_remedy(value):
    return str(value or '').startswith('refund_')


def is_payer_refund_action(kind, after):
    """Refunds are between the platform and the payer; the booked worker is not a party (owner, 2026-12-09)."""
    return kind == 'provider_refund_recorded' or (
        kind == 'repost_settled' and is_payer_refund_remedy((after or {}).get('platform_remedy')))


class CancellationActionQuerySet(models.QuerySet):
    def participant_history(self):
        return self.exclude(kind__in=RELIABILITY_REVIEW_ACTIONS)

    def update(self, **kwargs):
        # Django's deletion collector clears a nullable actor FK. It must not
        # change the retained original identity, reason or decision snapshots.
        if kwargs and all(key in ('actor', 'actor_id') and value is None for key, value in kwargs.items()):
            return super().update(**kwargs)
        raise ValidationError('Cancellation action history cannot be rewritten.')

    def delete(self):
        raise ValidationError('Cancellation action history is permanent.')

    def _redact_private_evidence(self):
        """Only the audited retention service calls this one-way removal."""
        return super().update(private_evidence='')


class CancellationAction(models.Model):
    case = models.ForeignKey(BookingCancellation, on_delete=models.PROTECT, related_name='actions')
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    original_actor_id = models.PositiveBigIntegerField(null=True)
    request_key = models.UUIDField(default=uuid.uuid4)
    kind = models.CharField(max_length=32)
    summary = models.TextField()
    # Proof is never sent to the opposite party. Support-only API/admin access.
    private_evidence = models.TextField(blank=True)
    before = models.JSONField(default=dict)
    after = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)
    objects = CancellationActionQuerySet.as_manager()

    class Meta:
        app_label = 'shifts'
        ordering = ['created_at', 'pk']
        constraints = [models.UniqueConstraint(fields=['case', 'original_actor_id', 'request_key'],
                                               name='cancel_action_request_key')]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValidationError('Cancellation action history cannot be rewritten.')
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValidationError('Cancellation action history is permanent.')


class CancellationReplacementOccurrence(models.Model):
    """One immutable remaining window, separate from the original accepted work.

    Neither a retry nor another manager can create a competing window. The
    protected source and destination prevent removal of this financial link.
    """
    case = models.OneToOneField(BookingCancellation, on_delete=models.PROTECT,
                               related_name='replacement_occurrence')
    original_occurrence = models.OneToOneField(CancellationOccurrence, on_delete=models.PROTECT,
                                              related_name='replacement')
    slot = models.OneToOneField('client_profile.ShiftSlot', on_delete=models.PROTECT,
                               related_name='cancellation_replacement')
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    original_actor_id = models.PositiveBigIntegerField()
    request_key = models.UUIDField()
    snapshot = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)
    objects = CancellationActionQuerySet.as_manager()

    class Meta:
        app_label = 'shifts'

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValidationError('The prepared replacement window cannot be rewritten.')
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValidationError('The prepared replacement window is permanent.')
