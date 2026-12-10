"""Copy an existing week's one-off work notes into private drafts."""
from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from rest_framework import permissions
from rest_framework.exceptions import ValidationError
from rest_framework.views import APIView

from organizations.models import Pharmacy
from team_calendar.drafts import BATCH_LIMIT, WeekQuery, authorize, clean, private
from team_calendar.models import CalendarWorkDraft, WorkNote
from team_calendar.recurrence import expand_recurrence_dates


def copy_sources(pharmacy_id, week):
    start, end = week - timedelta(days=7), week - timedelta(days=1)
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
        week = clean(WeekQuery, request.query_params)['week']
        sources, repeats = copy_sources(pharmacy_id, week)
        return private({'source_count': sources.count(), 'skips_repeats': repeats, 'limit': BATCH_LIMIT})

    @transaction.atomic
    def post(self, request, pharmacy_id):
        authorize(request, pharmacy_id, write=True)
        week = clean(WeekQuery, request.data)['week']
        Pharmacy.objects.select_for_update().only('id').get(pk=pharmacy_id)
        authorize(request, pharmacy_id, write=True)
        sources, repeats = copy_sources(pharmacy_id, week)
        rows = list(sources.select_for_update().order_by('pk')[:BATCH_LIMIT + 1])
        if len(rows) > BATCH_LIMIT:
            raise ValidationError({'week': f'More than {BATCH_LIMIT} one-off work notes. Add this week’s drafts individually.'})
        created = 0
        for row in rows:
            target = row.date + timedelta(days=7)
            _, added = CalendarWorkDraft.objects.get_or_create(pharmacy_id=pharmacy_id, copied_from_note_id=row.pk,
                copied_to_date=target, defaults={'date': target, 'title': row.title, 'body': row.body})
            created += int(added)
        return private({'created_count': created, 'already_copied_count': len(rows) - created, 'skips_repeats': repeats})
