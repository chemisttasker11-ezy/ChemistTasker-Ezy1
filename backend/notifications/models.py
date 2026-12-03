"""In-app notifications delivered to users (task, message, alert, work-note), with read state."""
from django.db import models
from datetime import time
from django.conf import settings
from django.utils import timezone


class NotificationQuerySet(models.QuerySet):
    def unread(self):
        return self.filter(read_at__isnull=True)


class Notification(models.Model):
    class Type(models.TextChoices):
        TASK = "task", "Task"
        MESSAGE = "message", "Message"
        ALERT = "alert", "Alert"
        WORK_NOTE = "work_note", "Work Note"


    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notifications",
    )
    type = models.CharField(max_length=32, choices=Type.choices, default=Type.TASK)
    title = models.CharField(max_length=255)
    body = models.TextField(blank=True)
    action_url = models.CharField(max_length=512, blank=True)
    payload = models.JSONField(default=dict, blank=True)
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    objects = NotificationQuerySet.as_manager()

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "read_at"]),
            models.Index(fields=["user", "created_at"]),
        ]

    def mark_read(self, commit: bool = True):
        if self.read_at:
            return False
        self.read_at = timezone.now()
        if commit:
            self.save(update_fields=["read_at"])
        return True

    def __str__(self):
        return f"Notification #{self.pk} to user {self.user_id} ({self.type})"


class NotificationPushPreference(models.Model):
    """User-scoped push transport preferences. Durable in-app notifications are never removed."""
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="push_preference")
    push_messages = models.BooleanField(default=True)
    push_tasks = models.BooleanField(default=True)
    push_work_notes = models.BooleanField(default=True)
    push_alerts = models.BooleanField(default=True)
    quiet_hours_enabled = models.BooleanField(default=False)
    quiet_start = models.TimeField(default=time(22, 0))
    quiet_end = models.TimeField(default=time(7, 0))
    time_zone = models.CharField(max_length=64, default="Australia/Brisbane")
    updated_at = models.DateTimeField(auto_now=True)

class AlertPreference(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='alert_preferences')
    category = models.CharField(max_length=32)
    app_enabled = models.BooleanField(default=True)
    email_enabled = models.BooleanField(default=True)
    event_overrides = models.JSONField(default=dict, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user', 'category'], name='unique_alert_preference')]


class AlertEvent(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='alert_events')
    event_key = models.CharField(max_length=200)
    kind = models.CharField(max_length=64)
    action_url = models.CharField(max_length=512, blank=True, default='')
    notification = models.OneToOneField(Notification, null=True, blank=True, on_delete=models.SET_NULL, related_name='alert_event')
    email_status = models.CharField(max_length=16, default='skipped')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user', 'event_key'], name='unique_alert_event_recipient')]


class ChatNotificationMute(models.Model):
    """Account-owned silence preference; a null conversation means all chat."""
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
                             related_name='chat_notification_mutes')
    conversation = models.ForeignKey('chat.Conversation', on_delete=models.CASCADE,
                                     null=True, blank=True, related_name='+')
    # A stored row with no deadline means until manually unmuted.
    muted_until = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['user', 'conversation'],
                                    condition=models.Q(conversation__isnull=False),
                                    name='uniq_chat_mute_user_room'),
            models.UniqueConstraint(fields=['user'],
                                    condition=models.Q(conversation__isnull=True),
                                    name='uniq_chat_mute_user_global'),
        ]
