"""A manager's optional conditions for one unconfirmed offer, with revision history."""
from django.conf import settings
from django.db import models


class ShiftOfferRequirementRevision(models.Model):
    offer = models.ForeignKey('client_profile.ShiftOffer', on_delete=models.CASCADE,
                              related_name='requirement_revisions')
    version = models.PositiveIntegerField()
    request_id = models.UUIDField()
    requested_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL,
                                     related_name='requested_offer_requirements')
    worker = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
                               related_name='received_offer_requirements')
    requirements = models.JSONField(default=list)
    created_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    declined_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        app_label = 'client_profile'
        constraints = [
            models.UniqueConstraint(fields=['offer', 'version'], name='offer_requirement_version'),
            models.UniqueConstraint(fields=['offer', 'request_id'], name='offer_requirement_request'),
        ]

