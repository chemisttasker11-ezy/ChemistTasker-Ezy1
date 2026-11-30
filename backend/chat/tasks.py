"""Retry known cleanup intents; a scanner/storage outage never exposes a file."""
from celery import shared_task

from chat.attachment_lifecycle import process_attachment_deletion
from chat.models import AttachmentDeletion


@shared_task
def retry_attachment_deletions():
    ids = AttachmentDeletion.objects.filter(completed_at__isnull=True).order_by('created_at').values_list('pk', flat=True)[:100]
    for receipt_id in ids:
        process_attachment_deletion(receipt_id)
