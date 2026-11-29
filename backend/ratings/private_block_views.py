"""HTTP boundary for the ratings-owned private pharmacy preference."""
from django.utils.cache import patch_vary_headers
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from ratings.private_blocks import get_private_worker_block, set_private_worker_block


class BlockInput(serializers.Serializer):
    blocked = serializers.BooleanField()


class PharmacyWorkerBlockView(APIView):
    permission_classes = [IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        patch_vary_headers(response, ("Authorization", "Cookie"))
        return response

    def get(self, request, pharmacy_id, worker_id):
        return Response(get_private_worker_block(
            actor=request.user, pharmacy_id=pharmacy_id, worker_id=worker_id,
        ))

    def put(self, request, pharmacy_id, worker_id):
        if not isinstance(request.data, dict) or set(request.data) != {"blocked"}:
            raise ValidationError({"detail": "Supply only the blocked setting."})
        payload = BlockInput(data=request.data)
        payload.is_valid(raise_exception=True)
        return Response(set_private_worker_block(
            actor=request.user, pharmacy_id=pharmacy_id, worker_id=worker_id,
            blocked=payload.validated_data["blocked"],
        ))
