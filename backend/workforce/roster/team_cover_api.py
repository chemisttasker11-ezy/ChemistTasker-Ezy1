"""Private roster team cover endpoints; current server scope owns every action."""
from django.core.exceptions import PermissionDenied as DjangoPermissionDenied, ValidationError as DjangoValidationError
from django.shortcuts import get_object_or_404
from django.utils.cache import patch_vary_headers
from rest_framework import permissions, serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from organizations.models import Pharmacy
from users.models import User
from workforce.permissions import can_manage_roster_pharmacy
from workforce.roster import team_cover


class ScopeInput(serializers.Serializer):
    pharmacy_id = serializers.IntegerField(min_value=1)


class CoverActionInput(serializers.Serializer):
    action = serializers.ChoiceField(choices=['PUBLISH', 'INVITE', 'ACCEPTED', 'DECLINED'])
    target_id = serializers.IntegerField(min_value=1, required=False)
    expected_version = serializers.CharField(max_length=64, required=False, default='')


class PrivateTeamCoverView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        patch_vary_headers(response, ('Authorization', 'Cookie'))
        return response

    def handle_exception(self, exc):
        if isinstance(exc, DjangoValidationError):
            exc = ValidationError({'detail': exc.messages})
        elif isinstance(exc, DjangoPermissionDenied):
            exc = PermissionDenied(str(exc))
        return super().handle_exception(exc)


class TeamCoverBoardView(PrivateTeamCoverView):
    def get(self, request):
        serializer = ScopeInput(data=request.query_params)
        serializer.is_valid(raise_exception=True)
        pharmacy = get_object_or_404(Pharmacy, pk=serializer.validated_data['pharmacy_id'])
        rows = team_cover.visible_requests(request.user, pharmacy).filter(status='PENDING').order_by('created_at', 'pk')
        return Response({'pharmacy_id': pharmacy.pk, 'pharmacy_name': pharmacy.name,
            'can_manage': can_manage_roster_pharmacy(team_cover._actor(request.user), pharmacy),
            'worker_publication_enabled': pharmacy.auto_publish_worker_requests,
            'requests': [team_cover.request_summary(row, request.user) for row in rows]})


class TeamCoverRequestView(PrivateTeamCoverView):
    def get(self, request, request_id):
        return Response(team_cover.preview_response(request_id, request.user))

    def post(self, request, request_id):
        serializer = CoverActionInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if data['action'] == 'PUBLISH':
            row = team_cover.publish_to_team(request_id, request.user)
            return Response({'request_id': row.pk, 'team_visible': True})
        if data['action'] == 'INVITE':
            if not data.get('target_id'):
                raise ValidationError({'target_id': 'Choose a colleague.'})
            target = get_object_or_404(User, pk=data['target_id'])
            row = team_cover.invite_colleague(request_id, request.user, target)
        else:
            row = team_cover.respond(request_id, request.user, decision=data['action'], expected_version=data['expected_version'])
        return Response({'request_id': row.request_id, 'invitation_id': row.pk, 'status': row.status})
