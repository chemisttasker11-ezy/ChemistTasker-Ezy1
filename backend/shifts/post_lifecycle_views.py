from django.shortcuts import get_object_or_404
from rest_framework import permissions
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from shifts.models import Shift
from shifts.post_lifecycle import change_post, current_manager, post_state


class ShiftPostingStateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        return response

    def get(self, request, shift_id):
        shift = get_object_or_404(Shift, pk=shift_id)
        current_manager(shift, request.user)
        return Response(post_state(shift))

    def post(self, request, shift_id):
        if not isinstance(request.data, dict) or set(request.data) - {
            'action', 'expected_revision', 'request_id', 'reason',
        }:
            raise ValidationError('Send the action, current revision, request identity and optional reason.')
        return Response(change_post(shift_id=shift_id, actor=request.user, action=request.data.get('action'),
            expected_revision=request.data.get('expected_revision'), request_id=request.data.get('request_id'),
            reason=request.data.get('reason', '')))
