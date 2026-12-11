from datetime import date
from django.test import TestCase
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_staff_member
from team_calendar.models import (CalendarChange, CalendarWorkDraft, WorkNote, WorkNoteAssignee,
                                  WorkNoteChecklistCompletion, WorkNoteChecklistItem, WorkNoteCompletion)


class WeekSummaryAndSignOffTests(TestCase):
    day = date(2026, 12, 16)
    week = '2026-12-14'

    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Summary test')
        self.worker, self.member = make_staff_member(self.pharmacy)
        self.other, self.other_pharmacy = make_owner_with_pharmacy('Other store')
        self.manager = client_for(self.owner)
        self.base = f'/api/v1/calendar-drafts/{self.pharmacy.pk}/'

    def note(self, title='Task', day=None, complete=False, recurring=False):
        row = WorkNote.objects.create(pharmacy=self.pharmacy, date=day or self.day, title=title,
                                      recurrence={'freq': 'WEEKLY'} if recurring else None)
        if complete:
            WorkNoteCompletion.objects.create(work_note=row, membership=self.member,
                                              occurrence_date=row.date, completed_by=self.worker)
        return row

    def test_week_summary_counts_live_work_privately(self):
        self.note('Done', complete=True)
        self.note('Open')
        self.note('Recurring', recurring=True)
        self.note('Other week', day=date(2026, 12, 21))
        self.note('Other store').__class__  # same pharmacy helper; move it:
        WorkNote.objects.filter(title='Other store').update(pharmacy=self.other_pharmacy)
        CalendarWorkDraft.objects.create(pharmacy=self.pharmacy, date=self.day, title='Draft', assignee_ids=[])
        CalendarWorkDraft.objects.create(pharmacy=self.pharmacy, date=self.day, title='Ready draft', assignee_ids=[self.member.pk])
        response = self.manager.get(self.base + 'summary/', {'week': self.week})
        self.assertEqual(response.status_code, 200)
        self.assertEqual({k: response.data[k] for k in ('drafts_open', 'drafts_unassigned', 'notes', 'notes_completed', 'notes_open', 'notes_signed_off')},
                         {'drafts_open': 2, 'drafts_unassigned': 1, 'notes': 2, 'notes_completed': 1, 'notes_open': 1, 'notes_signed_off': 0})
        self.assertTrue(response.data['excludes_recurring'])
        self.assertEqual(client_for(self.worker).get(self.base + 'summary/', {'week': self.week}).status_code, 403)
        self.assertEqual(client_for(self.other).get(self.base + 'summary/', {'week': self.week}).status_code, 403)

    def test_sign_off_requires_completion_is_audited_and_idempotent(self):
        open_note = self.note('Not done')
        self.assertEqual(self.manager.post(self.base + 'sign-off/', {'note_id': open_note.pk}, format='json').status_code, 400)
        done = self.note('Done', complete=True)
        self.assertEqual(client_for(self.worker).post(self.base + 'sign-off/', {'note_id': done.pk}, format='json').status_code, 403)
        first = self.manager.post(self.base + 'sign-off/', {'note_id': done.pk}, format='json')
        self.assertEqual(first.status_code, 200, first.data)
        second = self.manager.post(self.base + 'sign-off/', {'note_id': done.pk}, format='json')
        self.assertEqual(second.data, first.data)
        done.refresh_from_db()
        self.assertEqual(done.signed_off_by, self.owner)
        self.assertEqual(CalendarChange.objects.filter(entity_id=done.pk, action='sign_off').count(), 1)
        feed = self.manager.get('/api/v1/work-notes/', {'pharmacy_id': self.pharmacy.pk})
        row = [item for item in feed.data.get('results', feed.data) if item['id'] == done.pk][0]
        self.assertTrue(row['signed_off_at'])
        self.assertTrue(row['signed_off_by_name'])
        foreign = self.note('Foreign')
        WorkNote.objects.filter(pk=foreign.pk).update(pharmacy=self.other_pharmacy)
        WorkNoteCompletion.objects.create(work_note=foreign, membership=self.member, occurrence_date=foreign.date, completed_by=self.worker)
        self.assertEqual(self.manager.post(self.base + 'sign-off/', {'note_id': foreign.pk}, format='json').status_code, 404)

    def test_signed_work_is_reopened_and_material_edit_requires_fresh_evidence(self):
        note = self.note('Stock review')
        second_user, second_member = make_staff_member(self.pharmacy)
        WorkNoteAssignee.objects.bulk_create([
            WorkNoteAssignee(work_note=note, membership=self.member),
            WorkNoteAssignee(work_note=note, membership=second_member),
        ])
        line = WorkNoteChecklistItem.objects.create(work_note=note, label='Count actual stock')
        worker, second = client_for(self.worker), client_for(second_user)
        nurl = f'/api/v1/work-notes/{note.id}/'
        sign = self.base + 'sign-off/'
        worker.post(nurl + 'mark_done/')
        self.assertEqual(self.manager.get(self.base + 'summary/', {'week': self.week}).data['notes_completed'], 0)
        self.assertEqual(self.manager.post(sign, {'note_id': note.id}).status_code, 400)
        second.post(nurl + 'mark_done/')
        self.assertEqual(self.manager.post(sign, {'note_id': note.id}).status_code, 400)
        for client in (worker, second):
            self.assertEqual(client.post(nurl + f'checklist/{line.id}/toggle/', {'checked': True},
                                         format='json').status_code, 200)
        self.assertEqual(self.manager.get(self.base + 'summary/', {'week': self.week}).data['notes_completed'], 1)
        feed = self.manager.get('/api/v1/calendar-feed/', {'pharmacy_id': self.pharmacy.id,
                                 'date_from': self.day, 'date_to': self.day})
        self.assertTrue(feed.data['work_notes'][0]['can_sign_off'])
        self.assertEqual(self.manager.post(sign, {'note_id': note.id}).status_code, 200)
        worker.post(nurl + f'checklist/{line.id}/toggle/', {'checked': False}, format='json')
        note.refresh_from_db()
        self.assertIsNone(note.signed_off_at)
        worker.post(nurl + f'checklist/{line.id}/toggle/', {'checked': True}, format='json')
        self.assertEqual(self.manager.post(sign, {'note_id': note.id}).status_code, 200)
        self.assertEqual(self.manager.patch(nurl, {'title': 'Changed work'}, format='json').status_code, 200)
        note.refresh_from_db()
        self.assertIsNone(note.signed_off_at)
        self.assertFalse(note.completions.exists())
        self.assertEqual(self.manager.post(sign, {'note_id': note.id}).status_code, 400)
        self.assertEqual(CalendarChange.objects.filter(entity_id=note.id, action='sign_off_revoked').count(), 2)

    def test_editing_unsigned_work_clears_completion_and_checklist_evidence(self):
        note = self.note('Stock review')
        WorkNoteAssignee.objects.create(work_note=note, membership=self.member)
        line = WorkNoteChecklistItem.objects.create(work_note=note, label='Count stock')
        worker = client_for(self.worker)
        url = f'/api/v1/work-notes/{note.pk}/'
        self.assertEqual(worker.post(url + 'mark_done/').status_code, 200)
        self.assertEqual(worker.post(url + f'checklist/{line.pk}/toggle/', {'checked': True}, format='json').status_code, 200)
        ticks = WorkNoteChecklistCompletion.objects.filter(item=line, membership=self.member)
        resets = CalendarChange.objects.filter(entity_id=note.pk, action='completion_reset')

        unchanged = self.manager.patch(url, {'body': note.body, 'notify_on_shift_start': True}, format='json')
        self.assertEqual(unchanged.status_code, 200, unchanged.data)
        self.assertTrue(note.completions.exists())
        self.assertTrue(ticks.exists())
        self.assertFalse(resets.exists())

        changed = self.manager.patch(url, {'body': 'Count stock and check expiry.'}, format='json')
        self.assertEqual(changed.status_code, 200, changed.data)
        refused = self.manager.post(self.base + 'sign-off/', {'note_id': note.pk}, format='json')
        self.assertEqual(refused.status_code, 400, refused.data)
        self.assertFalse(note.completions.exists())
        self.assertFalse(ticks.exists())
        self.assertEqual(resets.count(), 1)

    def test_recurring_note_cannot_be_signed(self):
        recurring = self.note('Repeat', complete=True, recurring=True)
        self.assertEqual(self.manager.post(self.base + 'sign-off/', {'note_id': recurring.pk}).status_code, 400)
