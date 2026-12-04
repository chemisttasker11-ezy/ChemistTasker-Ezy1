"""Compatibility entry point for already queued mention jobs.

New posts commit their AlertEvent in the same transaction as the mention. Old
jobs may safely create that receipt once, then use M14's atomic delivery claim.
"""
from celery import shared_task


@shared_task(name="pharmacy_hub.tasks.deliver_tag_email", queue="email")
def deliver_tag_email(post_id, user_id):
    from notifications.alerts import deliver_alert_email
    from notifications.models import AlertEvent
    from pharmacy_hub.models import PharmacyHubPost
    from pharmacy_hub.tag_alerts import emit_tag_alerts

    post = PharmacyHubPost.objects.filter(pk=post_id, deleted_at__isnull=True).first()
    if post is None:
        return False
    emit_tag_alerts(post, post.tagged_members.filter(user_id=user_id))
    events = AlertEvent.objects.filter(
        kind='hub_tag', user_id=user_id, event_key__startswith=f'hub-tag:{post.pk}:',
        email_status='pending',
    )
    sent = False
    for event in events:
        deliver_alert_email(event.pk)
        event.refresh_from_db(fields=['email_status'])
        sent = sent or event.email_status == 'sent'
    return sent
