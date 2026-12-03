"""Private read-only resolution of current booking reminder links."""
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from shifts.reminders import reminder_occurrence


class BookingReminderOccurrenceView(APIView):
    permission_classes = [IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        return response

    @extend_schema(
        parameters=[OpenApiParameter('version', str, required=True)],
        responses=inline_serializer('BookingReminderOccurrence', fields={
            'assignment_id': serializers.IntegerField(),
            'pharmacy_name': serializers.CharField(),
            'start_at': serializers.DateTimeField(),
            'timezone': serializers.CharField(),
        }),
    )
    def get(self, request, assignment_id):
        versions = request.query_params.getlist('version')
        booking = reminder_occurrence(
            assignment_id=assignment_id, user_id=request.user.pk, version=versions[0] if len(versions) == 1 else '',
        )
        if booking is None:
            raise NotFound('This booking reminder is no longer available.')
        return Response(booking)
