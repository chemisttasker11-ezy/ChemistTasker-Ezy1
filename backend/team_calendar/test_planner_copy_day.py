from datetime import date

from django.test import TestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_staff_member
from team_calendar.models import CalendarWorkDraft, WorkNote, WorkNoteAssignee, WorkNoteChecklistItem


class PlannerCopyDayTests(TestCase):
    def test_copy_day_retains_instructions_but_not_people_or_completion(self):
        owner, pharmacy = make_owner_with_pharmacy('Copy day test')
        worker, member = make_staff_member(pharmacy)
        source = WorkNote.objects.create(pharmacy=pharmacy, title='Opening check', date=date(2026, 12, 14))
        WorkNoteAssignee.objects.create(work_note=source, membership=member)
        WorkNoteChecklistItem.objects.create(work_note=source, label='Check alarm', ordering=0)
        WorkNote.objects.create(pharmacy=pharmacy, title='Not this day', date=date(2026, 12, 15))
        url = f'/api/v1/calendar-drafts/{pharmacy.pk}/copy-last-week/'
        fields = {'week': '2026-12-14', 'source_date': '2026-12-14', 'target_date': '2026-12-16'}
        manager = client_for(owner)
        self.assertEqual(manager.get(url, fields).data['source_count'], 1)
        self.assertEqual(client_for(worker).post(url, fields, format='json').status_code, 403)
        self.assertEqual(manager.post(url, fields | {'target_date': '2026-12-22'}, format='json').status_code, 400)
        self.assertEqual(manager.post(url, fields, format='json').data['created_count'], 1)
        self.assertEqual(manager.post(url, fields, format='json').data['already_copied_count'], 1)
        draft = CalendarWorkDraft.objects.get()
        self.assertEqual(draft.date.isoformat(), fields['target_date'])
        self.assertEqual(draft.checklist, ['Check alarm'])
        self.assertEqual(draft.assignee_ids, [])
        self.assertFalse(draft.published_note_id)
