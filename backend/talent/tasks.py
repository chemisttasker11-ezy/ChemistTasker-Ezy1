from celery import shared_task
from talent.receipt_cleanup import cleanup_pitch_receipts


@shared_task(name='talent.tasks.cleanup_expired_pitch_receipts')
def cleanup_expired_pitch_receipts():
    return cleanup_pitch_receipts()


@shared_task(name='talent.tasks.send_due_talent_reminders')
def send_due_talent_reminders():
    from talent.renewals import send_due_talent_reminders as send_reminders
    return send_reminders()
