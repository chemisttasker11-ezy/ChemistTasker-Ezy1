"""Independent transports must not suppress push, another recipient, or durable business state."""
from datetime import timedelta
from types import SimpleNamespace
from unittest import mock

from django.db import DatabaseError, transaction
from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import make_user
from notifications.models import Notification
from notifications.services import _send_expo_push, notify_users, retry_notification_push
from users.models import DeviceToken


class NotificationDeliveryIsolationTests(TestCase):
    def setUp(self):
        self.users = [make_user("PHARMACIST") for _ in range(2)]
        for i, user in enumerate(self.users):
            DeviceToken.objects.create(user=user, platform="android", token=f"ExponentPushToken[test-{i}]")

    def test_created_broadcast_failure_does_not_suppress_counter_push_or_next_recipient(self):
        def broadcast(user_id, event, payload):
            if event == "notification.created":
                raise RuntimeError("socket offline")
        with mock.patch("notifications.services._broadcast", side_effect=broadcast) as events, mock.patch(
            "notifications.services._send_expo_push",
        ) as push:
            notify_users([u.pk for u in self.users], title="Confirmed", payload={"shift_id": 7})
        self.assertEqual(Notification.objects.count(), 2)
        self.assertEqual(push.call_count, 2)
        self.assertEqual(sum(c.args[1] == "notification.counter" for c in events.call_args_list), 2)

    def test_counter_broadcast_failure_does_not_suppress_push(self):
        def broadcast(user_id, event, payload):
            if event == "notification.counter":
                raise RuntimeError("counter offline")
        with mock.patch("notifications.services._broadcast", side_effect=broadcast), mock.patch(
            "notifications.services._send_expo_push",
        ) as push:
            notify_users([self.users[0].pk], title="Confirmed")
        push.assert_called_once()
        self.assertEqual(Notification.objects.count(), 1)

    def test_push_network_failure_does_not_suppress_next_recipient(self):
        with mock.patch("notifications.services._broadcast") as events, mock.patch(
            "notifications.services.requests.post", side_effect=RuntimeError("push offline"),
        ) as push:
            notify_users([u.pk for u in self.users], title="Confirmed")
        self.assertEqual(push.call_count, 2)
        self.assertEqual(events.call_count, 4)
        self.assertEqual(Notification.objects.count(), 2)

    def test_expo_http_and_ticket_failure_are_observed_without_mutating_durable_rows(self):
        tokens = ["ExponentPushToken[observability-test]"]
        with mock.patch("notifications.services.requests.post") as post, mock.patch("notifications.services.logger") as logger:
            post.return_value = SimpleNamespace(status_code=503, json=lambda: {})
            _send_expo_push(tokens, "Alert", "Body")
            logger.warning.assert_called_once()
            self.assertNotIn(tokens[0], str(logger.warning.call_args))
            post.assert_called_once()
        with mock.patch("notifications.services.requests.post") as post, mock.patch("notifications.services.logger") as logger:
            post.return_value = SimpleNamespace(status_code=200, json=lambda: {
                "data": [{"status": "error", "details": {"error": "DeviceNotRegistered"}}]
            })
            _send_expo_push(tokens, "Alert", "Body")
            logger.warning.assert_called_once()
            self.assertNotIn(tokens[0], str(logger.warning.call_args))
            post.assert_called_once()

    def test_only_definitive_expo_request_rejections_are_retryable(self):
        for status, body, retryable in (
            (429, {}, True),
            (503, {"errors": [{"code": "TEMPORARY_FAILURE"}]}, True),
            (503, {}, False),
            (503, {"errors": [{"code": "TEMPORARY_FAILURE"}], "data": [{"status": "ok"}]}, False),
            (400, {"errors": [{"code": "PUSH_TOO_MANY_EXPERIENCE_IDS"}]}, False),
            (200, {"data": [{"status": "error", "details": {"error": "DeviceNotRegistered"}}]}, False),
        ):
            with self.subTest(status=status, body=body), mock.patch("notifications.services.requests.post") as post:
                post.return_value = SimpleNamespace(status_code=status, json=lambda: body)
                self.assertIs(_send_expo_push(["test-device"], "Alert", "Body"), retryable)

    def test_rate_limit_queues_only_internal_device_ids_after_commit(self):
        device = DeviceToken.objects.get(user=self.users[0])
        with mock.patch('notifications.services._broadcast'), mock.patch(
            'notifications.services.requests.post', return_value=SimpleNamespace(status_code=429),
        ), mock.patch('notifications.tasks.retry_notification_push_task.apply_async') as queue:
            with self.captureOnCommitCallbacks(execute=True):
                notify_users([self.users[0].pk], title='Confirmed')
                queue.assert_not_called()
            queue.assert_called_once_with(args=(Notification.objects.get().pk, [device.pk], 1), countdown=30, expires=600)

    def test_retry_rechecks_device_and_notice_without_rebroadcast_and_is_bounded(self):
        user = self.users[0]
        device = DeviceToken.objects.get(user=user)
        other = DeviceToken.objects.get(user=self.users[1])
        DeviceToken.objects.create(user=user, platform='ios', token='new device')
        notification = Notification.objects.create(user=user, title='Confirmed', action_url='/dashboard/shift/7')
        with mock.patch('notifications.services._broadcast') as broadcast, mock.patch(
            'notifications.services._send_expo_push', return_value=True,
        ) as push, mock.patch('notifications.tasks.retry_notification_push_task.apply_async') as queue:
            with self.captureOnCommitCallbacks(execute=True):
                retry_notification_push(notification.pk, [device.pk, other.pk], 1)
            push.assert_called_once_with([device.token], title='Confirmed', body='', data={
                'notification_id': notification.pk, 'action_url': '/dashboard/shift/7',
            })
            queue.assert_called_once_with(args=(notification.pk, [device.pk], 2), countdown=120, expires=600)
            with self.captureOnCommitCallbacks(execute=True):
                retry_notification_push(notification.pk, [device.pk], 2)
            self.assertEqual(push.call_count, 2)
            self.assertEqual(queue.call_count, 1)
            broadcast.assert_not_called()

    def test_retry_stops_when_the_notice_is_expired_or_recipient_is_inactive(self):
        user = self.users[0]
        device = DeviceToken.objects.get(user=user)
        notification = Notification.objects.create(user=user, title='Confirmed')
        Notification.objects.filter(pk=notification.pk).update(created_at=timezone.now() - timedelta(minutes=10))
        with mock.patch('notifications.services._send_expo_push') as push:
            retry_notification_push(notification.pk, [device.pk], 1)
            Notification.objects.filter(pk=notification.pk).update(created_at=timezone.now())
            user.is_active = False
            user.save(update_fields=['is_active'])
            retry_notification_push(notification.pk, [device.pk], 1)
            push.assert_not_called()

    def test_success_retains_payload_active_tokens_and_active_recipient_filter(self):
        self.users[1].is_active = False
        self.users[1].save(update_fields=["is_active"])
        DeviceToken.objects.create(user=self.users[0], platform="ios", token="inactive", active=False)
        with mock.patch("notifications.services._broadcast") as events, mock.patch(
            "notifications.services._send_expo_push",
        ) as push:
            notify_users([u.pk for u in self.users] * 2, title="Confirmed", body="Body", payload={"shift_id": 7})
        row = Notification.objects.get()
        self.assertEqual(row.user_id, self.users[0].pk)
        self.assertEqual(events.call_count, 2)
        self.assertEqual(events.call_args_list[0].args[2]["notification"]["id"], row.pk)
        push.assert_called_once_with(["ExponentPushToken[test-0]"], title="Confirmed", body="Body",
                                     data={"shift_id": 7, "notification_id": row.pk})

    def test_push_uses_the_persisted_inbox_destination_and_preserves_domain_kind(self):
        path = '/dashboard/organization/overview?billing=1&pharmacy_id=27'
        with mock.patch('notifications.services._broadcast'), mock.patch('notifications.services._send_expo_push') as push:
            notify_users([self.users[0].pk], title='Renewal needs payment', action_url=path,
                         notification_type=Notification.Type.ALERT,
                         payload={'kind': 'subscription_payment_failed', 'category': 'money', 'important': True,
                                  'action_url': '/obsolete/payload/path'})
        row = Notification.objects.get()
        self.assertEqual(push.call_args.kwargs['data'], {
            'kind': 'subscription_payment_failed', 'category': 'money', 'important': True,
            'action_url': row.action_url, 'notification_id': row.pk,
        })
        self.assertEqual(row.action_url, path)

    def test_commit_delivery_waits_and_rollback_discards_row_and_callbacks(self):
        with mock.patch("notifications.services._broadcast") as events, mock.patch("notifications.services._send_expo_push"):
            with self.captureOnCommitCallbacks(execute=True):
                with transaction.atomic():
                    notify_users([self.users[0].pk], title="Committed", deliver_on_commit=True)
                    events.assert_not_called()
            self.assertEqual(events.call_count, 2)
            events.reset_mock()
            with self.captureOnCommitCallbacks(execute=True):
                with self.assertRaisesMessage(RuntimeError, "rollback"), transaction.atomic():
                    notify_users([self.users[0].pk], title="Rolled back", deliver_on_commit=True)
                    raise RuntimeError("rollback")
            events.assert_not_called()
        self.assertEqual(list(Notification.objects.values_list("title", flat=True)), ["Committed"])

    def test_channel_database_error_is_isolated_from_durable_database_reads(self):
        with mock.patch("notifications.services._broadcast", side_effect=DatabaseError("channel database offline")), mock.patch(
            "notifications.services._send_expo_push",
        ) as push:
            notify_users([self.users[0].pk], title="Confirmed")
        push.assert_called_once()
        self.assertEqual(Notification.objects.count(), 1)

    def test_notification_persistence_errors_still_propagate(self):
        with mock.patch("notifications.services.Notification.objects.create", side_effect=ValueError("invalid row")):
            with self.assertRaisesMessage(ValueError, "invalid row"):
                notify_users([self.users[0].pk], title="Invalid")


class NotificationDatabaseBoundaryTests(TestCase):
    def test_counter_database_failure_is_not_swallowed_as_transport_failure(self):
        from types import SimpleNamespace
        from notifications.services import _deliver_notification
        row = SimpleNamespace(pk=1, user_id=1)
        with mock.patch("notifications.services._current_notification_for_delivery", return_value=row), mock.patch(
            "notifications.services.notification_is_authorized", return_value=True), mock.patch(
            "notifications.services._serialize_notification", return_value={}), mock.patch(
            "notifications.services._broadcast",
        ), mock.patch("notifications.services.Notification.objects.filter", side_effect=DatabaseError("database offline")), mock.patch(
            "notifications.services._send_expo_push",
        ) as push:
            with self.assertRaisesMessage(DatabaseError, "database offline"):
                _deliver_notification(row)
        push.assert_not_called()
