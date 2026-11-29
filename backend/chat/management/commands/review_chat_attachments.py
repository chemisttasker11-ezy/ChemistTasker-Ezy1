"""Inventory or migrate legacy chat attachments, retaining message history."""
import os
from django.conf import settings
from django.core.files import File
from django.core.files.storage import storages
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Q
from rest_framework.exceptions import ValidationError
from chat.models import Message
from chat.attachment_security import AttachmentScanUnavailable, validate_chat_attachments
from chat.attachment_storage import PRIVATE_PREFIX


class Command(BaseCommand):
    help = 'Inventory unverified chat files; --apply scans and migrates them to private storage.'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true')
        parser.add_argument('--limit', type=int, default=100)
        parser.add_argument('--after-id', type=int, default=0)

    def handle(self, *args, **options):
        limit = options['limit']
        if not 1 <= limit <= 1000:
            raise CommandError('Limit must be between 1 and 1000.')
        rows = Message.objects.filter(is_deleted=False, pk__gt=options['after_id']).exclude(
            Q(attachment__isnull=True) | Q(attachment='') | Q(attachment_scan_state='rejected'),
        ).exclude(attachment__startswith=PRIVATE_PREFIX, attachment_scan_state='clean').order_by('pk')
        ids = list(rows.values_list('pk', flat=True)[:limit])
        self.stdout.write(f'Pending in selected batch: {len(ids)}. Total remaining: {rows.count()}')
        if not options['apply']:
            return
        if settings.USE_AZURE_STORAGE:
            # Existing raw cloud objects must not be publicly accessible while
            # legacy migration is in progress, including rejected files.
            try:
                if storages['default'].client.get_container_properties().get('public_access'):
                    raise CommandError('Disable anonymous access to the legacy container before applying.')
            except CommandError:
                raise
            except Exception:
                raise CommandError('Cannot verify legacy container privacy.') from None
        counts = {'clean': 0, 'rejected': 0, 'skipped': 0}
        for pk in ids:
            try:
                status = self.review_one(pk)
            except AttachmentScanUnavailable:
                raise CommandError('Scanner/private storage unavailable; resume after the last completed ID.') from None
            except OSError:
                raise CommandError('Storage unavailable; no unverified file was released.') from None
            counts[status] += 1
        self.stdout.write(f'Completed: {counts}; last ID: {ids[-1] if ids else options["after_id"]}')

    @transaction.atomic
    def review_one(self, pk):
        message = Message.objects.select_for_update().filter(pk=pk, is_deleted=False).first()
        if not message or not message.attachment or message.attachment_scan_state == 'rejected':
            return 'skipped'
        old_name = message.attachment.name
        if old_name.startswith(PRIVATE_PREFIX) and message.attachment_scan_state == 'clean':
            return 'skipped'
        storage = message.attachment.storage
        new_name = None
        try:
            with storage.open(old_name, 'rb') as source:
                file = File(source, name=os.path.basename(message.attachment_filename or old_name))
                try:
                    validate_chat_attachments([file])
                except ValidationError:
                    # Keep the legacy reference and evidence, but never expose it
                    # through the API. Admin inventory handles rejected copies.
                    message.attachment_scan_state = 'rejected'
                    message.save(update_fields=['attachment_scan_state'])
                    return 'rejected'
                if not old_name.startswith(PRIVATE_PREFIX):
                    message.attachment.save(file.name, file, save=False)
                    new_name = message.attachment.name
                message.attachment_scan_state = 'clean'
                message.save(update_fields=['attachment', 'attachment_scan_state'])
        except Exception:
            if new_name and new_name != old_name:
                try:
                    storage.delete(new_name)
                except Exception:
                    pass
            raise
        if new_name and new_name != old_name:
            # Only remove the duplicate after the row commits to the clean copy.
            transaction.on_commit(lambda: storage.delete(old_name), robust=True)
        return 'clean'
