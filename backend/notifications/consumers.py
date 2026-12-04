"""Notifications WebSocket consumer: one group per user, announces new/updated notifications."""
import logging

from channels.generic.websocket import AsyncJsonWebsocketConsumer
from channels.db import database_sync_to_async
from django.contrib.auth import get_user_model

from notifications.services import USER_GROUP_FMT
from notifications.delivery_port import CURRENT_ACCESS_KINDS
from users.jwt_ws import websocket_credentials_valid

log = logging.getLogger(__name__)


class NotificationConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        user = self.scope.get("user")
        if not user or user.is_anonymous or not user.is_active:
            await self.close(code=4401)
            return
        self.user_id = user.id
        self.session_id = self.scope.get('session_id', '')
        self.group_name = USER_GROUP_FMT.format(user_id=self.user_id)
        if not await self._still_authorized():
            await self.close(code=self._authorization_close_code)
            return
        if self.channel_layer:
            try:
                await self.channel_layer.group_add(self.group_name, self.channel_name)
            except Exception:
                # Keep the socket alive in local/dev even if Redis is unavailable.
                # The client can still poll REST endpoints for unread counts.
                log.exception("Notification websocket group_add failed for user=%s", self.user_id)
                self.channel_layer = None
        await self.accept()
        await self.send_json({"type": "ready"})

    @database_sync_to_async
    def _still_authorized(self):
        user = get_user_model().objects.only('is_active', 'deleted_at', 'password').filter(pk=self.user_id).first()
        self._authorization_close_code = 4401
        if not user or not user.is_active or user.deleted_at is not None:
            self._authorization_close_code = 4403
            return False
        return websocket_credentials_valid(self.scope, user)

    async def auth_changed(self, event):
        # `sid` set = one session logged out; unset = account-wide change (password reset, deletion).
        if event.get('sid') == self.session_id or not await self._still_authorized():
            await self.disconnect(4401)
            await self.close(code=4401)

    async def send_json(self, content, close=False):
        if not await self._still_authorized():
            await self.disconnect(self._authorization_close_code)
            await self.close(code=self._authorization_close_code)
            return
        if content.get('type') in {'notification.created', 'notification.updated'}:
            allowed, notification = await self._current_private_notification(
                content.get('notification'), dispatch=content['type'] == 'notification.created',
            )
            if not allowed:
                return
            content = {**content, 'notification': notification}
        await super().send_json(content, close=close)

    @database_sync_to_async
    def _current_private_notification(self, payload, *, dispatch=False):
        """A queued channel-layer message is not continuing domain access."""
        from notifications.models import Notification
        from notifications.services import _serialize_notification, notification_is_authorized

        kind = payload.get('payload', {}).get('kind') if isinstance(payload, dict) and isinstance(payload.get('payload'), dict) else None
        if kind not in CURRENT_ACCESS_KINDS:
            return True, payload
        notification_id = payload.get('id')
        if not isinstance(notification_id, int) or isinstance(notification_id, bool):
            return False, None
        notification = Notification.objects.filter(pk=notification_id, user_id=self.user_id).first()
        if notification is None or not notification_is_authorized(notification, dispatch=dispatch):
            return False, None
        # Use the durable row, never the earlier message's copy of private data.
        return True, _serialize_notification(notification)

    async def receive_json(self, content, **kwargs):
        if not await self._still_authorized():
            await self.disconnect(self._authorization_close_code)
            await self.close(code=self._authorization_close_code)

    async def disconnect(self, code):
        if self.channel_layer and hasattr(self, "group_name"):
            await self.channel_layer.group_discard(self.group_name, self.channel_name)

    async def notification_created(self, event):
        await self.send_json({
            "type": "notification.created",
            "notification": event.get("notification"),
        })

    async def notification_updated(self, event):
        await self.send_json({
            "type": "notification.updated",
            "notification": event.get("notification"),
        })

    async def notification_counter(self, event):
        await self.send_json({
            "type": "notification.counter",
            "unread": event.get("unread", 0),
        })

    async def message_badge(self, event):
        await self.send_json({
            "type": "message.badge",
            "conversation_id": event.get("conversation_id"),
            "unread": event.get("unread", 0),
        })

    async def message_read(self, event):
        await self.send_json({
            "type": "message.read",
            "conversation_id": event.get("conversation_id"),
        })
