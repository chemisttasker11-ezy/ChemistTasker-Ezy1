"""Users' own availability slots API."""
from django.utils.cache import patch_vary_headers
from rest_framework import permissions, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from talent.models import UserAvailability
from talent.serializers.availability import UserAvailabilitySerializer


# Availability
class UserAvailabilityViewSet(viewsets.ModelViewSet):
    """API for users to manage their own availability slots."""
    serializer_class = UserAvailabilitySerializer
    permission_classes = [permissions.IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        patch_vary_headers(response, ('Authorization', 'Cookie'))
        return response

    def get_queryset(self):
        return UserAvailability.objects.filter(user=self.request.user).order_by('date', 'start_time', 'id')

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    @action(detail=False, methods=['post'], url_path='offline-change')
    def offline_change(self, request):
        from talent.offline_availability import apply_offline_availability
        return Response(apply_offline_availability(request.user, request.data))
