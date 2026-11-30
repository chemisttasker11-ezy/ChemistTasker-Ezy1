"""Public document versions and self-only, explicit agreement endpoints."""
from rest_framework import permissions, serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from users.legal import agreement_status, legal_manifest, record_legal_agreements


class LegalDocumentsView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request):
        return Response(legal_manifest(), headers={"Cache-Control": "no-cache"})


class AgreementInput(serializers.Serializer):
    accepted = serializers.BooleanField()
    legal_versions = serializers.DictField(child=serializers.CharField(max_length=40))

    def validate_accepted(self, value):
        if not value:
            raise serializers.ValidationError("Confirm that you agree before continuing.")
        return value


class LegalAgreementsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response(agreement_status(request.user), headers={"Cache-Control": "no-store"})

    def post(self, request):
        serializer = AgreementInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        record_legal_agreements(
            user=request.user, versions=serializer.validated_data["legal_versions"], source="account",
        )
        return Response(agreement_status(request.user), headers={"Cache-Control": "no-store"})
