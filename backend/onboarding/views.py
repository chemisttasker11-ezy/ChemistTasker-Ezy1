"""Onboarding API: per-role onboarding profiles, referee responses and verification triggers."""
import logging

from rest_framework import generics, permissions
from onboarding.models import (
    ExplorerOnboarding,
    OtherStaffOnboarding,
    OwnerOnboarding,
    PharmacistOnboarding,
    RefereeResponse,
)
from users.permissions import IsExplorer, IsOtherstaff, IsOTPVerified, IsOwner, IsPharmacist
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from users.navigation import get_frontend_dashboard_url
from users.task_dispatch import async_task
from django.core.signing import BadSignature, TimestampSigner
from django.contrib.contenttypes.models import ContentType
from django.apps import apps
from onboarding.services.work_profile import referee_answered_before_upgrade, referee_profile_target
from onboarding.verification.reminders import cancel_referee_reminder
from django.db import IntegrityError, transaction
from datetime import timedelta
from onboarding.serializers import (
    ExplorerOnboardingV2Serializer,
    OtherStaffOnboardingV2Serializer,
    OwnerOnboardingV2Serializer,
    PharmacistOnboardingV2Serializer,
    RefereeResponseSerializer,
)

logger = logging.getLogger(__name__)


class RefereeSubmitResponseView(APIView):
    """The same server-verified context and terminal state for email and app links."""
    permission_classes = [permissions.AllowAny]

    def get(self, request, token, *args, **kwargs):
        from onboarding.referee_requests import read_request
        return Response(read_request(token, request.user), headers={'Cache-Control': 'no-store'})

    def post(self, request, token, *args, **kwargs):
        from onboarding.referee_requests import complete_request
        serializer = RefereeResponseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        context, created = complete_request(token, request.user, serializer)
        return Response(context, status=201 if created else 200, headers={'Cache-Control': 'no-store'})


class RefereeRejectView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request, token, *args, **kwargs):
        from onboarding.referee_requests import complete_request
        context, changed = complete_request(token, request.user)
        message = 'Reference request declined.' if context['state'] == 'DECLINED' else 'This reference was already submitted.'
        return Response({**context, 'success': True, 'message': message}, headers={'Cache-Control': 'no-store'})


# === New Onboarding ===
class CurrentAccountProfileWriteMixin:
    def update(self, request, *args, **kwargs):
        # A request authenticated just before final erasure must not restore
        # personal data afterwards. Pause/pending still permit profile changes
        # needed for existing obligations; this is not a new-work permission.
        from users.models import User
        error = None
        with transaction.atomic():
            request.user = User.objects.select_for_update().get(pk=request.user.pk)
            if not request.user.is_active or request.user.deleted_at:
                raise PermissionDenied('This account is closed.')
            self.check_permissions(request)
            partial = kwargs.pop('partial', False)
            instance = self.get_object()
            serializer = self.get_serializer(instance, data=request.data, partial=partial)
            serializer.is_valid(raise_exception=True)
            try:
                self.perform_update(serializer)
            except ValidationError as exc:
                # Tabs save permissible draft edits before checking submission
                # completeness. Keep those edits under the same account lock,
                # then return the unchanged validation response after commit.
                # Permission/DB errors still leave through atomic and roll back.
                error = exc
            else:
                if getattr(instance, '_prefetched_objects_cache', None):
                    instance._prefetched_objects_cache = {}
                response = Response(serializer.data)
        if error is not None:
            raise error
        return response


class OwnerOnboardingV2MeView(CurrentAccountProfileWriteMixin, generics.RetrieveUpdateAPIView):
    permission_classes = [permissions.IsAuthenticated, IsOwner, IsOTPVerified]
    serializer_class = OwnerOnboardingV2Serializer
    parser_classes = (MultiPartParser, FormParser, JSONParser)

    def get_object(self):
        obj, _ = OwnerOnboarding.objects.get_or_create(
            user=self.request.user,
            defaults={
                "phone_number": "",
                "role": "MANAGER",
                "chain_pharmacy": False,
                "number_of_pharmacies": 1,
            },
        )
        return obj


class PharmacistOnboardingV2MeView(CurrentAccountProfileWriteMixin, generics.RetrieveUpdateAPIView):
    permission_classes = [permissions.IsAuthenticated, IsPharmacist, IsOTPVerified]
    serializer_class = PharmacistOnboardingV2Serializer
    parser_classes = (MultiPartParser, FormParser, JSONParser)

    def get_object(self):
        obj, _ = PharmacistOnboarding.objects.get_or_create(user=self.request.user)
        return obj


class OtherStaffOnboardingV2MeView(CurrentAccountProfileWriteMixin, generics.RetrieveUpdateAPIView):
    """
    V2 tabbed flow for OtherStaff.
    Mirrors PharmacistOnboardingV2MeView but for OTHER_STAFF role.
    """
    permission_classes = [permissions.IsAuthenticated, IsOtherstaff, IsOTPVerified]
    serializer_class = OtherStaffOnboardingV2Serializer
    parser_classes = (MultiPartParser, FormParser, JSONParser)

    def get_object(self):
        obj, _ = OtherStaffOnboarding.objects.get_or_create(user=self.request.user)
        return obj


class ExplorerOnboardingV2MeView(CurrentAccountProfileWriteMixin, generics.RetrieveUpdateAPIView):
    permission_classes = [permissions.IsAuthenticated, IsExplorer, IsOTPVerified]
    serializer_class = ExplorerOnboardingV2Serializer
    parser_classes = (MultiPartParser, FormParser, JSONParser)

    def get_object(self):
        obj, _ = ExplorerOnboarding.objects.get_or_create(user=self.request.user)
        return obj
