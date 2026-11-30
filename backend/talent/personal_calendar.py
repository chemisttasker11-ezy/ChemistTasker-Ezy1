"""Consent-fenced, idempotent private busy snapshots. No booking mutations."""
import hashlib
import json
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import serializers
from rest_framework.exceptions import APIException, PermissionDenied

from talent.personal_calendar_models import PersonalCalendarBusyInterval, PersonalCalendarConnection


class CalendarConflict(APIException):
    status_code = 409
    default_detail = 'Calendar settings changed. Refresh before synchronizing.'
    default_code = 'calendar_conflict'


class StrictSerializer(serializers.Serializer):
    def to_internal_value(self, data):
        if not isinstance(data, dict) or set(data) - set(self.fields):
            raise serializers.ValidationError({'non_field_errors': ['Only the documented calendar fields are accepted.']})
        return super().to_internal_value(data)


class IdentityInput(StrictSerializer):
    account_id = serializers.IntegerField(min_value=1)


class ConsentInput(IdentityInput):
    consent_id = serializers.UUIDField()
    expected_consent_id = serializers.UUIDField(allow_null=True)
    export_enabled = serializers.BooleanField()
    import_enabled = serializers.BooleanField()

    def validate(self, values):
        if not values['export_enabled'] and not values['import_enabled']:
            raise serializers.ValidationError('Choose a calendar direction, or disconnect.')
        return values


class RevokeInput(IdentityInput):
    consent_id = serializers.UUIDField()


class ZonedDateTimeField(serializers.DateTimeField):
    def to_internal_value(self, value):
        try:
            parsed = parse_datetime(value) if isinstance(value, str) else value
            if parsed is None or timezone.is_naive(parsed):
                raise ValueError('offset required')
        except (TypeError, ValueError, AttributeError):
            raise serializers.ValidationError('Include an explicit UTC offset in calendar times.')
        return super().to_internal_value(value)


class BusyInput(StrictSerializer):
    start_at = ZonedDateTimeField()
    end_at = ZonedDateTimeField()

    def validate(self, values):
        if values['end_at'] <= values['start_at']:
            raise serializers.ValidationError('Busy time must end after it begins.')
        return values


class SnapshotInput(RevokeInput):
    sequence = serializers.IntegerField(min_value=1, max_value=9007199254740991)
    window_start = ZonedDateTimeField()
    window_end = ZonedDateTimeField()
    busy = BusyInput(many=True, max_length=3000)

    def validate(self, values):
        start, end = values['window_start'], values['window_end']
        if not timedelta(0) < end - start <= timedelta(days=200):
            raise serializers.ValidationError('Choose a calendar window of up to 200 days.')
        if start < timezone.now() - timedelta(days=32) or end > timezone.now() + timedelta(days=190):
            raise serializers.ValidationError('Calendar window is outside the supported synchronization range.')
        for row in values['busy']:
            if row['start_at'] < start or row['end_at'] > end:
                raise serializers.ValidationError('Every busy interval must be inside the calendar window.')
        return values


def validated(serializer_type, data, user):
    serializer = serializer_type(data=data)
    serializer.is_valid(raise_exception=True)
    values = serializer.validated_data
    if values['account_id'] != user.pk or not user.is_active:
        raise PermissionDenied('Calendar synchronization requires the current active account.')
    return values


def _lock_user(user, *, require_active_lifecycle=True):
    actor = get_user_model().objects.select_for_update(no_key=True).get(pk=user.pk)
    if not actor.is_active:
        raise PermissionDenied('Calendar synchronization requires an active account.')
    # The lifecycle relation is added by M13; a paused or pending-deletion
    # account may clean up a connection but cannot restore imported data.
    lifecycle = getattr(actor, 'account_lifecycle', None)
    if require_active_lifecycle and getattr(lifecycle, 'state', 'ACTIVE') != 'ACTIVE':
        raise PermissionDenied('Resume your account before reconnecting a personal calendar.')
    return actor


def state(connection, user):
    if connection is None:
        return {'account_id': user.pk, 'consent_id': None, 'export_enabled': False, 'import_enabled': False,
                'revoked': True, 'sequence': 0, 'synced_at': None, 'busy_count': 0}
    return {'account_id': user.pk, 'consent_id': str(connection.consent_id),
            'export_enabled': connection.export_enabled, 'import_enabled': connection.import_enabled,
            'revoked': connection.revoked_at is not None, 'sequence': connection.sequence,
            'synced_at': connection.synced_at, 'busy_count': connection.busy_intervals.count()}


@transaction.atomic
def connect(user, device_id, data):
    values = validated(ConsentInput, data, user)
    _lock_user(user)
    connection = PersonalCalendarConnection.objects.select_for_update().filter(user=user, device_id=device_id).first()
    if connection and connection.consent_id == values['consent_id']:
        if (connection.revoked_at or connection.export_enabled != values['export_enabled']
                or connection.import_enabled != values['import_enabled']):
            raise CalendarConflict()
        return state(connection, user)  # exact lost-response retry
    if (connection.consent_id if connection else None) != values['expected_consent_id']:
        raise CalendarConflict()
    if connection is None:
        connection = PersonalCalendarConnection(user=user, device_id=device_id)
    connection.consent_id = values['consent_id']
    connection.export_enabled = values['export_enabled']
    connection.import_enabled = values['import_enabled']
    connection.revoked_at = None
    connection.sequence = 0
    connection.fingerprint = ''
    connection.synced_at = None
    connection.window_start = connection.window_end = None
    connection.save()
    connection.busy_intervals.all().delete()
    return state(connection, user)


def merged_intervals(rows):
    merged = []
    for start, end in sorted({(row['start_at'], row['end_at']) for row in rows}):
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))
    return merged


@transaction.atomic
def synchronize(user, device_id, data):
    values = validated(SnapshotInput, data, user)
    _lock_user(user)
    connection = PersonalCalendarConnection.objects.select_for_update().filter(user=user, device_id=device_id).first()
    if not connection or connection.revoked_at or connection.consent_id != values['consent_id'] or not connection.import_enabled:
        raise CalendarConflict('Busy-time import is disconnected. Review your calendar consent.')
    rows = merged_intervals(values['busy'])
    fingerprint = hashlib.sha256(json.dumps([
        values['window_start'].isoformat(), values['window_end'].isoformat(),
        [(start.isoformat(), end.isoformat()) for start, end in rows],
    ], separators=(',', ':')).encode()).hexdigest()
    if values['sequence'] <= connection.sequence:
        if values['sequence'] == connection.sequence and fingerprint == connection.fingerprint:
            return state(connection, user)
        raise CalendarConflict('A newer calendar snapshot is already saved. Refresh before retrying.')
    connection.busy_intervals.all().delete()
    PersonalCalendarBusyInterval.objects.bulk_create([
        PersonalCalendarBusyInterval(connection=connection, start_at=start, end_at=end) for start, end in rows
    ])
    connection.sequence = values['sequence']
    connection.fingerprint = fingerprint
    connection.window_start, connection.window_end = values['window_start'], values['window_end']
    connection.synced_at = timezone.now()
    connection.save(update_fields=['sequence', 'fingerprint', 'window_start', 'window_end', 'synced_at'])
    return state(connection, user)


@transaction.atomic
def disconnect(user, device_id, data):
    values = validated(RevokeInput, data, user)
    _lock_user(user, require_active_lifecycle=False)
    connection = PersonalCalendarConnection.objects.select_for_update().filter(user=user, device_id=device_id).first()
    if connection is None:
        return state(None, user)
    if connection.consent_id != values['consent_id']:
        raise CalendarConflict('A newer calendar connection exists. Refresh before disconnecting.')
    connection.revoked_at = connection.revoked_at or timezone.now()
    connection.export_enabled = connection.import_enabled = False
    connection.save(update_fields=['revoked_at', 'export_enabled', 'import_enabled'])
    connection.busy_intervals.all().delete()
    return state(connection, user)


@transaction.atomic
def revoke_personal_calendars(user):
    """Lifecycle port: purge private busy times before pause or anonymization.

    Account lifecycle owns the enclosing transaction. Keep revoked consent IDs
    to reject in-flight or delayed writes; no original calendar data is retained.
    """
    get_user_model().objects.select_for_update(no_key=True).get(pk=user.pk)
    connections = list(PersonalCalendarConnection.objects.select_for_update().filter(user=user))
    PersonalCalendarBusyInterval.objects.filter(connection__in=connections).delete()
    PersonalCalendarConnection.objects.filter(pk__in=[row.pk for row in connections]).update(
        revoked_at=timezone.now(), export_enabled=False, import_enabled=False,
    )


def busy_intervals_for_workers(user_ids, start, end):
    """Private internal projection; callers must only expose a conflict boolean."""
    return PersonalCalendarBusyInterval.objects.filter(
        connection__user_id__in=user_ids, connection__revoked_at__isnull=True,
        connection__import_enabled=True, start_at__lt=end, end_at__gt=start,
    ).values_list('connection__user_id', 'start_at', 'end_at')


def personal_busy_conflict(user_id, start, end):
    return busy_intervals_for_workers([user_id], start, end).exists()


@transaction.atomic
def revoke_personal_calendar_device(user, device_id):
    """Canonical logout callback, scoped to the token owner's exact device."""
    import uuid
    try:
        device_id = uuid.UUID(str(device_id))
    except (TypeError, ValueError, AttributeError):
        raise serializers.ValidationError({'calendar_device_id': 'Choose a valid calendar device.'})
    get_user_model().objects.select_for_update(no_key=True).get(pk=user.pk)
    rows = list(PersonalCalendarConnection.objects.select_for_update().filter(user=user, device_id=device_id))
    PersonalCalendarBusyInterval.objects.filter(connection__in=rows).delete()
    PersonalCalendarConnection.objects.filter(pk__in=[row.pk for row in rows]).update(
        revoked_at=timezone.now(), export_enabled=False, import_enabled=False,
    )
