from django.core.exceptions import PermissionDenied, ValidationError
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from workforce.roster.cover_vacancies import open_roster_cover, serialize_vacancy


class RosterCoverVacancyView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        payload = request.data
        if type(payload.get('assignment_id')) is not int:
            return Response({'error': 'Select a valid roster assignment.'}, status=status.HTTP_400_BAD_REQUEST)
        if not payload.get('expected_start_at') or not payload.get('expected_end_at') or not payload.get('visibility'):
            return Response({'error': 'Review the exact shift and choose its cover audience.'}, status=status.HTTP_400_BAD_REQUEST)
        for key in ('expected_worker_id', 'expected_pharmacy_id'):
            if key in payload and (type(payload[key]) is not int or payload[key] <= 0):
                return Response({'error': 'Review the current roster assignment.'}, status=status.HTTP_400_BAD_REQUEST)
        if 'expected_role' in payload and (not isinstance(payload['expected_role'], str) or not payload['expected_role']):
            return Response({'error': 'Review the current roster role.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            vacancy = open_roster_cover(
                request.user, payload['assignment_id'],
                visibility=None if payload['visibility'] == 'FULL_PART_TIME' else payload['visibility'],
                fixed_rate=payload.get('fixed_rate'),
                expected_start_at=payload['expected_start_at'], expected_end_at=payload['expected_end_at'],
                expected_worker_id=payload.get('expected_worker_id'),
                expected_pharmacy_id=payload.get('expected_pharmacy_id'), expected_role=payload.get('expected_role'),
                escalation_region=payload.get('escalation_region'),
            )
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except ValidationError as exc:
            return Response({'error': '; '.join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(serialize_vacancy(vacancy))
