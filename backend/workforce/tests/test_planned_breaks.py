"""GM-08-Q09: scheduled roster plans and explicitly recorded break evidence."""
import csv
import io
from datetime import date, datetime, time, timedelta
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError
from django.test import TestCase, override_settings

from client_profile.characterization_support import client_for
from attendance.approvals import create_attendance_correction
from attendance.models import AttendanceEvent, AttendanceSession
from shifts.breaks import normalise_planned_breaks, planned_break_summary
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment
from workforce.models import RosterActionAudit, RosterPeriod
from workforce.roster.copying import copy_roster_week
from workforce.roster.periods import get_roster_period_grid
from workforce.roster.publication import unpublish_roster_shift
from workforce.roster.week_templates import apply_roster_template, save_period_as_template
from workforce.tests import test_roster_slot_http_contract as roster_fixture
from workforce.tests import test_timesheets as timesheet_fixture
from workforce.tests import test_payroll_export as export_fixture
from workforce.timesheets import approve_timesheet, build_timesheet


PLAN = [
    {"kind": "PAID", "minutes": 10, "start_time": "10:00"},
    {"kind": "UNPAID", "minutes": 30, "start_time": "12:00"},
]


@override_settings(STRIPE_WEBHOOK_SECRET='whsec-disposable-posted-booking')
class PostedBreakAmendmentTests(TestCase):
    from billing.test_posted_booking_policy import PostedBookingPolicyTests as _fixture
    setUp = _fixture.setUp
    terms = _fixture.terms
    checkout_for = _fixture.checkout_for
    paid = _fixture.paid

    def test_mutual_posted_amendment_retires_roster_plan_and_keeps_exact_agreed_unpaid_duration(self):
        self.slot.planned_breaks = PLAN
        self.slot.save(update_fields=['planned_breaks'])
        checkout = self.checkout_for(self.offer, session_id='cs_typed_break_amendment')
        self.paid(checkout, intent='pi_typed_break_amendment')
        assignment = self.shift.slot_assignments.get()
        before_rate, before_terms = assignment.unit_rate, dict(assignment.engagement_terms_snapshot)
        endpoint = f'/api/v1/shift-offers/{self.offer.pk}/booked-occurrences/{assignment.pk}'
        proposal = self.client.post(f'{endpoint}/propose-amendment/', {
            'start_time': '10:00', 'end_time': '18:00', 'break_minutes': 45,
        }, format='json')
        self.assertEqual(proposal.status_code, 200, proposal.data)
        self.slot.refresh_from_db()
        self.assertEqual((self.slot.planned_breaks, self.slot.planned_break_minutes), (PLAN, 30))
        accepted = client_for(self.worker).post(f'{endpoint}/decide-amendment/', {
            'version': proposal.data['proposal']['version'], 'decision': 'accept',
        }, format='json')
        self.assertEqual(accepted.status_code, 200, accepted.data)
        self.slot.refresh_from_db()
        assignment.refresh_from_db()
        self.assertEqual((self.slot.planned_breaks, self.slot.planned_break_minutes), ([], 45))
        self.assertEqual(assignment.unit_rate, before_rate)
        retired = assignment.engagement_terms_snapshot['retired_roster_break_plans']
        self.assertEqual(retired[0]['planned_breaks'], PLAN)
        self.assertEqual(assignment.engagement_terms_snapshot['agreed_booking_changes']['break_minutes'], 45)
        self.assertEqual(assignment.engagement_terms_snapshot.get('booking_occurrence_ids'), before_terms.get('booking_occurrence_ids'))


class PlannedRosterBreakTests(TestCase):
    setUp = roster_fixture.RosterSlotHTTPContractTests.setUp
    payload = roster_fixture.RosterSlotHTTPContractTests.payload

    def save_plan(self, plan=PLAN, **extra):
        response = self.client.patch(self.url, self.payload(planned_breaks=plan, **extra), format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.slot.refresh_from_db()
        return self.slot

    def test_actual_patch_persists_typed_schedule_without_altering_accepted_staff_terms(self):
        before = (self.assignment.unit_rate, self.assignment.engagement_terms_snapshot,
                  self.assignment.engagement_terms_accepted_at)
        self.save_plan()
        self.assertEqual(self.slot.planned_breaks, PLAN)
        self.assertEqual(self.slot.planned_break_minutes, 30)
        self.assignment.refresh_from_db()
        self.assertEqual((self.assignment.unit_rate, self.assignment.engagement_terms_snapshot,
                          self.assignment.engagement_terms_accepted_at), before)
        grid = get_roster_period_grid(self.pharmacy, self.week, self.week + timedelta(days=6))
        for row in [grid['assignments'][0], grid['staff_view'][0]['shifts'][0], grid['stacked_view'][0]['shifts'][0]]:
            self.assertEqual(row['planned_paid_break_minutes'], 10)
            self.assertEqual(row['planned_total_break_minutes'], 40)
            self.assertEqual(row['planned_breaks'][0]['source'], 'ROSTER_PLAN')
            self.assertEqual(row['planned_breaks'][0]['slot_id'], self.slot.pk)
            self.assertTrue(row['planned_breaks'][0]['start_at'].startswith('2030-01-07T10:00:00'))

    def test_paid_only_never_increases_legacy_unpaid_deduction_and_explicit_clear_resets(self):
        self.save_plan(PLAN[:1])
        self.assertEqual(self.slot.planned_break_minutes, 0)
        self.save_plan(PLAN)
        self.save_plan([])
        self.assertEqual(self.slot.planned_break_minutes, 0)
        self.assertEqual(self.slot.planned_breaks, [])

    def test_omission_keeps_unscheduled_legacy_plan(self):
        response = self.client.patch(self.url, self.payload(), format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.slot.refresh_from_db()
        self.assertEqual((self.slot.planned_break_minutes, self.slot.planned_breaks), (30, []))

    def test_bad_shapes_overlaps_wrong_duration_and_outside_window_are_atomic_400s(self):
        bad = [None, {}, [{'kind': []}],
               [{'kind': 'PAID', 'minutes': 30, 'start_time': '10:00'}],
               [{'kind': 'PAID', 'minutes': True, 'start_time': '10:00'}],
               [{'kind': 'PAID', 'start_time': '08:59'}],
               [{'kind': 'UNPAID', 'start_time': '17:50'}],
               [{'kind': 'PAID', 'start_time': '10:00', 'paid_credit': 99}],
               [{'kind': 'PAID', 'start_time': '10:00'}, {'kind': 'UNPAID', 'start_time': '10:05'}]]
        for plan in bad:
            with self.subTest(plan=plan):
                response = self.client.patch(self.url, self.payload(planned_breaks=plan), format='json')
                self.assertEqual(response.status_code, 400, response.data)
                self.slot.refresh_from_db()
                self.assertEqual((self.slot.end_time, self.slot.planned_break_minutes, self.slot.planned_breaks), (time(17), 30, []))

    def test_cross_midnight_uses_pharmacy_local_occurrence_and_real_duration(self):
        self.pharmacy.timezone = 'Australia/Sydney'
        self.pharmacy.save(update_fields=['timezone'])
        plan = [{'kind': 'PAID', 'minutes': 10, 'start_time': '23:50'},
                {'kind': 'UNPAID', 'minutes': 30, 'start_time': '01:00'}]
        self.save_plan(plan, start_time='22:00', end_time='06:00')
        projected = planned_break_summary(self.slot, work_date=self.week + timedelta(days=1))
        self.assertEqual(projected['planned_breaks'][1]['start_at'], '2030-01-09T01:00:00+11:00')
        self.assertEqual(projected['planned_breaks'][1]['end_at'], '2030-01-09T01:30:00+11:00')
        self.assertEqual(projected['planned_breaks'][1]['timezone'], 'Australia/Sydney')

    def test_dst_gap_is_rejected_and_normalizer_orders_overnight_schedule(self):
        rows = normalise_planned_breaks([{'kind': 'UNPAID', 'start_time': '01:00'},
                                        {'kind': 'PAID', 'start_time': '23:00'}], time(22), time(6))
        self.assertEqual([row['start_time'] for row in rows], ['23:00', '01:00'])
        self.pharmacy.timezone = 'Australia/Sydney'
        self.pharmacy.save(update_fields=['timezone'])
        self.slot.shift.pharmacy = self.pharmacy
        self.slot.date, self.slot.start_time, self.slot.end_time = date(2030, 10, 6), time(0), time(6)
        self.slot.planned_breaks = [{'kind': 'PAID', 'minutes': 10, 'start_time': '02:10'}]
        with self.assertRaisesMessage(ValidationError, 'daylight-saving'):
            planned_break_summary(self.slot)

    def test_published_plan_is_frozen_and_unpublish_audit_retains_previous_schedule(self):
        self.save_plan()
        RosterPeriod.objects.filter(pk=self.period.pk).update(status='PUBLISHED')
        response = self.client.patch(self.url, self.payload(planned_breaks=PLAN[:1]), format='json')
        self.assertEqual(response.status_code, 400)
        unpublish_roster_shift(self.slot, self.owner)
        audit = RosterActionAudit.objects.filter(action_type='SHIFT_UNPUBLISHED').latest('pk')
        self.assertEqual(audit.details['slot_before']['planned_breaks'], PLAN)
        self.save_plan(PLAN[:1])
        self.assertEqual(audit.details['slot_before']['planned_breaks'], PLAN)

    def test_copy_and_template_keep_types_and_timing_without_copying_actual_attendance(self):
        self.save_plan()
        copy_roster_week(self.period, self.week + timedelta(days=7), self.owner)
        copied = ShiftSlot.objects.get(date=self.week + timedelta(days=7), shift__pharmacy=self.pharmacy)
        self.assertEqual((copied.planned_breaks, copied.planned_break_minutes), (PLAN, 30))
        template = save_period_as_template(self.period, 'Break schedule', self.owner)
        self.assertEqual(template.template_data[0]['planned_breaks'], PLAN)
        apply_roster_template(self.pharmacy, template, self.week + timedelta(days=14), self.owner)
        applied = ShiftSlot.objects.get(date=self.week + timedelta(days=14), shift__pharmacy=self.pharmacy)
        self.assertEqual((applied.planned_breaks, applied.planned_break_minutes), (PLAN, 30))
        self.assertFalse(AttendanceEvent.objects.exists())

    def test_http_create_invalid_plan_rolls_back_container(self):
        before = self.pharmacy.shifts.count()
        response = self.client.post('/api/v1/roster/create-and-assign-shift/', {
            'pharmacy_id': self.pharmacy.pk, 'role_needed': 'PHARMACIST', 'user_id': self.worker.pk,
            'slot_date': str(self.week + timedelta(days=1)), 'start_time': '09:00', 'end_time': '17:00',
            'planned_breaks': [{'kind': 'PAID', 'start_time': '08:00'}],
        }, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(self.pharmacy.shifts.count(), before)


class RecordedBreakTimesheetTests(TestCase):
    setUp = timesheet_fixture.TimesheetProjectionTests.setUp
    lock_all = export_fixture.PayrollExportTests.lock_all
    request = export_fixture.PayrollExportTests.request

    def plan(self, rows=PLAN):
        self.roster_period.status = 'DRAFT'
        self.roster_period.save(update_fields=['status'])
        slot = self.assignment.slot
        slot.planned_breaks = rows
        slot.save(update_fields=['planned_breaks'])
        self.roster_period.status = 'PUBLISHED'
        self.roster_period.save(update_fields=['status'])

    def paid_break(self, kind='PAID'):
        tz = ZoneInfo('Australia/Brisbane')
        events = []
        for event_type, stamp in [('BREAK_START', time(10)), ('BREAK_END', time(10, 10))]:
            events.append(AttendanceEvent.objects.create(session=self.session, event_type=event_type,
                occurred_at=datetime.combine(self.work_date, stamp, tzinfo=tz), source='IN_APP',
                break_kind=kind if event_type == 'BREAK_START' else ''))
        return events

    def test_paid_break_counts_once_and_unpaid_plan_never_adds_another_deduction(self):
        self.plan()
        events = self.paid_break()
        revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        day = revision.snapshot['days'][0]
        self.assertEqual(day['actual_work_minutes'], 431)
        self.assertEqual(day['worked_minutes'], 441)
        self.assertEqual((day['recorded_paid_break_minutes'], day['recorded_unpaid_break_minutes']), (10, 30))
        self.assertEqual((day['recorded_break_minutes'], day['planned_total_break_minutes']), (40, 40))
        self.assertEqual(revision.worked_minutes, 441)
        segment = revision.segments.get(source_id=f'{events[0].pk}:{events[1].pk}')
        self.assertEqual(segment.metadata['break_kind'], 'PAID')
        self.assertEqual(segment.metadata['classification_source'], 'WORKER_RECORDED')
        self.assertFalse(revision.checks.filter(code='BREAK_DIFFERS_FROM_PLAN').exists())
        events[0].break_kind = 'UNPAID'
        with self.assertRaisesMessage(ValidationError, 'append-only'):
            events[0].save()

    def test_paid_plan_never_reclassifies_legacy_break_or_deducts_unrecorded_plan(self):
        before = build_timesheet(self.timesheet.pk, actor=self.owner)
        self.plan([{'kind': 'PAID', 'minutes': 10, 'start_time': '12:00'},
                   {'kind': 'UNPAID', 'minutes': 30, 'start_time': '14:00'}])
        revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        day = revision.snapshot['days'][0]
        self.assertEqual((before.worked_minutes, revision.worked_minutes), (441, 441))
        self.assertEqual(day['recorded_paid_break_minutes'], 0)
        self.assertEqual(day['recorded_legacy_break_minutes'], 30)

    def test_explicit_unpaid_choice_reduces_actual_time_even_inside_paid_plan(self):
        self.plan()
        self.paid_break('UNPAID')
        day = build_timesheet(self.timesheet.pk, actor=self.owner).snapshot['days'][0]
        self.assertEqual(day['worked_minutes'], 431)
        self.assertEqual((day['recorded_paid_break_minutes'], day['recorded_unpaid_break_minutes']), (0, 40))

    def test_assignment_break_projection_keeps_the_frozen_booking_timezone(self):
        self.plan()
        snapshot = {**self.assignment.engagement_terms_snapshot,
                    'booking_site': {'timezone': 'Australia/Perth'}}
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(engagement_terms_snapshot=snapshot)
        self.assertEqual(self.pharmacy.timezone, 'Australia/Brisbane')
        grid = get_roster_period_grid(self.pharmacy, self.roster_period.week_start, self.roster_period.week_end)
        plan = grid['assignments'][0]['planned_breaks'][0]
        self.assertEqual(plan['timezone'], 'Australia/Perth')
        self.assertTrue(plan['start_at'].endswith('+08:00'))
        day = build_timesheet(self.timesheet.pk, actor=self.owner).snapshot['days'][0]
        self.assertEqual(day['planned_breaks'][0], plan)
        self.assertTrue(day['rostered_start'].endswith('+08:00'))

    def corrected_overlap(self, first_kind='PAID', second_kind='PAID'):
        day = self.period.start_date + timedelta(days=1)
        start = datetime.combine(day, time(9), tzinfo=ZoneInfo('Australia/Brisbane'))
        end = start + timedelta(hours=8)
        session = AttendanceSession.objects.create(user=self.worker, pharmacy=self.pharmacy,
            source_membership=self.membership, started_at=start, ended_at=end)
        events = []
        for kind, offset, break_kind in [('CLOCK_IN', 0, ''), ('BREAK_START', 60, first_kind),
                                        ('BREAK_END', 70, ''), ('BREAK_START', 180, second_kind),
                                        ('BREAK_END', 190, ''), ('CLOCK_OUT', 480, '')]:
            events.append(AttendanceEvent.objects.create(session=session, event_type=kind,
                occurred_at=start + timedelta(minutes=offset), source='IN_APP', break_kind=break_kind))
        original = list(session.events.values_list('id', 'occurred_at', 'break_kind'))
        with patch('attendance.approvals.timezone.now', return_value=end + timedelta(hours=1)):
            create_attendance_correction(self.owner, events[3].pk,
                corrected_timestamp=start + timedelta(minutes=65), reason='Review second break start.')
        revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        row = next(item for item in revision.snapshot['days'] if item['session_id'] == session.pk)
        self.assertEqual(list(session.events.values_list('id', 'occurred_at', 'break_kind')), original)
        check = revision.checks.get(code='OVERLAPPING_BREAK_EVIDENCE', details__session_id=session.pk)
        self.assertEqual(check.severity, 'BLOCKER')
        self.assertEqual(set(check.details['event_ids']), {event.pk for event in events[1:5]})
        with self.assertRaisesMessage(ValidationError, 'TIMESHEET_BLOCKERS'):
            approve_timesheet(self.timesheet, self.owner, revision.revision_number)
        return revision, row, session

    def test_actual_manager_correction_cannot_credit_overlapping_paid_minutes_twice(self):
        revision, row, session = self.corrected_overlap()
        self.assertEqual((row['actual_work_minutes'], row['recorded_paid_break_minutes'],
                          row['recorded_break_minutes'], row['worked_minutes']), (350, 130, 130, 480))
        segments = list(revision.segments.filter(metadata__session_id=session.pk))
        self.assertEqual(sum(item.minutes for item in segments), 480)
        overlap = next(item for item in segments if item.metadata.get('recorded_breaks'))
        self.assertEqual([source['break_kind'] for source in overlap.metadata['recorded_breaks']], ['PAID', 'PAID'])

    def test_corrected_paid_unpaid_or_untyped_overlap_is_held_for_explicit_review(self):
        for first, second, paid, unpaid in [('PAID', 'UNPAID', 5, 125), ('UNPAID', 'PAID', 120, 10),
                                          ('PAID', '', 5, 125)]:
            with self.subTest(first=first, second=second):
                _revision, row, _session = self.corrected_overlap(first, second)
                self.assertEqual((row['recorded_paid_break_minutes'], row['recorded_unpaid_break_minutes']), (paid, unpaid))
                self.assertEqual(row['worked_minutes'], 350 + paid)

    def test_recorded_paid_break_across_midnight_keeps_actual_timestamps(self):
        self.roster_period.status = 'DRAFT'
        self.roster_period.save(update_fields=['status'])
        day = self.period.start_date + timedelta(days=1)
        tz = ZoneInfo('Australia/Brisbane')
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            role_needed='PHARMACIST', employment_type='FULL_TIME', is_roster_container=True, rate_type='FLEXIBLE')
        slot = ShiftSlot.objects.create(shift=shift, date=day, start_time=time(22), end_time=time(6),
            roster_period=self.roster_period, planned_breaks=[{'kind':'PAID','minutes':10,'start_time':'23:55'}])
        assignment = ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=day,
            user=self.worker, is_rostered=True)
        self.roster_period.status = 'PUBLISHED'
        self.roster_period.save(update_fields=['status'])
        start = datetime.combine(day, time(22), tzinfo=tz)
        end = datetime.combine(day + timedelta(days=1), time(6), tzinfo=tz)
        session = AttendanceSession.objects.create(user=self.worker, pharmacy=self.pharmacy, assignment=assignment,
            started_at=start, ended_at=end)
        stamps = [('CLOCK_IN', start), ('BREAK_START', start + timedelta(minutes=115)),
                  ('BREAK_END', start + timedelta(minutes=125)), ('CLOCK_OUT', end)]
        for kind, stamp in stamps:
            AttendanceEvent.objects.create(session=session, event_type=kind, occurred_at=stamp, source='IN_APP',
                break_kind='PAID' if kind=='BREAK_START' else '')
        revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        rows = [item for item in revision.snapshot['days'] if item['session_id'] == session.pk]
        self.assertEqual(
            [(row['date'], row['actual_work_minutes'], row['worked_minutes'], row['recorded_paid_break_minutes'])
             for row in rows],
            [(str(day), 115, 120, 5), (str(day + timedelta(days=1)), 355, 360, 5)],
        )
        for row in rows:
            self.assertEqual(row['planned_breaks'][0]['end_at'], (start + timedelta(minutes=125)).isoformat())
            self.assertEqual(datetime.fromisoformat(row['actual_start']), start)
            self.assertEqual(datetime.fromisoformat(row['actual_end']), end)
        self.assertEqual(list(session.events.values_list('event_type','occurred_at')), stamps)

    def test_frozen_payroll_export_contains_recorded_type_and_planned_provenance(self):
        self.plan()
        self.paid_break()
        self.pharmacy.use_chemisttasker_payroll = True
        self.pharmacy.save(update_fields=['use_chemisttasker_payroll'])
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(settlement_channel='PAYROLL')
        timesheet_fixture.create_dated_payroll_engagement(self.membership, self.period.start_date, self.owner)
        manifest = self.lock_all()
        response = self.request(self.owner)
        self.assertEqual(response.status_code, 200)
        row = list(csv.DictReader(io.StringIO(response.content.decode('utf-8-sig'))))[0]
        self.assertEqual((row['worked_minutes'], row['actual_work_minutes'], row['recorded_paid_break_minutes']), ('441', '431', '10'))
        self.assertEqual(row['planned_unpaid_break_minutes'], '30')
        self.assertIn('ROSTER_PLAN', row['planned_breaks'])
        self.assertEqual(self.request(self.owner).content, response.content)
        self.assertEqual(response['X-Payroll-Manifest'], manifest.manifest_hash)
