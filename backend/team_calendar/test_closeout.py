"""M11 working-day, history and daily-overview acceptance through real HTTP APIs."""
from datetime import date, datetime, time, timedelta
from unittest.mock import patch
from zoneinfo import ZoneInfo
from django.test import TestCase, SimpleTestCase
from django.utils import timezone
from client_profile.characterization_support import client_for, make_assignment, make_owner_with_pharmacy, make_staff_member, make_user
from memberships.models import Membership
from organizations.models import Organization, PharmacyAdmin
from shifts.models import ShiftOffer, ShiftSlotAssignment
from team_calendar.models import CalendarChange, CalendarEvent, WorkNote, WorkNoteCompletion
from team_calendar.recurrence import expand_recurrence_dates
from users.models import OrganizationMembership
from workforce.models import RosterCoverVacancy, RosterPeriod, WorkforceLeaveRequest

BASE = '/api/v1/'
DAY = date(2026, 12, 7)


class CalendarCloseoutBase(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Calendar authority')
        self.pharmacy.timezone = 'Australia/Brisbane'
        self.pharmacy.save(update_fields=['timezone'])
        self.worker = make_user('PHARMACIST')
        self.client = client_for(self.worker)

    def confirmed(self, *, day=DAY, start='09:00:00', end='17:00:00', status='ACCEPTED'):
        shift, slot, assignment = make_assignment(self.pharmacy, self.owner, self.worker, day)
        terms = {'booking_source': 'PUBLIC', 'booking_site': {'timezone': 'Australia/Brisbane'},
                 'occurrences': [{'slot_id': slot.pk, 'date': day.isoformat(), 'start_time': start, 'end_time': end}]}
        offer = ShiftOffer.objects.create(shift=shift, slot=slot, user=self.worker, status=status, engagement_terms_snapshot=terms)
        ShiftSlotAssignment.objects.filter(pk=assignment.pk).update(source_offer=offer, engagement_kind='INDEPENDENT_CONTRACTOR', engagement_terms_snapshot=terms)
        assignment.refresh_from_db()
        return assignment

    def event(self, **extra):
        return CalendarEvent.objects.create(**({'pharmacy': self.pharmacy, 'title': 'Working-day event', 'date': DAY, 'created_by': self.owner} | extra))

    def feed(self, actor=None, **query):
        return client_for(actor or self.worker).get(BASE+'calendar-feed/', {'pharmacy_id': self.pharmacy.pk, 'date_from': '2026-12-01', 'date_to': '2026-12-31', **query})

    @staticmethod
    def rows(response):
        data = response.data
        return data.get('results', []) if isinstance(data, dict) else data


class WorkingDayCalendarTests(CalendarCloseoutBase):
    def test_confirmed_outside_worker_reads_only_working_dates_without_membership(self):
        self.confirmed()
        allowed = self.event()
        hidden = self.event(title='Another workday', date=DAY+timedelta(days=1))
        birthday = self.event(title='Private birthday', source='birthday')
        scope = self.client.get(BASE+'calendar-scope/')
        self.assertEqual(scope.status_code, 200)
        self.assertEqual(scope.data[0]['working_dates'], [DAY.isoformat()])
        for capability in ('can_manage', 'can_write_notes', 'can_daily_overview'):
            self.assertFalse(scope.data[0][capability])
        self.assertEqual([row['id'] for row in self.rows(self.client.get(BASE+'calendar-events/'))], [allowed.pk])
        for event in (hidden, birthday):
            self.assertEqual(self.client.get(f'{BASE}calendar-events/{event.pk}/').status_code, 404)
        feed = self.feed()
        self.assertEqual([row['title'] for row in feed.data['events']], ['Working-day event'])
        self.assertTrue(feed.data['events'][0]['is_read_only'])
        self.assertEqual(self.feed(date_from='2026-12-08', date_to='2026-12-08').data['events'], [])

    def test_favourite_or_unpaid_offer_does_not_grant_calendar_and_revocation_removes_it(self):
        Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role='PHARMACIST', employment_type='LOCUM', status='ACCEPTED')
        row = self.confirmed(status='ACCEPTED_AWAITING_PAYMENT')
        event = self.event()
        self.assertEqual(self.client.get(BASE+'calendar-scope/').data, [])
        self.assertEqual(self.feed().status_code, 403)
        ShiftOffer.objects.filter(pk=row.source_offer_id).update(status='ACCEPTED')
        self.assertEqual(self.client.get(f'{BASE}calendar-events/{event.pk}/').status_code, 200)
        ShiftOffer.objects.filter(pk=row.source_offer_id).update(status='DECLINED')
        self.assertEqual(self.client.get(f'{BASE}calendar-events/{event.pk}/').status_code, 404)
        ShiftOffer.objects.filter(pk=row.source_offer_id).update(status='ACCEPTED')
        ShiftSlotAssignment.objects.filter(pk=row.pk).update(cover_released_at=timezone.now())
        self.assertEqual(self.feed().status_code, 403)

    def test_overnight_frozen_booking_dates_exclude_midnight_end_and_current_template_changes(self):
        row = self.confirmed(start='22:00:00', end='00:00:00')
        self.assertEqual(self.client.get(BASE+'calendar-scope/').data[0]['working_dates'], [DAY.isoformat()])
        terms = row.engagement_terms_snapshot
        terms['occurrences'][0]['end_time'] = '06:00:00'
        ShiftSlotAssignment.objects.filter(pk=row.pk).update(engagement_terms_snapshot=terms)
        row.slot.start_time, row.slot.end_time = time(8), time(10)
        row.slot.save(update_fields=['start_time', 'end_time'])
        self.assertEqual(self.client.get(BASE+'calendar-scope/').data[0]['working_dates'], [DAY.isoformat(), (DAY+timedelta(days=1)).isoformat()])

    def test_recurrence_projects_only_authorized_occurrences_on_feed_list_and_detail(self):
        self.confirmed()
        event = self.event(date=DAY-timedelta(days=2), recurrence={'freq': 'DAILY', 'interval': 1, 'until_date': '2026-12-31'})
        feed = self.feed().data['events']
        self.assertEqual([row['date'] for row in feed], [DAY.isoformat()])
        self.assertIsNone(feed[0]['recurrence'])
        detail = self.client.get(f'{BASE}calendar-events/{event.pk}/')
        self.assertEqual(detail.data['date'], DAY.isoformat())
        self.assertIsNone(detail.data['recurrence'])
        self.assertEqual(detail.data['visible_occurrence_dates'], [DAY.isoformat()])
        ranged = self.rows(self.client.get(BASE+'calendar-events/', {'date_from': str(DAY), 'date_to': str(DAY)}))
        self.assertEqual([row['id'] for row in ranged], [event.pk])
        self.assertEqual(ranged[0]['date'], str(DAY))
        self.assertEqual(self.rows(self.client.get(BASE+'calendar-events/', {'date_from': '2026-12-08'})), [])
        self.assertEqual(self.client.get(f'{BASE}calendar-events/{event.pk}/?occurrence_date=2026-12-08').status_code, 404)
        other = self.event(title='Off schedule', date=DAY-timedelta(days=1), recurrence={'freq': 'DAILY', 'interval': 2})
        self.assertNotIn('Off schedule', [row['title'] for row in self.feed().data['events']])
        self.assertEqual(self.client.get(f'{BASE}calendar-events/{other.pk}/').status_code, 404)

    def test_outside_note_reads_are_general_or_explicitly_assigned_and_never_mutable(self):
        self.confirmed()
        Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role='PHARMACIST', employment_type='LOCUM', status='ACCEPTED')
        public = WorkNote.objects.create(pharmacy=self.pharmacy, date=DAY, title='Public team note', is_general=True)
        private = WorkNote.objects.create(pharmacy=self.pharmacy, date=DAY, title='Other staff assignment')
        self.assertEqual([row['id'] for row in self.rows(self.client.get(BASE+'work-notes/'))], [public.pk])
        self.assertEqual(self.client.get(f'{BASE}work-notes/{private.pk}/').status_code, 404)
        self.assertEqual(self.client.patch(f'{BASE}work-notes/{public.pk}/', {'body': 'Changed'}, format='json').status_code, 403)
        self.assertEqual(self.client.post(f'{BASE}work-notes/{public.pk}/mark_done/').status_code, 403)
        from team_calendar.models import WorkNoteChecklistItem
        item = WorkNoteChecklistItem.objects.create(work_note=public, label='Restock', ordering=0)
        self.assertEqual(self.client.post(f'{BASE}work-notes/{public.pk}/checklist/{item.pk}/toggle/').status_code, 403)
        self.assertEqual(self.client.post(BASE+'calendar-events/', {'pharmacy': self.pharmacy.pk, 'title': 'x', 'date': str(DAY)}, format='json').status_code, 403)
        self.assertEqual(self.client.get(BASE+'calendar-history/', {'pharmacy_id': self.pharmacy.pk}).status_code, 403)

    def test_fallback_general_note_recipients_require_calendar_access_that_day(self):
        from team_calendar.tasks import send_9am_work_note_fallback

        staff, _ = make_staff_member(self.pharmacy)
        unbooked = make_user('PHARMACIST')
        for worker in (self.worker, unbooked):
            Membership.objects.create(user=worker, pharmacy=self.pharmacy, role='PHARMACIST',
                                      employment_type='LOCUM', status='ACCEPTED')
        self.confirmed()
        WorkNote.objects.create(pharmacy=self.pharmacy, date=DAY, title='Team reminder',
                                is_general=True, notify_on_shift_start=True)

        at_nine = datetime.combine(DAY, time(9), ZoneInfo('Australia/Brisbane'))
        with patch('team_calendar.tasks.timezone.now', return_value=at_nine), patch('team_calendar.tasks.notify_users') as notify:
            send_9am_work_note_fallback()

        self.assertCountEqual([call.kwargs['user_ids'][0] for call in notify.call_args_list],
                              [staff.pk, self.worker.pk])

    def test_organization_filter_does_not_reveal_sibling_pharmacy_events_or_birthdays(self):
        org = Organization.objects.create(name='Calendar organization')
        self.pharmacy.organization = org; self.pharmacy.save(update_fields=['organization'])
        _, sibling = make_owner_with_pharmacy('Sibling')
        sibling.organization = org; sibling.save(update_fields=['organization'])
        staff, _ = make_staff_member(self.pharmacy)
        allowed = self.event(organization=org)
        self.event(source='birthday', organization=org)
        self.event(pharmacy=sibling, organization=org, title='Sibling private event')
        org_event = self.event(pharmacy=None, organization=org, title='Organization notice')
        for query in ({}, {'organization_id': org.pk}):
            response = client_for(staff).get(BASE+'calendar-events/', query)
            self.assertEqual({row['id'] for row in self.rows(response)}, {allowed.pk, org_event.pk})
        self.confirmed()
        self.assertEqual(self.client.get(BASE+'calendar-feed/', {'organization_id': org.pk}).status_code, 403)

    def test_inactive_account_cannot_read_or_mutate_calendar_through_retained_memberships(self):
        staff, _ = make_staff_member(self.pharmacy)
        org = Organization.objects.create(name='Inactive calendar account')
        OrganizationMembership.objects.create(user=staff, organization=org, role='ORG_ADMIN')
        staff.is_active = False
        staff.save(update_fields=['is_active'])
        client = client_for(staff)
        self.assertEqual(client.get(BASE+'calendar-scope/').data, [])
        self.assertEqual(client.post(BASE+'work-notes/', {'pharmacy': self.pharmacy.pk, 'date': str(DAY), 'title': 'Denied'}, format='json').status_code, 403)
        self.assertEqual(client.get(BASE+'calendar-history/', {'organization_id': org.pk}).status_code, 403)

    def test_scoped_region_admin_cannot_mutate_or_audit_unassigned_sibling(self):
        org = Organization.objects.create(name='Regional calendar')
        self.pharmacy.organization = org; self.pharmacy.save(update_fields=['organization'])
        _, assigned = make_owner_with_pharmacy('Assigned region')
        assigned.organization = org; assigned.save(update_fields=['organization'])
        member = OrganizationMembership.objects.create(user=self.worker, organization=org, role='REGION_ADMIN')
        member.pharmacies.add(assigned)
        response = self.client.post(BASE+'calendar-events/', {'pharmacy': self.pharmacy.pk, 'date': str(DAY), 'title': 'Unauthorized'}, format='json')
        self.assertEqual(response.status_code, 403)
        self.assertEqual(self.client.get(BASE+'calendar-history/', {'pharmacy_id': self.pharmacy.pk}).status_code, 403)


class CalendarHistoryTests(CalendarCloseoutBase):
    def test_retained_org_admin_roles_require_account_eligibility(self):
        org = Organization.objects.create(name='Calendar eligibility')
        membership = OrganizationMembership.objects.create(user=self.worker, organization=org, role='ORG_ADMIN')
        explorer = make_user('EXPLORER')
        client = client_for(explorer)
        payload = {'organization': org.pk, 'title': 'Test event', 'date': str(DAY)}
        for role in ('ORG_ADMIN', 'CHIEF_ADMIN'):
            OrganizationMembership.objects.filter(pk=membership.pk).update(user=explorer, role=role)
            event = self.event(pharmacy=None, organization=org)
            detail = f'{BASE}calendar-events/{event.pk}/'
            with self.subTest(role=role):
                self.assertEqual(client.get(BASE+'calendar-history/', {'organization_id': org.pk}).status_code, 403)
                self.assertEqual(client.post(BASE+'calendar-events/', payload, format='json').status_code, 403)
                self.assertEqual(client.patch(detail, {'title': 'Denied'}, format='json').status_code, 403)
                self.assertEqual(client.delete(detail).status_code, 403)
        self.assertEqual(CalendarEvent.objects.count(), 2)
        self.assertFalse(CalendarChange.objects.exists())

    def test_create_retime_edit_delete_retains_complete_actor_and_before_after(self):
        client = client_for(self.owner)
        created = client.post(BASE+'calendar-events/', {'pharmacy': self.pharmacy.pk, 'title': 'Original', 'date': str(DAY)}, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        pk = created.data['id']
        self.assertEqual(client.patch(f'{BASE}calendar-events/{pk}/', {'title': 'Retimed', 'date': '2026-12-08'}, format='json').status_code, 200)
        self.assertEqual(client.delete(f'{BASE}calendar-events/{pk}/').status_code, 204)
        self.assertFalse(CalendarEvent.objects.filter(pk=pk).exists())
        records = list(CalendarChange.objects.order_by('pk'))
        self.assertEqual([row.action for row in records], ['create', 'update', 'delete'])
        self.assertEqual({row.actor_reference for row in records}, {self.owner.pk})
        self.assertEqual(records[1].before['title'], 'Original')
        self.assertEqual(records[1].after['date'], '2026-12-08')
        self.assertEqual(records[2].before['title'], 'Retimed')
        history = client.get(BASE+'calendar-history/', {'pharmacy_id': self.pharmacy.pk})
        self.assertEqual(len(history.data['results']), 3)
        self.assertEqual(history['Cache-Control'], 'private, no-store')
        self.assertEqual(self.client.get(BASE+'calendar-history/', {'pharmacy_id': self.pharmacy.pk}).status_code, 403)

    def test_note_assignments_and_completion_replay_are_audited_transactionally(self):
        staff, member = make_staff_member(self.pharmacy)
        client = client_for(staff)
        result = client.post(BASE+'work-notes/', {'pharmacy': self.pharmacy.pk, 'date': str(DAY), 'title': 'Check', 'is_general': True}, format='json')
        self.assertEqual(result.status_code, 201, result.data)
        pk = result.data['id']
        self.assertEqual(client.patch(f'{BASE}work-notes/{pk}/', {'assignee_membership_ids': [member.pk]}, format='json').status_code, 200)
        for _ in range(2): self.assertEqual(client.post(f'{BASE}work-notes/{pk}/mark_done/').status_code, 200)
        for _ in range(2): self.assertEqual(client.post(f'{BASE}work-notes/{pk}/mark_open/').status_code, 200)
        rows = list(CalendarChange.objects.order_by('pk'))
        self.assertEqual([row.action for row in rows], ['create', 'update', 'complete', 'reopen'])
        self.assertEqual(rows[1].after['assignee_membership_ids'], [member.pk])
        self.assertFalse(WorkNoteCompletion.objects.exists())
        self.assertEqual(client.get(BASE+'calendar-history/', {'pharmacy_id': self.pharmacy.pk}).status_code, 403)

    def test_failed_audit_write_rolls_back_content_change_and_unauthorized_edits_make_no_history(self):
        event = self.event()
        with patch('team_calendar.views.record_change', side_effect=RuntimeError('Synthetic audit failure')):
            with self.assertRaises(RuntimeError):
                client_for(self.owner).patch(f'{BASE}calendar-events/{event.pk}/', {'title': 'Must roll back'}, format='json')
        event.refresh_from_db(); self.assertEqual(event.title, 'Working-day event')
        self.assertFalse(CalendarChange.objects.exists())
        self.assertEqual(self.client.patch(f'{BASE}calendar-events/{event.pk}/', {'title': 'Denied'}, format='json').status_code, 404)
        self.assertFalse(CalendarChange.objects.exists())

    def test_current_management_revocation_overrides_history_links(self):
        admin = PharmacyAdmin.objects.create(user=self.worker, pharmacy=self.pharmacy, admin_level='ROSTER_MANAGER', is_active=True)
        result = self.client.post(BASE+'calendar-events/', {'pharmacy': self.pharmacy.pk, 'title': 'Managed', 'date': str(DAY)}, format='json')
        self.assertEqual(result.status_code, 201, result.data)
        self.assertEqual(self.client.get(BASE+'calendar-history/', {'pharmacy_id': self.pharmacy.pk}).status_code, 200)
        admin.is_active=False; admin.save(update_fields=['is_active'])
        self.assertEqual(self.client.get(BASE+'calendar-history/', {'pharmacy_id': self.pharmacy.pk}).status_code, 403)


class DailyOverviewTests(CalendarCloseoutBase):
    def test_published_period_follows_frozen_source_day_after_store_timezone_change(self):
        staff, _ = make_staff_member(self.pharmacy)
        source_day = DAY-timedelta(days=1)
        shift, slot, assignment = make_assignment(self.pharmacy, self.owner, staff, source_day)
        ShiftSlotAssignment.objects.filter(pk=assignment.pk).update(is_rostered=True, engagement_kind='STAFF_EMPLOYMENT',
            engagement_terms_snapshot={'booking_site': {'timezone': 'Australia/Perth'},
                'occurrences': [{'slot_id': slot.pk, 'date': str(source_day), 'start_time': '23:30:00', 'end_time': '23:00:00'}]})
        RosterPeriod.objects.create(pharmacy=self.pharmacy, week_start=source_day-timedelta(days=source_day.weekday()), status='PUBLISHED')
        self.pharmacy.timezone = 'Australia/Hobart'
        self.pharmacy.save(update_fields=['timezone'])
        result = client_for(self.owner).get(BASE+'calendar-daily/', {'pharmacy_id': self.pharmacy.pk, 'date': str(DAY+timedelta(days=1))})
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.data['roster'][0]['publication_status'], 'PUBLISHED')
        self.assertTrue(result.data['roster'][0]['counts_as_staffing'])

    def test_daily_overview_preserves_leave_and_cover_history_without_counting_absent_worker(self):
        staff, membership = make_staff_member(self.pharmacy)
        shift, slot, assignment = make_assignment(self.pharmacy, self.owner, staff, DAY)
        ShiftSlotAssignment.objects.filter(pk=assignment.pk).update(is_rostered=True, engagement_kind='STAFF_EMPLOYMENT')
        RosterPeriod.objects.create(pharmacy=self.pharmacy, week_start=DAY, status='PUBLISHED')
        zone = ZoneInfo('Australia/Brisbane')
        leave = WorkforceLeaveRequest.objects.create(pharmacy=self.pharmacy, user=staff, membership=membership,
            start_at=datetime.combine(DAY,time(9),zone), end_at=datetime.combine(DAY,time(17),zone), leave_type='ANNUAL', status='APPROVED', note='Private medical detail')
        cover = RosterCoverVacancy.objects.create(original_assignment=assignment, shift=shift, slot=slot, work_date=DAY, opened_by=self.owner, leave=leave)
        self.event()
        WorkNote.objects.create(pharmacy=self.pharmacy,date=DAY,title='Daily task',is_general=True)
        result = client_for(self.owner).get(BASE+'calendar-daily/', {'pharmacy_id': self.pharmacy.pk, 'date': str(DAY)})
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.data['roster'][0]['leave_ids'], [leave.pk])
        self.assertEqual(result.data['available_worker_count'], 0)
        self.assertEqual(result.data['roster'][0]['available_intervals'], [])
        self.assertEqual(result.data['cover'][0]['id'], cover.pk)
        self.assertEqual(len(result.data['events']),1); self.assertEqual(len(result.data['work_notes']),1)
        self.assertNotIn('Private medical detail', str(result.data))
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=assignment.pk).exists())
        self.assertEqual(client_for(staff).get(BASE+'calendar-daily/', {'pharmacy_id':self.pharmacy.pk,'date':str(DAY)}).status_code,403)

    def test_daily_overview_refuses_comms_only_scope_and_excludes_unpaid_bookings(self):
        PharmacyAdmin.objects.create(user=self.worker,pharmacy=self.pharmacy,admin_level='COMMUNICATION_MANAGER',is_active=True)
        scope=self.client.get(BASE+'calendar-scope/').data[0]
        self.assertTrue(scope['can_manage']); self.assertFalse(scope['can_daily_overview'])
        self.assertEqual(self.client.get(BASE+'calendar-daily/',{'pharmacy_id':self.pharmacy.pk,'date':str(DAY)}).status_code,403)
        self.confirmed(status='ACCEPTED_AWAITING_PAYMENT')
        result=client_for(self.owner).get(BASE+'calendar-daily/',{'pharmacy_id':self.pharmacy.pk,'date':str(DAY)})
        self.assertEqual(result.data['roster'],[])
        self.assertEqual(result.data['available_worker_count'],0)


class RecurrenceWindowTests(SimpleTestCase):
    def test_daily_window_rounds_to_next_real_occurrence(self):
        self.assertEqual(expand_recurrence_dates(date(2026,12,1),{'freq':'DAILY','interval':2},date(2026,12,2),date(2026,12,5)),[date(2026,12,3),date(2026,12,5)])
    def test_fortnightly_series_does_not_restart_on_view_week(self):
        self.assertEqual(expand_recurrence_dates(DAY,{'freq':'WEEKLY','interval':2,'byweekday':[0]},DAY+timedelta(days=7),DAY+timedelta(days=7)),[])
    def test_month_end_clamping_does_not_rewrite_the_series_day(self):
        self.assertEqual(expand_recurrence_dates(date(2026,1,31),{'freq':'MONTHLY'},date(2026,2,1),date(2026,3,31)),[date(2026,2,28),date(2026,3,31)])
