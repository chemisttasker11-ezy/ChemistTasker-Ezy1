from unittest.mock import Mock

from django.db.migrations.exceptions import IrreversibleError
from django.db.migrations.loader import MigrationLoader
from django.test import SimpleTestCase


class RollbackGuardTests(SimpleTestCase):
    def test_old_uniqueness_constraints_are_rejected_before_schema_changes(self):
        loader = MigrationLoader(None)
        for app, name, reason in (
            ('worker_finance', '0009_invoice_reminder_delivery', 'can share an invoice version'),
            ('billing', '0006_competing_checkout_reservations', 'can share an occurrence'),
        ):
            with self.subTest(migration=name):
                migration = loader.get_migration(app, name)
                state = loader.project_state([(app, name)], at_end=False)
                schema_editor = Mock(atomic_migration=True)
                with self.assertRaisesMessage(IrreversibleError, reason):
                    migration.unapply(state, schema_editor)
                self.assertEqual(schema_editor.mock_calls, [])
