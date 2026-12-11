"""Copy an existing week's one-off work notes into private drafts."""
from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from rest_framework import permissions, serializers
from rest_framework.exceptions import ValidationError
from rest_framework.views import APIView

from organizations.models import Pharmacy
from team_calendar.drafts import BATCH_LIMIT, WeekQuery, authorize, clean, private
from team_calendar.models import CalendarWorkDraft, WorkNote
from team_calendar.recurrence import expand_recurrence_dates


class CopyQuery(WeekQuery):
    source_date = serializers.DateField(required=False)
    target_date = serializers.DateField(required=False)

    def validate(self, attrs):
        source, target = attrs.get('source_date'), attrs.get('target_date')
        week = attrs['week']
        if source is None and target is None:
            return attrs
        if source is None or target is None or source == target or not 1900 <= source.year <= 9998:
            raise ValidationError('Choose two different source and destination dates.')
        if not week <= target <= week + timedelta(days=6):
            raise ValidationError('Choose a destination in the planning week.')
        return attrs


def copy_sources(pharmacy_id, week, source_date=None, **_):
    start, end = ((source_date, source_date) if source_date else
                  (week - timedelta(days=7), week - timedelta(days=1)))
    plain = Q(recurrence__isnull=True) | Q(recurrence={})
    notes = WorkNote.objects.filter(pharmacy_id=pharmacy_id, date__range=(start, end)).filter(plain)
    series = WorkNote.objects.filter(pharmacy_id=pharmacy_id, date__lte=end).exclude(plain).filter(
        Q(recurrence__until_date__isnull=True) | Q(recurrence__until_date='') | Q(recurrence__until_date__gte=start.isoformat())
    )
    return notes, any(expand_recurrence_dates(row.date, row.recurrence, start, end) for row in series.iterator(chunk_size=100))


class DraftCopyView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pharmacy_id):
        authorize(request, pharmacy_id)
        fields = clean(CopyQuery, request.query_params)
        sources, repeats = copy_sources(pharmacy_id, **fields)
        return private({'source_count': sources.count(), 'skips_repeats': repeats, 'limit': BATCH_LIMIT})

    @transaction.atomic
    def post(self, request, pharmacy_id):
        authorize(request, pharmacy_id, write=True)
        fields = clean(CopyQuery, request.data)
        Pharmacy.objects.select_for_update().only('id').get(pk=pharmacy_id)
        authorize(request, pharmacy_id, write=True)
        sources, repeats = copy_sources(pharmacy_id, **fields)
        rows = list(sources.select_for_update().order_by('pk').prefetch_related('checklist_items')[:BATCH_LIMIT + 1])
        if len(rows) > BATCH_LIMIT:
            raise ValidationError({'week': f'More than {BATCH_LIMIT} one-off work notes. Add this week’s drafts individually.'})
        created = 0
        for row in rows:
            target = fields.get('target_date') or row.date + timedelta(days=7)
            _, added = CalendarWorkDraft.objects.get_or_create(pharmacy_id=pharmacy_id, copied_from_note_id=row.pk,
                copied_to_date=target, defaults={'date': target, 'title': row.title, 'body': row.body, 'due_time': row.due_time,
                                          'notify_on_shift_start': row.notify_on_shift_start,
                                          'requires_on_duty_pharmacist': row.requires_on_duty_pharmacist,
                                          'checklist': [line.label for line in row.checklist_items.all()]})
            created += int(added)
        return private({'created_count': created, 'already_copied_count': len(rows) - created, 'skips_repeats': repeats})
