"""Authenticated personal calendar API. Never accepts a different user's ID."""
from datetime import timedelta
from django.utils import timezone
from django.utils.cache import patch_vary_headers
from rest_framework import permissions, serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from talent.personal_calendar import (IdentityInput, connect, disconnect, state, synchronize,
                                      validated, ZonedDateTimeField)
from talent.personal_calendar_models import PersonalCalendarConnection, PersonalCalendarBusyInterval
from talent.personal_calendar_port import personal_work_calendar


class PrivateCalendarView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        patch_vary_headers(response, ('Authorization', 'Cookie'))
        return response


class PersonalCalendarConnectionView(PrivateCalendarView):
    def get(self, request, device_id):
        validated(IdentityInput, request.query_params.dict(), request.user)
        connection = PersonalCalendarConnection.objects.filter(user=request.user, device_id=device_id).first()
        return Response(state(connection, request.user))

    def put(self, request, device_id):
        return Response(connect(request.user, device_id, request.data))

    def delete(self, request, device_id):
        return Response(disconnect(request.user, device_id, request.data))


class PersonalCalendarSyncView(PrivateCalendarView):
    def post(self, request, device_id):
        return Response(synchronize(request.user, device_id, request.data))


class WindowInput(IdentityInput):
    start = ZonedDateTimeField()
    end = ZonedDateTimeField()

    def validate(self, values):
        if not timedelta(0) < values['end'] - values['start'] <= timedelta(days=200):
            raise serializers.ValidationError('Choose a calendar window of up to 200 days.')
        if values['start'] < timezone.now() - timedelta(days=32) or values['end'] > timezone.now() + timedelta(days=190):
            raise serializers.ValidationError('Calendar window is outside the supported synchronization range.')
        return values


class PersonalWorkCalendarView(PrivateCalendarView):
    def get(self, request):
        values = validated(WindowInput, request.query_params.dict(), request.user)
        rows = personal_work_calendar(request.user, values['start'], values['end'])
        return Response({'account_id': request.user.pk, 'start': values['start'], 'end': values['end'],
                         'complete': True, 'work': rows})


class PersonalCalendarBusyView(PrivateCalendarView):
    def get(self, request):
        values = validated(WindowInput, request.query_params.dict(), request.user)
        rows = PersonalCalendarBusyInterval.objects.filter(
            connection__user=request.user, connection__revoked_at__isnull=True,
            connection__import_enabled=True, start_at__lt=values['end'], end_at__gt=values['start'],
        ).order_by('start_at', 'end_at')
        return Response({'account_id': request.user.pk, 'busy': list(rows.values('start_at', 'end_at'))})
