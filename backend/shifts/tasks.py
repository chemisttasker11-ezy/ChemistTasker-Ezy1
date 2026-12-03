"""Shift-domain Celery entry points.

The old task name remains registered for one release so previously queued
messages cannot emit duplicate 12-hour reminders.
"""
from celery import shared_task
from django.utils import timezone


@shared_task(name='shifts.tasks.process_due_audience_escalations', queue='notifications')
def process_due_audience_escalations():
    from shifts.escalation import auto_escalate_due_shifts
    return auto_escalate_due_shifts(timezone.now())


@shared_task(name="client_profile.tasks.send_shift_reminders", queue="notifications")
def send_shift_reminders():
    """Compatibility no-op: decision 51 supersedes the former reminder."""
    return None


@shared_task(name="shifts.tasks.send_due_booking_reminders", queue="notifications")
def send_due_booking_reminders():
    from shifts.reminders import emit_due_booking_reminders
    return emit_due_booking_reminders()


@shared_task(name='shifts.tasks.send_due_unfilled_reminders', queue='notifications')
def send_due_unfilled_reminders():
    from shifts.unfilled_reminders import emit_due_unfilled_reminders
    return emit_due_unfilled_reminders()


@shared_task(name='shifts.tasks.deliver_pending_agreements', queue='email', max_retries=0)
def deliver_pending_agreements():
    from shifts.agreement_delivery import deliver_pending_agreements as deliver
    return deliver()


@shared_task(name='shifts.tasks.recover_clashing_intents', queue='notifications')
def recover_clashing_intents():
    from shifts.clashing_intents import recover_clashing_intents as recover
    return recover()


@shared_task(name='shifts.tasks.send_due_cancellation_support_reminders', queue='notifications')
def send_due_cancellation_support_reminders():
    from shifts.cancellation_notifications import emit_due_support_reminders, emit_pending_worker_request_notices
    return emit_pending_worker_request_notices() + emit_due_support_reminders()
