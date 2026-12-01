"""Server-authoritative chat notification silence; never mutates room history."""
from datetime import timedelta
from django.db import transaction

from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from notifications.models import ChatNotificationMute
from notifications.recipient_lock import require_notification_recipient


MUTE_DURATIONS = {
    '1h': timedelta(hours=1),
    '8h': timedelta(hours=8),
    '24h': timedelta(days=1),
    '7d': timedelta(days=7),
    'indefinite': None,
}


def active_chat_mutes(user_id, *, now=None):
    now = now if now is not None else timezone.now()
    return ChatNotificationMute.objects.filter(user_id=user_id).filter(
        Q(muted_until__isnull=True) | Q(muted_until__gt=now),
    )


def chat_notification_muted(user_id, conversation_id, *, now=None):
    return active_chat_mutes(user_id, now=now).filter(
        Q(conversation_id=conversation_id) | Q(conversation__isnull=True),
    ).exists()


def chat_mute_state(user_id, conversation_id=None):
    row = active_chat_mutes(user_id).filter(conversation_id=conversation_id).first()
    return {
        'muted': row is not None,
        'muted_until': row.muted_until if row else None,
    }


@transaction.atomic
def set_chat_mute(user_id, conversation_id, duration):
    if not isinstance(duration, str) or duration not in (*MUTE_DURATIONS, 'off'):
        raise ValidationError({'duration': 'Select an available mute duration or turn muting off.'})
    require_notification_recipient(user_id)
    if duration == 'off':
        ChatNotificationMute.objects.filter(
            user_id=user_id, conversation_id=conversation_id,
        ).delete()
    else:
        delta = MUTE_DURATIONS[duration]
        ChatNotificationMute.objects.update_or_create(
            user_id=user_id, conversation_id=conversation_id,
            defaults={'muted_until': timezone.now() + delta if delta else None},
        )
    return chat_mute_state(user_id, conversation_id)
