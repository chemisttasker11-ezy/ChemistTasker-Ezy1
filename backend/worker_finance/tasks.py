"""Scheduled finance work; all invoice email outcomes use durable delivery rows."""
import logging

from celery import shared_task
from django.db.models import F
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .models import Delivery
from .reminders import AUTOMATIC_DELAY, deliver_reminder, reserve_reminder


logger = logging.getLogger(__name__)


@shared_task(name='worker_finance.tasks.send_due_invoice_reminders', queue='email', max_retries=0)
def send_due_invoice_reminders():
    now = timezone.now()
    due = Delivery.objects.filter(
        purpose='invoice', status='sent', sent_at__lte=now - AUTOMATIC_DELAY,
        invoice__version=F('version'), invoice__voided_at__isnull=True,
        invoice__user__is_active=True,
    ).exclude(invoice__status='paid').exclude(invoice__user__role='EXPLORER')
    results = {'sent': 0, 'skipped': 0, 'failed': 0, 'uncertain': 0, 'cancelled': 0}
    for invoice_id, version in due.values_list('invoice_id', 'version').iterator(chunk_size=100):
        try:
            delivery, created = reserve_reminder(invoice_id=invoice_id, version=version,
                                                request_key='', automatic=True, now=now)
            if not created:
                results['skipped'] += 1
                continue
            outcome = deliver_reminder(delivery.pk)
            results[outcome if outcome in results else 'skipped'] += 1
        except ValidationError:
            results['skipped'] += 1
        except Exception:
            logger.exception('Automatic invoice reminder failed for invoice %s', invoice_id)
            results['failed'] += 1
    return results
