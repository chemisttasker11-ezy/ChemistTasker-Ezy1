from django.test import TestCase
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_staff_member
from team_calendar.models import CalendarChange, CalendarWorkDraft, WorkNote


class CalendarDraftTests(TestCase):
    day = '2026-12-16'
    week = '2026-12-14'

    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Draft test')
        self.worker, self.member = make_staff_member(self.pharmacy)
        self.other, self.other_pharmacy = make_owner_with_pharmacy('Other location')
        self.other_worker, self.other_member = make_staff_member(self.other_pharmacy)
        self.manager = client_for(self.owner)
        self.base = f'/api/v1/calendar-drafts/{self.pharmacy.pk}/'

    def add(self, title='Check stock', assignees=None):
        response = self.manager.post(self.base, {
            'date': self.day, 'title': title, 'assignee_ids': [self.member.pk] if assignees is None else assignees,
        }, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    def publish(self, *rows, week=None, confirm=True):
        return self.manager.post(self.base + 'publish/', {'week': week or self.week,
            'items': [{
                'id': row['id'], 'revision': row['revision'], 'confirm_roster_warning': confirm,
                **({'reviewed_roster_warning': row['roster_warning']} if confirm and row.get('roster_warning') else {}),
            } for row in rows]}, format='json')

    def feed(self, client):
        response = client.get('/api/v1/calendar-feed/', {'pharmacy_id': self.pharmacy.pk,
            'date_from': self.day, 'date_to': self.day})
        self.assertEqual(response.status_code, 200)
        return response.data['work_notes']

    def test_private_scope_and_publish_once_with_audit(self):
        row = self.add()
        for attacker in (client_for(self.worker), client_for(self.other)):
            self.assertEqual(attacker.get(self.base, {'week': self.week}).status_code, 403)
            self.assertEqual(attacker.post(self.base + 'publish/', {'week': self.week, 'items': [row]}, format='json').status_code, 403)
            self.assertEqual(attacker.delete(f"{self.base}{row['id']}/?revision=1").status_code, 403)
        self.assertEqual(self.feed(client_for(self.worker)), [])
        first = self.publish(row)
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(self.publish(row).data, first.data)
        self.assertEqual(WorkNote.objects.count(), 1)
        note = WorkNote.objects.get()
        self.assertEqual(note.assignees.get().membership_id, self.member.pk)
        self.assertEqual(CalendarChange.objects.get(entity_id=note.pk, entity_type='note').after['title'], row['title'])
        self.assertEqual(self.feed(client_for(self.worker))[0]['title'], row['title'])
        self.assertEqual(self.manager.get(self.base, {'week': self.week}).data['items'], [])
        self.assertEqual(self.manager.delete(f"{self.base}{row['id']}/?revision=1").status_code, 404)

    def test_blocked_selection_never_partially_publishes(self):
        ready = self.add()
        held = self.add('Unassigned', [])
        self.assertIn('Choose', held['blocker'])
        self.assertEqual(self.publish(ready, held).status_code, 400)
        self.assertFalse(WorkNote.objects.exists())
        self.assertEqual(self.publish(ready).status_code, 200)
        self.assertEqual(CalendarWorkDraft.objects.filter(published_note_id__isnull=True).get().pk, held['id'])

    def test_stale_revisions_cannot_publish_or_remove_and_revoked_assignee_blocks(self):
        row = self.add()
        detail = f"{self.base}{row['id']}/"
        changed = self.manager.put(detail, row | {'title': 'Updated stock check'}, format='json')
        self.assertEqual(changed.status_code, 200, changed.data)
        self.assertEqual(self.publish(row).status_code, 400)
        self.assertEqual(self.manager.delete(detail + '?revision=1').status_code, 400)
        self.assertEqual(self.publish(changed.data, week='2026-12-21').status_code, 400)
        self.member.is_active = False
        self.member.save(update_fields=['is_active'])
        self.assertTrue(self.manager.get(self.base, {'week': self.week}).data['items'][0]['blocker'])
        self.assertEqual(self.publish(changed.data).status_code, 400)
        self.assertFalse(WorkNote.objects.exists())
        self.assertEqual(self.manager.delete(detail + '?revision=2').status_code, 204)

    def test_foreign_members_and_non_mondays_are_rejected(self):
        response = self.manager.post(self.base, {'date': self.day, 'title': 'Foreign staff',
             'assignee_ids': [self.other_member.pk]}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.manager.get(self.base, {'week': self.day}).status_code, 400)
        self.assertFalse(CalendarWorkDraft.objects.exists())

    def test_copy_uses_previous_week_and_skips_repeats_assignees_and_duplicates(self):
        from datetime import date
        from team_calendar.models import CalendarEvent, WorkNoteAssignee, WorkNoteChecklistCompletion, WorkNoteChecklistItem
        source = WorkNote.objects.create(pharmacy=self.pharmacy, date=date(2026, 12, 9), title='Carry forward', body='My note', status=WorkNote.Status.DONE)
        WorkNoteAssignee.objects.create(work_note=source, membership=self.member)
        line = WorkNoteChecklistItem.objects.create(work_note=source, label='Check refrigeration', ordering=0)
        WorkNoteChecklistCompletion.objects.create(item=line, membership=self.member, occurrence_date=source.date,
                                                   completed_by=self.worker)

        WorkNote.objects.create(pharmacy=self.pharmacy, date=date(2026, 12, 9), title='Repeats', recurrence={'freq': 'WEEKLY'})
        WorkNote.objects.create(pharmacy=self.other_pharmacy, date=date(2026, 12, 9), title='Other store')
        CalendarEvent.objects.create(pharmacy=self.pharmacy, date=date(2026, 12, 9), title='Team event')
        url = self.base + 'copy-last-week/'
        preview = self.manager.get(url, {'week': self.week})
        self.assertEqual(preview.data['source_count'], 1)
        self.assertTrue(preview.data['skips_repeats'])
        self.assertFalse(CalendarWorkDraft.objects.exists())
        self.assertEqual(client_for(self.worker).post(url, {'week': self.week}, format='json').status_code, 403)
        self.assertEqual(self.manager.post(url, {'week': self.week}, format='json').data['created_count'], 1)
        self.assertEqual(self.manager.post(url, {'week': self.week}, format='json').data['already_copied_count'], 1)
        row = CalendarWorkDraft.objects.get()
        self.assertEqual((row.date.isoformat(), row.title, row.body, row.assignee_ids), (self.day, source.title, source.body, []))
        self.assertEqual(row.checklist, ['Check refrigeration'])
        self.assertEqual(WorkNoteChecklistCompletion.objects.count(), 1)
        self.assertEqual([row['title'] for row in self.feed(client_for(self.worker))], ['Repeats'])

    def test_monthly_readiness_counts_unassigned_privately(self):
        self.add()
        self.add('Unassigned one', [])
        self.add('Outside month', [self.other_member.pk] if False else None)
        CalendarWorkDraft.objects.filter(title='Outside month').update(date='2027-01-05')
        published = self.add('Done')
        self.publish(published)
        response = self.manager.get(self.base + 'readiness/', {'month': '2026-12-01'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['days'], [{'date': self.day, 'total': 2, 'unassigned': 1, 'roster_unconfirmed': 1}])
        self.assertEqual(self.manager.get(self.base + 'readiness/', {'month': '2026-12-15'}).status_code, 400)
        self.assertEqual(client_for(self.worker).get(self.base + 'readiness/', {'month': '2026-12-01'}).status_code, 403)
        self.assertEqual(client_for(self.other).get(self.base + 'readiness/', {'month': '2026-12-01'}).status_code, 403)

    def test_checklist_becomes_tickable_items_on_publish(self):
        from team_calendar.models import WorkNoteChecklistItem
        row = self.add()
        detail = f"{self.base}{row['id']}/"
        updated = self.manager.put(detail, row | {'checklist': ['Count safe', ' Sign register ', '']}, format='json')
        self.assertEqual(updated.status_code, 200, updated.data)
        self.assertEqual(updated.data['checklist'], ['Count safe', 'Sign register'])
        self.assertEqual(self.publish(updated.data).status_code, 200)
        note = WorkNote.objects.get()
        self.assertNotIn('Checklist:', note.body)
        self.assertEqual(list(WorkNoteChecklistItem.objects.filter(work_note=note).values_list('label', 'ordering')),
                         [('Count safe', 0), ('Sign register', 1)])
        too_many = self.manager.post(self.base, {'date': self.day, 'title': 'Too long',
            'checklist': [f'Item {n}' for n in range(21)]}, format='json')
        self.assertEqual(too_many.status_code, 400)
