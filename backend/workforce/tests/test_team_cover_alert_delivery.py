"""Current cover access applies to persisted receipts and queued transports."""
from unittest.mock import patch
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest import skipUnless

from asgiref.sync import async_to_sync
from channels.db import database_sync_to_async
from channels.layers import get_channel_layer
from channels.testing import WebsocketCommunicator
from django.test import TestCase, TransactionTestCase
from django.db import close_old_connections, connection
from rest_framework_simplejwt.tokens import AccessToken

from client_profile.characterization_support import client_for
from core.websocket_testing import APP, TIMEOUT
from memberships.models import Membership
from notifications.models import AlertEvent, Notification
from notifications.services import USER_GROUP_FMT, _deliver_notification, _serialize_notification
from users.models import DeviceToken
from shifts.models import ShiftSlot, ShiftSlotAssignment, WorkerCoverInvitation
from workforce.roster.team_cover import invite_colleague, respond
from workforce.roster.worker_actions import submit_cover_request
from workforce.tests.test_team_cover import TeamCoverFixture


class TeamCoverPersistedAlertContracts(TeamCoverFixture, TestCase):
    def assert_revocation(self, event, user, membership):
        notification = event.notification
        client = client_for(user)
        DeviceToken.objects.create(user=user, platform='android', token='ExponentPushToken[cover-fixture]')
        for endpoint in ('alerts', 'notifications'):
            listing = client.get(f'/api/v1/{endpoint}/')
            self.assertEqual(listing.status_code, 200)
            self.assertIn(notification.pk, [row['id'] for row in listing.data['results']])
            self.assertEqual(client.get(f'/api/v1/{endpoint}/{notification.pk}/').status_code, 200)
        with patch('notifications.services._broadcast') as broadcast, patch('notifications.services._send_expo_push') as push:
            _deliver_notification(notification)
        self.assertEqual(broadcast.call_args_list[0].args[1], 'notification.created')
        push.assert_called_once()
        self.assertEqual(push.call_args.kwargs['data']['notification_id'], notification.pk)
        self.assertEqual(push.call_args.kwargs['data']['action_url'], event.action_url)

        Membership.objects.filter(pk=membership.pk).update(is_active=False)
        for endpoint in ('alerts', 'notifications'):
            listing = client.get(f'/api/v1/{endpoint}/')
            self.assertNotIn(notification.pk, [row['id'] for row in listing.data['results']])
            self.assertEqual(listing.data['count'], 0)
            if endpoint == 'alerts':
                self.assertEqual(listing.data['unread_count'], 0)
            self.assertEqual(client.get(f'/api/v1/{endpoint}/{notification.pk}/').status_code, 404)
            for body in ({'ids': [notification.pk]}, {}):
                marked = client.post(f'/api/v1/{endpoint}/mark-read/', body, format='json')
                self.assertEqual(marked.data, {'marked': 0, 'unread': 0})
        with patch('notifications.services._broadcast') as broadcast, patch('notifications.services._send_expo_push') as push:
            # A callback may still retain the instance captured before removal.
            _deliver_notification(notification)
        broadcast.assert_not_called()
        push.assert_not_called()
        notification.refresh_from_db()
        self.assertIsNone(notification.read_at)
        self.assertTrue(Notification.objects.filter(pk=notification.pk).exists())

    def test_revoked_target_loses_invitation_list_detail_read_and_push(self):
        invite_colleague(self.cover(), self.owner, self.target)
        self.assert_revocation(AlertEvent.objects.get(kind='roster_cover_invited'), self.target, self.target_member)

    def test_revoked_requester_loses_response_list_detail_read_and_push(self):
        request = self.cover()
        invite_colleague(request, self.owner, self.target)
        respond(request, self.target, decision='DECLINED', expected_version='')
        event = AlertEvent.objects.get(kind='roster_cover_responded', user=self.worker)
        self.assert_revocation(event, self.worker, self.worker_member)


class TeamCoverQueuedSocketContracts(TeamCoverFixture, TransactionTestCase):
    @skipUnless(connection.vendor == 'postgresql', 'Opposing recipient FKs require PostgreSQL row locks')
    def test_opposing_workers_can_respond_while_receipts_reference_each_other(self):
        first = self.cover()
        other_day = self.day + timedelta(days=1)
        other_slot = ShiftSlot.objects.create(shift=self.shift, date=other_day,
            start_time=self.slot.start_time, end_time=self.slot.end_time, roster_period=self.period)
        other_assignment = ShiftSlotAssignment.objects.create(shift=self.shift, slot=other_slot,
            slot_date=other_day, user=self.target, is_rostered=True, engagement_kind='STAFF_EMPLOYMENT',
            settlement_channel='TIMESHEET_ONLY')
        second = submit_cover_request(other_assignment, self.target)[0]
        invite_colleague(first, self.owner, self.target)
        invite_colleague(second, self.owner, self.worker)
        from workforce.roster.slot_locking import lock_roster_workers
        locked = Barrier(2)

        def hold_opposing_actor(ids):
            rows = lock_roster_workers(ids)
            locked.wait(timeout=10)
            return rows

        def decline(request, actor):
            close_old_connections()
            try:
                return respond(request.pk, actor, decision='DECLINED', expected_version='').status
            finally:
                close_old_connections()

        with patch('workforce.roster.team_cover.lock_roster_workers', side_effect=hold_opposing_actor), \
                ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(decline, first, self.target), pool.submit(decline, second, self.worker)]
            self.assertEqual([future.result(timeout=20) for future in futures], ['DECLINED', 'DECLINED'])
        self.assertEqual(WorkerCoverInvitation.objects.filter(status='DECLINED').count(), 2)
        self.assertEqual(AlertEvent.objects.filter(kind='roster_cover_responded').count(), 4)

    def assert_queued_revocation(self, event, user, membership):
        token = str(AccessToken.for_user(user))
        queued = _serialize_notification(event.notification)

        async def flow():
            communicator = WebsocketCommunicator(APP, '/ws/notifications/',
                headers=[(b'authorization', f'Bearer {token}'.encode())])
            connected, _ = await communicator.connect(timeout=TIMEOUT)
            self.assertTrue(connected)
            try:
                self.assertEqual(await communicator.receive_json_from(timeout=TIMEOUT), {'type': 'ready'})
                layer = get_channel_layer()
                group = USER_GROUP_FMT.format(user_id=user.pk)
                for event_type in ('notification.created', 'notification.updated'):
                    await layer.group_send(group, {'type': event_type, 'notification': queued})
                    self.assertEqual(await communicator.receive_json_from(timeout=TIMEOUT),
                        {'type': event_type, 'notification': queued})
                await database_sync_to_async(Membership.objects.filter(pk=membership.pk).update)(is_active=False)
                # Simulate messages that were captured for a valid recipient but
                # remain in the channel layer until after membership is removed.
                for event_type in ('notification.created', 'notification.updated'):
                    await layer.group_send(group, {'type': event_type, 'notification': queued})
                await layer.group_send(group, {'type': 'notification.counter', 'unread': 0})
                self.assertEqual(await communicator.receive_json_from(timeout=TIMEOUT),
                    {'type': 'notification.counter', 'unread': 0})
            finally:
                await communicator.disconnect()

        async_to_sync(flow)()

    def test_queued_invitation_rechecks_target_membership_at_websocket_consumption(self):
        invite_colleague(self.cover(), self.owner, self.target)
        self.assert_queued_revocation(AlertEvent.objects.get(kind='roster_cover_invited'), self.target, self.target_member)

    def test_queued_response_rechecks_requester_membership_at_websocket_consumption(self):
        request = self.cover()
        invite_colleague(request, self.owner, self.target)
        respond(request, self.target, decision='DECLINED', expected_version='')
        event = AlertEvent.objects.get(kind='roster_cover_responded', user=self.worker)
        self.assert_queued_revocation(event, self.worker, self.worker_member)
