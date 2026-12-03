"""Users' own availability slots API."""
from django.db import transaction
from django.contrib.auth import get_user_model
from django.utils.cache import patch_vary_headers
from rest_framework import permissions, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from talent.models import UserAvailability
from talent.serializers.availability import UserAvailabilitySerializer
from talent.availability_review import mark_availability_changed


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

    @transaction.atomic
    def perform_create(self, serializer):
        get_user_model().objects.select_for_update(no_key=True).get(pk=self.request.user.pk)
        serializer.save(user=self.request.user)
        mark_availability_changed(self.request.user)

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        # Wait before fetching and validating the target, so PATCH merges with
        # the committed row and cannot recreate a row deleted while it waited.
        get_user_model().objects.select_for_update(no_key=True).get(pk=request.user.pk)
        return super().update(request, *args, **kwargs)

    def perform_update(self, serializer):
        serializer.save()
        mark_availability_changed(self.request.user)

    @transaction.atomic
    def perform_destroy(self, instance):
        get_user_model().objects.select_for_update(no_key=True).get(pk=self.request.user.pk)
        instance.delete()
        mark_availability_changed(self.request.user)

    @action(detail=False, methods=['get', 'post'], url_path='review')
    def review(self, request):
        from talent.availability_review import confirm_availability, review_state
        return Response(confirm_availability(request.user, request.data) if request.method == 'POST'
                        else review_state(request.user))

    @action(detail=False, methods=['post'], url_path='offline-change')
    def offline_change(self, request):
        from talent.offline_availability import apply_offline_availability
        return Response(apply_offline_availability(request.user, request.data))
