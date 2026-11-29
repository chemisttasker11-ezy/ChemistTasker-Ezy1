"""Canonical message removal: own messages or current scoped group moderation."""
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied
from django.shortcuts import get_object_or_404

from chat.models import Message
from chat.private_blocks import lock_dm_write_scope
from chat.policy import can_moderate_group_messages
from chat.realtime import broadcast_room_event, writable_participant


@transaction.atomic
def delete_chat_message(message_id, actor):
    visible = get_object_or_404(Message.objects.select_related('conversation'), pk=message_id)
    if not lock_dm_write_scope(visible.conversation, actor.pk):
        raise PermissionDenied('This chat is read-only.')
    message = get_object_or_404(Message.objects.select_for_update(), pk=message_id)
    participant = writable_participant(message.conversation_id, actor.pk)
    if not participant:
        raise PermissionDenied("You are not an active participant in this conversation.")
    own_message = message.sender_id == participant.membership_id
    if not own_message and not can_moderate_group_messages(message.conversation, actor):
        raise PermissionDenied("You are not authorized to remove this message.")
    if message.is_deleted:
        return
    attachment_name = message.attachment.name if message.attachment else None
    storage = message.attachment.storage if attachment_name else None
    message.is_deleted = True
    message.body = ""
    message.original_body = None
    message.attachment = None
    message.attachment_filename = None
    message.attachment_scan_state = "unverified"
    if not own_message:
        message.moderated_by = actor
        message.moderated_at = timezone.now()
    message.save(update_fields=[
        'is_deleted', 'body', 'original_body', 'attachment', 'attachment_filename', 'attachment_scan_state',
        'moderated_by', 'moderated_at',
    ])
    if attachment_name:
        transaction.on_commit(lambda: storage.delete(attachment_name), robust=True)
    transaction.on_commit(lambda: broadcast_room_event(message.conversation_id, {
        'type': 'message.deleted', 'message_id': message.pk,
    }))
