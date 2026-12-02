"""Notification services: create/deliver notifications (database, WebSocket, Expo push) and mark them read."""
from __future__ import annotations

from datetime import timedelta
from typing import Iterable, Optional, Sequence
import logging
import requests
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Case, IntegerField, Q, Value, When
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from notifications.models import AlertEvent, AlertPreference, Notification, NotificationPushPreference
from notifications.delivery_port import CURRENT_ACCESS_KINDS, authorize_alert_delivery
from users.models import DeviceToken
from notifications.recipient_lock import lock_notification_recipients, require_notification_recipient

USER_GROUP_FMT = "user.{user_id}"
PUSH_RETRY_DELAYS = (30, 120)
PUSH_RETRY_MAX_AGE = timedelta(minutes=10)
logger = logging.getLogger(__name__)


def _serialize_notification(notification: Notification) -> dict:
    return {
        "id": notification.id,
        "type": notification.type,
        "title": notification.title,
        "body": notification.body,
        "payload": notification.payload or {},
        "action_url": notification.action_url or "",
        "created_at": notification.created_at.isoformat(),
        "read_at": notification.read_at.isoformat() if notification.read_at else None,
    }


def _broadcast(user_id: int, event_type: str, payload: dict):
    try:
        layer = get_channel_layer()
        if layer:
            async_to_sync(layer.group_send)(
                USER_GROUP_FMT.format(user_id=user_id),
                {"type": event_type, **payload},
            )
    except Exception:
        # Socket delivery is disposable; durable writes and counters are not.
        logger.exception("WebSocket event %s unavailable for user %s", event_type, user_id)



def _send_expo_push(tokens: Sequence[str], title: str, body: str, data: Optional[dict] = None) -> bool:
    """Return whether Expo definitively rejected the entire request for a transient reason."""
    if not tokens:
        return False
    payloads = []
    for token in tokens:
        payloads.append({
            "to": token,
            "title": title,
            "body": body,
            "data": data or {},
            "sound": "default",
        })
    try:
        response = requests.post(
            "https://exp.host/--/api/v2/push/send",
            json=payloads,
            timeout=5,
        )
        if not (200 <= response.status_code < 300):
            logger.warning("Expo push transport returned HTTP %s for %d devices",
                           response.status_code, len(payloads))
            if response.status_code == 429:
                return True
            if not 500 <= response.status_code < 600:
                return False
            try:
                failure = response.json()
            except ValueError:
                return False
            # A proxy failure can follow an accepted request. An Expo request error
            # establishes that none of the messages received a ticket.
            return bool(isinstance(failure, dict) and isinstance(failure.get("errors"), list)
                        and failure["errors"] and not failure.get("data"))
        try:
            tickets = response.json()
        except ValueError:
            logger.warning("Expo push transport returned invalid ticket JSON for %d devices", len(payloads))
            return False
        rows = tickets.get("data") if isinstance(tickets, dict) else None
        if isinstance(rows, list):
            rejected = sum(isinstance(item, dict) and item.get("status") == "error" for item in rows)
            if rejected:
                logger.warning("Expo push transport rejected %d of %d tickets", rejected, len(payloads))
    except Exception:
        # An outbound push failure cannot roll back notification state or another recipient.
        logger.warning("Expo push transport unavailable for %d devices", len(payloads))
    return False


@transaction.atomic
def notify_users(
    user_ids: Iterable[int],
    *,
    title: str,
    body: str = "",
    notification_type: str = Notification.Type.TASK,
    action_url: Optional[str] = None,
    payload: Optional[dict] = None,
    deliver_on_commit: bool = False,
    deliver: bool = True,
    ) -> None:
    payload = payload or {}
    users = lock_notification_recipients(user_ids).values()
    for user in users:
        notification = Notification.objects.create(
            user=user,
            type=notification_type,
            title=title,
            body=body,
            action_url=action_url or "",
            payload=payload,
        )
        if not deliver:
            continue
        if deliver_on_commit:
            transaction.on_commit(lambda notification=notification: _deliver_notification(notification), robust=True)
        else:
            _deliver_notification(notification)


def push_allowed_for_notification(notification: Notification, now=None) -> bool:
    """Push-only policy: durable in-app notification and counters never change."""
    pref = NotificationPushPreference.objects.filter(user_id=notification.user_id).first()
    if pref is None:
        return True
    field = {
        Notification.Type.MESSAGE: "push_messages",
        Notification.Type.TASK: "push_tasks",
        Notification.Type.WORK_NOTE: "push_work_notes",
        Notification.Type.ALERT: "push_alerts",
    }.get(notification.type)
    if field and not getattr(pref, field):
        return False
    # Alerts bypass quiet hours, but an explicit alert-category opt-out is honoured.
    if notification.type == Notification.Type.ALERT or not pref.quiet_hours_enabled:
        return True
    try:
        local = timezone.localtime(now or timezone.now(), ZoneInfo(pref.time_zone)).time()
    except (ZoneInfoNotFoundError, ValueError):
        logger.warning("Invalid push preference timezone for user %s", notification.user_id)
        return False
    start, end = pref.quiet_start, pref.quiet_end
    if start == end:
        return True
    inside = (start <= local < end) if start < end else (local >= start or local < end)
    return not inside


def _current_notification_for_delivery(notification):
    user = lock_notification_recipients([notification.user_id]).get(notification.user_id)
    if user is None:
        return None
    return Notification.objects.filter(pk=notification.pk, user_id=user.pk).first()


@transaction.atomic
def _deliver_notification(notification: Notification) -> None:
    notification = _current_notification_for_delivery(notification)
    if notification is None:
        return
    if not notification_is_authorized(notification, dispatch=True):
        return
    payload = {"notification": _serialize_notification(notification)}
    try:
        _broadcast(notification.user_id, "notification.created", payload)
    except Exception:
        logger.exception("Notification %s WebSocket delivery failed", notification.pk)
    # Read durable state outside the transport catch, including for a PostgreSQL-backed channel layer.
    unread = authorized_notifications(notification.user_id).filter(read_at__isnull=True).count()
    try:
        _broadcast(notification.user_id, "notification.counter", {"unread": unread})
    except Exception:
        logger.exception("Notification %s counter delivery failed", notification.pk)
    _push_notification(notification)


def _push_notification(notification, device_ids=None, retry_count=0):
    if not (push_allowed_for_notification(notification) and notification_is_authorized(notification, dispatch=True)):
        return
    devices = DeviceToken.objects.filter(user_id=notification.user_id, active=True).order_by('pk')
    if device_ids is not None:
        devices = devices.filter(pk__in=device_ids)
    device_tokens = dict(devices.values_list('pk', 'token'))
    push_data = {**(notification.payload or {}), 'notification_id': notification.pk}
    if notification.action_url:
        # Native routing consumes the same durable destination as the inbox.
        push_data['action_url'] = notification.action_url
    rejected = _send_expo_push(list(device_tokens.values()), title=notification.title, body=notification.body, data=push_data)
    if rejected is True:
        if retry_count < len(PUSH_RETRY_DELAYS):
            transaction.on_commit(
                lambda: _queue_push_retry(notification.pk, list(device_tokens), retry_count), robust=True,
            )
        else:
            logger.warning('Expo push retries exhausted for notification %s', notification.pk)


def _queue_push_retry(notification_id, device_ids, retry_count):
    from notifications.tasks import retry_notification_push_task
    retry_notification_push_task.apply_async(
        args=(notification_id, device_ids, retry_count + 1), countdown=PUSH_RETRY_DELAYS[retry_count],
        expires=int(PUSH_RETRY_MAX_AGE.total_seconds()),
    )
    logger.info('Queued Expo push retry %s for notification %s', retry_count + 1, notification_id)


@transaction.atomic
def retry_notification_push(notification_id, device_ids, retry_count):
    notification = Notification.objects.filter(pk=notification_id).first()
    if notification is None:
        return
    notification = _current_notification_for_delivery(notification)
    if notification is not None and timezone.now() < notification.created_at + PUSH_RETRY_MAX_AGE:
        _push_notification(notification, device_ids, retry_count)


@transaction.atomic
def mark_notifications_read(user, notification_ids: Optional[Sequence[int]] = None) -> int:
    if user.pk not in lock_notification_recipients([user.pk]):
        return 0
    qs = authorized_notifications(user.pk).filter(read_at__isnull=True)
    if notification_ids:
        qs = qs.filter(id__in=notification_ids)
    notifications = list(qs)
    if not notifications:
        return 0
    now = timezone.now()
    for n in notifications:
        n.read_at = now
    Notification.objects.bulk_update(notifications, ["read_at"])
    for n in notifications:
        _broadcast(n.user_id, "notification.updated", {"notification": _serialize_notification(n)})
    _broadcast_notification_counter(user.id)
    return len(notifications)


def _broadcast_notification_counter(user_id: int) -> None:
    unread = authorized_notifications(user_id).filter(read_at__isnull=True).count()
    _broadcast(user_id, "notification.counter", {"unread": unread})


def deliver_created_notification(notification: Notification) -> None:
    """Deliver a committed notification through existing transports."""
    _deliver_notification(notification)



ALERT_OPTIONAL_CATEGORIES = ('offers', 'roster', 'reminders', 'hub_tags')
ALERT_MANDATORY_CATEGORIES = ('confirmations', 'money', 'restrictions_security', 'marketplace')


def notification_is_authorized(notification, *, dispatch=False):
    if not get_user_model().objects.filter(pk=notification.user_id, is_active=True, deleted_at__isnull=True).exists():
        return False
    event = AlertEvent.objects.filter(notification_id=notification.pk).first()
    payload_kind = (notification.payload or {}).get('kind')
    if payload_kind not in CURRENT_ACCESS_KINDS and (event is None or event.kind not in CURRENT_ACCESS_KINDS):
        return True
    if (event is None or event.kind != payload_kind or event.user_id != notification.user_id
            or event.action_url != notification.action_url):
        return False
    try:
        return authorize_alert_delivery(event, dispatch=dispatch)
    except Exception:
        logger.exception('Notification %s current recipient check unavailable', notification.pk)
        return False


def authorized_notifications(user_id):
    """Remove revoked domain receipts before detail, pagination and unread counts."""
    rows = Notification.objects.filter(user_id=user_id)
    guarded = rows.filter(Q(payload__kind__in=CURRENT_ACCESS_KINDS) | Q(alert_event__kind__in=CURRENT_ACCESS_KINDS))
    denied = [row.pk for row in guarded if not notification_is_authorized(row)]
    return rows.exclude(pk__in=denied)


def alert_queryset(user):
    return (authorized_notifications(user.pk)
            .exclude(type=Notification.Type.MESSAGE)
            .exclude(payload__has_any_keys=['conversation_id', 'conversationId', 'roomId', 'room_id', 'chat_room_id'])
            .annotate(alert_priority=Case(When(payload__important=True, then=Value(1)), default=Value(0), output_field=IntegerField()))
            .order_by('-alert_priority', '-created_at', '-id'))


def alert_preferences(user):
    from notifications.alerts import CATALOGUE, configurable_alert_channels

    existing = {p.category: p for p in AlertPreference.objects.filter(user=user)}
    events = {}
    for kind, (category, _, label) in CATALOGUE.items():
        channels = configurable_alert_channels(kind)
        if channels:
            overrides = existing[category].event_overrides.get(kind, {}) if category in existing else {}
            events[kind] = {'category': category, 'label': label, 'channels': {key: overrides.get(key) for key in channels}}
    return {
        'categories': {category: {
            'app_enabled': True if category == 'hub_tags' else (existing[category].app_enabled if category in existing else True),
            'email_enabled': existing[category].email_enabled if category in existing else True,
        } for category in ALERT_OPTIONAL_CATEGORIES},
        'mandatory': list(ALERT_MANDATORY_CATEGORIES),
        'events': events,
    }


@transaction.atomic
def set_alert_preference(user, category, values):
    if category not in ALERT_OPTIONAL_CATEGORIES:
        raise ValidationError({'category': 'Select an optional alert category.'})
    if not values or any(type(value) is not bool for value in values.values()):
        raise ValidationError({'detail': 'Provide boolean channel preferences.'})
    if category == 'hub_tags':
        if set(values) != {'email_enabled'}:
            raise ValidationError({'detail': 'Hub tag notifications stay on in-app; only email can be changed.'})
        values = {**values, 'app_enabled': True}
    user = require_notification_recipient(user.pk)
    AlertPreference.objects.update_or_create(user=user, category=category, defaults=values)
    return alert_preferences(user)


def hub_tag_email_enabled(user_id):
    from notifications.alerts import alert_delivery_channels

    preference = AlertPreference.objects.filter(user_id=user_id, category='hub_tags').first()
    return alert_delivery_channels('hub_tag', preference)[1]


@transaction.atomic
def set_alert_event_preference(user, kind, values):
    from notifications.alerts import CATALOGUE, configurable_alert_channels

    if not isinstance(kind, str) or kind not in CATALOGUE:
        raise ValidationError({'kind': 'Select a configurable alert type.'})
    channels = configurable_alert_channels(kind)
    if not values or any(key not in channels or (value is not None and type(value) is not bool)
                         for key, value in values.items()):
        raise ValidationError({'detail': 'Provide a configurable channel and choose on, off or the category default.'})

    user = require_notification_recipient(user.pk)
    category = CATALOGUE[kind][0]
    preference, _ = AlertPreference.objects.select_for_update().get_or_create(user=user, category=category)
    overrides = {**preference.event_overrides.get(kind, {}), **values}
    overrides = {channel: value for channel, value in overrides.items() if value is not None}
    if overrides:
        preference.event_overrides[kind] = overrides
    else:
        preference.event_overrides.pop(kind, None)
    preference.save(update_fields=['event_overrides'])
    return alert_preferences(user)
