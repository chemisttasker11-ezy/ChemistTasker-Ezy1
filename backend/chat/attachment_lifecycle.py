"""Keep private objects and database references consistent across failures."""
from contextlib import contextmanager
import logging
from pathlib import PurePosixPath

from django.db import transaction
from django.utils import timezone

from chat.attachment_storage import ChatAttachmentStorage, PRIVATE_PREFIX
from chat.models import AttachmentDeletion, Message

log = logging.getLogger(__name__)


def _valid_chat_key(name):
    return (isinstance(name, str) and name.startswith((PRIVATE_PREFIX, 'chat/'))
            and len(name) <= 1024 and '\\' not in name
            and not any(ord(char) < 32 for char in name)
            and '..' not in PurePosixPath(name).parts)


def schedule_attachment_deletion(name, *, reason):
    if not _valid_chat_key(name):
        raise ValueError('Cleanup requires a chat storage key')
    receipt, _ = AttachmentDeletion.objects.get_or_create(object_name=name, defaults={'reason': reason})
    if receipt.completed_at is None:
        transaction.on_commit(lambda: process_attachment_deletion(receipt.pk), robust=True)
    return receipt


@transaction.atomic
def process_attachment_deletion(receipt_id):
    receipt = AttachmentDeletion.objects.select_for_update().filter(pk=receipt_id, completed_at__isnull=True).first()
    if receipt is None:
        return False
    # Retained/rejected history and any shared legacy references are protected.
    if Message.objects.filter(attachment=receipt.object_name).exists():
        return False
    receipt.attempts += 1
    try:
        ChatAttachmentStorage().delete(receipt.object_name)
    except Exception as error:
        log.warning('Chat attachment deletion deferred (%s)', type(error).__name__)
        receipt.last_error_code = 'storage_delete_failed'
    else:
        receipt.completed_at = timezone.now()
        receipt.last_error_code = ''
    receipt.save(update_fields=['attempts', 'completed_at', 'last_error_code'])
    return receipt.completed_at is not None


@contextmanager
def attachment_transaction():
    """Track successful storage writes through the transaction owned by a writer.

The caller registers each saved name before inserting its message. Cleanup
intent is recorded only after rollback, so a later serializer/read-position
failure cannot roll the intent back with the unpublished message. Production
    writers do not use an outer transaction; an enclosing caller rollback or
    process death is covered by the aged private-object inventory.
"""
    names = []
    try:
        with transaction.atomic():
            yield names
    except Exception:
        for name in names:
            try:
                receipt = schedule_attachment_deletion(name, reason='upload_rollback')
                # A surrounding transaction may defer the callback. An
                # unreferenced, never-published object can be removed now.
                process_attachment_deletion(receipt.pk)
            except Exception as error:
                # A database outage can also prevent recording the intent. The
                # private-only orphan inventory covers this crash window.
                log.error('Chat rollback cleanup deferred to inventory (%s)', type(error).__name__)
        raise
