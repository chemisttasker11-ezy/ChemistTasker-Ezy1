from django.apps import AppConfig


class NotificationsConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'notifications'
    verbose_name = 'Notifications'

    def ready(self):
        from shifts import events
        from notifications.receivers import receive_booking_alert
        signal = getattr(events, 'booking_alert', None)
        if signal is not None:
            signal.connect(receive_booking_alert, dispatch_uid='notifications.booking_alert', weak=False)
