"""Notification services: create/deliver notifications (database, WebSocket, Expo push) and mark them read."""
from __future__ import annotations

from typing import Iterable, Optional, Sequence
import logging
import re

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



def _send_expo_push(
    tokens: Sequence[str], title: str, body: str, data: Optional[dict] = None, *, timeout=5,
) -> bool:
    """Attempt once; return True only when the client failed before connecting."""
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
        try:
            response = requests.post(
                "https://exp.host/--/api/v2/push/send",
                json=payloads,
                timeout=timeout,
                # A redirected connection can fail after the first server
                # accepted the batch. Never follow a redirect.
                allow_redirects=False,
            )
        except requests.exceptions.ConnectTimeout:
            # Requests distinguishes this documented pre-connect, retryable
            # failure from ReadTimeout and generic connection errors.
            logger.warning("Expo push transport could not connect for %d devices", len(payloads))
            return True
        # Push is a disposable transport; record failure without exposing tokens or
        # changing durable in-app notifications. HTTP/ticket outcomes are not replayed.
        if not (200 <= response.status_code < 300):
            logger.warning("Expo push transport returned HTTP %s for %d devices",
                           response.status_code, len(payloads))
            return False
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


# The legacy producers do not yet emit through the financial catalogue.
_LEGACY_INVOICE_KINDS = frozenset({'invoice_issue', 'invoice_revision_requested', 'invoice_approved_for_payment'})
_LEGACY_PAYMENT_KINDS = frozenset({
    'shift_payment_refund_required', 'shift_payment_expired',
    'shift_payment_finalized_owner', 'shift_payment_finalized_worker',
})
_POSITIVE_ID = r'[1-9][0-9]{0,18}'
_MONEY_PUSH_PATH = re.compile(
    r'/dashboard/(?:alerts|invoices|owner/overview\?view=billing'
    rf'|organization/overview\?billing=1(?:&pharmacy_id={_POSITIVE_ID})?'
    rf'|(?:pharmacist|otherstaff|explorer|owner|organization|admin/{_POSITIVE_ID})'
    rf'/(?:shifts|invoice)/{_POSITIVE_ID})'
)


def _push_content(notification):
    # Import at dispatch: the catalogue itself calls this delivery service.
    from notifications.alerts import CATALOGUE

    payload = notification.payload or {}
    kind, legacy = payload.get('kind'), payload.get('notification_kind')
    definition = CATALOGUE.get(kind) if isinstance(kind, str) else None
    catalogued_money = definition is not None and definition[0] == 'money'
    legacy_invoice = isinstance(kind, str) and kind in _LEGACY_INVOICE_KINDS
    legacy_payment = isinstance(legacy, str) and legacy in _LEGACY_PAYMENT_KINDS
    if not (catalogued_money or legacy_invoice or legacy_payment or payload.get('category') == 'money'):
        return notification.title, notification.body, {**payload}, notification.action_url

    # GM22-23: amounts remain in the authenticated inbox/email, never in
    # device preview text or arbitrary push extras. Copy only routing metadata.
    data = {'category': 'money'}
    if catalogued_money or legacy_invoice:
        data['kind'] = kind
    if catalogued_money:
        data['important'] = definition[1]
    elif type(payload.get('important')) is bool:
        data['important'] = payload['important']
    if legacy_payment:
        data['notification_kind'] = legacy
        for field in ('shift_id', 'offer_id'):
            if type(payload.get(field)) is int and payload[field] > 0:
                data[field] = payload[field]
    if kind in ('subscription_payment_failed', 'subscription_grace_ended'):
        if type(payload.get('pharmacy_id')) is int and payload['pharmacy_id'] > 0:
            data['pharmacy_id'] = payload['pharmacy_id']
    title = definition[2] if catalogued_money else 'Financial update'
    # Existing money links contain only fixed controls and numeric IDs. Do
    # not let an unexpected query/fragment carry a note or amount to Expo.
    action_url = notification.action_url or ''
    safe_path = action_url if _MONEY_PUSH_PATH.fullmatch(action_url) else ''
    return title, 'Open ChemistTasker for details.', data, safe_path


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
    if push_allowed_for_notification(notification) and notification_is_authorized(notification, dispatch=True):
        tokens = list(
            DeviceToken.objects.filter(user_id=notification.user_id, active=True).values_list("token", flat=True)
        )
        title, body, push_data, push_path = _push_content(notification)
        push_data['notification_id'] = notification.pk
        if push_path:
            # Do not let domain payload data replace the persisted destination.
            push_data['action_url'] = push_path
        connect_failed = _send_expo_push(tokens, title=title, body=body, data=push_data)
        if connect_failed is True and notification.type == Notification.Type.ALERT:
            try:
                with transaction.atomic():
                    current = _current_notification_for_delivery(notification)
                    if (current is None or current.type != notification.type
                            or current.payload != notification.payload or current.title != notification.title
                            or current.body != notification.body or current.action_url != notification.action_url
                            or not push_allowed_for_notification(current)
                            or not notification_is_authorized(current, dispatch=True)):
                        return
                    active = set(DeviceToken.objects.filter(
                        user_id=current.user_id, active=True, token__in=tokens,
                    ).values_list("token", flat=True))
            except Exception:
                # A retry is best-effort and must fail closed if its current
                # eligibility cannot be rechecked.
                logger.warning("Expo alert retry eligibility could not be verified")
                return
            # Never add a new device to an old batch. There is no loop, delayed
            # resend, or retry on the second result.
            _send_expo_push(
                [token for token in tokens if token in active],
                title=title, body=body, data=push_data, timeout=(1, 2),
            )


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
    existing = {p.category: p for p in AlertPreference.objects.filter(user=user)}
    return {
        'categories': {category: {
            'app_enabled': True if category == 'hub_tags' else (existing[category].app_enabled if category in existing else True),
            'email_enabled': existing[category].email_enabled if category in existing else True,
        } for category in ALERT_OPTIONAL_CATEGORIES},
        'mandatory': list(ALERT_MANDATORY_CATEGORIES),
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
    return not AlertPreference.objects.filter(user_id=user_id, category='hub_tags', email_enabled=False).exists()
