from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_staff_member, make_user
from memberships.models import Membership
from onboarding.models import PharmacistOnboarding
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment
from team_calendar.models import CalendarChange, WorkNote, WorkNoteAssignee, WorkNoteChecklistItem, WorkNoteCompletion
from team_calendar.tasks import _notes_with_reminders
from workforce.models import RosterPeriod, WorkforceLeaveRequest


ZONE = ZoneInfo('Australia/Brisbane')


class PlannerLifecycleTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Lifecyle pharmacy')
        self.pharmacy.timezone = ZONE.key
        self.pharmacy.save(update_fields=['timezone'])
        self.worker, self.member = make_staff_member(self.pharmacy)
        self.second, self.second_member = make_staff_member(self.pharmacy)
        self.manager = client_for(self.owner)
        self.drafts = f'/api/v1/calendar-drafts/{self.pharmacy.pk}/'
        tomorrow = timezone.localdate(timezone=ZONE) + timedelta(days=1)
        self.day = tomorrow + timedelta(days=(4 - tomorrow.weekday()) % 7)
        self.monday = self.day - timedelta(days=self.day.weekday())

    def roster(self, worker, role, *, start=time(9), end=time(17), day=None):
        day = day or self.day
        week = day - timedelta(days=day.weekday())
        period, _ = RosterPeriod.objects.get_or_create(pharmacy=self.pharmacy, week_start=week)
        RosterPeriod.objects.filter(pk=period.pk).update(status=RosterPeriod.Status.DRAFT)
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed=role)
        slot = ShiftSlot.objects.create(shift=shift, roster_period=period, date=day, start_time=start, end_time=end)
        assignment = ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=day, user=worker)
        ShiftSlotAssignment.objects.filter(pk=assignment.pk).update(is_rostered=True)
        RosterPeriod.objects.filter(pk=period.pk).update(status=RosterPeriod.Status.PUBLISHED)
        return assignment

    def add(self, **fields):
        response = self.manager.post(self.drafts, {'date': self.day.isoformat(), 'title': 'Friday work',
            'assignee_ids': [self.member.pk], **fields}, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    def publish(self, draft, confirm=False):
        return self.manager.post(self.drafts + 'publish/', {'week': self.monday.isoformat(), 'items': [
            {'id': draft['id'], 'revision': draft['revision'], 'confirm_roster_warning': confirm,
             **({'reviewed_roster_warning': draft['roster_warning']} if confirm and draft.get('roster_warning') else {})},
        ]}, format='json')

    def test_published_roster_suggestion_drops_approved_leave_and_publish_rechecks(self):
        self.roster(self.worker, 'ASSISTANT')
        self.roster(self.second, 'ASSISTANT')
        favourite, favourite_membership = make_staff_member(self.pharmacy)
        Membership.objects.filter(pk=favourite_membership.pk).update(employment_type='LOCUM')
        self.roster(favourite, 'ASSISTANT')
        draft = self.add(due_time='10:00', notify_on_shift_start=True)
        self.assertEqual(draft['roster_status'], 'on_duty')
        WorkforceLeaveRequest.objects.create(
            pharmacy=self.pharmacy, user=self.worker, membership=self.member, leave_type='ANNUAL',
            status=WorkforceLeaveRequest.Status.APPROVED,
            start_at=datetime.combine(self.day, time(9), tzinfo=ZONE), end_at=datetime.combine(self.day, time(11), tzinfo=ZONE),
        )
        suggestions = self.manager.get(self.drafts + 'roster/', {'date': self.day, 'due_time': '10:00'})
        self.assertEqual(suggestions.data, {'membership_ids': [self.second_member.pk], 'roster_published': True})
        denied = client_for(self.worker).get(self.drafts + 'roster/', {'date': self.day, 'due_time': '10:00'})
        self.assertEqual(denied.status_code, 403)
        attempt = self.publish(draft)
        self.assertEqual(attempt.status_code, 400, attempt.data)
        self.assertIn('approved leave', str(attempt.data['items']))
        updated = self.manager.put(self.drafts + f"{draft['id']}/", {**draft, 'assignee_ids': [self.second_member.pk]},
                                   format='json')
        self.assertEqual(updated.status_code, 200, updated.data)
        published = self.publish(updated.data)
        self.assertEqual(published.status_code, 200, published.data)
        self.assertEqual(self.publish(updated.data).data, published.data)
        note = WorkNote.objects.get(pk=published.data['published_note_ids'][0])
        self.assertEqual(list(note.assignees.values_list('membership_id', flat=True)), [self.second_member.pk])
        self.assertEqual(note.due_time, time(10))
        self.assertTrue(note.notify_on_shift_start)

    def test_published_planner_note_keeps_staff_completion_and_reserves_structure_for_managers(self):
        draft = self.add()
        published = self.publish(draft, confirm=True)
        self.assertEqual(published.status_code, 200, published.data)
        note_id = published.data['published_note_ids'][0]
        staff = client_for(self.worker)
        endpoint = f'/api/v1/work-notes/{note_id}/'
        self.assertIs(staff.get(endpoint).data['planner_managed'], True)
        self.assertEqual(staff.patch(endpoint, {'title': 'Edited title'}, format='json').status_code, 403)
        self.assertEqual(staff.delete(endpoint).status_code, 403)
        self.assertEqual(staff.post(endpoint + 'mark_done/', {}, format='json').status_code, 200)
        self.assertEqual(self.manager.patch(endpoint, {'title': 'Edited title'}, format='json').status_code, 200)
        ordinary = WorkNote.objects.create(pharmacy=self.pharmacy, date=self.day, title='Ordinary work note')
        existing_url = f'/api/v1/work-notes/{ordinary.pk}/'
        self.assertEqual(staff.patch(existing_url, {'title': 'Edited ordinary note'}, format='json').status_code, 200)

    def test_strict_pharmacist_rejects_unverified_and_does_not_allow_override(self):
        worker = make_user('PHARMACIST')
        profile = PharmacistOnboarding.objects.create(user=worker, ahpra_number='PHA0000091234')
        member = Membership.objects.create(user=worker, pharmacy=self.pharmacy, role='PHARMACIST',
                                           status=Membership.Status.ACCEPTED, is_active=True)
        self.roster(worker, 'PHARMACIST', start=time(22), end=time(2), day=self.day - timedelta(days=1))
        draft = self.add(due_time='01:00', requires_on_duty_pharmacist=True, assignee_ids=[member.pk])
        self.assertEqual(draft['roster_status'], 'on_duty')
        self.assertIn('verified general registration', draft['blocker'])
        self.assertEqual(self.publish(draft, confirm=True).status_code, 400)
        self.assertFalse(WorkNote.objects.exists())
        from onboarding.models import AhpraCheck
        AhpraCheck.objects.create(model_name=profile._meta.object_name, object_pk=profile.pk,
                                  registration_number='PHA0000091234', reason='onboarding', status='done', outcome='verified',
                                  completed_at=timezone.now(), register_data={'registration_status': 'Registered',
                                    'registration_type': 'General', 'expiry_date': (self.day + timedelta(days=30)).isoformat()})
        published = self.publish(draft)
        self.assertEqual(published.status_code, 200, published.data)
        note = WorkNote.objects.get(pk=published.data['published_note_ids'][0])
        self.assertTrue(note.requires_on_duty_pharmacist)
        response = self.manager.patch(f'/api/v1/work-notes/{note.pk}/', {'due_time': '10:00'}, format='json')
        self.assertEqual(response.status_code, 400, response.data)

    def test_repeat_and_reminder_are_saved_and_warning_requires_confirmation(self):
        draft = self.add(recurrence={'freq': 'WEEKLY', 'interval': 1}, due_time='10:00', notify_on_shift_start=True)
        self.assertEqual(draft['roster_status'], 'roster_missing')
        self.assertIn('Future occurrences', draft['roster_warning'])
        self.assertEqual(self.publish(draft).status_code, 400)
        publication = self.publish(draft, confirm=True)
        self.assertEqual(publication.status_code, 200, publication.data)
        note = WorkNote.objects.get(pk=publication.data['published_note_ids'][0])
        self.assertEqual(note.recurrence['freq'], 'WEEKLY')
        self.assertEqual(list(_notes_with_reminders(self.pharmacy.pk, self.day + timedelta(days=7))), [note])

    def test_roster_change_requires_acknowledging_new_warning_instead_of_old_repeat_warning(self):
        self.roster(self.worker, 'ASSISTANT')
        draft = self.add(recurrence={'freq': 'WEEKLY', 'interval': 1}, due_time='10:00')
        self.assertEqual(draft['roster_status'], 'on_duty')
        RosterPeriod.objects.filter(pharmacy=self.pharmacy).update(status=RosterPeriod.Status.DRAFT)
        stale_confirmation = self.publish(draft, confirm=True)
        self.assertEqual(stale_confirmation.status_code, 400, stale_confirmation.data)
        self.assertIn('no published roster', str(stale_confirmation.data['items']))
        self.assertFalse(WorkNote.objects.exists())
        refreshed = self.manager.get(self.drafts, {'week': self.monday}).data['items'][0]
        self.assertNotEqual(refreshed['roster_warning'], draft['roster_warning'])
        self.assertEqual(self.publish(refreshed, confirm=True).status_code, 200)

    def test_changed_unavailable_assignees_require_a_new_roster_confirmation(self):
        for member, name in ((self.member, 'Alex Smith'), (self.second_member, 'Sam Lee')):
            member.invited_name = name
            member.save(update_fields=['invited_name'])
        self.roster(self.second, 'ASSISTANT')
        draft = self.add(assignee_ids=[self.second_member.pk, self.member.pk], due_time='10:00')
        self.assertIn('Alex Smith', draft['roster_warning'])
        self.assertNotIn('Sam Lee', draft['roster_warning'])

        WorkforceLeaveRequest.objects.create(
            pharmacy=self.pharmacy, user=self.second, membership=self.second_member, leave_type='ANNUAL',
            status=WorkforceLeaveRequest.Status.APPROVED,
            start_at=datetime.combine(self.day, time(9), tzinfo=ZONE), end_at=datetime.combine(self.day, time(11), tzinfo=ZONE),
        )
        rejected = self.publish(draft, confirm=True)
        self.assertEqual(rejected.status_code, 400, rejected.data)
        self.assertFalse(WorkNote.objects.exists())
        refreshed = self.manager.get(self.drafts, {'week': self.monday}).data['items'][0]
        self.assertRegex(refreshed['roster_warning'], r'Alex Smith.* and Sam Lee.* are not on the published roster')
        published = self.publish(refreshed, confirm=True)
        self.assertEqual(published.status_code, 200, published.data)

    def test_series_keeps_reassigned_occurrence_when_editing_with_web_repeat_rule(self):
        draft = self.add(recurrence={'freq': 'DAILY', 'interval': 1})
        published = self.publish(draft, confirm=True)
        self.assertEqual(published.status_code, 200, published.data)
        series = WorkNote.objects.get(pk=published.data['published_note_ids'][0])
        endpoint = f'/api/v1/work-notes/{series.pk}/'
        occurrence = (self.day + timedelta(days=1)).isoformat()
        reassignment = {'occurrence_date': occurrence, 'assignee_ids': [self.second_member.pk]}
        preview = self.manager.post(endpoint + 'reassign-occurrence/', reassignment, format='json')
        self.assertEqual(preview.status_code, 400, preview.data)
        reassigned = self.manager.post(endpoint + 'reassign-occurrence/', {
            **reassignment, 'confirm_roster_warning': True,
            'reviewed_roster_warning': str(preview.data['reviewed_roster_warning']),
        }, format='json')
        self.assertEqual(reassigned.status_code, 201, reassigned.data)

        edit = {'title': 'Renamed', 'date': self.day.isoformat(), 'assignee_membership_ids': [self.member.pk],
                'recurrence': {'freq': 'DAILY', 'interval': 1, 'until_date': None}}
        saved = self.manager.patch(endpoint, edit, format='json')
        self.assertEqual(saved.status_code, 200, saved.data)
        series.refresh_from_db()
        self.assertEqual(series.title, 'Renamed')
        self.assertEqual(series.recurrence, {'freq': 'DAILY', 'interval': 1, 'excluded_dates': [occurrence]})
        for change in ({'recurrence': {**edit['recurrence'], 'freq': 'WEEKLY'}}, {'date': occurrence}):
            with self.subTest(change=change):
                rejected = self.manager.patch(endpoint, change, format='json')
                self.assertEqual(rejected.status_code, 400, rejected.data)
                self.assertIn('This series has individual changes', str(rejected.data['recurrence']))

    def test_reassign_one_future_occurrence_preserves_neighbours_and_reminder_receipt(self):
        start = self.day - timedelta(days=1)
        series = WorkNote.objects.create(pharmacy=self.pharmacy, title='Repeat work', date=start,
            recurrence={'freq': 'DAILY'}, notify_on_shift_start=True, due_time=time(10))
        WorkNoteAssignee.objects.create(work_note=series, membership=self.member)
        WorkNoteChecklistItem.objects.create(work_note=series, label='Count stock')
        occurrence = self.day  # Friday: replacing this date must leave both neighbours alone.
        url = f'/api/v1/work-notes/{series.pk}/reassign-occurrence/'
        body = {'occurrence_date': occurrence.isoformat(), 'assignee_ids': [self.second_member.pk]}
        self.assertEqual(client_for(self.worker).post(url, body, format='json').status_code, 403)
        held = self.manager.post(url, body, format='json')
        self.assertIn('confirm_roster_warning', held.data)
        self.assertEqual(held.status_code, 400)
        body['confirm_roster_warning'] = True
        self.assertEqual(self.manager.post(url, body, format='json').status_code, 400)
        body['reviewed_roster_warning'] = str(held.data['reviewed_roster_warning'])
        replacement = self.manager.post(url, body, format='json')
        self.assertEqual(replacement.status_code, 201, replacement.data)
        again = self.manager.post(url, body, format='json')
        self.assertEqual(again.status_code, 200, again.data)
        self.assertEqual(again.data['id'], replacement.data['id'])
        self.assertEqual(WorkNote.objects.count(), 2)
        self.assertEqual(CalendarChange.objects.filter(entity_id=series.pk, action='reassign_occurrence').count(), 1)
        replaced = WorkNote.objects.get(pk=replacement.data['id'])
        self.assertEqual(replaced.assignees.get().membership, self.second_member)
        self.assertTrue(replaced.planner_managed)
        self.assertEqual(list(_notes_with_reminders(self.pharmacy.pk, occurrence)), [replaced])
        self.assertEqual(list(_notes_with_reminders(self.pharmacy.pk, start)), [series])
        self.assertEqual(list(_notes_with_reminders(self.pharmacy.pk, occurrence + timedelta(days=1))), [series])
        feed = self.manager.get('/api/v1/calendar-feed/', {'pharmacy_id': self.pharmacy.pk,
                                 'date_from': start, 'date_to': occurrence + timedelta(days=1)})
        rows = feed.data['work_notes']
        self.assertEqual(len(rows), 3)
        self.assertEqual([row['id'] for row in rows if row['date'] == occurrence.isoformat()], [replaced.pk])
        response = client_for(self.worker).post(f'/api/v1/work-notes/{series.pk}/mark_done/',
                                                  {'occurrence_date': occurrence.isoformat()}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertFalse(WorkNoteCompletion.objects.exists())

    def test_area_manager_copies_and_publishes_only_in_scoped_store(self):
        from organizations.models import Organization
        from users.models import OrganizationMembership

        group = Organization.objects.create(name='Fictional planner group')
        _, sibling = make_owner_with_pharmacy('Sibling store')
        for store in (self.pharmacy, sibling):
            store.organization = group
            store.save(update_fields=['organization'])
        area_manager = make_user('ORG_ADMIN')
        grant = OrganizationMembership.objects.create(user=area_manager, organization=group,
                                                       role='REGION_ADMIN', admin_level='MANAGER')
        grant.pharmacies.add(self.pharmacy)
        scoped = client_for(area_manager)
        WorkNote.objects.create(pharmacy=self.pharmacy, date=self.day - timedelta(days=7), title='Count stock')
        WorkNote.objects.create(pharmacy=sibling, date=self.day - timedelta(days=7), title='Different stock')
        expected_week = self.monday.isoformat()
        sibling_base = f'/api/v1/calendar-drafts/{sibling.pk}/'
        blocked = scoped.post(sibling_base + 'copy-last-week/', {'week': expected_week}, format='json')
        self.assertEqual(blocked.status_code, 403)
        copied = scoped.post(self.drafts + 'copy-last-week/', {'week': expected_week}, format='json')
        self.assertEqual(copied.status_code, 200, copied.data)
        self.assertEqual(copied.data['created_count'], 1)
        rows = scoped.get(self.drafts, {'week': expected_week}).data['items']
        self.assertEqual([row['title'] for row in rows], ['Count stock'])
        initial = rows[0]
        updated = scoped.put(self.drafts + f"{initial['id']}/", {**initial, 'assignee_ids': [self.member.pk]}, format='json')
        self.assertEqual(updated.status_code, 200, updated.data)
        body = {'week': expected_week, 'items': [{'id': initial['id'], 'revision': updated.data['revision'],
                                                    'confirm_roster_warning': True,
                                                    'reviewed_roster_warning': updated.data['roster_warning']}]}
        self.assertEqual(scoped.post(sibling_base + 'publish/', body, format='json').status_code, 403)
        published = scoped.post(self.drafts + 'publish/', body, format='json')
        self.assertEqual(published.status_code, 200, published.data)
        self.assertFalse(WorkNote.objects.filter(pharmacy=sibling, date=self.day).exists())
