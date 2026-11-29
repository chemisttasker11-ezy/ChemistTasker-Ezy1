"""Connect the optional shift-owned alert signal after both domains are installed."""
from notifications.alerts import emit_alert


def receive_booking_alert(sender, *, event_key, kind, recipient_ids, action_url='', **kwargs):
    emit_alert(event_key=event_key, kind=kind, recipient_ids=recipient_ids, action_url=action_url)
