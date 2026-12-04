"""Decision 29 request admission and warning metadata across both APIs."""
from datetime import date, datetime, time, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.core.exceptions import PermissionDenied, ValidationError
from django.test import TestCase

from client_profile.characterization_support import client_for
from notifications.models import AlertEvent
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment, WorkerShiftRequest
from workforce.models import RosterActionAudit
from workforce.roster.request_timing import assignment_request_window, worker_request_window
from workforce.roster.team_cover import invite_colleague
from workforce.roster.worker_actions import release_worker_from_assignment, request_direct_swap, submit_cover_request
from workforce.tests.test_team_cover import TeamCoverFixture

BASE = '/api/v1/attendance/roster/worker/'


class WorkerRequestTimingContracts(TeamCoverFixture, TestCase):
    def setUp(self):
        super().setUp()
        self.pharmacy.timezone = 'Australia/Sydney'
        self.pharmacy.save(update_fields=['timezone'])
        self.day = date(2026, 10, 4)
        self.slot.date = self.day
        self.slot.save(update_fields=['date'])
        self.assignment.slot_date = self.day
        self.assignment.save(update_fields=['slot_date'])
        self.late_at = datetime(2026, 10, 3, 14, tzinfo=dt_timezone.utc)
        self.close_at = datetime(2026, 10, 5, 6, tzinfo=dt_timezone.utc)
        self.clock = lambda instant: patch('workforce.roster.request_timing.timezone.now', return_value=instant)

    def legacy_payload(self, **overrides):
        return {'pharmacy': self.pharmacy.pk, 'shift': self.assignment.pk, 'role': 'PHARMACIST',
            'slot_date': str(self.day), 'start_time': '09:00', 'end_time': '17:00', 'note': 'Need cover', **overrides}

    def test_pharmacy_midnight_warning_and_exact_elapsed_24_hour_cutoff(self):
        before = assignment_request_window(self.assignment, now=self.late_at - timedelta(microseconds=1))
        late = assignment_request_window(self.assignment, now=self.late_at)
        after = assignment_request_window(self.assignment, now=self.close_at)
        self.assertEqual((before['state'], late['state'], after['state']), ('OPEN', 'LATE', 'CLOSED'))
        self.assertIn('Contact your pharmacy manager', late['message'])
        self.assertEqual(late['late_at'], self.late_at.isoformat())
        self.assertEqual(late['closes_at'], self.close_at.isoformat())
        self.assertFalse(after['can_submit'])
        self.assertEqual(assignment_request_window(self.assignment, now=self.close_at - timedelta(microseconds=1))['state'], 'LATE')

    def test_overnight_shift_and_dst_use_the_actual_end_before_adding_24_hours(self):
        window = worker_request_window(self.pharmacy, date(2026, 10, 3), time(22), time(7), now=self.late_at)
        self.assertEqual(window['ends_at'], '2026-10-04T07:00:00+11:00')
        self.assertEqual(window['closes_at'], '2026-10-04T20:00:00+00:00')
        self.pharmacy.timezone = 'Australia/Perth'
        window = worker_request_window(self.pharmacy, date(2026, 10, 4), time(9), time(17), now=self.late_at)
        self.assertEqual(window['state'], 'OPEN')
        self.assertEqual(window['late_at'], '2026-10-03T16:00:00+00:00')

    def test_cover_and_swap_still_submit_late_and_preserve_assignment(self):
        with self.clock(self.close_at - timedelta(microseconds=1)):
            for kind, extra in (('cover-request', {'reason': 'Late cover'}), ('swap-request', {'target_user_id': self.target.pk})):
                response = client_for(self.worker).post(BASE + kind + '/', {'assignment_id': self.assignment.pk, **extra}, format='json')
                self.assertEqual(response.status_code, 201, response.data)
                self.assertEqual(response.data['request_timing']['state'], 'LATE')
                self.assertIn('manager directly', response.data['request_timing']['message'])
        self.assignment.refresh_from_db()
        self.assertIsNone(self.assignment.cover_released_at)
        self.assertEqual(self.assignment.user_id, self.worker.pk)
        self.assertEqual(ShiftSlotAssignment.objects.count(), 1)
        self.assertEqual(RosterActionAudit.objects.filter(details__request_timing__state='LATE').count(), 2)

    def test_exact_closed_cutoff_refuses_both_service_and_api_paths_without_writes(self):
        with self.clock(self.close_at):
            for action in (lambda: submit_cover_request(self.assignment, self.worker),
                           lambda: request_direct_swap(self.assignment, self.worker, self.target)):
                with self.assertRaisesMessage(ValidationError, '24 hours after'):
                    action()
            for kind in ('cover-request', 'swap-request'):
                response = client_for(self.worker).post(BASE + kind + '/', {
                    'assignment_id': self.assignment.pk, 'target_user_id': self.target.pk}, format='json')
                self.assertEqual(response.status_code, 400)
                self.assertIn('24 hours after', str(response.data))
        self.assertFalse(WorkerShiftRequest.objects.exists())
        self.assertFalse(RosterActionAudit.objects.exists())
        self.assertFalse(AlertEvent.objects.exists())

    def test_legacy_linked_and_unlinked_requests_share_warning_and_cutoff(self):
        with self.clock(self.late_at), patch('shifts.worker_requests.async_task'):
            for shift in (self.assignment.pk, None):
                response = client_for(self.worker).post('/api/v1/worker-shift-requests/', self.legacy_payload(shift=shift), format='json')
                self.assertEqual(response.status_code, 201, response.data)
                self.assertEqual(response.data['request_timing']['state'], 'LATE')
        with self.clock(self.close_at), patch('shifts.worker_requests.async_task'):
            before = WorkerShiftRequest.objects.count()
            for shift in (self.assignment.pk, None):
                response = client_for(self.worker).post('/api/v1/worker-shift-requests/', self.legacy_payload(shift=shift), format='json')
                self.assertEqual(response.status_code, 400, response.data)
            self.assertEqual(WorkerShiftRequest.objects.count(), before)

    def test_legacy_serializer_exposes_exact_current_readonly_timing_projection(self):
        with self.clock(self.late_at):
            row = self.cover()
        route = f'/api/v1/worker-shift-requests/{row.pk}/'
        client = client_for(self.worker)
        expected_keys = {'state', 'can_submit', 'message', 'timezone', 'starts_at', 'ends_at', 'late_at', 'closes_at'}
        for instant, state, can_submit in ((self.late_at - timedelta(microseconds=1), 'OPEN', True),
                                          (self.late_at, 'LATE', True), (self.close_at, 'CLOSED', False)):
            with self.subTest(state=state), self.clock(instant):
                response = client.get(route)
                self.assertEqual(response.status_code, 200, response.data)
                timing = response.data['request_timing']
                self.assertEqual(set(timing), expected_keys)
                self.assertEqual((timing['state'], timing['can_submit']), (state, can_submit))
                self.assertEqual(timing['timezone'], 'Australia/Sydney')
                self.assertEqual(timing['starts_at'], '2026-10-04T09:00:00+11:00')
                self.assertEqual(timing['ends_at'], '2026-10-04T17:00:00+11:00')
                self.assertEqual(timing['late_at'], self.late_at.isoformat())
                self.assertEqual(timing['closes_at'], self.close_at.isoformat())
                self.assertEqual(bool(timing['message']), state != 'OPEN')
        with self.clock(self.late_at):
            spoofed = client.patch(route, {'note': 'Updated reason', 'request_timing': {
                'state': 'OPEN', 'closes_at': '2099-01-01T00:00:00Z'}}, format='json')
        self.assertEqual(spoofed.status_code, 200, spoofed.data)
        self.assertEqual(spoofed.data['request_timing']['state'], 'LATE')
        self.assertEqual(spoofed.data['request_timing']['closes_at'], self.close_at.isoformat())

    def test_future_payload_cannot_retime_a_closed_assignment_or_existing_request(self):
        with self.clock(self.late_at):
            row = self.cover()
        with self.clock(self.close_at), patch('shifts.worker_requests.async_task'):
            future = str(self.day + timedelta(days=30))
            create = client_for(self.worker).post('/api/v1/worker-shift-requests/', self.legacy_payload(slot_date=future), format='json')
            update = client_for(self.worker).patch(f'/api/v1/worker-shift-requests/{row.pk}/', {'slot_date': future}, format='json')
            self.assertEqual((create.status_code, update.status_code), (400, 400))
            self.assertEqual(client_for(self.worker).delete(f'/api/v1/worker-shift-requests/{row.pk}/').status_code, 204)
        self.assertFalse(WorkerShiftRequest.objects.exists())
        self.assignment.refresh_from_db()
        self.assertIsNone(self.assignment.cover_released_at)

    def test_linked_request_schedule_is_immutable_but_pending_notes_can_be_edited(self):
        with self.clock(self.late_at):
            row = self.cover()
            edit = client_for(self.worker).patch(f'/api/v1/worker-shift-requests/{row.pk}/', {'note': 'New reason'}, format='json')
            retime = client_for(self.worker).patch(f'/api/v1/worker-shift-requests/{row.pk}/', {'end_time': '18:00'}, format='json')
        self.assertEqual((edit.status_code, retime.status_code), (200, 400))
        row.refresh_from_db()
        self.assertEqual((row.note, row.end_time), ('New reason', time(17)))

    def test_closed_request_remains_reviewable_but_cannot_invite_or_accept_cover(self):
        with self.clock(self.late_at):
            row = self.cover()
            invite_colleague(row, self.owner, self.target)
            event = AlertEvent.objects.get(kind='roster_cover_invited')
        with self.clock(self.close_at):
            board = self.board(self.target)
            summary = board.data['requests'][0]
            self.assertEqual(summary['request_timing']['state'], 'CLOSED')
            self.assertFalse(summary['can_invite'])
            self.assertFalse(summary['can_respond'])
            response = client_for(self.target).post(f'/api/v1/attendance/roster/team-cover/{row.pk}/',
                {'action': 'ACCEPTED', 'expected_version': 'old'}, format='json')
            self.assertEqual(response.status_code, 400)
            self.assertEqual(client_for(self.target).get(f'/api/v1/alerts/{event.notification_id}/').status_code, 404)

    def test_other_workers_cannot_submit_by_spoofing_dates_or_assignment_ownership(self):
        with self.clock(self.close_at):
            with self.assertRaises(PermissionDenied):
                submit_cover_request(self.assignment, self.peer)
            response = client_for(self.peer).post(BASE + 'cover-request/', {'assignment_id': self.assignment.pk}, format='json')
            self.assertEqual(response.status_code, 403)

    def test_legacy_manager_approval_cannot_open_a_vacancy_after_the_request_closed(self):
        with self.clock(self.late_at):
            linked = self.cover()
            unlinked = WorkerShiftRequest.objects.create(pharmacy=self.pharmacy, requested_by=self.worker,
                role='PHARMACIST', slot_date=self.day, start_time=time(9), end_time=time(17))
        before = Shift.objects.count()
        with self.clock(self.close_at), patch('shifts.worker_requests.async_task') as dispatch:
            with self.assertRaisesMessage(ValidationError, '24 hours after'):
                release_worker_from_assignment(linked, self.owner, escalate_to_visibility='LOCUM_CASUAL')
            for row in (linked, unlinked):
                response = client_for(self.owner).post(f'/api/v1/worker-shift-requests/{row.pk}/approve/')
                self.assertEqual(response.status_code, 400, response.data)
                self.assertIn('24 hours after', str(response.data))
                row.refresh_from_db()
                self.assertEqual(row.status, 'PENDING')
            dispatch.assert_not_called()
        self.assertEqual(Shift.objects.count(), before)
        self.assignment.refresh_from_db()
        self.assertIsNone(self.assignment.cover_released_at)

    def test_projection_uses_the_booked_occurrence_and_frozen_pharmacy_timezone(self):
        self.assignment.engagement_terms_snapshot = {'booking_site': {'timezone': 'Australia/Perth'}, 'occurrences': [
            {'slot_id': self.slot.pk, 'date': str(self.day), 'start_time': '10:00:00', 'end_time': '18:00:00'}]}
        window = assignment_request_window(self.assignment, now=self.late_at)
        self.assertEqual(window['timezone'], 'Australia/Perth')
        self.assertEqual(window['starts_at'], '2026-10-04T10:00:00+08:00')
        self.assertEqual(window['closes_at'], '2026-10-05T10:00:00+00:00')
