"""Current proprietor nomination; each identity change receives a fresh row ID.

Old SMS codes and AHPRA jobs can never approve a replacement identity. This
record stores registration facts and consent, not identity documents.
"""
from django.conf import settings
from django.db import models
from django.utils import timezone


class PharmacyProprietor(models.Model):
    pharmacy = models.OneToOneField('client_profile.Pharmacy', on_delete=models.CASCADE,
                                   related_name='proprietor_record')
    nominated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL,
                                    related_name='+')
    matched_user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL,
                                    related_name='+')
    first_name = models.CharField(max_length=150)
    last_name = models.CharField(max_length=150)
    mobile_number = models.CharField(max_length=20)
    ahpra_number = models.CharField(max_length=20)
    self_nominated = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    confirmed_at = models.DateTimeField(null=True, blank=True)
    ahpra_verified = models.BooleanField(default=False)
    ahpra_verification_note = models.CharField(max_length=255, blank=True)
    ahpra_registration_type = models.CharField(max_length=100, null=True, blank=True)
    ahpra_registration_status = models.CharField(max_length=100, null=True, blank=True)
    ahpra_expiry_date = models.DateField(null=True, blank=True)
    ahpra_checked_at = models.DateTimeField(null=True, blank=True)
    ahpra_requested_at = models.DateTimeField(null=True, blank=True)
    sms_status = models.CharField(max_length=16, default='pending')
    sms_sent_at = models.DateTimeField(null=True, blank=True)
    sms_window_started_at = models.DateTimeField(null=True, blank=True)
    sms_send_count = models.PositiveSmallIntegerField(default=0)
    otp_digest = models.CharField(max_length=256, blank=True)
    otp_created_at = models.DateTimeField(null=True, blank=True)
    otp_failed_attempts = models.PositiveSmallIntegerField(default=0)
    otp_locked_until = models.DateTimeField(null=True, blank=True)

    @property
    def role(self):
        return 'PHARMACIST'

    @property
    def has_current_registration(self):
        return bool(self.ahpra_verified and self.ahpra_expiry_date
                    and self.ahpra_expiry_date >= timezone.localdate()
                    and (self.ahpra_registration_type or '').lower() == 'general'
                    and (self.ahpra_registration_status or '').lower() == 'registered')

    @property
    def is_verified(self):
        return bool(self.confirmed_at and self.has_current_registration)

    class Meta:
        app_label = 'client_profile'

