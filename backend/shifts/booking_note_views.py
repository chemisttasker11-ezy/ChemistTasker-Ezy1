from django.shortcuts import get_object_or_404
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from shifts.booking_notes import add_booking_note, booking_notes_panel
from shifts.models import Shift


class BookingNotesView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        return response

    def get(self, request, shift_id):
        shift = get_object_or_404(Shift.objects.select_related('pharmacy'), pk=shift_id)
        return Response(booking_notes_panel(shift, request.user))

    def post(self, request, shift_id):
        shift, created = add_booking_note(shift_id=shift_id, actor=request.user, data=request.data)
        return Response(booking_notes_panel(shift, request.user), status=201 if created else 200)

