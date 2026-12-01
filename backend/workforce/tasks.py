from celery import shared_task
from .leave_accrual_jobs import run_standalone_accrual_batch


@shared_task(ignore_result=True)
def post_due_standalone_leave_accruals(after_account_id=0):
    result = run_standalone_accrual_batch(after_account_id=after_account_id)
    if result['next_cursor'] is not None:
        post_due_standalone_leave_accruals.delay(result['next_cursor'])
    return result


@shared_task(ignore_result=True, queue='notifications')
def send_due_employment_expiry_reminders():
    from .employment_lifecycle import send_due_employment_expiry_reminders as send_due
    return send_due()


@shared_task(name='workforce.tasks.send_award_update_notices', queue='notifications', ignore_result=True)
def send_award_update_notices():
    from .award_updates import send_award_update_notices as send
    return send()


@shared_task(ignore_result=True, autoretry_for=(Exception,), retry_backoff=True, retry_jitter=True, max_retries=5)
def rebuild_timesheet_task(period_id: int, user_id: int):
    from .models import Timesheet
    from .timesheets import build_timesheet, ensure_period_timesheets
    from .models import TimesheetPeriod

    period = TimesheetPeriod.objects.get(pk=period_id)
    if period.status == TimesheetPeriod.Status.LOCKED:
        return {"status": "locked"}
    ensure_period_timesheets(period)
    timesheet = Timesheet.objects.filter(period=period, user_id=user_id).first()
    if not timesheet:
        return {"status": "not_applicable"}
    revision = build_timesheet(timesheet.pk)
    return {"status": "rebuilt", "timesheet_id": timesheet.pk, "revision": revision.revision_number}


@shared_task(ignore_result=True, autoretry_for=(Exception,), retry_backoff=True, retry_jitter=True, max_retries=5)
def rebuild_timesheet_period_task(period_id: int):
    from .timesheets import rebuild_period
    revisions = rebuild_period(period_id)
    return {"status": "rebuilt", "count": len(revisions)}
