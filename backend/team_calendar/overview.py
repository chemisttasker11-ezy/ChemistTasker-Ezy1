"""Current calendar access and one authorised operational day."""
from rest_framework import permissions, serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView
from organizations.models import Pharmacy
from organizations.timezone import get_pharmacy_timezone
from team_calendar.models import CalendarEvent, WorkNote
from team_calendar.recurrence import expand_recurrence_dates
from team_calendar.scope import request_calendar_scope
from team_calendar.serializers import CalendarEventSerializer, WorkNoteSerializer
from workforce.calendar_projection import daily_workforce
from workforce.permissions import can_manage_roster_pharmacy


class CalendarScopeView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        scope = request_calendar_scope(request)
        rows = []
        for pharmacy in Pharmacy.objects.filter(pk__in=scope.pharmacies).select_related('owner').order_by('name', 'pk'):
            rows.append({'id': pharmacy.pk, 'pharmacy_id': pharmacy.pk, 'name': pharmacy.name,
                'timezone': get_pharmacy_timezone(pharmacy).key, 'can_manage': scope.manages(pharmacy.pk),
                'can_write_notes': scope.can_write_notes(pharmacy.pk),
                'can_daily_overview': can_manage_roster_pharmacy(request.user, pharmacy),
                'working_dates': [day.isoformat() for day in sorted(scope.booked[pharmacy.pk])] if pharmacy.pk in scope.booked else None})
        return Response(rows, headers={'Cache-Control': 'private, no-store'})


def day_items(rows, serializer, day, request):
    result = []
    for row in rows:
        if row.recurrence:
            if not expand_recurrence_dates(row.date, row.recurrence, day, day):
                continue
        elif row.date != day:
            continue
        data = serializer(row, context={'request': request}).data
        data['date'] = day.isoformat()
        data['occurrence_date'] = day.isoformat()
        result.append(data)
    return result


class CalendarDailyView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        pharmacy_id = serializers.IntegerField(min_value=1).run_validation(request.query_params.get('pharmacy_id'))
        day = serializers.DateField().run_validation(request.query_params.get('date'))
        pharmacy = Pharmacy.objects.filter(pk=pharmacy_id).select_related('owner').first()
        if pharmacy is None or not can_manage_roster_pharmacy(request.user, pharmacy):
            raise PermissionDenied('The daily workforce overview requires current roster management permission.')
        data = daily_workforce(request.user, pharmacy, day)
        scope = request_calendar_scope(request)
        events = scope.restrict(CalendarEvent.objects.filter(pharmacy=pharmacy, date__lte=day).select_related('created_by'), events=True)
        notes = WorkNote.objects.filter(pharmacy=pharmacy, date__lte=day).select_related('created_by').prefetch_related('assignees__membership__user')
        data.update({'pharmacy_id': pharmacy.pk, 'date': day.isoformat(), 'timezone': get_pharmacy_timezone(pharmacy).key,
            'events': day_items(events, CalendarEventSerializer, day, request), 'work_notes': day_items(notes, WorkNoteSerializer, day, request)})
        return Response(data, headers={'Cache-Control': 'private, no-store'})
