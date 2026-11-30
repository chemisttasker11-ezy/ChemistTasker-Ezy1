"""Minimal current-manager list for the pending-offer withdrawal journey."""
from django.shortcuts import get_object_or_404
from rest_framework import permissions
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView

from organizations.access import user_can_manage_pharmacy
from shifts.models import Shift, ShiftOffer


class WithdrawableOffersView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        return response

    def get(self, request, shift_id):
        shift = get_object_or_404(Shift.objects.select_related('pharmacy'), pk=shift_id)
        if not user_can_manage_pharmacy(request.user, shift.pharmacy):
            raise NotFound()
        if shift.is_roster_container:
            return Response([])
        offers = shift.offers.filter(status__in=(ShiftOffer.Status.PENDING, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT))
        return Response([{
            'id': row.pk, 'worker_name': row.user.get_full_name() or 'Worker',
            'status': row.status, 'date': row.offered_slot_date, 'created_at': row.created_at,
        } for row in offers.select_related('user').order_by('created_at', 'pk')])
