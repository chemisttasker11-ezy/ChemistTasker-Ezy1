"""Signal receivers of the chat app: realtime delivery of new messages and community-chat membership sync."""
import logging

from channels.layers import get_channel_layer
from django.db import transaction
from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver

from chat.models import Conversation, Message, Participant
from chat.realtime import (
    broadcast_room_event, broadcast_message_badge, participant_can_receive_chat_updates,
    authorized_participant,
)
from chat.serializers import MessageSerializer
from chat.text import chat_display_name, mask_chat_email
from memberships.models import Membership, PHARMACY_STAFF_EMPLOYMENT_TYPES
from notifications.models import Notification
from notifications.chat_preferences import chat_notification_muted
from notifications.services import notify_users

log = logging.getLogger(__name__)

CHAT_ROUTE_BY_ROLE = {
    "OWNER": "/dashboard/owner/chat",
    "PHARMACIST": "/dashboard/pharmacist/chat",
    "OTHER_STAFF": "/dashboard/otherstaff/chat",
    "ORG_STAFF": "/dashboard/organization/chat",
    "ORG_ADMIN": "/dashboard/organization/chat",
    "ORG_OWNER": "/dashboard/organization/chat",
    "EXPLORER": "/dashboard/explorer/chat",
}


def _chat_action_url_for_user(user, conversation_id: int) -> str:
    role = (getattr(user, "role", "") or "").upper()
    base = CHAT_ROUTE_BY_ROLE.get(role, "/dashboard/owner/chat")
    return f"{base}?conversationId={conversation_id}"


@receiver(post_save, sender=Message)
def broadcast_new_message(sender, instance, created, **kwargs):
    """
    Broadcast AFTER commit with fully-populated sender_details so the client
    can render name/avatar immediately (no extra fetch / no refresh needed).
    """
    if not created:
        return

    def _notify():
        try:
            layer = get_channel_layer()
            if not layer:
                log.warning("No channel layer configured; cannot broadcast message.created")
                # Durable delivery must not depend on a socket transport.

            # Re-fetch with related user so the serializer can include user_details
            msg = (
                Message.objects
                .select_related("sender__user")
                .get(pk=instance.pk)
            )

            if msg.is_deleted:
                return

            # 🔄 Build payload exactly like REST does
            payload = MessageSerializer(msg).data  # matches fields: id, conversation, sender{ id, user_details{...} }, body, attachment, attachment_url, created_at

            broadcast_room_event(msg.conversation_id, {
                "type": "message.created", "message": payload,
            })
            sender_user = getattr(msg.sender, "user", None)
            sender_user_id = getattr(sender_user, "id", None)
            sender_name = chat_display_name(sender_user)
            body_preview = mask_chat_email((msg.body or "").strip())
            if not body_preview:
                body_preview = "Sent an attachment." if msg.attachment else "New message."
            conversation_title = ""
            conversation = getattr(msg, "conversation", None)
            if conversation:
                if getattr(conversation, "pharmacy", None) and getattr(conversation.pharmacy, "name", ""):
                    conversation_title = conversation.pharmacy.name
                elif getattr(conversation, "title", ""):
                    conversation_title = conversation.title

            recipients_by_route = {}
            recipient_user_ids = set()
            for participant in Participant.objects.select_related("membership__user", "conversation").filter(conversation_id=msg.conversation_id):
                if not participant_can_receive_chat_updates(participant):
                    continue
                # Skip notifying the sender (membership or user) so they don't get self-badges
                if participant.membership_id == msg.sender_id:
                    continue
                if sender_user_id and getattr(participant.membership, "user_id", None) == sender_user_id:
                    continue
                participant_user = getattr(participant.membership, "user", None)
                if not participant_user or not participant_user.is_active or participant_user.id in recipient_user_ids:
                    continue
                recipient_user_ids.add(participant_user.id)
                # A legacy room can contain more than one valid membership
                # for a user. Deliver once, using the same read position as REST.
                current_participant = authorized_participant(msg.conversation_id, participant_user.id)
                if current_participant is None:
                    continue
                if chat_notification_muted(participant_user.id, msg.conversation_id):
                    continue
                broadcast_message_badge(current_participant, sender_user_id=sender_user_id)
                route = _chat_action_url_for_user(participant_user, msg.conversation_id)
                recipients_by_route.setdefault(route, set()).add(participant_user.id)

            for action_url, user_ids in recipients_by_route.items():
                notify_users(
                    user_ids,
                    title=sender_name or "New message",
                    body=(body_preview or "New message.")[:200],
                    notification_type=Notification.Type.MESSAGE,
                    action_url=action_url,
                    payload={
                        "conversation_id": msg.conversation_id,
                        "roomId": msg.conversation_id,
                        "message_id": msg.id,
                        "sender_user_id": sender_user_id,
                        "sender_name": sender_name,
                        "conversation_title": mask_chat_email(conversation_title),
                    },
                )
        except Exception:
            log.exception("Error while broadcasting message.created")

    transaction.on_commit(_notify)


@receiver(post_save, sender=Membership)
def sync_membership_to_community_chat(sender, instance, created, **kwargs):
    if (
        instance.is_active
        and instance.status == Membership.Status.ACCEPTED
        and instance.pharmacy
        and instance.employment_type in PHARMACY_STAFF_EMPLOYMENT_TYPES
    ):
        community_chat, chat_created = Conversation.objects.get_or_create(
            pharmacy=instance.pharmacy,
            type=Conversation.Type.GROUP,
            defaults={
                'title': instance.pharmacy.name,
                'created_by': instance.invited_by or instance.user
            }
        )
        Participant.objects.get_or_create(
            conversation=community_chat,
            membership=instance
        )
    elif instance.pharmacy_id:
        Participant.objects.filter(
            conversation__type=Conversation.Type.GROUP,
            conversation__pharmacy_id=instance.pharmacy_id,
            membership=instance,
        ).delete()


@receiver(post_delete, sender=Message)
def purge_deleted_message_attachment(sender, instance, **kwargs):
    if instance.attachment:
        name = instance.attachment.name
        storage = instance.attachment.storage
        transaction.on_commit(lambda: storage.delete(name), robust=True)
