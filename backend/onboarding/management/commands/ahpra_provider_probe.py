"""Verify only the installed Scrapling SDK/browser using intercepted synthetic HTML."""
import json

from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = 'Launch the pinned Scrapling browser using synthetic HTML with external requests intercepted.'

    def handle(self, *args, **options):
        from onboarding.verification.scrapling import probe_runtime
        try:
            report = probe_runtime()
        except Exception:
            raise CommandError('Scrapling browser runtime unavailable. Install the pinned fetcher requirements and Chromium runtime.') from None
        self.stdout.write(json.dumps(report, sort_keys=True))
