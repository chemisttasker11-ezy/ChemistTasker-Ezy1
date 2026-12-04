"""Thin issuer-scoped transport for the canonical reminder service."""
from django.utils.cache import patch_vary_headers
from django.views.decorators.cache import never_cache
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .permissions import CanAccessFinance
from .reminders import MAX_NOTE_LENGTH, reminder_response, reserve_reminder


class ReminderInput(serializers.Serializer):
    version = serializers.IntegerField(min_value=1)
    request_key = serializers.UUIDField()
    confirmed = serializers.BooleanField()
    note = serializers.CharField(max_length=MAX_NOTE_LENGTH, allow_blank=True, default='')


@never_cache
@api_view(['POST'])
@permission_classes([IsAuthenticated, CanAccessFinance])
def invoice_reminder(request, pk):
    schema = ReminderInput(data=request.data)
    schema.is_valid(raise_exception=True)
    values = schema.validated_data
    if not values.pop('confirmed'):
        raise ValidationError('Confirm sending the reminder and attached invoice.')
    delivery, created = reserve_reminder(invoice_id=pk, owner=request.user, **values)
    data, status = reminder_response(delivery, created)
    response = Response(data, status=status)
    response['Cache-Control'] = 'private, no-store'
    patch_vary_headers(response, ('Authorization', 'Cookie'))
    return response
