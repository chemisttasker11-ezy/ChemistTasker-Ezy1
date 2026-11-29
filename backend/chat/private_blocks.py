"""Private, account-scoped direct-chat blocking, separate from marketplace restrictions."""
from django.db import transaction
from django.db.models import Q
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError

from chat.models import ChatBlock, Conversation, make_dm_key
from chat.text import chat_display_name


def dm_pair(conversation):
    participants = set(conversation.participants.exclude(
        membership__user_id__isnull=True,
    ).values_list('membership__user_id', flat=True))
    if conversation.dm_key:
        try:
            pair = {int(value) for value in conversation.dm_key.split(':')}
        except ValueError:
            return set()
        if len(pair) != 2 or not participants.issubset(pair):
            return set()
    else:
        pair = participants
    return pair if len(pair) == 2 else set()


def lock_chat_pair(user_a, user_b):
    """Serialize a block and DM writers using one consistent user-row order."""
    from users.models import User

    return list(User.objects.select_for_update().filter(pk__in=[user_a, user_b]).order_by('pk'))


def lock_dm_write_scope(conversation, actor_id):
    if conversation.type != Conversation.Type.DM:
        return True
    pair = dm_pair(conversation)
    if actor_id not in pair:
        return False
    return len(lock_chat_pair(*sorted(pair))) == 2


def pair_blocked(user_a, user_b):
    return ChatBlock.objects.filter(
        Q(blocker_id=user_a, blocked_id=user_b) | Q(blocker_id=user_b, blocked_id=user_a),
    ).exists()


def hidden_direct_rooms(user_id):
    blocked = list(ChatBlock.objects.filter(blocker_id=user_id).values_list('blocked_id', flat=True))
    if not blocked:
        return Conversation.objects.none()
    # Include keyed rooms with a deleted participant and old unkeyed rooms.
    keys = [make_dm_key(user_id, other) for other in blocked]
    return Conversation.objects.filter(type=Conversation.Type.DM).filter(
        Q(dm_key__in=keys) | Q(participants__membership__user_id__in=blocked),
    ).distinct()


def blocked_contacts(user_id):
    return [
        {'user_id': row.blocked_id, 'name': chat_display_name(row.blocked), 'created_at': row.created_at}
        for row in ChatBlock.objects.filter(blocker_id=user_id).select_related('blocked').order_by('-created_at')
    ]


@transaction.atomic
def block_chat_contact(*, actor_id, room_id, target_id):
    from chat.realtime import authorized_participant

    target_id = serializers.IntegerField(min_value=1).run_validation(target_id)
    if target_id == actor_id:
        raise ValidationError({'detail': 'Choose another participant.'})
    # A repeat request can succeed even after the room was hidden for this actor.
    if ChatBlock.objects.filter(blocker_id=actor_id, blocked_id=target_id).exists():
        return
    if not authorized_participant(room_id, actor_id) or not authorized_participant(
        room_id, target_id, ignore_private_block=True,
    ):
        raise PermissionDenied('This chat participant is unavailable.')
    if len(lock_chat_pair(actor_id, target_id)) != 2:
        raise PermissionDenied('This chat participant is unavailable.')
    if ChatBlock.objects.filter(blocker_id=actor_id, blocked_id=target_id).exists():
        return
    if not authorized_participant(room_id, actor_id) or not authorized_participant(
        room_id, target_id, ignore_private_block=True,
    ):
        raise PermissionDenied('This chat participant is unavailable.')
    ChatBlock.objects.create(blocker_id=actor_id, blocked_id=target_id)


@transaction.atomic
def unblock_chat_contact(actor_id, target_id):
    # Only the actor's own row can be removed; never disclose the other party's preference.
    if ChatBlock.objects.filter(blocker_id=actor_id, blocked_id=target_id).exists():
        lock_chat_pair(actor_id, target_id)
        ChatBlock.objects.filter(blocker_id=actor_id, blocked_id=target_id).delete()
