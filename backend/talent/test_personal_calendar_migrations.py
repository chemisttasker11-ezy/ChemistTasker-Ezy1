"""Additive M16 tables preserve manual availability through a rollback rehearsal."""
from datetime import date, time

from django.contrib.auth import get_user_model
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase


class PersonalCalendarMigrationTests(TransactionTestCase):
    def test_forward_and_reverse_leave_existing_manual_availability_unchanged(self):
        user = get_user_model().objects.create_user(email='calendar-migration@example.test', password='synthetic', role='PHARMACIST')
        executor = MigrationExecutor(connection)
        latest = executor.loader.graph.leaf_nodes()
        previous = [('talent', '0014_useravailability_dates_off')]
        target = [('talent', '0016_personal_calendar')]
        try:
            executor.migrate(previous)
            old_apps = executor.loader.project_state(previous).apps
            saved = old_apps.get_model('talent', 'UserAvailability').objects.create(
                user_id=user.pk, date=date(2027, 1, 12), start_time=time(9), end_time=time(17),
                is_all_day=False, notes='Synthetic manual availability stays manual',
            )
            for migrations in [target, previous, target]:
                executor = MigrationExecutor(connection)
                executor.migrate(migrations)
                state = executor.loader.project_state(migrations).apps
                row = state.get_model('talent', 'UserAvailability').objects.get(pk=saved.pk)
                self.assertEqual(row.notes, 'Synthetic manual availability stays manual')
                self.assertEqual(row.start_time, time(9))
                self.assertFalse(row.is_all_day)
                if migrations == target:
                    self.assertEqual(state.get_model('talent', 'PersonalCalendarConnection').objects.count(), 0)
                    self.assertEqual(state.get_model('talent', 'PersonalCalendarBusyInterval').objects.count(), 0)
        finally:
            MigrationExecutor(connection).migrate(latest)
