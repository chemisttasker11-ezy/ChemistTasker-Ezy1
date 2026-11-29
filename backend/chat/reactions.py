"""Canonical reaction mutations, with revisioned snapshots for HTTP and sockets."""
from django.db import transaction
from django.shortcuts import get_object_or_404
from emoji import is_emoji
from rest_framework.exceptions import PermissionDenied, ValidationError

from chat.models import Message, MessageReaction
from chat.private_blocks import lock_dm_write_scope
from chat.realtime import broadcast_room_event, writable_participant


@transaction.atomic
def mutate_reaction(message_id, user_id, reaction, *, toggle):
    visible = get_object_or_404(Message.objects.select_related('conversation'), pk=message_id)
    if not lock_dm_write_scope(visible.conversation, user_id):
        raise PermissionDenied({'error': 'Not authorized to react to messages in this conversation.'})
    message = get_object_or_404(Message.objects.select_for_update(), pk=message_id)
    if not writable_participant(message.conversation_id, user_id):
        raise PermissionDenied({'error': 'Not authorized to react to messages in this conversation.'})
    if message.is_deleted:
        raise ValidationError({'detail': 'This message was deleted.'})
    if (toggle or reaction is not None) and (
        not isinstance(reaction, str) or len(reaction) > 32 or not is_emoji(reaction)
    ):
        raise ValidationError({'detail': 'Invalid reaction.'})

    # The message row serializes every writer, including old POST clients.
    rows = list(MessageReaction.objects.filter(message=message, user_id=user_id).order_by('pk'))
    desired = None if toggle and rows and rows[0].reaction == reaction else reaction
    changed = (len(rows) != (1 if desired is not None else 0)
               or (desired is not None and rows and rows[0].reaction != desired))
    if changed:
        MessageReaction.objects.filter(message=message, user_id=user_id).delete()
        if desired is not None:
            MessageReaction.objects.create(message=message, user_id=user_id, reaction=desired)
        message.reaction_revision += 1
        message.save(update_fields=['reaction_revision'])
    snapshot = {
        'reaction_revision': message.reaction_revision,
        'reactions': list(MessageReaction.objects.filter(message=message).order_by('pk').values('reaction', 'user_id')),
    }
    if changed:
        event = {'type': 'reaction.updated', 'message_id': message.pk, **snapshot}
        transaction.on_commit(lambda: broadcast_room_event(message.conversation_id, event))
    return snapshot, desired is not None
