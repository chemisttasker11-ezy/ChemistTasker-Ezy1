"""Private optional unavailable windows for a worker's accepted pharmacy teams."""
from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils.cache import patch_vary_headers
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from memberships.models import Membership, PHARMACY_STAFF_EMPLOYMENT_TYPES
from organizations.timezone import get_pharmacy_timezone
from talent.models import PharmacyUnavailability
from talent.serializers.pharmacy_unavailability import PharmacyUnavailabilitySerializer


def internal_team_memberships(user):
    return Membership.objects.filter(
        user=user, user__is_active=True, is_active=True, status=Membership.Status.ACCEPTED,
        employment_type__in=PHARMACY_STAFF_EMPLOYMENT_TYPES,
        pharmacy__isnull=False,
    ).exclude(role='CONTACT')


class PharmacyUnavailabilityViewSet(viewsets.ModelViewSet):
    serializer_class = PharmacyUnavailabilitySerializer
    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ['get', 'post', 'delete', 'head', 'options']

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        patch_vary_headers(response, ('Authorization', 'Cookie'))
        return response

    def get_queryset(self):
        # Other workers and managers cannot retrieve another person's private
        # preferences. Roster managers receive only same-pharmacy warnings from
        # the canonical roster validator, never notes or another team's blocks.
        qs = PharmacyUnavailability.objects.filter(
            user=self.request.user,
            pharmacy_id__in=internal_team_memberships(self.request.user).values('pharmacy_id'),
        ).select_related('pharmacy')
        pharmacy = self.request.query_params.get('pharmacy')
        if pharmacy is not None:
            try:
                pharmacy_id = int(pharmacy)
            except (ValueError, TypeError):
                raise ValidationError({'pharmacy': 'Choose a valid pharmacy.'})
            qs = qs.filter(pharmacy_id=pharmacy_id)
        return qs

    @action(detail=False, methods=['get'])
    def teams(self, request):
        return Response([
            {'id': row.pharmacy_id, 'name': row.pharmacy.name,
             'timezone': str(get_pharmacy_timezone(row.pharmacy))}
            for row in internal_team_memberships(request.user).select_related('pharmacy').order_by('pharmacy_id')
        ])

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        # Serialize retry deduplication and membership revocation with existing
        # worker admission paths. Never accept a client-supplied worker identity.
        actor = get_user_model().objects.select_for_update().get(pk=request.user.pk)
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        pharmacy = serializer.validated_data['pharmacy']
        if not internal_team_memberships(actor).select_for_update().filter(pharmacy=pharmacy).exists():
            raise PermissionDenied('Only active pharmacy team members can set their own unavailable times.')
        row, created = PharmacyUnavailability.objects.get_or_create(user=actor, **serializer.validated_data)
        return Response(self.get_serializer(row).data,
                        status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        get_user_model().objects.select_for_update().get(pk=request.user.pk)
        instance = self.get_object()
        if not internal_team_memberships(request.user).select_for_update().filter(pharmacy=instance.pharmacy).exists():
            raise PermissionDenied('Your pharmacy team access has changed. Refresh the roster.')
        instance.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
