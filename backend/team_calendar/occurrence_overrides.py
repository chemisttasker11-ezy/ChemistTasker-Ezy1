"""Replace just one future recurring task without rewriting its series or evidence."""
from django.db import transaction
from django.utils import timezone
from rest_framework import permissions, serializers
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.views import APIView

from organizations.timezone import get_pharmacy_timezone
from team_calendar.audit import record_change, snapshot
from team_calendar.drafts import authorize, build_roster, clean, draft_data, planner_staff, private
from team_calendar.models import (
    CalendarWorkDraft, CalendarWorkOccurrenceOverride, WorkNote, WorkNoteAssignee,
    WorkNoteChecklistCompletion, WorkNoteChecklistItem,
)
from team_calendar.recurrence import expand_recurrence_dates
from team_calendar.scope import refresh_mutation_scope, request_calendar_scope
from team_calendar.serializers import WorkNoteSerializer


class ReassignOccurrence(serializers.Serializer):
    occurrence_date = serializers.DateField()
    assignee_ids = serializers.ListField(child=serializers.IntegerField(min_value=1), min_length=1, max_length=50)
    confirm_roster_warning = serializers.BooleanField(required=False, default=False)
    reviewed_roster_warning = serializers.CharField(required=False, max_length=8000, trim_whitespace=False)

    def validate_occurrence_date(self, value):
        if not 1900 <= value.year <= 9998:
            raise ValidationError('Choose a date between 1900 and 9998.')
        return value

    def validate_assignee_ids(self, value):
        if len(value) != len(set(value)):
            raise ValidationError('Select each assignee once.')
        return sorted(value)


class OccurrenceReassignView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @transaction.atomic
    def post(self, request, note_id):
        refresh_mutation_scope(request)
        scope = request_calendar_scope(request)
        candidates = WorkNote.objects.filter(pk=note_id, pharmacy_id__in=scope.full)
        visible = candidates.only('pharmacy_id').first()
        if visible is None:
            raise NotFound('This work note is no longer available.')
        authorize(request, visible.pharmacy_id, write=True)
        note = candidates.select_for_update().first()
        if note is None:
            raise NotFound('This work note is no longer available.')
        authorize(request, note.pharmacy_id, write=True)
        data = clean(ReassignOccurrence, request.data)
        day, ids = data['occurrence_date'], data['assignee_ids']
        previous = note.occurrence_overrides.filter(date=day).first()
        if previous:
            replacement = WorkNote.objects.filter(pk=previous.replacement_note_id, pharmacy_id=note.pharmacy_id).first()
            if not replacement or previous.assignee_ids != ids:
                raise ValidationError({'occurrence_date': 'This occurrence was already changed. Reload Calendar to see the current work.'})
            return private(WorkNoteSerializer(replacement, context={'request': request}).data)
        if not note.recurrence or not expand_recurrence_dates(note.date, note.recurrence, day, day):
            raise ValidationError({'occurrence_date': 'Choose a date on this recurring work note.'})
        if (day < timezone.localdate(timezone=get_pharmacy_timezone(note.pharmacy)) or
            note.signed_off_at or note.completions.filter(occurrence_date=day).exists() or
            WorkNoteChecklistCompletion.objects.filter(item__work_note=note, occurrence_date=day).exists()):
            raise ValidationError({'occurrence_date': 'This occurrence has work history and cannot be reassigned.'})
        excluded = note.recurrence.get('excluded_dates') or []
        if len(excluded) >= 512:
            raise ValidationError({'occurrence_date': 'This series has many individual edits. Create a new series before making more changes.'})

        roster = build_roster(note.pharmacy_id, {day}, lock=True)
        members = planner_staff(note.pharmacy_id, ids, lock=True)
        labels = list(note.checklist_items.values_list('label', flat=True))
        preview = CalendarWorkDraft(date=day, title=note.title, body=note.body, assignee_ids=ids, checklist=labels,
                                    due_time=note.due_time, requires_on_duty_pharmacist=note.requires_on_duty_pharmacist)
        review = draft_data(preview, members, roster)
        if review['blocker']:
            raise ValidationError({'assignee_ids': review['blocker']})
        warning = review['roster_warning']
        if warning and (not data['confirm_roster_warning'] or data.get('reviewed_roster_warning') != warning):
            raise ValidationError({
                'confirm_roster_warning': f"{warning} Review and confirm before reassigning.",
                'reviewed_roster_warning': warning,
            })

        before = snapshot(note)
        replacement = WorkNote.objects.create(
            pharmacy_id=note.pharmacy_id, date=day, title=note.title, body=note.body, due_time=note.due_time,
            notify_on_shift_start=note.notify_on_shift_start, requires_on_duty_pharmacist=note.requires_on_duty_pharmacist,
            created_by=request.user, planner_managed=True,
        )
        WorkNoteAssignee.objects.bulk_create([WorkNoteAssignee(work_note=replacement, membership_id=pk) for pk in ids])
        WorkNoteChecklistItem.objects.bulk_create([
            WorkNoteChecklistItem(work_note=replacement, label=label, ordering=index)
            for index, label in enumerate(labels)
        ])
        note.recurrence = {**note.recurrence, 'excluded_dates': sorted([*excluded, day.isoformat()])}
        note.save(update_fields=['recurrence', 'updated_at'])
        CalendarWorkOccurrenceOverride.objects.create(
            series=note, date=day, assignee_ids=ids, replacement_note_id=replacement.pk,
        )
        record_change(note, actor=request.user, action='reassign_occurrence', before=before,
                      after={**snapshot(note), 'replacement_note_id': replacement.pk, 'occurrence_date': day.isoformat()})
        record_change(replacement, actor=request.user, action='create',
                      after={**snapshot(replacement), 'source_series_id': note.pk, 'roster_status': review['roster_status'],
                             'roster_warning_confirmed': warning if data['confirm_roster_warning'] else None})
        return private(WorkNoteSerializer(replacement, context={'request': request}).data, 201)
