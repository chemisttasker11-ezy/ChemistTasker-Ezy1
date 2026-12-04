"""Separate-connection M8 contention tests; SQLite is not concurrency evidence."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.db import close_old_connections, connection, connections, transaction, DatabaseError
from django.test import TransactionTestCase

from client_profile.characterization_support import client_for
from shifts.booking_cancellation import cancellation_preview
from shifts.cancellation_models import BookingCancellation, CancellationAction
from shifts.models import Shift
from shifts.test_booking_cancellation import CancellationFixture


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL cancellation contention')
class CancellationConcurrencyTests(CancellationFixture, TransactionTestCase):
    def setUp(self):
        super().setUp()
        for target in ('notifications.alerts.queue_alert_email', 'notifications.alerts.deliver_created_notification'):
            mocker = patch(target)
            mocker.start()
            self.addCleanup(mocker.stop)
        preview = cancellation_preview(self.worker, shift_id=self.shift.pk, assignment_ids=[self.assignment.pk])
        self.payload = {'assignment_ids': [self.assignment.pk], 'preview_token': preview['preview_token'],
                        'reason': 'Unable to attend', 'request_key': str(uuid4())}

    def cancel_http(self, payload=None):
        return client_for(self.worker).post(f'/api/v1/shifts/{self.shift.pk}/cancellations/',
                                            payload or self.payload, format='json')

    def contended(self, action, entered):
        close_old_connections()
        table = f'FROM "{Shift._meta.db_table}"'
        def gate(execute, sql, params, many, context):
            if table in sql and 'FOR UPDATE' in sql:
                entered.set()
            return execute(sql, params, many, context)
        try:
            with connection.execute_wrapper(gate):
                result = action()
                return result.status_code, result.data
        finally:
            connections.close_all()

    def test_concurrent_identical_request_reuses_one_case_and_one_audit(self):
        entered = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                first = self.cancel_http()
                self.assertEqual(first.status_code, 201, first.data)
                future = pool.submit(self.contended, self.cancel_http, entered)
                self.assertTrue(entered.wait(5))
                self.assertFalse(future.done())
            status, data = future.result(timeout=15)
        self.assertEqual(status, 201, data)
        self.assertEqual(data['id'], first.data['id'])
        self.assertEqual(BookingCancellation.objects.count(), 1)
        self.assertEqual(CancellationAction.objects.count(), 1)

    def test_competing_distinct_request_cannot_cancel_same_occurrence_twice(self):
        entered = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                self.assertEqual(self.cancel_http().status_code, 201)
                future = pool.submit(self.contended,
                    lambda: self.cancel_http({**self.payload, 'request_key': str(uuid4())}), entered)
                self.assertTrue(entered.wait(5))
                self.assertFalse(future.done())
            status, _ = future.result(timeout=15)
        self.assertEqual(status, 400)
        self.assertEqual(BookingCancellation.objects.count(), 1)

    def test_current_account_revocation_is_rechecked_after_waiting_on_booking_lock(self):
        entered = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Shift.objects.select_for_update().get(pk=self.shift.pk)
                future = pool.submit(self.contended, self.cancel_http, entered)
                self.assertTrue(entered.wait(5))
                self.assertFalse(future.done())
                type(self.worker).objects.filter(pk=self.worker.pk).update(is_active=False)
            status, data = future.result(timeout=15)
        self.assertEqual(status, 403, data)
        self.assertFalse(BookingCancellation.objects.exists())
        self.assignment.refresh_from_db()
        self.assertIsNone(self.assignment.cover_released_at)

    def test_changed_accepted_terms_while_waiting_require_new_review(self):
        entered = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Shift.objects.select_for_update().get(pk=self.shift.pk)
                future = pool.submit(self.contended, self.cancel_http, entered)
                self.assertTrue(entered.wait(5))
                self.assignment.engagement_terms_snapshot['occurrences'][0]['agreed_rate'] = '70.00'
                self.assignment.save(update_fields=['engagement_terms_snapshot'])
            status, data = future.result(timeout=15)
        self.assertEqual(status, 400, data)
        self.assertIn('preview_token', data)
        self.assertFalse(BookingCancellation.objects.exists())

    def test_database_rejects_direct_action_rewrite_and_delete_but_allows_actor_anonymization(self):
        case = self.cancel(approve=False)
        action = case.actions.get()
        for statement in ('UPDATE shifts_cancellationaction SET summary = %s WHERE id = %s',
                          'DELETE FROM shifts_cancellationaction WHERE id = %s'):
            with self.assertRaises(DatabaseError), transaction.atomic(), connection.cursor() as cursor:
                cursor.execute(statement, ['Changed', action.pk] if statement.startswith('UPDATE') else [action.pk])
        with connection.cursor() as cursor:
            cursor.execute('UPDATE shifts_cancellationaction SET actor_id = NULL WHERE id = %s', [action.pk])
        action.refresh_from_db()
        self.assertIsNone(action.actor_id)
        self.assertEqual(action.original_actor_id, self.worker.pk)
        self.assertEqual(action.summary, 'A worker cancellation request was recorded for urgent manager review. The booking remains confirmed until pharmacy approval.')
