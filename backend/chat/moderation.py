"""Private chat report intake. No booking, incident or cancellation side effects."""
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.throttling import UserRateThrottle

from chat.models import ChatReport, Message
from chat.realtime import authorized_participant
from chat.text import sanitize_chat_text


class ChatReportThrottle(UserRateThrottle):
    scope = 'chat_report'
    rate = '30/min'


class ChatReportInput(serializers.Serializer):
    reason = serializers.ChoiceField(choices=ChatReport.Reason.choices)
    details = serializers.CharField(max_length=500, required=False, allow_blank=True, default='')
    user_id = serializers.IntegerField(min_value=1, required=False)

    def validate_details(self, value):
        return sanitize_chat_text(value)


@transaction.atomic
def submit_chat_report(*, reporter, room_id, data, message_id=None):
    if not authorized_participant(room_id, reporter.pk):
        raise PermissionDenied('This conversation is unavailable.')
    form = ChatReportInput(data=data)
    form.is_valid(raise_exception=True)
    values = form.validated_data
    reported_body = ''
    if message_id is not None:
        if 'user_id' in values:
            raise ValidationError({'user_id': 'Do not specify a user when reporting a message.'})
        # Serialize evidence capture against edit and removal. A deleted message
        # cannot recreate confidential content that has already been purged.
        message = get_object_or_404(
            Message.objects.select_for_update(of=('self',)).select_related('sender'),
            pk=message_id, conversation_id=room_id, is_deleted=False,
        )
        target_id = message.sender.user_id if message.sender_id else None
        reported_body = sanitize_chat_text(message.body)
        subject_key = f'message:{message.pk}'
    else:
        target_id = values.get('user_id')
        if not target_id or not authorized_participant(room_id, target_id, ignore_private_block=True):
            raise PermissionDenied('This chat participant is unavailable.')
        subject_key = f'room:{room_id}:user:{target_id}'
    if target_id is None or target_id == reporter.pk:
        raise ValidationError({'detail': 'Choose another participant or their message.'})
    _, created = ChatReport.objects.get_or_create(
        reporter=reporter, subject_key=subject_key,
        defaults={
            'reported_user_id': target_id, 'room_id': room_id, 'message_id': message_id,
            'reason': values['reason'], 'details': values['details'],
            'reported_body': reported_body,
        },
    )
    return created
