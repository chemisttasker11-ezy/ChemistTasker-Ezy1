"""Allowlisted, owner-scoped availability replay. No generic offline mutation API."""
import hashlib
import json
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import serializers
from rest_framework.exceptions import APIException, NotFound, PermissionDenied

from talent.models import AvailabilityOfflineChange, UserAvailability
from talent.availability_review import mark_availability_changed
from talent.serializers.availability import UserAvailabilitySerializer


class OfflineChangeConflict(APIException):
    status_code = 409
    default_code = 'offline_change_conflict'


class OfflineAvailabilitySerializer(serializers.Serializer):
    request_id = serializers.UUIDField()
    operation = serializers.ChoiceField(choices=('create', 'update', 'delete'))
    observed_at = serializers.DateTimeField()
    id = serializers.IntegerField(min_value=1, required=False)
    expected_updated_at = serializers.DateTimeField(required=False)
    values = serializers.DictField(required=False)

    def validate(self, attrs):
        unknown = set(self.initial_data) - set(self.fields)
        if unknown:
            raise serializers.ValidationError({'detail': 'Unsupported availability change fields.'})
        for field in ('observed_at', 'expected_updated_at'):
            if field not in self.initial_data:
                continue
            raw = self.initial_data[field]
            parsed = parse_datetime(raw) if isinstance(raw, str) else None
            if parsed is None or timezone.is_naive(parsed):
                raise serializers.ValidationError({field: 'Include the original time zone offset.'})
        operation = attrs['operation']
        if operation != 'create' and ('id' not in attrs or 'expected_updated_at' not in attrs):
            raise serializers.ValidationError({'detail': 'The saved row and its version are required.'})
        if operation == 'create' and ('id' in attrs or 'expected_updated_at' in attrs):
            raise serializers.ValidationError({'detail': 'A new slot cannot replace an existing row.'})
        if operation == 'delete' and attrs.get('values'):
            raise serializers.ValidationError({'values': 'Delete does not accept replacement values.'})
        values = attrs.get('values', {})
        allowed = set(UserAvailabilitySerializer.Meta.fields) - {'id', 'updated_at'}
        if set(values) - allowed or (operation != 'delete' and not values):
            raise serializers.ValidationError({'values': 'Only availability fields are accepted.'})
        if len(str(values.get('notes', ''))) > 1000:
            raise serializers.ValidationError({'values': 'Notes must be at most 1000 characters.'})
        return attrs


@transaction.atomic
def apply_offline_availability(user, payload):
    parsed = OfflineAvailabilitySerializer(data=payload)
    parsed.is_valid(raise_exception=True)
    change = parsed.validated_data
    fingerprint = hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(',', ':'),
                                             allow_nan=False).encode()).hexdigest()
    # Serializes duplicate keys even for create/delete, which have no target row to lock.
    user = get_user_model().objects.select_for_update(no_key=True).get(pk=user.pk)
    if not user.is_active:
        raise PermissionDenied('An active account is required to sync availability.')
    receipt = AvailabilityOfflineChange.objects.filter(user=user, request_id=change['request_id']).first()
    if receipt:
        if receipt.fingerprint != fingerprint:
            raise OfflineChangeConflict({'code': 'IDEMPOTENCY_PAYLOAD_MISMATCH',
                                         'detail': 'This saved request already belongs to another change.'})
        return receipt.result
    now = timezone.now()
    if change['observed_at'] < now - timedelta(days=14) or change['observed_at'] > now + timedelta(minutes=5):
        raise OfflineChangeConflict({'code': 'OFFLINE_CHANGE_EXPIRED',
                                     'detail': 'This saved change is too old or has an invalid device time. Review it again.'})
    instance = None
    if change['operation'] != 'create':
        instance = UserAvailability.objects.select_for_update().filter(user=user, pk=change['id']).first()
        if instance is None:
            raise NotFound('This availability slot is no longer available to your account.')
        if instance.updated_at != change['expected_updated_at']:
            raise OfflineChangeConflict({'code': 'AVAILABILITY_CHANGED',
                                         'detail': 'This slot changed while offline. Reload and review your draft.'})
    if change['operation'] == 'delete':
        result = {'operation': 'delete', 'id': instance.pk}
        instance.delete()
    else:
        serializer = UserAvailabilitySerializer(instance, data=change['values'], partial=instance is not None)
        try:
            serializer.is_valid(raise_exception=True)
        except serializers.ValidationError as exc:
            # Preserve the offline conflict contract while sharing the online date rule.
            if any(error.code == 'past_date' for error in exc.detail.get('date', [])):
                raise OfflineChangeConflict({'code': 'AVAILABILITY_DATE_PASSED',
                    'detail': 'The availability date passed before this change was sent.'}) from exc
            raise
        row = serializer.save(user=user)
        result = {'operation': change['operation'], 'id': row.pk, 'updated_at': row.updated_at.isoformat()}
    mark_availability_changed(user)
    result['request_id'] = str(change['request_id'])
    AvailabilityOfflineChange.objects.create(user=user, request_id=change['request_id'],
                                              fingerprint=fingerprint, result=result)
    return result
