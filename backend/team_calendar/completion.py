"""One-off sign-off certifies the exact assignee completion and checklist evidence."""
from collections import defaultdict

from django.db.models import Count, F
from rest_framework.exceptions import ValidationError

from team_calendar.audit import record_change
from team_calendar.models import WorkNote, WorkNoteAssignee, WorkNoteChecklistCompletion, WorkNoteChecklistItem, WorkNoteCompletion


def signoff_error(note):
    if note.recurrence:
        return 'Sign-off is available for one-off work only.'
    completed = set(note.completions.filter(
        occurrence_date=note.date, membership__pharmacy_id=note.pharmacy_id,
    ).values_list('membership_id', flat=True))
    assignees = set(note.assignees.values_list('membership_id', flat=True))
    if not completed or (assignees and not assignees.issubset(completed)):
        return 'Every assigned staff member must mark this work done before sign-off.' if assignees else 'Only completed work can be signed off.'
    lines = note.checklist_items.count()
    if lines:
        checked = set(WorkNoteChecklistCompletion.objects.filter(
            item__work_note=note, occurrence_date=note.date, membership_id__in=completed,
        ).values('membership_id').annotate(ticked=Count('item_id', distinct=True)).filter(
            ticked=lines,
        ).values_list('membership_id', flat=True))
        if not checked or (assignees and not assignees.issubset(checked)):
            return 'Finish the checklist before signing off this work.'
    return None


def completed_note_ids(notes):
    """Match assignees and exact-day checklist evidence in bounded weekly queries."""
    assignees = defaultdict(set)
    completed = defaultdict(set)
    checked = defaultdict(set)
    lines_by_note = defaultdict(list)
    for note_id, member_id in WorkNoteAssignee.objects.filter(
        work_note__in=notes,
    ).values_list('work_note_id', 'membership_id'):
        assignees[note_id].add(member_id)
    for note_id, member_id in WorkNoteCompletion.objects.filter(
        work_note__in=notes, occurrence_date=F('work_note__date'),
        membership__pharmacy_id=F('work_note__pharmacy_id'),
    ).values_list('work_note_id', 'membership_id'):
        completed[note_id].add(member_id)
    for note_id, item_id in WorkNoteChecklistItem.objects.filter(
        work_note_id__in=completed,
    ).values_list('work_note_id', 'pk'):
        lines_by_note[note_id].append(item_id)
    for item_id, member_id in WorkNoteChecklistCompletion.objects.filter(
        item__work_note_id__in=completed, occurrence_date=F('item__work_note__date'),
    ).values_list('item_id', 'membership_id'):
        checked[item_id].add(member_id)
    result = set()
    for note_id, members in completed.items():
        for line_id in lines_by_note[note_id]:
            members &= checked[line_id]
        if members and assignees[note_id].issubset(members):
            result.add(note_id)
    return result


def require_signoff_ready(note):
    if problem := signoff_error(note):
        raise ValidationError({'note_id': problem})


def invalidate_signoff(note, actor, reason):
    """The caller holds the WorkNote lock; never change signed evidence silently."""
    if not note.signed_off_at:
        return
    previous = {'signed_off_by_id': note.signed_off_by_id, 'signed_off_at': note.signed_off_at.isoformat()}
    note.signed_off_at = note.signed_off_by = None
    note.save(update_fields=['signed_off_at', 'signed_off_by'])
    record_change(note, actor=actor, action='sign_off_revoked', before=previous,
                  after={'signed_off_at': None, 'reason': reason})


def apply_material_edit(note, before, after, actor):
    fields = {'title', 'body', 'date', 'due_time', 'assignee_membership_ids', 'is_general'}
    if note.signed_off_at:
        fields |= {'recurrence', 'status'}
    elif before['recurrence'] and after['recurrence']:
        return False
    if not any(before[key] != after[key] for key in fields):
        return False

    reason = 'signed_work_edited' if note.signed_off_at else 'work_edited'
    invalidate_signoff(note, actor, reason)
    reset_edited_completion(note, actor, reason)
    return True


def reset_edited_completion(note, actor, reason):
    previously_completed = list(note.completions.values_list('membership_id', 'occurrence_date'))
    previously_checked = list(WorkNoteChecklistCompletion.objects.filter(
        item__work_note=note,
    ).values_list('item_id', 'membership_id', 'occurrence_date'))
    if previously_completed or previously_checked:
        note.completions.all().delete()
        WorkNoteChecklistCompletion.objects.filter(item__work_note=note).delete()
        record_change(note, actor=actor, action='completion_reset',
                      before={'completed': [[member, day.isoformat()] for member, day in previously_completed],
                              'checked': [[item, member, day.isoformat()] for item, member, day in previously_checked]},
                      after={'reason': reason})
    if note.status == WorkNote.Status.DONE:
        note.status = WorkNote.Status.OPEN
        note.save(update_fields=['status'])
