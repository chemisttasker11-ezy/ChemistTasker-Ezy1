"""Erase the account's private inbox while retaining minimal replay identities."""
from notifications.models import (AlertEvent, AlertPreference, ChatNotificationMute,
                                  Notification, NotificationPushPreference)


def erase_private_account_data(user):
    Notification.objects.filter(user_id=user.pk).delete()
    AlertEvent.objects.filter(user_id=user.pk).update(action_url='', email_status='skipped')
    for model in (NotificationPushPreference, AlertPreference, ChatNotificationMute):
        model.objects.filter(user_id=user.pk).delete()
