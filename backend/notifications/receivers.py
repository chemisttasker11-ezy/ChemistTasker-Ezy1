"""Composition callbacks into the existing durable alert catalogue."""
from notifications.alerts import emit_alert, emit_alert_for_current_recipients, emit_financial_alert


def receive_booking_alert(sender, *, event_key, kind, recipient_ids, action_url='', **kwargs):
    emit_alert(event_key=event_key, kind=kind, recipient_ids=recipient_ids, action_url=action_url)


def receive_current_booking_alert(sender, *, event_key, kind, recipient_ids, action_url='', **kwargs):
    emit_alert_for_current_recipients(event_key=event_key, kind=kind, recipient_ids=recipient_ids, action_url=action_url)


def receive_financial_alert(sender, *, event_key, kind, recipient_ids, action_url='', **kwargs):
    emit_financial_alert(event_key=event_key, kind=kind, recipient_ids=recipient_ids, action_url=action_url)


def receive_current_recipient_alert(sender, *, event_key, kind, recipient_ids, action_url='', **kwargs):
    emit_alert_for_current_recipients(event_key=event_key, kind=kind, recipient_ids=recipient_ids, action_url=action_url)
