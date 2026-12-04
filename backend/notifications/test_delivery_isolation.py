"""Independent transports must not suppress push, another recipient, or durable business state."""
from datetime import timedelta
from types import SimpleNamespace
from unittest import mock

from requests.exceptions import ConnectTimeout, ReadTimeout

from django.db import DatabaseError, transaction
from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import make_user
from notifications.alerts import emit_alert
from notifications.models import AlertEvent, AlertPreference, Notification, NotificationPushPreference
from notifications.services import ExpoPushOutcome, _send_expo_push, notify_users
from users.models import DeviceToken, RevokedSession, UserSession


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

    def test_alert_retries_only_one_definitive_connect_timeout_with_no_redirects(self):
        with (
            mock.patch("notifications.services._broadcast") as events,
            mock.patch("notifications.services.requests.post") as post,
        ):
            success = mock.Mock(status_code=200)
            success.json.return_value = {"data": [{"status": "ok"}]}
            post.side_effect = [ConnectTimeout("not connected"), success]
            notify_users([self.users[0].pk], title="Booking update", notification_type=Notification.Type.ALERT)
        self.assertEqual(post.call_count, 2)
        self.assertFalse(post.call_args_list[0].kwargs["allow_redirects"])
        self.assertFalse(post.call_args_list[1].kwargs["allow_redirects"])
        self.assertEqual(post.call_args_list[0].kwargs["json"], post.call_args_list[1].kwargs["json"])
        self.assertEqual(Notification.objects.count(), 1)
        self.assertEqual(events.call_count, 2)

    def test_alert_does_not_retry_an_ambiguous_timeout_or_exhausted_connects(self):
        for failure, expected in ((ReadTimeout("unknown submission"), 1), (ConnectTimeout("not connected"), 2)):
            with (
                self.subTest(failure=type(failure)),
                mock.patch("notifications.services._broadcast"),
                mock.patch("notifications.services.requests.post", side_effect=failure) as post,
            ):
                notify_users([self.users[0].pk], title="Booking update", notification_type=Notification.Type.ALERT)
                self.assertEqual(post.call_count, expected)
        self.assertEqual(Notification.objects.count(), 2)

    def test_alert_does_not_replay_an_http_response_or_mixed_ticket_batch(self):
        user = self.users[0]
        DeviceToken.objects.create(user=user, platform="ios", token="ExponentPushToken[other-device]")
        for status in (429, 503, 307, 200):
            with (
                self.subTest(status=status),
                mock.patch("notifications.services._broadcast"),
                mock.patch("notifications.services.requests.post") as post,
            ):
                post.return_value.status_code = status
                post.return_value.json.return_value = {"data": [
                    {"status": "ok"},
                    {"status": "error", "details": {"error": "DeviceNotRegistered"}},
                ]}
                notify_users([user.pk], title="Booking update", notification_type=Notification.Type.ALERT)
                post.assert_called_once()
        self.assertEqual(Notification.objects.count(), 4)

    def test_alert_connect_retry_rechecks_current_preferences_and_active_device(self):
        user = self.users[0]
        device = DeviceToken.objects.get(user=user)

        def turn_off_push(*args, **kwargs):
            NotificationPushPreference.objects.create(user=user, push_alerts=False)
            raise ConnectTimeout("not connected")

        def sign_out_device(*args, **kwargs):
            DeviceToken.objects.filter(pk=device.pk).update(active=False)
            DeviceToken.objects.create(user=user, platform="ios", token="ExponentPushToken[new-device]")
            raise ConnectTimeout("not connected")

        for change in (turn_off_push, sign_out_device):
            with (
                self.subTest(change=change.__name__),
                mock.patch("notifications.services._broadcast"),
                mock.patch("notifications.services.requests.post", side_effect=change) as post,
            ):
                notify_users([user.pk], title="Booking update", notification_type=Notification.Type.ALERT)
                post.assert_called_once()
                NotificationPushPreference.objects.filter(user=user).delete()
        self.assertEqual(Notification.objects.count(), 2)

    def test_catalogue_alert_retries_only_devices_in_both_current_and_original_batch(self):
        user = self.users[0]
        retained = DeviceToken.objects.get(user=user)
        removed = DeviceToken.objects.create(user=user, platform="ios", token="ExponentPushToken[retired-device]")
        outsider = DeviceToken.objects.get(user=self.users[1])
        new_token = "ExponentPushToken[new-device]"

        def send(*args, **kwargs):
            attempted.append(kwargs["json"])
            if len(attempted) == 1:
                DeviceToken.objects.filter(pk=removed.pk).update(active=False)
                DeviceToken.objects.create(user=user, platform="ios", token=new_token)
                raise ConnectTimeout("not connected")
            response = mock.Mock(status_code=200)
            response.json.return_value = {"data": [{"status": "ok"}]}
            return response

        attempted = []
        with (
            mock.patch("notifications.services.requests.post", side_effect=send) as post,
            mock.patch("notifications.services._broadcast") as events,
            mock.patch("notifications.alerts.queue_alert_email") as queue,
            self.captureOnCommitCallbacks(execute=True),
        ):
            for _ in range(2):
                emit_alert(event_key="synthetic:catalogue:retry", kind="offer_declined", recipient_ids=[user.pk])

        self.assertEqual(post.call_count, 2)
        self.assertEqual({message["to"] for message in attempted[0]}, {removed.token, retained.token})
        self.assertEqual(attempted[1], [next(message for message in attempted[0] if message["to"] == retained.token)])
        self.assertTrue(all(message["to"] not in {new_token, outsider.token}
                            for batch in attempted for message in batch))
        receipt = AlertEvent.objects.get(event_key="synthetic:catalogue:retry")
        self.assertEqual(Notification.objects.get().pk, receipt.notification_id)
        self.assertEqual(attempted[1][0]["data"]["notification_id"], receipt.notification_id)
        self.assertEqual([call.args[1] for call in events.call_args_list], ["notification.created", "notification.counter"])
        queue.assert_called_once_with(receipt.pk)

    def test_http_rejections_without_provider_proof_and_returned_tickets_never_replay(self):
        for status, body, outcome in (
            (429, {}, ExpoPushOutcome.HTTP_REJECTION_UNVERIFIED),
            (503, {"errors": [{"code": "TEMPORARY_FAILURE"}]}, ExpoPushOutcome.HTTP_REJECTION_UNVERIFIED),
            (503, {}, ExpoPushOutcome.HTTP_REJECTION_UNVERIFIED),
            (503, {"errors": [{"code": "TEMPORARY_FAILURE"}], "data": [{"status": "ok"}]}, ExpoPushOutcome.HTTP_REJECTION_UNVERIFIED),
            (307, {}, ExpoPushOutcome.HTTP_REJECTION_UNVERIFIED),
            (200, {}, ExpoPushOutcome.UNKNOWN),
            (200, {"data": [{"status": "error", "details": {"error": "DeviceNotRegistered"}}]}, ExpoPushOutcome.TICKETS_RETURNED),
        ):
            with self.subTest(status=status, body=body), mock.patch("notifications.services.requests.post") as post:
                post.return_value = SimpleNamespace(status_code=status, json=lambda: body)
                self.assertIs(_send_expo_push(["test-device"], "Alert", "Body"), outcome)
                self.assertFalse(post.call_args.kwargs["allow_redirects"])

    def test_connect_retry_does_not_use_a_rebound_session_or_expired_notice(self):
        user = self.users[0]
        device = DeviceToken.objects.get(user=user)
        for change in ("session rebound", "same-binding re-registration", "expired notice"):
            def change_before_retry(*args, **kwargs):
                if change == "session rebound":
                    DeviceToken.objects.filter(pk=device.pk).update(session_id="new-session")
                elif change == "same-binding re-registration":
                    DeviceToken.objects.filter(pk=device.pk).update(updated_at=timezone.now() + timedelta(seconds=1))
                else:
                    notification_id = kwargs["json"][0]["data"]["notification_id"]
                    Notification.objects.filter(pk=notification_id).update(created_at=timezone.now() - timedelta(minutes=10))
                raise ConnectTimeout("not connected")

            with (
                self.subTest(change=change),
                mock.patch("notifications.services._broadcast") as broadcast,
                mock.patch("notifications.services.requests.post", side_effect=change_before_retry) as post,
            ):
                notify_users([user.pk], title="Confirmed", notification_type=Notification.Type.ALERT)
                post.assert_called_once()
                self.assertEqual(broadcast.call_count, 2)
        self.assertEqual(Notification.objects.count(), 3)

    def test_active_device_with_revoked_or_expired_session_never_receives_push(self):
        user = self.users[0]
        binding = DeviceToken.objects.get(user=user)
        DeviceToken.objects.filter(pk=binding.pk).update(session_id="bound-session")
        for reason in ('revoked before first send', 'expired before first send', 'revoked before retry'):
            with self.subTest(reason=reason):
                RevokedSession.objects.filter(session_id="bound-session").delete()
                UserSession.objects.filter(sid="bound-session").delete()
                if reason == 'revoked before first send':
                    RevokedSession.objects.create(session_id="bound-session")
                elif reason == 'expired before first send':
                    UserSession.objects.create(
                        user=user, sid="bound-session", client_kind="native",
                        expires_at=timezone.now() - timedelta(seconds=1),
                    )

                def reject_after_revocation(*args, **kwargs):
                    RevokedSession.objects.create(session_id="bound-session")
                    raise ConnectTimeout("not connected")

                with (
                    mock.patch("notifications.services._broadcast"),
                    mock.patch("notifications.services.requests.post", side_effect=reject_after_revocation) as post,
                ):
                    notify_users([user.pk], title="Confirmed", notification_type=Notification.Type.ALERT)
                    self.assertEqual(post.call_count, 1 if reason == 'revoked before retry' else 0)
        self.assertEqual(Notification.objects.count(), 3)

    def test_optional_event_opt_out_before_push_preserves_inbox_and_sibling_push(self):
        user = self.users[0]
        with (
            mock.patch("notifications.services._broadcast") as broadcast,
            mock.patch("notifications.services._send_expo_push") as push,
            mock.patch("notifications.alerts.queue_alert_email") as queue,
            self.captureOnCommitCallbacks(execute=True),
        ):
            for kind in ('offer_declined', 'offer_expired'):
                emit_alert(event_key=kind, kind=kind, recipient_ids=[user.pk])
            AlertPreference.objects.create(
                user=user, category='offers', event_overrides={'offer_declined': {'app_enabled': False}},
            )
        self.assertEqual(Notification.objects.count(), 2)
        self.assertEqual(AlertEvent.objects.count(), 2)
        self.assertEqual(broadcast.call_count, 4)
        self.assertEqual(queue.call_count, 2)
        push.assert_called_once()
        self.assertEqual(push.call_args.kwargs['data']['kind'], 'offer_expired')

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


    def test_financial_push_preview_redacts_title_body_and_extra_but_keeps_inbox_details(self):
        user = self.users[0]
        path = '/dashboard/organization/overview?billing=1&pharmacy_id=27'
        payload = {'kind': 'subscription_payment_failed', 'important': True,
                   'amount_cents': 87654, 'extra': {'amount': 'A$876.54'},
                   'action_url': '/wrong?amount=87654'}
        with (
            mock.patch('notifications.services._broadcast') as events,
            mock.patch('notifications.services.requests.post') as provider,
        ):
            provider.return_value.status_code = 200
            provider.return_value.json.return_value = {'data': [{'status': 'ok'}]}
            # The canonical kind is enough even if an older row lacks its
            # category; none of these details are safe for a lock-screen preview.
            notify_users([user.pk], title='Renewal A$876.54',
                         body='Your outstanding renewal is A$876.54.', action_url=path,
                         notification_type=Notification.Type.ALERT, payload=payload)
        row = Notification.objects.get()
        message = provider.call_args.kwargs['json'][0]
        self.assertNotIn('876', str(message))
        self.assertEqual(message['data'], {
            'kind': 'subscription_payment_failed', 'category': 'money', 'important': True,
            'action_url': path, 'notification_id': row.pk,
        })
        self.assertEqual(row.title, 'Renewal A$876.54')
        self.assertEqual(row.body, 'Your outstanding renewal is A$876.54.')
        self.assertEqual(row.payload, payload)
        self.assertEqual(events.call_args_list[0].args[2]['notification']['body'], row.body)
        self.assertEqual(events.call_args_list[0].args[2]['notification']['payload'], payload)

    def test_invoice_issue_note_and_legacy_reconciliation_are_not_in_expo_payload(self):
        user = self.users[0]
        path = '/dashboard/invoices'
        cases = (
            ({'kind': 'invoice_issue', 'invoice_id': 14}, {'kind': 'invoice_issue'}),
            ({'notification_kind': 'shift_payment_refund_required', 'payment_id': 17},
             {'notification_kind': 'shift_payment_refund_required'}),
            ({'category': 'money', 'kind': 'future-A$876.54', 'important': 'A$876.54'}, {}),
        )
        with (
            mock.patch('notifications.services._broadcast'),
            mock.patch('notifications.services.requests.post') as provider,
        ):
            provider.return_value.status_code = 200
            provider.return_value.json.return_value = {'data': [{'status': 'ok'}]}
            for payload, routing in cases:
                with self.subTest(payload=payload):
                    notify_users([user.pk], title='Payment update for A$876.54',
                                 body='A$876.54', action_url=path, payload=payload)
                    row = Notification.objects.latest('pk')
                    message = provider.call_args.kwargs['json'][0]
                    self.assertNotIn('876', str(message))
                    self.assertEqual(message['data'], {
                        **routing, 'category': 'money', 'notification_id': row.pk, 'action_url': path,
                    })
                    self.assertEqual(row.body, 'A$876.54')


    def test_financial_push_uses_only_trusted_deep_links_and_safe_shift_routing_ids(self):
        user = self.users[0]
        with (
            mock.patch('notifications.services._broadcast'),
            mock.patch('notifications.services.requests.post') as provider,
        ):
            provider.return_value.status_code = 200
            provider.return_value.json.return_value = {'data': [{'status': 'ok'}]}
            for path, expected in (
                ('/dashboard/pharmacist/shifts/19', '/dashboard/pharmacist/shifts/19'),
                ('/dashboard/pharmacist/invoice/19', '/dashboard/pharmacist/invoice/19'),
                ('/dashboard/owner/overview?view=billing', '/dashboard/owner/overview?view=billing'),
                ('/dashboard/organization/overview?billing=1', '/dashboard/organization/overview?billing=1'),
                ('/dashboard/pharmacist/shifts/19?note=AUD87654', None),
                ('/dashboard/alerts#amount-87654', None),
                ('/dashboard/organization/overview?billing=1&pharmacy_id=27&total_cents=87654', None),
            ):
                with self.subTest(path=path):
                    notify_users([user.pk], title='Payment recorded A$876.54', body='A$876.54', action_url=path,
                                 payload={'notification_kind': 'shift_payment_finalized_worker',
                                          'shift_id': 19, 'offer_id': 41, 'rates': ['A$876.54'],
                                          'action_url': '/wrong?amount=87654'})
                    row = Notification.objects.latest('pk')
                    message = provider.call_args.kwargs['json'][0]
                    self.assertEqual(row.action_url, path)
                    self.assertEqual(message['data'], {
                        'category': 'money', 'notification_kind': 'shift_payment_finalized_worker',
                        'shift_id': 19, 'offer_id': 41, 'notification_id': row.pk,
                        **({'action_url': expected} if expected else {}),
                    })
                    self.assertNotIn('87654', str(message))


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
