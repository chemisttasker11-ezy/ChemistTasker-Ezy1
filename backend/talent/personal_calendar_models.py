"""Private device-calendar consent and busy intervals (GM-23-25 / decision 54)."""
from django.conf import settings
from django.db import models


class PersonalCalendarConnection(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    device_id = models.UUIDField()
    consent_id = models.UUIDField()
    export_enabled = models.BooleanField(default=False)
    import_enabled = models.BooleanField(default=False)
    revoked_at = models.DateTimeField(null=True)
    sequence = models.PositiveBigIntegerField(default=0)
    fingerprint = models.CharField(max_length=64, blank=True)
    window_start = models.DateTimeField(null=True)
    window_end = models.DateTimeField(null=True)
    synced_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user', 'device_id'], name='talent_calendar_user_device')]


class PersonalCalendarBusyInterval(models.Model):
    # Event IDs, titles, descriptions, calendar names, places and attendees never
    # enter this model. Devices merge overlapping intervals before upload.
    connection = models.ForeignKey(PersonalCalendarConnection, on_delete=models.CASCADE, related_name='busy_intervals')
    start_at = models.DateTimeField()
    end_at = models.DateTimeField()

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(end_at__gt=models.F('start_at')), name='talent_calendar_positive_interval'),
            models.UniqueConstraint(fields=['connection', 'start_at', 'end_at'], name='talent_calendar_unique_interval'),
        ]
        indexes = [models.Index(fields=['start_at', 'end_at'], name='talent_calendar_busy_time')]
