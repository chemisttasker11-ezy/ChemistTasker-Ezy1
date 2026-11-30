"""Current-authority reads of communication calendar history, including deletions."""
from rest_framework import permissions, serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from team_calendar.models import CalendarChange
from team_calendar.scope import request_calendar_scope
from users.models import OrganizationMembership
from users.org_roles import ORG_WIDE_ADMIN_ROLES


class CalendarHistoryView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        if not request.user.is_active:
            raise PermissionDenied('Calendar history requires an active account.')
        positive = serializers.IntegerField(min_value=1)
        scope = request_calendar_scope(request)
        if request.query_params.get('pharmacy_id'):
            pharmacy_id = positive.run_validation(request.query_params['pharmacy_id'])
            if not scope.manages(pharmacy_id):
                raise PermissionDenied('Calendar history is available to the current pharmacy managers.')
            rows = CalendarChange.objects.filter(pharmacy_id=pharmacy_id)
        elif request.query_params.get('organization_id'):
            organization_id = positive.run_validation(request.query_params['organization_id'])
            if not OrganizationMembership.objects.filter(user=request.user, organization_id=organization_id, role__in=ORG_WIDE_ADMIN_ROLES).exists():
                raise PermissionDenied('Organization calendar history requires current organization administration.')
            rows = CalendarChange.objects.filter(organization_id=organization_id, pharmacy__isnull=True)
        else:
            raise serializers.ValidationError({'pharmacy_id': 'Choose a pharmacy or organization.'})
        kind = request.query_params.get('entity_type')
        if kind:
            if kind not in ('event', 'note', 'completion'):
                raise serializers.ValidationError({'entity_type': 'Choose event, note or completion.'})
            rows = rows.filter(entity_type=kind)
        if request.query_params.get('entity_id'):
            rows = rows.filter(entity_id=positive.run_validation(request.query_params['entity_id']))
        if request.query_params.get('before'):
            rows = rows.filter(pk__lt=positive.run_validation(request.query_params['before']))
        rows = list(rows.order_by('-pk')[:101])
        data = [{'id': row.pk, 'entity_type': row.entity_type, 'entity_id': row.entity_id,
                 'actor_id': row.actor_reference, 'action': row.action, 'created_at': row.created_at,
                 'before': row.before, 'after': row.after} for row in rows[:100]]
        return Response({'results': data, 'next_before': rows[99].pk if len(rows) > 100 else None},
                        headers={'Cache-Control': 'private, no-store'})
