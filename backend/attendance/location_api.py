"""Authenticated optional foreground location attendance HTTP boundary."""
import math

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError
from django.utils import timezone
from django.utils.cache import patch_vary_headers
from django.utils.dateparse import parse_datetime
from rest_framework import permissions, serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from attendance.api_support import STALE_CONFIRMATION_RESPONSE
from attendance.location_service import create_location_challenge, location_status, record_location_clock
from attendance.throttles import WorkerClockInThrottle
from attendance.transitions import ConfirmOppositeActionRequired, StaleConfirmation


class StrictInput(serializers.Serializer):
    def validate(self, attrs):
        if set(self.initial_data) - set(self.fields):
            raise serializers.ValidationError('Unsupported location attendance fields.')
        for name, value in self.initial_data.items():
            if isinstance(self.fields[name], (serializers.IntegerField, serializers.FloatField)) and isinstance(value, bool):
                raise serializers.ValidationError({name: 'A numeric value is required.'})
        return attrs


class LocationChallengeInput(StrictInput):
    assignment_id = serializers.IntegerField(min_value=1)
    action = serializers.ChoiceField(choices=('CLOCK_IN', 'CLOCK_OUT'))
    observed_session_id = serializers.IntegerField(min_value=1, required=False)


class LocationClockInput(LocationChallengeInput):
    request_id = serializers.UUIDField()
    challenge = serializers.CharField(max_length=4096)
    latitude = serializers.FloatField(min_value=-90, max_value=90)
    longitude = serializers.FloatField(min_value=-180, max_value=180)
    accuracy_m = serializers.FloatField(min_value=0)
    observed_at = serializers.DateTimeField()
    mocked = serializers.BooleanField(required=False, default=False)
    confirm_opposite = serializers.BooleanField(required=False, default=False)
    note = serializers.CharField(required=False, max_length=1000, allow_blank=True, trim_whitespace=True)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        for key in ('latitude', 'longitude', 'accuracy_m'):
            if not math.isfinite(attrs[key]):
                raise serializers.ValidationError({key: 'A finite number is required.'})
        raw = self.initial_data.get('observed_at')
        parsed = parse_datetime(raw) if isinstance(raw, str) else None
        if parsed is None or timezone.is_naive(parsed):
            raise serializers.ValidationError({'observed_at': 'Include the location timestamp with its time zone offset.'})
        if attrs['action'] == 'CLOCK_IN' and 'note' in attrs:
            raise serializers.ValidationError({'note': 'Clock-out notes are available when you finish attendance.'})
        for key in ('mocked', 'confirm_opposite'):
            if key in self.initial_data and not isinstance(self.initial_data[key], bool):
                raise serializers.ValidationError({key: 'Use an explicit JSON boolean.'})
        return attrs


class PrivateLocationView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        patch_vary_headers(response, ('Authorization', 'Cookie'))
        return response


class WorkerLocationStatusView(PrivateLocationView):
    def get(self, request):
        if set(request.query_params) - {'assignment_id'} or len(request.query_params.getlist('assignment_id')) > 1:
            raise serializers.ValidationError('Choose one assignment.')
        raw = request.query_params.get('assignment_id')
        assignment_id = serializers.IntegerField(min_value=1).run_validation(raw) if raw is not None else None
        return Response(location_status(request.user, assignment_id))


class WorkerLocationChallengeView(PrivateLocationView):
    throttle_classes = [WorkerClockInThrottle]

    def post(self, request):
        parsed = LocationChallengeInput(data=request.data)
        parsed.is_valid(raise_exception=True)
        return Response(create_location_challenge(request.user, parsed.validated_data))


class WorkerLocationClockView(PrivateLocationView):
    throttle_classes = [WorkerClockInThrottle]

    def post(self, request):
        parsed = LocationClockInput(data=request.data)
        parsed.is_valid(raise_exception=True)
        try:
            result = record_location_clock(request.user, parsed.validated_data)
            return Response(result, status=200)
        except ConfirmOppositeActionRequired as exc:
            return Response(exc.to_dict(), status=409)
        except StaleConfirmation:
            return Response(STALE_CONFIRMATION_RESPONSE, status=409)
        except (IntegrityError, DjangoValidationError):
            # A simultaneous kiosk/manager transition can win. Never retry with a
            # different request ID automatically or expose DB/internal details.
            return Response({'code': 'ATTENDANCE_CHANGED',
                'detail': 'Attendance changed while recording. Refresh your attendance and try again.'}, status=409)
