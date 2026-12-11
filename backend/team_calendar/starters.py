"""Manager-owned reusable work-note starters for the Calendar planner."""
from django.db import IntegrityError, transaction
from rest_framework import permissions, serializers
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.views import APIView

from team_calendar.drafts import BATCH_LIMIT, authorize, private
from team_calendar.models import CalendarTaskStarter


class StarterFields(serializers.Serializer):
    title = serializers.CharField(max_length=255, trim_whitespace=True)
    body = serializers.CharField(max_length=4000, allow_blank=True, required=False, default='')

    def validate_title(self, value):
        if not value:
            raise ValidationError('Name the starter.')
        return value


def starter_rows(pharmacy_id):
    return list(CalendarTaskStarter.objects.filter(pharmacy_id=pharmacy_id).order_by('title', 'pk')[:BATCH_LIMIT + 1])


def starter_data(row):
    return {'id': row.pk, 'title': row.title, 'body': row.body}


class StarterListView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pharmacy_id):
        authorize(request, pharmacy_id)
        rows = starter_rows(pharmacy_id)
        return private({'items': [starter_data(row) for row in rows[:BATCH_LIMIT]], 'has_more': len(rows) > BATCH_LIMIT})

    def post(self, request, pharmacy_id):
        authorize(request, pharmacy_id, write=True)
        data = StarterFields(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                row = CalendarTaskStarter.objects.create(pharmacy_id=pharmacy_id, **data.validated_data)
        except IntegrityError:
            raise ValidationError({'title': 'A starter with this name already exists.'})
        return private(starter_data(row), 201)


class StarterDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, pharmacy_id, starter_id):
        authorize(request, pharmacy_id, write=True)
        deleted, _ = CalendarTaskStarter.objects.filter(pk=starter_id, pharmacy_id=pharmacy_id).delete()
        if not deleted:
            raise NotFound('This starter is no longer available.')
        return private(None, 204)
