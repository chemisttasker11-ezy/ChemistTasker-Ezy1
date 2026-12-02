"""Notifications API: paginated list, mark-read and device-token registration."""
import logging
from django.db import transaction
from notifications.recipient_lock import require_notification_recipient

log = logging.getLogger(__name__)


from rest_framework import mixins, permissions, viewsets
from rest_framework.views import APIView
from rest_framework.pagination import PageNumberPagination
from notifications.models import Notification, NotificationPushPreference
from rest_framework.response import Response
from rest_framework.exceptions import NotAuthenticated, ValidationError
from rest_framework.decorators import action
from notifications.services import (
    alert_preferences, alert_queryset, mark_notifications_read, set_alert_event_preference, set_alert_preference,
)
from users.models import DeviceToken
from notifications.serializers import DeviceTokenSerializer, NotificationSerializer, NotificationPushPreferenceSerializer


# -----------------------------------------------------------------------------
# Chat API
# -----------------------------------------------------------------------------
class NotificationPagination(PageNumberPagination):
    page_size = 20
    max_page_size = 100


class NotificationViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = NotificationSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = NotificationPagination

    def get_queryset(self):
        from notifications.services import authorized_notifications
        return authorized_notifications(self.request.user.pk).order_by('-created_at')

    @action(detail=False, methods=['post'], url_path='mark-read')
    def mark_read(self, request):
        ids = request.data.get('ids')
        if ids is not None and not isinstance(ids, list):
            raise ValidationError({"ids": "Provide a list of notification IDs."})
        marked = mark_notifications_read(request.user, notification_ids=ids or None)
        unread = self.get_queryset().filter(read_at__isnull=True).count()
        return Response({"marked": marked, "unread": unread})


class DeviceTokenViewSet(mixins.CreateModelMixin,
                         mixins.DestroyModelMixin,
                         viewsets.GenericViewSet):
    serializer_class = DeviceTokenSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return DeviceToken.objects.filter(user=self.request.user)

    @transaction.atomic
    def perform_create(self, serializer):
        user = self.request.user
        if not getattr(user, "is_authenticated", False):
            # Make the failure explicit so clients know to retry after login
            raise NotAuthenticated(detail="Login required before registering device token.")

        token = serializer.validated_data.get("token")
        platform = serializer.validated_data.get("platform")
        if not token or not platform:
            raise ValidationError({"detail": "Both token and platform are required."})

        user = require_notification_recipient(user.pk)

        log.info("Registering device token", extra={"user_id": getattr(user, "id", None), "platform": platform, "token_prefix": (token or "")[:8]})

        # upsert by token to avoid duplicates
        existing = DeviceToken.objects.filter(token=token).first()
        if existing:
            existing.platform = platform
            existing.user = user
            existing.active = True
            existing.save(update_fields=["platform", "user", "active", "updated_at"])
            return existing
        serializer.save(user=user, active=True)


class NotificationPushPreferenceView(APIView):
    """GET/PATCH only the authenticated user's push notification preferences."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        preference = NotificationPushPreference.objects.filter(user=request.user).first()
        if preference is None:
            preference = NotificationPushPreference(user=request.user)
        return Response(NotificationPushPreferenceSerializer(preference).data)

    @transaction.atomic
    def patch(self, request):
        user = require_notification_recipient(request.user.pk)
        preference, _ = NotificationPushPreference.objects.get_or_create(user=user)
        serializer = NotificationPushPreferenceSerializer(preference, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class AlertPagination(NotificationPagination):
    def paginate_queryset(self, queryset, request, view=None):
        self.unread = queryset.filter(read_at__isnull=True).count()
        return super().paginate_queryset(queryset, request, view)

    def get_paginated_response(self, data):
        response = super().get_paginated_response(data)
        response.data['unread_count'] = self.unread
        return response


class AlertViewSet(NotificationViewSet):
    pagination_class = AlertPagination
    """Non-chat inbox; the legacy notification endpoint remains unchanged."""
    def get_queryset(self):
        return alert_queryset(self.request.user)

    @action(detail=False, methods=['post'], url_path='mark-read')
    def mark_read(self, request):
        ids = request.data.get('ids')
        if ids is not None and (not isinstance(ids, list) or any(not isinstance(i, int) or isinstance(i, bool) for i in ids)):
            raise ValidationError({'ids': 'Provide a list of notification IDs.'})
        allowed = self.get_queryset().filter(read_at__isnull=True)
        if ids is not None:
            allowed = allowed.filter(id__in=ids)
        selected = list(allowed.values_list('id', flat=True))
        marked = mark_notifications_read(request.user, selected) if selected else 0
        unread = self.get_queryset().filter(read_at__isnull=True).count()
        return Response({'marked': marked, 'unread': unread})


class AlertPreferenceView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response(alert_preferences(request.user))

    def patch(self, request):
        category = request.data.get('category')
        values = {key: request.data[key] for key in ('app_enabled', 'email_enabled') if key in request.data}
        if 'kind' in request.data:
            if 'category' in request.data:
                raise ValidationError({'detail': 'Select either a category or an alert type.'})
            return Response(set_alert_event_preference(request.user, request.data['kind'], values))
        return Response(set_alert_preference(request.user, category, values))
