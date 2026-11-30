from celery import shared_task


@shared_task
def recover_account_deletions():
    from users.lifecycle import process_due_account_deletions
    return process_due_account_deletions()
