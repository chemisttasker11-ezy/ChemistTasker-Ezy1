from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Event
from unittest import skipUnless
from uuid import uuid4

from django.db import close_old_connections, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase, override_settings
from rest_framework.exceptions import ValidationError

from shifts.booking_cancellation import record_first_support_review
from shifts.test_booking_cancellation import CancellationFixture


@skipUnless(connection.vendor == 'postgresql', 'Requires PostgreSQL migration replay')
@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class CancellationSupportClockMigrationTests(CancellationFixture, TransactionTestCase):
    def test_populated_upgrade_does_not_invent_deadlines_or_change_existing_history(self):
        case = self.cancel(actor=self.owner)
        legacy_due = self.now + timedelta(days=3)
        response_due = self.now + timedelta(hours=48)
        old_target = ('shifts', '0006_cancellation_replacement_occurrence')
        executor = MigrationExecutor(connection)
        original_targets = executor.loader.graph.leaf_nodes()
        old_actions = list(case.actions.values('id', 'summary', 'before', 'after'))
        try:
            executor.migrate([old_target])
            old = executor.loader.project_state([old_target]).apps.get_model('shifts', 'BookingCancellation')
            old.objects.filter(pk=case.pk).update(support_due_at=legacy_due, response_due_at=response_due)
        finally:
            MigrationExecutor(connection).migrate(original_targets)

        after = type(case).objects.get(pk=case.pk)
        self.assertEqual(after.support_due_at, legacy_due)
        self.assertEqual(after.response_due_at, response_due)
        self.assertEqual(after.appeal_until, case.appeal_until)
        self.assertEqual(list(after.actions.values('id', 'summary', 'before', 'after')), old_actions)
        self.assertEqual(after.snapshot, case.snapshot)
        for field in ('support_first_review_opened_at', 'support_first_review_due_at',
                      'support_first_reviewed_at', 'appeal_response_due_at', 'appeal_responded_at'):
            self.assertIsNone(getattr(after, field))


@skipUnless(connection.vendor == 'postgresql', 'Requires real row-level concurrency')
@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class CancellationSupportReviewConcurrencyTests(CancellationFixture, TransactionTestCase):
    def test_first_review_timestamp_and_action_cannot_be_replaced_after_lock_wait(self):
        case = self.cancel()
        entered = Event()

        def later_review():
            close_old_connections()
            try:
                entered.set()
                record_first_support_review(self.support, case_id=case.pk, summary='A later review.',
                                            request_key=uuid4(), now=self.now + timedelta(minutes=2))
            except ValidationError as error:
                return str(error.detail)
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                first = record_first_support_review(self.support, case_id=case.pk, summary='First reviewed.',
                                                    request_key=uuid4(), now=self.now)
                future = pool.submit(later_review)
                self.assertTrue(entered.wait(5))
            self.assertIn('no outstanding first support review', future.result(timeout=15))

        case.refresh_from_db()
        self.assertEqual(case.support_first_reviewed_at, first.support_first_reviewed_at)
        self.assertEqual(case.actions.filter(kind='support_first_review').count(), 1)
