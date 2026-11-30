"""Private chat report intake. No booking, incident or cancellation side effects."""
from django.db import transaction
from django.db.models import Q
from django.contrib.auth import get_user_model
from django.conf import settings
from django.utils import timezone
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.throttling import UserRateThrottle

from chat.models import ChatReport, ChatReportReview, Message
from notifications.alerts import emit_alert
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
    report, created = ChatReport.objects.get_or_create(
        reporter=reporter, subject_key=subject_key,
        defaults={
            'reported_user_id': target_id, 'room_id': room_id, 'message_id': message_id,
            'reason': values['reason'], 'details': values['details'],
            'reported_body': reported_body,
        },
    )
    if created:
        reviewers = get_user_model().objects.filter(is_active=True, is_staff=True).filter(
            Q(is_superuser=True)
            | Q(user_permissions__content_type__app_label='chat', user_permissions__codename='change_chatreport')
            | Q(groups__permissions__content_type__app_label='chat', groups__permissions__codename='change_chatreport')
        ).values_list('pk', flat=True).distinct()
        emit_alert(event_key=f'chat-report:{report.pk}:created', kind='chat_report_created',
                   recipient_ids=list(reviewers), action_url=_review_url(report))
    return created


def _review_url(report):
    return '/' + settings.ADMIN_URL.strip('/') + f'/chat/chatreport/{report.pk}/change/'


def _require_reviewer(actor):
    if not actor.is_active or not actor.is_staff or not actor.has_perm('chat.change_chatreport'):
        raise PermissionDenied('A platform moderation reviewer is required.')


def authorize_report_alert(event):
    try:
        _require_reviewer(event.user)
    except PermissionDenied:
        return False
    parts = event.event_key.split(':')
    if len(parts) != 3 or parts[0] != 'chat-report' or not parts[1].isdecimal():
        return False
    report = ChatReport.objects.filter(pk=parts[1], resolved_at__isnull=True).first()
    if report is None or event.action_url != _review_url(report):
        return False
    return event.kind == 'chat_report_created' or report.assigned_to_id == event.user_id


@transaction.atomic
def claim_chat_report(report_id, actor):
    _require_reviewer(actor)
    report = get_object_or_404(ChatReport.objects.select_for_update(), pk=report_id)
    if report.resolved_at is not None or report.assigned_to_id is not None:
        return False
    report.assigned_to = actor
    report.assigned_at = timezone.now()
    report.save(update_fields=['assigned_to', 'assigned_at'])
    ChatReportReview.objects.create(report=report, actor=actor, action='claimed')
    emit_alert(event_key=f'chat-report:{report.pk}:claimed', kind='chat_report_assigned',
               recipient_ids=[actor.pk], action_url=_review_url(report))
    return True


@transaction.atomic
def resolve_chat_report(report_id, actor):
    _require_reviewer(actor)
    report = get_object_or_404(ChatReport.objects.select_for_update(), pk=report_id)
    if report.resolved_at is not None:
        return False
    if report.assigned_to_id is None:
        claim_chat_report(report.pk, actor)
        report.refresh_from_db()
    report.resolved_at = timezone.now()
    report.resolved_by = actor
    report.save(update_fields=['resolved_at', 'resolved_by'])
    ChatReportReview.objects.create(report=report, actor=actor, action='resolved')
    return True
