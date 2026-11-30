"""PostgreSQL serialization and data-preserving history migration rehearsal."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

from django.contrib import admin
from django.contrib.auth import get_user_model
from django.db import close_old_connections, connection
from django.db.migrations.executor import MigrationExecutor
from django.db.migrations.exceptions import IrreversibleError
from django.test import RequestFactory, TransactionTestCase

from support.admin_history import AdminRecordChanged, model_version
from support.models import AdminAction, DomainAction
from users.admin import UserAdmin


class ConcurrentAdministrationTests(TransactionTestCase):
    def test_two_reviewers_cannot_overwrite_one_another_or_record_fabricated_before_state(self):
        self.assertEqual(connection.vendor, 'postgresql')
        actor = get_user_model().objects.create_superuser(email='concurrent-admin@example.test', password='synthetic', role='OWNER')
        subject = get_user_model().objects.create_user(email='concurrent-subject@example.test', password='synthetic', role='PHARMACIST')
        gate = Barrier(2)

        def apply(name):
            close_old_connections()
            try:
                worker = get_user_model().objects.get(pk=subject.pk)
                request = RequestFactory().post('/admin/')
                request.user = get_user_model().objects.get(pk=actor.pk)
                model_admin = UserAdmin(get_user_model(), admin.site)
                form = model_admin.get_form(request, worker)({'username': name, 'first_name': '', 'last_name': '',
                    'history_reason': 'SUPPORT_CORRECTION', 'history_version': model_version(worker)}, instance=worker)
                if not form.is_valid():
                    raise AssertionError(form.errors)
                gate.wait(timeout=10)
                try:
                    model_admin.save_model(request, form.save(commit=False), form, True)
                    return 'saved'
                except AdminRecordChanged:
                    return 'stale'
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(apply, ('first', 'second')))
        self.assertCountEqual(outcomes, ['saved', 'stale'])
        subject.refresh_from_db()
        self.assertIn(subject.username, ('first', 'second'))
        self.assertEqual(DomainAction.objects.count(), 1)
        self.assertEqual(DomainAction.objects.get().changed_fields, ['username'])


class DomainHistoryMigrationTests(TransactionTestCase):
    def test_forward_reverse_preserves_generic_history_and_nonempty_domain_history_blocks_destructive_rollback(self):
        self.assertEqual(connection.vendor, 'postgresql')
        generic = AdminAction.objects.create(actor_reference='12', operation='synthetic', response_status=200)
        executor = MigrationExecutor(connection)
        latest = executor.loader.graph.leaf_nodes()
        previous = [('support', '0002_admin_action_selection')]
        current = [('support', '0003_domain_action')]
        try:
            executor.migrate(previous)
            self.assertTrue(AdminAction.objects.filter(pk=generic.pk).exists())
            MigrationExecutor(connection).migrate(current)
            self.assertTrue(AdminAction.objects.filter(pk=generic.pk).exists())
            row = DomainAction.objects.create(event_key='synthetic:kept', actor_reference='12', category='account',
                operation='synthetic', reason_code='USER_REQUEST', target_type='users.User', target_reference='13',
                subject_references=['13'], before={}, after={})
            with self.assertRaisesMessage(IrreversibleError, 'Keep permanent domain history'):
                MigrationExecutor(connection).migrate(previous)
            self.assertTrue(DomainAction.objects.filter(pk=row.pk).exists())
            self.assertTrue(AdminAction.objects.filter(pk=generic.pk).exists())
        finally:
            MigrationExecutor(connection).migrate(latest)
