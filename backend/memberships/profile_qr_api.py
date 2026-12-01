"""Authenticated profile-code discovery and the two canonical connection entry points."""
from rest_framework import permissions, serializers
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from memberships.profile_qr import create_own_code, own_state, resolve_code, update_own_code
from memberships.profile_qr_actions import apply_from_code, invite_from_code
from memberships.applications import ApplicationRefused


class ProfileQRThrottle(UserRateThrottle):
    rate = "60/min"
    scope = "profile_qr"


class StrictInput(serializers.Serializer):
    def to_internal_value(self, data):
        if not isinstance(data, dict):
            raise serializers.ValidationError({"detail": "Supply an object."})
        extra = set(data) - set(self.fields)
        if extra:
            raise serializers.ValidationError({"detail": "This profile request includes unsupported fields."})
        return super().to_internal_value(data)


class KindInput(StrictInput):
    kind = serializers.ChoiceField(choices=("worker", "pharmacy"))


class SettingsInput(KindInput):
    enabled = serializers.BooleanField(required=False)
    pharmacy_ids = serializers.ListField(child=serializers.IntegerField(min_value=1), required=False, max_length=200)


class TokenInput(StrictInput):
    token = serializers.UUIDField()


class InviteInput(TokenInput):
    pharmacy_id = serializers.IntegerField(min_value=1)
    request_id = serializers.UUIDField()


class ApplicationFields(StrictInput):
    first_name = serializers.CharField(required=False, max_length=150, allow_blank=True)
    last_name = serializers.CharField(required=False, max_length=150, allow_blank=True)
    username = serializers.CharField(required=False, max_length=150, allow_blank=True)
    mobile_number = serializers.CharField(required=False, max_length=32, allow_blank=True)
    date_of_birth = serializers.DateField(required=False)
    pharmacist_award_level = serializers.CharField(required=False, max_length=50, allow_blank=True, allow_null=True)
    otherstaff_classification_level = serializers.CharField(required=False, max_length=50, allow_blank=True, allow_null=True)
    intern_half = serializers.CharField(required=False, max_length=50, allow_blank=True, allow_null=True)
    student_year = serializers.CharField(required=False, max_length=50, allow_blank=True, allow_null=True)


class ApplyInput(InviteInput):
    application = ApplicationFields(required=False, default=dict)


def validated(serializer_type, data):
    serializer = serializer_type(data=data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


class ProfileQRView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ProfileQRThrottle]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        return response


class OwnProfileQRView(ProfileQRView):
    def get(self, request):
        if len(request.query_params.getlist("kind")) > 1:
            raise serializers.ValidationError({"kind": "Choose one profile kind."})
        kind = request.query_params.get("kind")
        if kind is not None:
            kind = validated(KindInput, {"kind": kind})["kind"]
        return Response(own_state(request.user, kind))

    def post(self, request):
        values = validated(KindInput, request.data)
        return Response(create_own_code(request.user, values["kind"]), status=200)

    def patch(self, request):
        return Response(update_own_code(request.user, validated(SettingsInput, request.data)))


class RotateProfileQRView(ProfileQRView):
    def post(self, request):
        return Response(update_own_code(request.user, validated(KindInput, request.data), rotate=True))


class ResolveProfileQRView(ProfileQRView):
    def post(self, request):
        return Response(resolve_code(validated(TokenInput, request.data)["token"], request.user))


class InviteProfileQRView(ProfileQRView):
    def post(self, request):
        return Response(invite_from_code(request.user, validated(InviteInput, request.data), request), status=200)


class ApplyProfileQRView(ProfileQRView):
    def post(self, request):
        try:
            result = apply_from_code(request.user, validated(ApplyInput, request.data), request)
        except ApplicationRefused as exc:
            return Response(exc.body, status=exc.status)
        return Response(result, status=200)
