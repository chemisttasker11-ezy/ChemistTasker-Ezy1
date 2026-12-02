"""Retry only email deliveries that have never been claimed by a sender."""
from celery import shared_task
from notifications.alerts import deliver_alert_email
from notifications.models import AlertEvent
from notifications.services import retry_notification_push


@shared_task
def deliver_pending_alert_emails():
    for event_id in AlertEvent.objects.filter(email_status='pending').values_list('pk', flat=True)[:100]:
        deliver_alert_email(event_id)


@shared_task
def deliver_alert_email_task(event_id):
    deliver_alert_email(event_id)


@shared_task(acks_late=False)
def retry_notification_push_task(notification_id, device_ids, retry_count):
    retry_notification_push(notification_id, device_ids, retry_count)

