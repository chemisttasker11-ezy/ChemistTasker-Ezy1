"""Upgrade the two prior production migration states without changing existing availability/bookings."""
from datetime import timedelta
from uuid import uuid4

from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase
from django.utils import timezone

from client_profile.characterization_support import make_assignment, make_owner_with_pharmacy, make_user


class OfflineEvidenceMigrationTests(TransactionTestCase):
    def test_upgrade_preserves_existing_data_and_adds_receipts_and_private_evidence(self):
        executor = MigrationExecutor(connection)
        leaves = executor.loader.graph.leaf_nodes()
        previous = [('talent', '0009_explorerpost_availability_confirmed_at'),
                    ('attendance', '0007_unbooked_locum_cover')]
        executor.migrate(previous)
        try:
            previous_apps = executor.loader.project_state(previous).apps
            availability_model = previous_apps.get_model('talent', 'UserAvailability')
            user = make_user('PHARMACIST')
            owner, pharmacy = make_owner_with_pharmacy()
            day = timezone.localdate() + timedelta(days=3)
            _, _, assignment = make_assignment(pharmacy, owner, user, day)
            row = availability_model.objects.create(user_id=user.pk, date=day, start_time='09:00', end_time='17:00', notes='existing private availability')
            version = row.updated_at
            executor = MigrationExecutor(connection)
            executor.migrate(leaves)
            apps = executor.loader.project_state(leaves).apps
            availability = apps.get_model('talent', 'UserAvailability').objects.get(pk=row.pk)
            booked = apps.get_model('client_profile', 'ShiftSlotAssignment').objects.get(pk=assignment.pk)
            self.assertEqual((availability.notes, availability.updated_at), ('existing private availability', version))
            self.assertEqual(booked.user_id, user.pk)
            receipt = apps.get_model('talent', 'AvailabilityOfflineChange').objects.create(
                user_id=user.pk, request_id=uuid4(), fingerprint='a' * 64, result={'operation': 'update', 'id': row.pk})
            self.assertIsNotNone(receipt.received_at)
            evidence = apps.get_model('attendance', 'WorkerShiftEvidence')
            self.assertEqual(evidence.objects.count(), 0)
            self.assertIn('observed_at', {field.name for field in evidence._meta.fields})
            self.assertIn('received_at', {field.name for field in evidence._meta.fields})
        finally:
            MigrationExecutor(connection).migrate(leaves)
