from datetime import date
from django.test import TestCase
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_staff_member
from team_calendar.models import CalendarChange, CalendarWorkDraft, WorkNote, WorkNoteCompletion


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
