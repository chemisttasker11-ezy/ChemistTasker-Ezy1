"""Manager-only Calendar drafts and explicit atomic publication."""
from datetime import timedelta

from django.db import transaction
from rest_framework import permissions, serializers
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from memberships.models import Membership
from team_calendar.audit import record_change, snapshot
from team_calendar.models import CalendarWorkDraft, WorkNote, WorkNoteAssignee
from team_calendar.scope import refresh_mutation_scope, request_calendar_scope

BATCH_LIMIT = 100


class DraftFields(serializers.Serializer):
    date = serializers.DateField()
    title = serializers.CharField(max_length=255)
    body = serializers.CharField(max_length=4000, allow_blank=True, required=False, default='')
    assignee_ids = serializers.ListField(child=serializers.IntegerField(min_value=1), max_length=50, required=False, default=list)

    def validate_assignee_ids(self, value):
        if len(value) != len(set(value)):
            raise ValidationError('Select each assignee once.')
        return sorted(value)


class DraftEdit(DraftFields):
    revision = serializers.IntegerField(min_value=1)


class DraftRevision(serializers.Serializer):
    revision = serializers.IntegerField(min_value=1)


class DraftSelection(DraftRevision):
    id = serializers.IntegerField(min_value=1)


class WeekQuery(serializers.Serializer):
    week = serializers.DateField()

    def validate_week(self, value):
        if value.weekday() != 0 or value.year < 1900 or value.year > 9998:
            raise ValidationError('Choose the Monday of the planning week.')
        return value


class PublishSelection(WeekQuery):
    items = DraftSelection(many=True, min_length=1, max_length=BATCH_LIMIT)

    def validate_items(self, rows):
        if len({row['id'] for row in rows}) != len(rows):
            raise ValidationError('Select each draft once.')
        return rows


def clean(cls, data):
    form = cls(data=data)
    form.is_valid(raise_exception=True)
    return form.validated_data


def eligible_members(pharmacy_id, ids):
    return Membership.objects.filter(pharmacy_id=pharmacy_id, pk__in=ids, is_active=True,
                                     status=Membership.Status.ACCEPTED).exclude(role='CONTACT')


def authorize(request, pharmacy_id, *, write=False):
    if write:
        refresh_mutation_scope(request)
    scope = request_calendar_scope(request)
    if pharmacy_id not in scope.full or not scope.manages(pharmacy_id) or not scope.can_write_notes(pharmacy_id):
        raise PermissionDenied('Managing calendar drafts requires current pharmacy calendar management access.')


def private(data, status=200):
    return Response(data, status=status, headers={'Cache-Control': 'private, no-store'})


def draft_data(row, members):
    return {'id': row.pk, 'date': row.date.isoformat(), 'title': row.title, 'body': row.body,
            'assignee_ids': row.assignee_ids, 'revision': row.revision,
            'blocker': ('Choose at least one assignee.' if not row.assignee_ids else
                        'An assignee is no longer eligible for this pharmacy.' if any(pk not in members for pk in row.assignee_ids) else None)}


def validate_assignees(pharmacy_id, ids):
    found = set(eligible_members(pharmacy_id, ids).values_list('pk', flat=True))
    if found != set(ids):
        raise ValidationError({'assignee_ids': 'Choose active, accepted staff at this pharmacy.'})
    return found


class DraftListView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pharmacy_id):
        authorize(request, pharmacy_id)
        week = clean(WeekQuery, request.query_params)['week']
        rows = list(CalendarWorkDraft.objects.filter(pharmacy_id=pharmacy_id, published_note_id__isnull=True,
                                                     date__range=(week, week + timedelta(days=6)))
                    .order_by('date', 'pk')[:BATCH_LIMIT + 1])
        ids = {pk for row in rows for pk in row.assignee_ids}
        members = set(eligible_members(pharmacy_id, ids).values_list('pk', flat=True))
        return private({'items': [draft_data(row, members) for row in rows[:BATCH_LIMIT]], 'has_more': len(rows) > BATCH_LIMIT})

    @transaction.atomic
    def post(self, request, pharmacy_id):
        authorize(request, pharmacy_id, write=True)
        data = clean(DraftFields, request.data)
        ids = validate_assignees(pharmacy_id, data['assignee_ids'])
        row = CalendarWorkDraft.objects.create(pharmacy_id=pharmacy_id, **data)
        return private(draft_data(row, ids), 201)


class DraftDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def locked(self, request, pharmacy_id, draft_id, revision):
        authorize(request, pharmacy_id, write=True)
        row = CalendarWorkDraft.objects.select_for_update().filter(pk=draft_id, pharmacy_id=pharmacy_id, published_note_id__isnull=True).first()
        authorize(request, pharmacy_id, write=True)
        if not row:
            raise NotFound('This draft is no longer available.')
        if row.revision != revision:
            raise ValidationError({'revision': 'This draft changed. Reload it before editing or removing it.'})
        return row

    @transaction.atomic
    def put(self, request, pharmacy_id, draft_id):
        data = clean(DraftEdit, request.data)
        row = self.locked(request, pharmacy_id, draft_id, data.pop('revision'))
        ids = validate_assignees(pharmacy_id, data['assignee_ids'])
        for key, value in data.items():
            setattr(row, key, value)
        row.revision += 1
        row.save()
        return private(draft_data(row, ids))

    @transaction.atomic
    def delete(self, request, pharmacy_id, draft_id):
        revision = clean(DraftRevision, request.query_params)['revision']
        self.locked(request, pharmacy_id, draft_id, revision).delete()
        return private(None, 204)


class DraftPublishView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @transaction.atomic
    def post(self, request, pharmacy_id):
        authorize(request, pharmacy_id, write=True)
        data = clean(PublishSelection, request.data)
        week = data['week']
        revisions = {item['id']: item['revision'] for item in data['items']}
        rows = list(CalendarWorkDraft.objects.select_for_update().filter(pharmacy_id=pharmacy_id,
            pk__in=revisions, date__range=(week, week + timedelta(days=6))).order_by('pk'))
        if len(rows) != len(revisions) or any(row.revision != revisions[row.pk] for row in rows):
            raise ValidationError({'items': 'The selected drafts changed. Reload and review them before publishing.'})
        ids = {pk for row in rows if not row.published_note_id for pk in row.assignee_ids}
        eligible = set(eligible_members(pharmacy_id, ids).select_for_update().order_by('pk').values_list('pk', flat=True))
        authorize(request, pharmacy_id, write=True)
        for row in rows:
            if not row.published_note_id and (blocker := draft_data(row, eligible)['blocker']):
                raise ValidationError({'items': f'{row.title} ({row.date}): {blocker} No selected drafts were published.'})
        published = []
        for row in rows:
            if not row.published_note_id:
                note = WorkNote.objects.create(pharmacy_id=pharmacy_id, title=row.title, body=row.body, date=row.date, created_by=request.user)
                WorkNoteAssignee.objects.bulk_create([WorkNoteAssignee(work_note=note, membership_id=pk) for pk in row.assignee_ids])
                record_change(note, actor=request.user, action='create', after=snapshot(note))
                row.published_note_id = note.pk
                row.save(update_fields=['published_note_id'])
            published.append(row.published_note_id)
        return private({'published_note_ids': published})


class MonthQuery(serializers.Serializer):
    month = serializers.DateField()

    def validate_month(self, value):
        if value.day != 1:
            raise ValidationError('Choose the first day of the month.')
        return value


class DraftReadinessView(APIView):
    """Manager-only monthly draft assignment summary. No note content crosses this endpoint."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pharmacy_id):
        authorize(request, pharmacy_id)
        month = clean(MonthQuery, request.query_params)['month']
        end = (month.replace(year=month.year + 1, month=1) if month.month == 12
               else month.replace(month=month.month + 1))
        rows = (CalendarWorkDraft.objects.filter(pharmacy_id=pharmacy_id, published_note_id__isnull=True,
                                                 date__gte=month, date__lt=end)
                .values('date').order_by('date'))
        days = {}
        for row in rows.iterator():
            key = row['date'].isoformat()
            entry = days.setdefault(key, {'date': key, 'total': 0, 'unassigned': 0})
            entry['total'] += 1
        for row in (CalendarWorkDraft.objects.filter(pharmacy_id=pharmacy_id, published_note_id__isnull=True,
                                                     date__gte=month, date__lt=end, assignee_ids=[])
                    .values('date').iterator()):
            days[row['date'].isoformat()]['unassigned'] += 1
        return private({'month': month.isoformat(), 'days': sorted(days.values(), key=lambda row: row['date'])})
