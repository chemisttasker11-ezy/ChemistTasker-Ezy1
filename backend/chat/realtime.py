"""Chat realtime helpers: unread-message badges, read receipts and who may receive chat updates."""
import logging
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from typing import Optional
from django.db.models import F, Q
from chat.models import Conversation
from memberships.models import Membership, PHARMACY_STAFF_EMPLOYMENT_TYPES
from chat.models import Message, Participant
from chat.text import chat_display_name, mask_chat_email
from notifications.services import _broadcast

ROOM_GROUP_FMT = "room.{room_id}"   # channel-layer group of one chat room
from infrastructure.channel_groups import USER_GROUP_FMT


log = logging.getLogger(__name__)


def broadcast_room_event(room_id, event):
    """Keep a channel outage separate from the already-saved message/reaction."""
    try:
        layer = get_channel_layer()
        if layer:
            async_to_sync(layer.group_send)(ROOM_GROUP_FMT.format(room_id=room_id), event)
    except Exception:
        log.exception("Chat event %s unavailable for room %s", event.get("type"), room_id)


def broadcast_message_badge(
    participant: Participant,
    sender_membership_id: Optional[int] = None,
    sender_user_id: Optional[int] = None,
) -> None:
    if not participant_can_receive_chat_updates(participant):
        return
    # Skip notifying the sender (by membership or user id) if provided
    if sender_membership_id and participant.membership_id == sender_membership_id:
        return
    if sender_user_id and getattr(participant.membership, "user_id", None) == sender_user_id:
        return
    user = getattr(participant.membership, "user", None)
    if not user or not user.is_active:
        return
    unread = calculate_unread_messages(participant)
    latest = (
        Message.objects
        .filter(conversation_id=participant.conversation_id)
        .select_related("sender__user")
        .order_by("-created_at")
        .first()
    )
    sender_name = ""
    body_preview = ""
    if latest and not latest.is_deleted:
        sender_user = getattr(latest.sender, "user", None)
        if sender_user:
            sender_name = chat_display_name(sender_user)
        body_preview = mask_chat_email((latest.body or "").strip())
    conversation_title = getattr(participant.conversation, "title", "") if hasattr(participant, "conversation") else ""
    _broadcast(user.id, "message.badge", {
        "conversation_id": participant.conversation_id,
        "unread": unread,
        "sender_name": sender_name,
        "body_preview": body_preview[:160] if body_preview else "",
        "conversation_title": mask_chat_email(conversation_title or ""),
    })


def broadcast_message_read(participant: Participant) -> None:
    if not participant_can_receive_chat_updates(participant):
        return
    user = getattr(participant.membership, "user", None)
    if not user or not user.is_active:
        return
    _broadcast(user.id, "message.read", {"conversation_id": participant.conversation_id})
    unread = calculate_unread_messages(participant)
    _broadcast(user.id, "message.badge", {"conversation_id": participant.conversation_id, "unread": unread})


def calculate_unread_messages(participant: Participant) -> int:
    """Count unread messages for the current authorized user, not a legacy membership alias."""
    qs = Message.objects.filter(conversation_id=participant.conversation_id).exclude(
        sender__user_id=participant.membership.user_id,
    )
    if participant.last_read_at:
        qs = qs.filter(created_at__gt=participant.last_read_at)
    return qs.count()


def participant_can_receive_chat_updates(participant: Participant, *, ignore_private_block=False) -> bool:
    """
    Keep realtime/push chat delivery aligned with ConversationViewSet visibility.
    Favorite locum memberships are intentionally not members of pharmacy community
    chats, even if a legacy Participant row exists.
    """
    membership = getattr(participant, "membership", None)
    conversation = getattr(participant, "conversation", None)
    user = getattr(membership, "user", None)
    if not membership or not conversation or not user or not user.is_active:
        return False
    if membership.status != Membership.Status.ACCEPTED:
        return False
    if conversation.type == Conversation.Type.DM and not ignore_private_block:
        from chat.private_blocks import hidden_direct_rooms
        if hidden_direct_rooms(user.pk).filter(pk=conversation.pk).exists():
            return False
    if conversation.type == Conversation.Type.DM and membership.employment_type == "CONTACT":
        # External contacts have intentionally inactive CONTACT memberships,
        # not the same as a revoked pharmacy staff membership.
        return True
    if conversation.type == Conversation.Type.GROUP and participant.is_admin:
        from chat.policy import communication_admin_pharmacy_ids

        if (membership.is_active or membership.employment_type == 'CONTACT') and (
            not conversation.pharmacy_id or conversation.pharmacy_id == membership.pharmacy_id
        ) and membership.pharmacy_id in communication_admin_pharmacy_ids(user):
            return True
    if not membership.is_active or membership.employment_type == 'CONTACT':
        return False
    if conversation.type == Conversation.Type.GROUP and conversation.pharmacy_id:
        return (
            membership.pharmacy_id == conversation.pharmacy_id
            and membership.employment_type in PHARMACY_STAFF_EMPLOYMENT_TYPES
        )
    return True


def authorized_participant(conversation_id, user_id, *, ignore_private_block=False):
    """Legacy rooms may have revoked and valid memberships for the same user."""
    participants = Participant.objects.filter(
        conversation_id=conversation_id, membership__user_id=user_id,
    ).select_related("membership__user", "conversation")
    return next((p for p in participants if participant_can_receive_chat_updates(p, ignore_private_block=ignore_private_block)), None)


def writable_participant(conversation_id, user_id):
    """History access is deliberately distinct from permission to send/edit."""
    from chat.policy import dm_is_writable

    participant = authorized_participant(conversation_id, user_id)
    if participant and dm_is_writable(participant.conversation, user_id):
        return participant
    return None


def accessible_conversations_queryset(user):
    """REST visibility and WS membership must agree after role revocation.

    Preserve DM-only inactive CONTACT users, but never grant a revoked
    pharmacy staff membership access to community, custom or direct rooms.
    """
    if not user or not getattr(user, "is_authenticated", False) or not user.is_active:
        return Conversation.objects.none()
    active = Membership.objects.filter(
        user=user, is_active=True, status=Membership.Status.ACCEPTED,
    )
    active_participants = Participant.objects.filter(
        membership__in=active.exclude(employment_type='CONTACT'),
    ).values_list("conversation_id", flat=True)
    contacts = Participant.objects.filter(
        membership__user=user,
        membership__employment_type="CONTACT",
        membership__status=Membership.Status.ACCEPTED,
        conversation__type=Conversation.Type.DM,
    ).values_list("conversation_id", flat=True)
    staff_pharmacies = active.filter(
        employment_type__in=PHARMACY_STAFF_EMPLOYMENT_TYPES,
    ).values_list("pharmacy_id", flat=True)
    from chat.policy import communication_admin_pharmacy_ids
    scoped_admins = Participant.objects.filter(
        membership__user=user, membership__status=Membership.Status.ACCEPTED,
        membership__pharmacy_id__in=communication_admin_pharmacy_ids(user),
        is_admin=True, conversation__type=Conversation.Type.GROUP,
    ).filter(Q(membership__is_active=True) | Q(membership__employment_type='CONTACT')).filter(
        Q(conversation__pharmacy__isnull=True) |
        Q(conversation__pharmacy_id=F('membership__pharmacy_id')),
    ).values_list('conversation_id', flat=True)
    from chat.private_blocks import hidden_direct_rooms
    return Conversation.objects.filter(
        Q(pk__in=scoped_admins)
        | Q(pk__in=active_participants, pharmacy__isnull=True)
        | Q(pk__in=contacts, type=Conversation.Type.DM)
        | Q(type=Conversation.Type.GROUP, pharmacy_id__in=staff_pharmacies)
    ).exclude(pk__in=hidden_direct_rooms(user.pk).values('pk')).distinct()
