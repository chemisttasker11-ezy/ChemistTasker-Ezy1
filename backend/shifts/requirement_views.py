"""Current owner-scoped reads and commands for optional offer conditions."""
from django.shortcuts import get_object_or_404
from rest_framework import permissions
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from organizations.access import user_can_manage_pharmacy
from shifts.models import Shift, ShiftOffer
from shifts.offer_requirements import (
    PENDING, can_read_requirements, current_actor, request_requirements, requirement_summary, review_requirements,
)


class PrivateRequirementView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        return response

    def offer(self, actor, offer_id):
        offer = get_object_or_404(ShiftOffer.objects.select_related('shift__pharmacy', 'user'), pk=offer_id)
        if not can_read_requirements(offer, current_actor(actor)):
            raise NotFound()
        return offer


class OfferRequirementsView(PrivateRequirementView):
    def get(self, request, offer_id):
        return Response(requirement_summary(self.offer(request.user, offer_id), request.user))

    def post(self, request, offer_id):
        offer, created = request_requirements(offer=self.offer(request.user, offer_id), actor=request.user, data=request.data)
        return Response(requirement_summary(offer, request.user), status=201 if created else 200)


class OfferRequirementsReviewView(PrivateRequirementView):
    def post(self, request, offer_id):
        if not isinstance(request.data, dict) or set(request.data) != {'version'}:
            raise ValidationError({'version': 'Send only the current requirement version.'})
        offer = review_requirements(offer=self.offer(request.user, offer_id), actor=request.user, version=request.data['version'])
        return Response(requirement_summary(offer, request.user))


class ShiftOfferRequirementsView(PrivateRequirementView):
    def get(self, request, shift_id):
        actor = current_actor(request.user)
        shift = get_object_or_404(Shift.objects.select_related('pharmacy'), pk=shift_id)
        if not user_can_manage_pharmacy(actor, shift.pharmacy):
            raise NotFound()
        offers = shift.offers.filter(status__in=PENDING, shift__is_roster_container=False).select_related('user', 'shift__pharmacy')
        return Response([requirement_summary(offer, actor) for offer in offers.order_by('created_at', 'pk')])


class OwnOfferRequirementsView(PrivateRequirementView):
    def get(self, request):
        actor = current_actor(request.user)
        offers = ShiftOffer.objects.filter(user=actor, status__in=PENDING, shift__is_roster_container=False,
            requirement_revisions__isnull=False).select_related('user', 'shift__pharmacy').distinct().order_by('created_at', 'pk')
        return Response([requirement_summary(offer, actor) for offer in offers if can_read_requirements(offer, actor)])
