"""Redacted provider/config inventory. It neither queues nor performs a lookup."""
import json

from django.core.management.base import BaseCommand, CommandError

from onboarding.verification.configuration import ahpra_provider_inventory


class Command(BaseCommand):
    help = 'Report implemented AHPRA routes and configuration without contacting a provider or printing secrets.'
    requires_system_checks = []

    def handle(self, *args, **options):
        report = ahpra_provider_inventory()
        self.stdout.write(json.dumps(report, indent=2, sort_keys=True))
        if not report['configuration_valid']:
            raise CommandError('AHPRA provider configuration is incomplete; no lookup or configuration change was performed.')
