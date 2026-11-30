"""Dry-run-first reconciliation of aged, unreferenced private chat objects."""
from datetime import timedelta

from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from chat.attachment_lifecycle import schedule_attachment_deletion
from chat.attachment_storage import ChatAttachmentStorage
from chat.models import Message


class Command(BaseCommand):
    help = 'Inventory private chat orphans; --apply records durable cleanup for objects at least 24 hours old.'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true')
        parser.add_argument('--older-than-hours', type=int, default=24)
        parser.add_argument('--limit', type=int, default=100)

    def handle(self, *args, **options):
        if options['older_than_hours'] < 24 or not 1 <= options['limit'] <= 1000:
            raise CommandError('Use a grace period of at least 24 hours and a limit from 1 to 1000.')
        cutoff = timezone.now() - timedelta(hours=options['older_than_hours'])
        found = 0
        try:
            for name, modified in ChatAttachmentStorage().iter_private_objects():
                if modified > cutoff or Message.objects.filter(attachment=name).exists():
                    continue
                found += 1
                if options['apply']:
                    schedule_attachment_deletion(name, reason='aged_orphan')
                if found >= options['limit']:
                    break
        except Exception as error:
            raise CommandError('Private storage inventory unavailable; no unverified objects were exposed.') from error
        action = 'Recorded cleanup' if options['apply'] else 'Dry run: eligible orphans'
        self.stdout.write(f'{action}: {found}. Referenced and recent objects retained.')
