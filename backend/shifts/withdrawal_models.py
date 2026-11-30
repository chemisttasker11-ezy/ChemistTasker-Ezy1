"""Manager withdrawal audit, retained when an unfilled posting is later removed."""
from uuid import uuid4

from django.conf import settings
from django.db import models


class ShiftOfferWithdrawal(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    offer = models.OneToOneField('client_profile.ShiftOffer', null=True, on_delete=models.SET_NULL,
                                 related_name='manager_withdrawal')
    offer_reference = models.PositiveBigIntegerField(unique=True)
    shift_reference = models.PositiveBigIntegerField()
    pharmacy_reference = models.PositiveBigIntegerField()
    worker = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
                               related_name='received_offer_withdrawals')
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL,
                              related_name='issued_offer_withdrawals')
    reason = models.CharField(max_length=2000)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = 'client_profile'
