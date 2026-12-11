"""Manager-only Calendar drafts and explicit atomic publication."""
from collections import Counter
from datetime import date, timedelta

from django.db import transaction
from django.db.models import Q
from rest_framework import permissions, serializers
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from organizations.models import Pharmacy
from team_calendar.completion import completed_note_ids, require_signoff_ready
from team_calendar.planner_roster import PlannerRoster, eligible_staff
from team_calendar.recurrence import expand_recurrence_dates
from team_calendar.serializers import format_membership_display_name, valid_recurrence
from team_calendar.audit import record_change, snapshot
from team_calendar.models import (CalendarWorkDraft, WorkNote, WorkNoteAssignee,
                                     WorkNoteChecklistItem)
from team_calendar.scope import refresh_mutation_scope, request_calendar_scope

BATCH_LIMIT = 100


class DraftFields(serializers.Serializer):
    date = serializers.DateField()
    title = serializers.CharField(max_length=255)
    body = serializers.CharField(max_length=4000, allow_blank=True, required=False, default='')
    assignee_ids = serializers.ListField(child=serializers.IntegerField(min_value=1), max_length=50, required=False, default=list)
    checklist = serializers.ListField(child=serializers.CharField(max_length=200, trim_whitespace=True, allow_blank=True), max_length=20, required=False, default=list)
    recurrence = serializers.JSONField(required=False, allow_null=True, default=None)
    due_time = serializers.TimeField(required=False, allow_null=True, default=None, format='%H:%M')
    notify_on_shift_start = serializers.BooleanField(required=False, default=False)
    requires_on_duty_pharmacist = serializers.BooleanField(required=False, default=False)

    def validate_date(self, value):
        if not 1900 <= value.year <= 9998:
            raise ValidationError('Choose a date between 1900 and 9998.')
        return value

    def validate_recurrence(self, value):
        return valid_recurrence(value)

    def validate(self, data):
        rule = data.get('recurrence')
        if rule and rule.get('until_date') and serializers.DateField().run_validation(rule['until_date']) < data['date']:
            raise ValidationError({'recurrence': 'Repeat until must be on or after the first day.'})
        if rule and not expand_recurrence_dates(data['date'], rule, data['date'], data['date']):
            raise ValidationError({'recurrence': 'Choose a first day that matches the repeat rule.'})
        if data.get('requires_on_duty_pharmacist') and (rule or data.get('due_time') is None):
            raise ValidationError({'requires_on_duty_pharmacist': 'Choose a due time and make this a one-off task so the roster and registration can be reviewed for the exact date.'})
        return data

    def validate_checklist(self, value):
        return [line for line in value if line]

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
    confirm_roster_warning = serializers.BooleanField(required=False, default=False)
    reviewed_roster_warning = serializers.CharField(required=False, max_length=8000, trim_whitespace=False)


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
    return eligible_staff(pharmacy_id).filter(pk__in=ids)

def authorize(request, pharmacy_id, *, write=False):
    if write:
        refresh_mutation_scope(request)
    scope = request_calendar_scope(request)
    if pharmacy_id not in scope.full or not scope.manages(pharmacy_id) or not scope.can_write_notes(pharmacy_id):
        raise PermissionDenied('Managing calendar drafts requires current pharmacy calendar management access.')


def private(data, status=200):
    return Response(data, status=status, headers={'Cache-Control': 'private, no-store'})


def _normalise_repeat_rule(rule):
    if not rule:
        return None
    fields = {key: value for key, value in rule.items() if key != 'excluded_dates' and value not in (None, '')}
    fields.setdefault('interval', 1)
    if 'byweekday' in fields:
        fields['byweekday'] = sorted(fields['byweekday'])
    return fields


def preserve_individual_occurrences(note, changes):
    if not note.recurrence or not note.recurrence.get('excluded_dates'):
        return {}
    rule = changes.get('recurrence', note.recurrence)
    if (changes.get('date', note.date) != note.date
        or _normalise_repeat_rule(rule) != _normalise_repeat_rule(note.recurrence)):
        raise ValidationError({'recurrence': 'This series has individual changes. Keep its repeat schedule or create a new series.'})
    return {'recurrence': note.recurrence}


def draft_data(row, members, roster):
    data = {'id': row.pk, 'date': row.date.isoformat(), 'title': row.title, 'body': row.body,
            'assignee_ids': row.assignee_ids, 'checklist': row.checklist, 'revision': row.revision,
            'recurrence': row.recurrence, 'due_time': row.due_time.strftime('%H:%M') if row.due_time else None,
            'notify_on_shift_start': row.notify_on_shift_start,
            'requires_on_duty_pharmacist': row.requires_on_duty_pharmacist,
            'blocker': None, 'roster_status': None, 'roster_warning': None}
    if not row.assignee_ids:
        return data | {'blocker': 'Choose at least one assignee.'}
    if any(pk not in members for pk in row.assignee_ids):
        return data | {'blocker': 'An assignee is no longer eligible for this pharmacy.'}
    unavailable = [pk for pk in sorted(row.assignee_ids) if not roster.available(members[pk], row.date, row.due_time)]
    roster_published = roster.is_published(row.date)
    data['roster_status'] = 'on_duty' if not unavailable else 'off_duty' if roster_published else 'roster_missing'
    if row.requires_on_duty_pharmacist:
        if unavailable or not all(roster.has_current_pharmacist_registration(members[pk], row.date) for pk in row.assignee_ids):
            data['blocker'] = 'Assign only on-duty pharmacists with current verified general registration at the due time.'
        return data
    if unavailable and roster_published:
        labels = {pk: format_membership_display_name(members[pk]) for pk in row.assignee_ids}
        label_counts = Counter(labels.values())
        names = [f'{labels[pk]} (#{pk})' if label_counts[labels[pk]] > 1 else labels[pk]
                 for pk in unavailable]
        names_text = f"{', '.join(names[:-1])} and {names[-1]}" if len(names) > 1 else names[0]
        verb = 'is' if len(names) == 1 else 'are'
        data['roster_warning'] = f'{names_text} {verb} not on the published roster at this time, or {verb} on approved leave.'
    elif unavailable:
        data['roster_warning'] = 'There is no published roster covering this date.'
    if row.recurrence:
        repeat_warning = 'Future occurrences are not confirmed against the roster.'
        data['roster_warning'] = f"{data['roster_warning']} {repeat_warning}" if data['roster_warning'] else repeat_warning
    return data


def planner_staff(pharmacy_id, ids, *, lock=False):
    rows = eligible_members(pharmacy_id, ids).select_related('user').order_by('pk')
    if lock:
        rows = rows.select_for_update(of=('self',))
    return {row.pk: row for row in rows}


def build_roster(pharmacy_id, dates, *, lock=False):
    pharmacy = Pharmacy.objects.get(pk=pharmacy_id)
    return PlannerRoster(pharmacy, dates, lock=lock)


def validate_assignees(pharmacy_id, ids):
    found = planner_staff(pharmacy_id, ids)
    if found.keys() != set(ids):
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
        members = planner_staff(pharmacy_id, ids)
        roster = build_roster(pharmacy_id, {row.date for row in rows})
        return private({'items': [draft_data(row, members, roster) for row in rows[:BATCH_LIMIT]], 'has_more': len(rows) > BATCH_LIMIT})

    @transaction.atomic
    def post(self, request, pharmacy_id):
        authorize(request, pharmacy_id, write=True)
        data = clean(DraftFields, request.data)
        ids = validate_assignees(pharmacy_id, data['assignee_ids'])
        row = CalendarWorkDraft.objects.create(pharmacy_id=pharmacy_id, **data)
        return private(draft_data(row, ids, build_roster(pharmacy_id, {row.date})), 201)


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
        return private(draft_data(row, ids, build_roster(pharmacy_id, {row.date})))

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
        roster = build_roster(pharmacy_id, {row.date for row in rows if not row.published_note_id}, lock=True)
        eligible = planner_staff(pharmacy_id, ids, lock=True)
        authorize(request, pharmacy_id, write=True)
        confirmed = {item['id']: item.get('reviewed_roster_warning')
                     for item in data['items'] if item['confirm_roster_warning']}
        reviews = {}
        for row in rows:
            if row.published_note_id:
                continue
            review = reviews[row.pk] = draft_data(row, eligible, roster)
            blocker = review['blocker']
            if not blocker and review['roster_warning'] and confirmed.get(row.pk) != review['roster_warning']:
                blocker = f"{review['roster_warning']} Review and confirm before publishing."
            if blocker:
                raise ValidationError({'items': f'{row.title} ({row.date}): {blocker} No selected drafts were published.'})
        published = []
        for row in rows:
            if not row.published_note_id:
                note = WorkNote.objects.create(
                    pharmacy_id=pharmacy_id, title=row.title, body=row.body, date=row.date, created_by=request.user,
                    due_time=row.due_time, recurrence=row.recurrence, notify_on_shift_start=row.notify_on_shift_start,
                    requires_on_duty_pharmacist=row.requires_on_duty_pharmacist, planner_managed=True,
                )
                WorkNoteAssignee.objects.bulk_create([WorkNoteAssignee(work_note=note, membership_id=pk) for pk in row.assignee_ids])
                if row.checklist:
                    WorkNoteChecklistItem.objects.bulk_create([
                        WorkNoteChecklistItem(work_note=note, label=line, ordering=index)
                        for index, line in enumerate(row.checklist)
                    ])
                review = reviews[row.pk]
                record_change(note, actor=request.user, action='create', after={
                    **snapshot(note), 'planner_draft_id': row.pk, 'roster_status': review['roster_status'],
                    'roster_warning_confirmed': review['roster_warning'] if review['roster_warning'] == confirmed.get(row.pk) else None,
                    'requires_on_duty_pharmacist': row.requires_on_duty_pharmacist,
                })
                row.published_note_id = note.pk
                row.save(update_fields=['published_note_id'])
            published.append(row.published_note_id)
        return private({'published_note_ids': published})


class RosterQuery(serializers.Serializer):
    date = serializers.DateField()

    def validate_date(self, value):
        if not 1900 <= value.year <= 9998:
            raise ValidationError('Choose a date between 1900 and 9998.')
        return value
    due_time = serializers.TimeField(required=False, allow_null=True, default=None)
    requires_on_duty_pharmacist = serializers.BooleanField(required=False, default=False)


class DraftRosterView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pharmacy_id):
        authorize(request, pharmacy_id)
        fields = clean(RosterQuery, request.query_params)
        day = fields['date']
        roster = build_roster(pharmacy_id, {day})
        members = eligible_staff(pharmacy_id).filter(user_id__in=roster.by_worker).select_related('user').order_by('pk')
        return private({'membership_ids': [member.pk for member in members
                        if roster.available(member, day, fields['due_time']) and (
                            not fields['requires_on_duty_pharmacist'] or
                            roster.has_current_pharmacist_registration(member, day))],
                        'roster_published': roster.is_published(day)})


class MonthQuery(serializers.Serializer):
    month = serializers.DateField()

    def validate_month(self, value):
        if value.day != 1 or not 1900 <= value.year <= 9998:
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
        rows = list(CalendarWorkDraft.objects.filter(
            pharmacy_id=pharmacy_id, published_note_id__isnull=True, date__gte=month, date__lt=end,
        ).order_by('date'))
        members = planner_staff(pharmacy_id, {pk for row in rows for pk in row.assignee_ids})
        roster = build_roster(pharmacy_id, {row.date for row in rows})
        days = {}
        for row in rows:
            key = row.date.isoformat()
            entry = days.setdefault(key, {'date': key, 'total': 0, 'unassigned': 0, 'roster_unconfirmed': 0})
            entry['total'] += 1
            review = draft_data(row, members, roster)
            if review['blocker']:
                entry['unassigned'] += 1
            elif review['roster_warning']:
                entry['roster_unconfirmed'] += 1

        return private({'month': month.isoformat(), 'days': sorted(days.values(), key=lambda row: row['date'])})


class NoteSelection(serializers.Serializer):
    note_id = serializers.IntegerField(min_value=1)


class WeekSummaryView(APIView):
    """Manager-only weekly work summary from live Calendar data. One-off notes only; recurring series are excluded."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pharmacy_id):
        authorize(request, pharmacy_id)
        week = clean(WeekQuery, request.query_params)['week']
        end = week + timedelta(days=7)
        drafts = CalendarWorkDraft.objects.filter(pharmacy_id=pharmacy_id, published_note_id__isnull=True,
                                                  date__range=(week, end - timedelta(days=1)))
        plain = Q(recurrence__isnull=True) | Q(recurrence={})
        notes = WorkNote.objects.filter(pharmacy_id=pharmacy_id, date__range=(week, end - timedelta(days=1))).filter(plain)
        completed_ids = completed_note_ids(notes)
        completed = len(completed_ids)
        signed = notes.filter(pk__in=completed_ids, signed_off_at__isnull=False).count()
        total = notes.count()
        return private({'week': week.isoformat(), 'drafts_open': drafts.count(),
                        'drafts_unassigned': drafts.filter(assignee_ids=[]).count(),
                        'notes': total, 'notes_completed': completed, 'notes_open': total - completed,
                        'notes_signed_off': signed, 'excludes_recurring': True})


class SignOffView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @transaction.atomic
    def post(self, request, pharmacy_id):
        authorize(request, pharmacy_id, write=True)
        note_id = clean(NoteSelection, request.data)['note_id']
        note = WorkNote.objects.select_for_update().filter(pk=note_id, pharmacy_id=pharmacy_id).first()
        authorize(request, pharmacy_id, write=True)
        if note is None:
            raise NotFound('This work note is no longer available.')
        require_signoff_ready(note)
        if note.signed_off_at is None:
            from django.utils import timezone
            note.signed_off_by = request.user
            note.signed_off_at = timezone.now()
            note.save(update_fields=['signed_off_by', 'signed_off_at'])
            record_change(note, actor=request.user, action='sign_off',
                          before={'signed_off': False}, after={'signed_off': True, 'signed_off_at': note.signed_off_at.isoformat()})
        return private({'note_id': note.pk, 'signed_off_at': note.signed_off_at.isoformat(),
                        'signed_off_by': ((note.signed_off_by.get_full_name() or note.signed_off_by.email)
                                          if note.signed_off_by else None)})
