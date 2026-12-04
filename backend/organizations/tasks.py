"""Organization-owned delivery jobs carry identities, never prepared private mail."""
from celery import shared_task
from django.conf import settings


@shared_task(name='organizations.tasks.deliver_claim_email', queue='email',
             rate_limit=getattr(settings, 'EMAIL_TASK_RATE_LIMIT', '30/m'),
             autoretry_for=(Exception,), retry_backoff=True, retry_backoff_max=600,
             retry_jitter=True, max_retries=5)
def deliver_claim_email(claim_id, recipient_id, *, response=False):
    from organizations.claim_delivery import deliver_current_claim_email
    return deliver_current_claim_email(claim_id, recipient_id, response=response)
