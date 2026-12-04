"""Reasoned history for pending intent closed by a confirmed booking elsewhere."""
from django.conf import settings
from django.db import models


class ShiftOpportunityClosure(models.Model):
    class Kind(models.TextChoices):
        INTEREST = 'INTEREST', 'Application'
        OFFER = 'OFFER', 'Offer'

    intent_kind = models.CharField(max_length=10, choices=Kind.choices)
    intent_reference = models.PositiveBigIntegerField()
    shift = models.ForeignKey('client_profile.Shift', null=True, on_delete=models.SET_NULL,
                              related_name='opportunity_closures')
    shift_reference = models.PositiveBigIntegerField()
    pharmacy_reference = models.PositiveBigIntegerField()
    worker = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
                               related_name='opportunity_closures')
    confirmed_assignment_reference = models.PositiveBigIntegerField()
    selected_occurrence_ids = models.JSONField(default=list)
    overlapping_occurrence_ids = models.JSONField(default=list)
    reason = models.CharField(max_length=80, default='CONFIRMED_OVERLAPPING_BOOKING')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = 'client_profile'
        constraints = [models.UniqueConstraint(fields=['intent_kind', 'intent_reference'],
                                               name='shift_intent_closure_unique')]
