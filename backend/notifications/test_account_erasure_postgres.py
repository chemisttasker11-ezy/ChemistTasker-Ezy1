"""Real production erasure must win against delayed private inbox producers."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, connections, transaction
from django.test import TransactionTestCase
from django.utils import timezone

from client_profile.characterization_support import make_user
from notifications.alerts import deliver_alert_email, emit_alert
from notifications.models import AlertEvent, Notification
from notifications.services import deliver_created_notification, mark_notifications_read, notify_users
from users.lifecycle import finalize_account_deletion
from users.models import AccountLifecycle, User


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL inbox/erasure contention')
class NotificationErasurePostgresTests(TransactionTestCase):
    def setUp(self):
        super().setUp()
        self.user = make_user('OTHER_STAFF')
        for target in ('notifications.services._broadcast', 'notifications.services._send_expo_push',
                       'notifications.alerts.queue_alert_email', 'users.lifecycle.deliver_email_best_effort'):
            patcher = patch(target)
            patcher.start()
            self.addCleanup(patcher.stop)

    def erase(self):
        now = timezone.now()
        AccountLifecycle.objects.create(user=self.user, state='DELETION_PENDING',
            requested_at=now, deletion_due_at=now, intents_closed_at=now)
        self.assertTrue(finalize_account_deletion(self.user.pk, now=now))

    def assert_erasure_wins(self, producer, table):
        attempted = Event()
        def invoke():
            close_old_connections()
            def observe(execute, sql, params, many, context):
                if ((f'FROM "{User._meta.db_table}"' in sql and 'FOR NO KEY UPDATE' in sql)
                        or ('FOR KEY SHARE' in sql and f'FROM "{User._meta.db_table}"' in sql)
                        or f'INSERT INTO "{table}"' in sql):
                    attempted.set()
                return execute(sql, params, many, context)
            try:
                with connection.execute_wrapper(observe):
                    producer()
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=self.user.pk)
                future = pool.submit(invoke)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                self.erase()
            future.result(timeout=15)
        self.user.refresh_from_db()
        self.assertIsNotNone(self.user.deleted_at)
        self.assertFalse(Notification.objects.filter(user=self.user).exists())
        self.assertFalse(AlertEvent.objects.filter(user=self.user).exists())

    def test_notification_waiting_on_erasure_cannot_restore_private_inbox_data(self):
        self.assert_erasure_wins(lambda: notify_users([self.user.pk], title='Private old title',
            body='Private old message', payload={'personal': 'Private content'}), Notification._meta.db_table)

    def test_alert_waiting_on_erasure_cannot_restore_inbox_or_delivery_intent(self):
        self.assert_erasure_wins(lambda: emit_alert(event_key='synthetic-deletion-race',
            kind='offer_declined', recipient_ids=[self.user.pk]), AlertEvent._meta.db_table)

    def delivery_waits_for_erasure(self, deliver, *, claimed_event=None):
        attempted = Event()

        def invoke():
            close_old_connections()
            def observe(execute, sql, params, many, context):
                if f'FROM "{User._meta.db_table}"' in sql and ('FOR NO KEY UPDATE' in sql or 'FOR KEY SHARE' in sql):
                    attempted.set()
                return execute(sql, params, many, context)
            try:
                with connection.execute_wrapper(observe):
                    deliver()
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=self.user.pk)
                future = pool.submit(invoke)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                if claimed_event is not None:
                    # This independent connection sees the committed claim even
                    # while dispatch waits. A crash must not make SMTP retryable.
                    claimed_event.refresh_from_db()
                    self.assertEqual(claimed_event.email_status, 'uncertain')
                self.erase()
            future.result(timeout=15)

    def test_cached_notification_waiting_on_erasure_cannot_broadcast_or_push(self):
        cached = Notification.objects.create(user=self.user, title='Private cached title',
            body='Private cached message', payload={'private': 'old personal data'})
        with patch('notifications.services._broadcast') as broadcast, \
                patch('notifications.services._send_expo_push') as push:
            self.delivery_waits_for_erasure(lambda: deliver_created_notification(cached))
        self.assertFalse(any(call.args[1] in ('notification.created', 'notification.updated', 'notification.counter')
                             for call in broadcast.call_args_list))
        push.assert_not_called()
        self.assertFalse(Notification.objects.filter(pk=cached.pk).exists())

    def test_mark_read_waiting_on_erasure_cannot_broadcast_private_updates(self):
        notice = Notification.objects.create(user=self.user, title='Private title', body='Private read receipt')
        results = []
        with patch('notifications.services._broadcast') as broadcast:
            self.delivery_waits_for_erasure(lambda: results.append(mark_notifications_read(self.user, [notice.pk])))
        self.assertEqual(results, [0])
        self.assertFalse(any(call.args[1] in ('notification.updated', 'notification.counter')
                             for call in broadcast.call_args_list))

    def test_claimed_email_waiting_on_erasure_is_skipped_without_smtp(self):
        emit_alert(event_key='synthetic-email-erasure-race', kind='offer_declined',
                   recipient_ids=[self.user.pk])
        event = AlertEvent.objects.get(user=self.user)
        with patch('notifications.alerts.send_mail') as send:
            self.delivery_waits_for_erasure(lambda: deliver_alert_email(event.pk), claimed_event=event)
            deliver_alert_email(event.pk)
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'skipped')
        self.assertEqual(event.action_url, '')
        send.assert_not_called()

    def test_smtp_failure_keeps_independently_visible_uncertain_claim(self):
        emit_alert(event_key='synthetic-email-uncertain', kind='offer_declined',
                   recipient_ids=[self.user.pk])
        event = AlertEvent.objects.get(user=self.user)

        def read_claim():
            close_old_connections()
            try:
                return AlertEvent.objects.get(pk=event.pk).email_status
            finally:
                connections.close_all()

        observed_claims = []

        def smtp(*args, **kwargs):
            with ThreadPoolExecutor(max_workers=1) as pool:
                observed_claims.append(pool.submit(read_claim).result(timeout=5))
            raise TimeoutError('Synthetic ambiguous provider response')

        with patch('notifications.alerts.send_mail', side_effect=smtp) as send:
            deliver_alert_email(event.pk)
            deliver_alert_email(event.pk)
        self.assertEqual(send.call_count, 1)
        self.assertEqual(observed_claims, ['uncertain'])
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'uncertain')
