import json

from django.core.management.base import BaseCommand
from django.utils import timezone

from billing.financial_retention_report import recorded_payment_creation_age_report


class Command(BaseCommand):
    help = 'Report nominal creation ages of recorded payments. Does not assess or authorize disposal.'
    requires_migrations_checks = True

    def handle(self, *args, **options):
        report = recorded_payment_creation_age_report(as_of=timezone.now())
        self.stdout.write(json.dumps(report, sort_keys=True))
