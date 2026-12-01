"""Booking reminder delivery policies and the real authenticated ASGI boundary."""
from datetime import timedelta
from unittest.mock import Mock, patch
from uuid import uuid4

from channels.db import database_sync_to_async
from channels.layers import get_channel_layer
from django.test import SimpleTestCase, TransactionTestCase, override_settings

from client_profile.characterization_support import client_for
from core.websocket_testing import TIMEOUT, connect, new_ticket
from notifications import delivery_port
from notifications.models import AlertEvent
from notifications.services import USER_GROUP_FMT, _serialize_notification
from shifts import test_booking_reminders as reminder_fixtures
from shifts.booking_amendments import decide_amendment, propose_amendment
from shifts.booking_cancellation import cancellation_preview, request_cancellation
from shifts.reminders import authorize_booking_reminder


class AlertDispatchPolicyContracts(SimpleTestCase):
    def test_existing_single_callback_controls_both_read_and_dispatch(self):
        event = AlertEvent(kind="account_intent_closed", event_key="synthetic-policy")
        policy = Mock(return_value=True)
        with patch.dict(delivery_port._policies, {}, clear=True):
            delivery_port.configure_alert_delivery_policy(event.kind, policy)
            for accepted in (True, False):
                policy.return_value = accepted
                for dispatch in (False, True):
                    with self.subTest(accepted=accepted, dispatch=dispatch):
                        self.assertIs(
                            delivery_port.authorize_alert_delivery(event, dispatch=dispatch),
                            accepted,
                        )
                        policy.assert_called_with(event)
            self.assertEqual(policy.call_count, 4)

    def test_missing_invalid_and_custom_dispatch_policies_fail_closed(self):
        event = AlertEvent(kind="booking_reminder_24h", event_key="synthetic-policy")
        current = Mock(return_value=True)
        dispatch = Mock(return_value=False)
        with patch.dict(delivery_port._policies, {}, clear=True):
            for sending in (False, True):
                self.assertFalse(delivery_port.authorize_alert_delivery(event, dispatch=sending))
            with self.assertRaises(ValueError):
                delivery_port.configure_alert_delivery_policy(
                    event.kind, current, dispatch_policy="not-callable",
                )
            self.assertFalse(delivery_port.authorize_alert_delivery(event, dispatch=True))

            delivery_port.configure_alert_delivery_policy(
                event.kind, current, dispatch_policy=dispatch,
            )
            self.assertTrue(delivery_port.authorize_alert_delivery(event))
            for refused in (False, None, 1):
                with self.subTest(result=refused):
                    dispatch.return_value = refused
                    self.assertFalse(delivery_port.authorize_alert_delivery(event, dispatch=True))
            dispatch.return_value = True
            self.assertTrue(delivery_port.authorize_alert_delivery(event, dispatch=True))
            current.assert_called_once_with(event)
            self.assertEqual(dispatch.call_count, 4)


@override_settings(CHANNEL_LAYERS={"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}})
class BookingReminderSocketDispatchTests(TransactionTestCase):
    # Reuse the real booking fixture without inheriting/rerunning its eleven tests.
    booking = reminder_fixtures.BookingReminderTests.booking
    run_at = reminder_fixtures.BookingReminderTests.run_at

    def setUp(self):
        # Hold only producer callbacks. The saved message is subsequently sent
        # through the real channel layer, ticket middleware, router and consumer.
        for target in (
            "notifications.alerts.deliver_created_notification",
            "notifications.alerts.queue_alert_email",
        ):
            pending = patch(target)
            pending.start()
            self.addCleanup(pending.stop)
        reminder_fixtures.BookingReminderTests.setUp(self)
        self.assignment = self.booking()
        self.assignment.unit_rate = "60.00"
        self.assignment.engagement_terms_snapshot["booking_source"] = "PUBLIC"
        self.assignment.save(update_fields=["unit_rate", "engagement_terms_snapshot"])
        offer = self.assignment.source_offer
        offer.engagement_terms_snapshot = {
            "booking_occurrence_ids": [f"{self.assignment.slot_id}:{self.assignment.slot_date}"],
        }
        offer.save(update_fields=["engagement_terms_snapshot"])
        self.queued_at = self.start - timedelta(hours=24)
        self.run_at(self.queued_at)
        self.event = AlertEvent.objects.select_related("notification").get(
            event_key=f"reminder:{self.assignment.pk}:initial:24h",
        )
        self.payload = _serialize_notification(self.event.notification)
        self.group = USER_GROUP_FMT.format(user_id=self.worker.pk)

    async def open_socket(self):
        ticket = uuid4().hex
        await new_ticket(self.worker, ticket)
        comm, accepted, _ = await connect("/ws/notifications/", f"?ticket={ticket}")
        self.assertTrue(accepted)
        self.assertEqual(await comm.receive_json_from(timeout=TIMEOUT), {"type": "ready"})
        return comm

    async def send_receipt(self, event_type, payload=None):
        await get_channel_layer().group_send(self.group, {
            "type": event_type, "notification": self.payload if payload is None else payload,
        })

    async def assert_suppressed(self, comm, *event_types):
        for event_type in event_types:
            await self.send_receipt(event_type)
        # A following real message is a processing barrier: an earlier leaked
        # receipt cannot pass by timing out or by leaving the socket unread.
        marker = {"type": "notification.counter", "unread": 37}
        await get_channel_layer().group_send(self.group, marker)
        self.assertEqual(await comm.receive_json_from(timeout=TIMEOUT), marker)

    @database_sync_to_async
    def detail(self):
        return client_for(self.worker).get(f"/api/v1/alerts/{self.event.notification_id}/")

    @database_sync_to_async
    def mark_read(self):
        return client_for(self.worker).post("/api/v1/notifications/mark-read/", {
            "ids": [self.event.notification_id],
        }, format="json")

    async def assert_current_read_update(self, comm):
        self.assertEqual((await self.detail()).status_code, 200)
        marked = await self.mark_read()
        self.assertEqual(marked.status_code, 200, marked.data)
        self.assertEqual(marked.data["marked"], 1)
        updated = await comm.receive_json_from(timeout=TIMEOUT)
        self.assertEqual(updated["type"], "notification.updated")
        self.assertEqual(updated["notification"]["id"], self.event.notification_id)
        self.assertEqual(updated["notification"]["action_url"], self.event.action_url)
        self.assertIsNotNone(updated["notification"]["read_at"])
        self.assertEqual(await comm.receive_json_from(timeout=TIMEOUT), {
            "type": "notification.counter", "unread": 0,
        })
        detail = await self.detail()
        self.assertEqual(detail.status_code, 200)
        self.assertIsNotNone(detail.data["read_at"])

    async def test_expired_created_message_is_suppressed_but_current_read_update_survives(self):
        # Cross the existing 24h-window boundary by one minute, without expiring
        # the independently authenticated socket's short-lived access ticket.
        with patch("shifts.reminders.timezone.now", return_value=self.start - timedelta(hours=2, minutes=1)) as clock:
            comm = await self.open_socket()
            try:
                await self.send_receipt("notification.created")
                valid = await comm.receive_json_from(timeout=TIMEOUT)
                self.assertEqual(valid["type"], "notification.created")
                self.assertEqual(valid["notification"]["id"], self.event.notification_id)
                clock.return_value = self.start - timedelta(hours=2)
                await self.assert_suppressed(comm, "notification.created")
                await self.assert_current_read_update(comm)
            finally:
                await comm.disconnect()

    @database_sync_to_async
    def cancel(self, now):
        preview = cancellation_preview(self.owner, shift_id=self.assignment.shift_id,
                                       assignment_ids=[self.assignment.pk], now=now)
        request_cancellation(self.owner, shift_id=self.assignment.shift_id,
                             assignment_ids=[self.assignment.pk], request_key=uuid4(),
                             preview_token=preview["preview_token"],
                             reason="Cancelled before queued socket dispatch", now=now)

    async def test_cancelled_booking_revokes_created_updated_and_inbox_receipt(self):
        now = self.queued_at + timedelta(minutes=1)
        with patch("shifts.reminders.timezone.now", return_value=now):
            comm = await self.open_socket()
            try:
                self.assertEqual((await self.detail()).status_code, 200)
                await self.cancel(now)
                await self.assert_suppressed(comm, "notification.created", "notification.updated")
                self.assertEqual((await self.detail()).status_code, 404)
            finally:
                await comm.disconnect()

    @database_sync_to_async
    def reschedule(self):
        offer = self.assignment.source_offer
        proposal = propose_amendment(offer=offer, actor=self.owner,
                                     assignment_id=self.assignment.pk,
                                     requested={"start_time": "10:00"})
        version = proposal["proposal"]["version"]
        decide_amendment(offer=offer, actor=self.worker, assignment_id=self.assignment.pk,
                         version=version, decision="accept")
        self.run_at(self.queued_at + timedelta(hours=1))
        event = AlertEvent.objects.select_related("notification").get(
            event_key=f"reminder:{self.assignment.pk}:{version}:24h",
        )
        return _serialize_notification(event.notification)

    async def test_rescheduled_booking_revokes_old_socket_receipt_but_delivers_new_version(self):
        with patch("shifts.reminders.timezone.now", return_value=self.queued_at + timedelta(minutes=1)):
            fresh = await self.reschedule()
        with patch("shifts.reminders.timezone.now", return_value=self.queued_at + timedelta(hours=1, minutes=1)):
            comm = await self.open_socket()
            try:
                await self.assert_suppressed(comm, "notification.created", "notification.updated")
                self.assertEqual((await self.detail()).status_code, 404)
                self.assertNotEqual(fresh["id"], self.event.notification_id)
                await self.send_receipt("notification.created", fresh)
                self.assertEqual(await comm.receive_json_from(timeout=TIMEOUT), {
                    "type": "notification.created", "notification": fresh,
                })
            finally:
                await comm.disconnect()

    async def test_custom_dispatch_policy_error_refuses_created_without_hiding_current_inbox(self):
        refused = Mock(side_effect=RuntimeError("synthetic dispatch check unavailable"))
        with patch.dict(delivery_port._policies), patch(
            "shifts.reminders.timezone.now", return_value=self.queued_at + timedelta(minutes=1),
        ):
            delivery_port.configure_alert_delivery_policy(
                self.event.kind, authorize_booking_reminder, dispatch_policy=refused,
            )
            comm = await self.open_socket()
            try:
                await self.assert_suppressed(comm, "notification.created")
                refused.assert_called_once()
                await self.assert_current_read_update(comm)
            finally:
                await comm.disconnect()
