"""Manager-attested roster recovery uses real attendance and keeps payroll review atomic."""
import csv
from datetime import datetime, time, timedelta
from queue import Queue
from threading import Barrier, Event, Thread
from unittest import mock, skipUnless

from django.contrib.auth import get_user_model
from django.db import close_old_connections, connection, transaction
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from attendance.approvals import create_attendance_correction, get_effective_session_timeline
from attendance.models import AttendanceCorrection, AttendanceEvent, AttendanceSession
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from organizations.models import PharmacyAdmin
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment
from users.models import OrganizationMembership
from workforce.models import ManagerAttendanceEventAudit, RosterPeriod, Timesheet, TimesheetPeriod, WorkforceLeaveRequest
from workforce.payroll_export import payroll_csv
from workforce.rostered_recovery import TimesheetRosteredRecoveryView, recover_rostered_times
from workforce.tests.test_rostered_corrections import WorkforceRosteredCorrectionFixture
from workforce.tests.test_timesheets import create_dated_payroll_engagement
from workforce.timesheet_builder import build_timesheet
from workforce.timesheet_transitions import approve_timesheet, lock_period


class RecoveryFixture(WorkforceRosteredCorrectionFixture):
    def setUp(self):
        super().setUp()
        target_date = self.work_date + timedelta(days=1 if self.work_date < self.period.end_date else -1)
        self.target = self.make_assignment(target_date)
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)

    def make_assignment(self, work_date, start=time(8), end=time(16)):
        original_status = self.roster_period.status
        if original_status == RosterPeriod.Status.PUBLISHED:
            self.roster_period.status = RosterPeriod.Status.DRAFT
            self.roster_period.save(update_fields=["status"])
        shift = Shift.objects.create(
            pharmacy=self.pharmacy, created_by=self.owner, dedicated_user=self.worker,
            role_needed="PHARMACIST", employment_type="FULL_TIME", min_hourly_rate=50, max_hourly_rate=50,
        )
        slot = ShiftSlot.objects.create(
            shift=shift, date=work_date, start_time=start, end_time=end,
            planned_break_minutes=30, roster_period=self.roster_period,
        )
        assignment = ShiftSlotAssignment.objects.create(
            shift=shift, slot=slot, slot_date=work_date, user=self.worker, is_rostered=True,
        )
        self.roster_period.status = original_status
        self.roster_period.save(update_fields=["status"])
        return assignment

    def payload(self, assignment=None, session_id=None, **changes):
        return {
            "assignment_id": (assignment or self.target).pk, "session_id": session_id,
            "revision_number": self.revision.revision_number,
            "confirmed_worked": True, "reason": "Confirmed start and finish with the worker by phone",
            **changes,
        }

    def post(self, payload=None, actor=None):
        request = APIRequestFactory().post("/api/v1/workforce/timesheets/recovery/", payload if payload is not None else self.payload(), format="json")
        force_authenticate(request, user=actor or self.owner)
        return TimesheetRosteredRecoveryView.as_view()(request, pk=self.timesheet.pk)

    def target_moment(self, hour, minute=0):
        return datetime.combine(self.target.slot_date, time(hour, minute), tzinfo=self.tz)

    def kiosk_session(self, start, end, assignment=None):
        session = AttendanceSession.objects.create(
            pharmacy=self.pharmacy, user=self.worker, assignment=assignment,
            source_membership=self.membership, started_at=start, ended_at=end,
        )
        for kind, moment in (("CLOCK_IN", start), ("CLOCK_OUT", end)):
            AttendanceEvent.objects.create(session=session, event_type=kind, occurred_at=moment, source="QR_KIOSK")
        return session

    def link_payload(self, session, assignment=None):
        return self.payload(assignment, session.pk, mode="link_only", confirmed_worked=False)

    def assert_not_linked(self, session, assignment_id=None):
        session.refresh_from_db()
        self.assertEqual(session.assignment_id, assignment_id)
        self.assertFalse(AttendanceCorrection.objects.filter(original_event__session=session).exists())


class RosteredRecoveryContracts(RecoveryFixture, TestCase):
    def enable_target_payroll(self):
        self.pharmacy.use_chemisttasker_payroll = True
        self.pharmacy.save(update_fields=["use_chemisttasker_payroll"])
        ShiftSlotAssignment.objects.filter(pk=self.target.pk).update(settlement_channel="PAYROLL")
        create_dated_payroll_engagement(self.membership, self.period.start_date, self.owner)

    def locked_payroll_minutes(self, revision_number):
        self.timesheet.refresh_from_db()
        approve_timesheet(self.timesheet, self.owner, revision_number)
        lock_period(self.period, self.owner)
        content, _, _ = payroll_csv(self.period.pk, self.owner)
        return [(row["assignment_id"], row["worked_minutes"]) for row in csv.DictReader(content.splitlines())]

    def test_missing_session_creates_two_attributed_punches_and_recalculates_without_inventing_breaks(self):
        self.enable_target_payroll()
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        before_sessions = AttendanceSession.objects.count()
        response = self.post()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response["Cache-Control"], "private, no-store")
        session = AttendanceSession.objects.get(assignment=self.target)
        self.assertEqual(AttendanceSession.objects.count(), before_sessions + 1)
        self.assertEqual((session.started_at, session.ended_at), (self.target_moment(8), self.target_moment(16)))
        self.assertEqual(session.source_membership_id, self.membership.pk)
        self.assertFalse(session.is_provisional)
        events = list(session.events.order_by("occurred_at"))
        self.assertEqual([event.event_type for event in events], ["CLOCK_IN", "CLOCK_OUT"])
        for event in events:
            self.assertEqual(event.source, "MANAGER")
            self.assertIsNone(event.qr_session_id)
            self.assertEqual(event.manager_creation_audit.created_by_id, self.owner.pk)
            self.assertEqual(event.manager_creation_audit.reason, self.payload()["reason"])
        timeline = get_effective_session_timeline(session)
        self.assertTrue(all(row["manager_entry_by_id"] == self.owner.pk for row in timeline))
        self.assertTrue(all(row["manager_entry_reason"] == self.payload()["reason"] for row in timeline))
        day = next(day for day in response.data["snapshot"]["days"] if day["assignment_id"] == self.target.pk)
        self.assertEqual((day["worked_minutes"], day["recorded_break_minutes"], day["planned_break_minutes"]), (480, 0, 30))
        self.assertEqual(response.data["revision_number"], self.revision.revision_number + 1)
        self.assertNotIn("ROSTER_WITHOUT_ATTENDANCE", [check["code"] for check in response.data["checks"]])
        self.assertIn("BREAK_DIFFERS_FROM_PLAN", [check["code"] for check in response.data["checks"]])
        self.clock_in.refresh_from_db()
        self.assertEqual(self.clock_in.source, "QR_KIOSK")
        self.assertEqual(self.locked_payroll_minutes(response.data["revision_number"]), [(str(self.target.pk), "480")])

    def test_released_assignment_without_attendance_refuses_recovery_and_exports_no_hours(self):
        self.enable_target_payroll()
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        # Retain the pre-release revision to exercise the live assignment guard.
        ShiftSlotAssignment.objects.filter(pk=self.target.pk).update(cover_released_at=self.target_moment(7))
        reviewed = self.post()
        self.assertEqual(reviewed.status_code, 403, reviewed.data)

        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        current = self.post()
        self.assertEqual(current.status_code, 409, current.data)
        self.assertEqual(current.data["error"], "This attendance row no longer matches the reviewed timesheet.")
        self.assertNotIn(self.target.pk, [row["assignment_id"] for row in self.revision.snapshot["roster"]])
        self.assertFalse(AttendanceSession.objects.filter(assignment=self.target).exists())
        self.assertFalse(ManagerAttendanceEventAudit.objects.exists())
        self.assertEqual(self.locked_payroll_minutes(self.revision.revision_number), [])

    def test_audited_missing_clock_in_on_released_linked_session_exports_confirmed_minutes(self):
        self.enable_target_payroll()
        clock_out = self.target_moment(11, 15)
        ShiftSlotAssignment.objects.filter(pk=self.target.pk).update(cover_released_at=clock_out)
        session = AttendanceSession.objects.create(
            pharmacy=self.pharmacy, user=self.worker, assignment=self.target, source_membership=self.membership,
            started_at=self.target_moment(8), ended_at=clock_out,
        )
        AttendanceEvent.objects.create(session=session, event_type="CLOCK_OUT", occurred_at=clock_out, source="QR_KIOSK")
        revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        self.assertTrue(revision.checks.filter(code="MISSING_CLOCK_IN").exists())

        approved_start = self.target_moment(9, 45)
        reason = "Confirmed the actual start with the worker"
        response = client_for(self.owner).post(
            f"/api/v1/workforce/timesheets/{self.timesheet.pk}/missing-punch/",
            {"session_id": session.pk, "event_type": "CLOCK_IN", "occurred_at": approved_start.isoformat(), "reason": reason},
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        event = session.events.get(pk=response.data["created_event_id"])
        self.assertEqual((event.source, event.occurred_at), ("MANAGER", approved_start))
        audit = event.manager_creation_audit
        self.assertEqual((audit.created_by_id, audit.reason), (self.owner.pk, reason))
        self.assertEqual(
            self.locked_payroll_minutes(response.data["timesheet"]["revision_number"]), [(str(self.target.pk), "90")],
        )

    def test_retry_of_consumed_revision_is_conflict_and_cannot_create_duplicate_work(self):
        first = self.post()
        self.assertEqual(first.status_code, 200, first.data)
        counts = (AttendanceSession.objects.count(), AttendanceEvent.objects.count(), ManagerAttendanceEventAudit.objects.count())
        retry = self.post()
        self.assertEqual(retry.status_code, 409, retry.data)
        self.assertEqual(counts, (AttendanceSession.objects.count(), AttendanceEvent.objects.count(), ManagerAttendanceEventAudit.objects.count()))

    def test_existing_events_use_corrections_and_preserve_actual_breaks_and_raw_evidence(self):
        create_attendance_correction(self.owner, self.clock_in.pk, corrected_timestamp=self.start_dt+timedelta(minutes=20), reason="First reviewed start")
        create_attendance_correction(self.owner, self.clock_out.pk, corrected_timestamp=self.end_dt-timedelta(minutes=25), reason="First reviewed finish")
        for kind, hour, minute in [("BREAK_START", 12, 0), ("BREAK_END", 12, 30)]:
            AttendanceEvent.objects.create(session=self.session, event_type=kind, occurred_at=self.start_dt.replace(hour=hour, minute=minute), source="QR_KIOSK")
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        before = list(self.session.events.values_list("id", "occurred_at", "source"))
        response = self.post(self.payload(self.assignment, self.session.pk))
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(before, list(self.session.events.values_list("id", "occurred_at", "source")))
        self.assertEqual(AttendanceCorrection.objects.filter(original_event__session=self.session).count(), 4)
        self.assertFalse(ManagerAttendanceEventAudit.objects.exists())
        day = next(day for day in response.data["snapshot"]["days"] if day["session_id"] == self.session.pk)
        self.assertEqual((day["worked_minutes"], day["recorded_break_minutes"]), (450, 30))
        self.assertEqual((day["start_variance_minutes"], day["finish_variance_minutes"]), (0, 0))

    def test_open_session_missing_clock_out_is_closed_with_audit_and_start_correction(self):
        session = AttendanceSession.objects.create(pharmacy=self.pharmacy, user=self.worker, assignment=self.target, started_at=self.target_moment(8, 20))
        event = AttendanceEvent.objects.create(session=session, event_type="CLOCK_IN", occurred_at=session.started_at, source="QR_KIOSK")
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        response = self.post(self.payload(session_id=session.pk))
        self.assertEqual(response.status_code, 200, response.data)
        session.refresh_from_db(); event.refresh_from_db()
        self.assertEqual(session.ended_at, self.target_moment(16))
        self.assertEqual(event.occurred_at, self.target_moment(8, 20))
        self.assertEqual(event.corrections.get().corrected_timestamp, self.target_moment(8))
        self.assertEqual(session.events.get(event_type="CLOCK_OUT").manager_creation_audit.created_by, self.owner)

    def test_owner_confirmed_site_roster_manager_can_append_missing_clock_out_without_staff_rights(self):
        from workforce.permissions import can_manage_roster_pharmacy, can_manage_staff_pharmacy

        delegate, outsider = make_user("PHARMACIST"), make_user("PHARMACIST")
        _, other_site = make_owner_with_pharmacy("Outside missing clock-out")
        PharmacyAdmin.objects.create(user=delegate, pharmacy=self.pharmacy, admin_level="ROSTER_MANAGER")
        PharmacyAdmin.objects.create(user=outsider, pharmacy=other_site, admin_level="ROSTER_MANAGER")
        self.assertTrue(can_manage_roster_pharmacy(delegate, self.pharmacy))
        self.assertFalse(can_manage_staff_pharmacy(delegate, self.pharmacy))
        started, finished = self.target_moment(8), self.target_moment(16, 17)
        session = AttendanceSession.objects.create(
            pharmacy=self.pharmacy, user=self.worker, assignment=self.target, started_at=started,
        )
        raw = AttendanceEvent.objects.create(
            session=session, event_type="CLOCK_IN", occurred_at=started, source="QR_KIOSK",
        )
        route = f"/api/v1/workforce/timesheets/{self.timesheet.pk}/missing-punch/"
        payload = {"session_id": session.pk, "event_type": "CLOCK_OUT",
                   "occurred_at": finished.isoformat(), "reason": "Verified staff departure."}
        with mock.patch("django.utils.timezone.now", return_value=finished + timedelta(hours=1)):
            denied = client_for(outsider).post(route, payload, format="json")
            self.assertEqual(denied.status_code, 403, denied.data)
            self.assertEqual(session.events.count(), 1)
            accepted = client_for(delegate).post(route, payload, format="json")
        self.assertEqual(accepted.status_code, 201, accepted.data)
        created = session.events.get(pk=accepted.data["created_event_id"])
        self.assertEqual(created.manager_creation_audit.created_by_id, delegate.pk)
        self.assertEqual(created.occurred_at, finished)
        self.assertEqual(created.manager_creation_audit.reason, payload["reason"])
        session.refresh_from_db()
        self.assertEqual(session.ended_at, finished)
        raw.refresh_from_db()
        self.assertEqual(raw.occurred_at, started)

    def test_missing_clock_in_is_appended_without_rewriting_existing_clock_out(self):
        session = AttendanceSession.objects.create(pharmacy=self.pharmacy, user=self.worker, assignment=self.target, started_at=self.target_moment(8), ended_at=self.target_moment(16, 20))
        event = AttendanceEvent.objects.create(session=session, event_type="CLOCK_OUT", occurred_at=session.ended_at, source="QR_KIOSK")
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        response = self.post(self.payload(session_id=session.pk))
        self.assertEqual(response.status_code, 200, response.data)
        event.refresh_from_db()
        self.assertEqual(event.occurred_at, self.target_moment(16, 20))
        self.assertEqual(event.corrections.get().corrected_timestamp, self.target_moment(16))
        self.assertEqual(session.events.get(event_type="CLOCK_IN").manager_creation_audit.created_by, self.owner)

    def test_worker_wrong_site_and_inactive_actor_are_denied_but_scoped_manager_can_recover(self):
        other_owner, _ = make_owner_with_pharmacy("Unrelated recovery pharmacy")
        inactive = get_user_model().objects.create(username="inactive_recovery", email="inactive-recovery@example.invalid", role="OWNER", is_active=False, is_superuser=True)
        for actor in [self.worker, other_owner, inactive]:
            response = self.post(actor=actor)
            self.assertIn(response.status_code, (401, 403), response.data)
            self.assertFalse(AttendanceSession.objects.filter(assignment=self.target).exists())
        manager = get_user_model().objects.create(username="scoped_recovery", email="scoped-recovery@example.invalid", role="PHARMACIST")
        membership = OrganizationMembership.objects.create(user=manager, organization=self.org, role="REGION_ADMIN", admin_level="ROSTER_MANAGER")
        membership.pharmacies.add(self.pharmacy)
        response = self.post(actor=manager)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(set(ManagerAttendanceEventAudit.objects.values_list("created_by_id", flat=True)), {manager.pk})

    def test_confirmation_reason_and_strict_identifiers_are_required(self):
        invalid = [
            {"confirmed_worked": False}, {"confirmed_worked": "true"}, {"confirmed_worked": 1},
            {"reason": "  "}, {"reason": "x"*1001}, {"reason": []},
            {"assignment_id": True}, {"assignment_id": 1.5}, {"assignment_id": "１２"},
            {"session_id": 0}, {"session_id": True}, {"revision_number": False},
        ]
        for changes in invalid:
            with self.subTest(changes=changes):
                response = self.post(self.payload(**changes))
                self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(self.post([]).status_code, 400)
        self.assertFalse(AttendanceSession.objects.filter(assignment=self.target).exists())

    def test_approved_locked_dirty_and_wrong_revision_timesheets_are_refused(self):
        for changes in [{"status": Timesheet.Status.APPROVED}, {"needs_rebuild": True}]:
            Timesheet.objects.filter(pk=self.timesheet.pk).update(**changes)
            response = self.post()
            self.assertEqual(response.status_code, 409, response.data)
            Timesheet.objects.filter(pk=self.timesheet.pk).update(status=Timesheet.Status.NEEDS_REVIEW, needs_rebuild=False)
        self.assertEqual(self.post(self.payload(revision_number=99)).status_code, 409)
        TimesheetPeriod.objects.filter(pk=self.period.pk).update(status=TimesheetPeriod.Status.LOCKED)
        self.assertEqual(self.post().status_code, 409)
        self.assertFalse(AttendanceSession.objects.filter(assignment=self.target).exists())

    def test_stale_assignment_times_or_unpublished_roster_refuse_old_snapshot(self):
        ShiftSlot.objects.filter(pk=self.target.slot_id).update(start_time=time(9))
        self.assertEqual(self.post().status_code, 409)
        ShiftSlot.objects.filter(pk=self.target.slot_id).update(start_time=time(8))
        RosterPeriod.objects.filter(pk=self.roster_period.pk).update(status=RosterPeriod.Status.DRAFT)
        self.assertEqual(self.post().status_code, 409)
        self.assertFalse(AttendanceSession.objects.filter(assignment=self.target).exists())

    def test_wrong_session_or_assignment_cannot_be_substituted_for_reviewed_row(self):
        self.assertEqual(self.post(self.payload(session_id=self.session.pk)).status_code, 409)
        self.assertEqual(self.post(self.payload(assignment_id=self.assignment.pk)).status_code, 409)
        self.assertFalse(AttendanceSession.objects.filter(assignment=self.target).exists())

    def test_corrected_attendance_at_another_pharmacy_prevents_overlapping_recovery(self):
        other_owner, other_pharmacy = make_owner_with_pharmacy("Second recovery site")
        raw_start = self.target_moment(8)-timedelta(days=2)
        other = AttendanceSession.objects.create(pharmacy=other_pharmacy, user=self.worker, started_at=raw_start, ended_at=raw_start+timedelta(hours=1))
        start = AttendanceEvent.objects.create(session=other, event_type="CLOCK_IN", occurred_at=raw_start, source="QR_KIOSK")
        end = AttendanceEvent.objects.create(session=other, event_type="CLOCK_OUT", occurred_at=raw_start+timedelta(hours=1), source="QR_KIOSK")
        create_attendance_correction(other_owner, end.pk, corrected_timestamp=self.target_moment(11), reason="Verified device date")
        create_attendance_correction(other_owner, start.pk, corrected_timestamp=self.target_moment(10), reason="Verified device date")
        response = self.post()
        self.assertEqual(response.status_code, 409, response.data)
        self.assertIn("overlaps", response.data["error"])
        self.assertFalse(AttendanceSession.objects.filter(assignment=self.target).exists())

    def test_approved_partial_leave_must_be_reviewed_before_recovering_hours(self):
        WorkforceLeaveRequest.objects.create(
            pharmacy=self.pharmacy, user=self.worker, membership=self.membership,
            leave_type="SICK", start_at=self.target_moment(10), end_at=self.target_moment(11),
            status=WorkforceLeaveRequest.Status.APPROVED,
        )
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        response = self.post()
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn("approved leave", response.data["error"])
        self.assertFalse(AttendanceSession.objects.filter(assignment=self.target).exists())

    def test_future_rostered_hours_cannot_be_claimed_as_worked(self):
        future = timezone.now().astimezone(self.tz).date()+timedelta(days=7)
        monday = future-timedelta(days=future.weekday())
        self.roster_period = RosterPeriod.objects.create(pharmacy=self.pharmacy, week_start=monday, created_by=self.owner)
        self.target = self.make_assignment(future)
        self.roster_period.status = RosterPeriod.Status.PUBLISHED
        self.roster_period.save(update_fields=["status"])
        self.period = TimesheetPeriod.objects.create(pharmacy=self.pharmacy, start_date=monday, end_date=monday+timedelta(days=6), created_by=self.owner)
        self.timesheet = Timesheet.objects.create(period=self.period, user=self.worker, membership=self.membership)
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        response = self.post()
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn("completed", response.data["error"])
        self.assertFalse(AttendanceSession.objects.filter(assignment=self.target).exists())

    def test_recalculation_failure_rolls_back_the_session_both_events_and_all_audits(self):
        counts = (AttendanceSession.objects.count(), AttendanceEvent.objects.count(), self.timesheet.revisions.count())
        with mock.patch("workforce.rostered_recovery.build_timesheet", side_effect=RuntimeError("Calculation unavailable")):
            with self.assertRaisesRegex(RuntimeError, "Calculation unavailable"):
                recover_rostered_times(timesheet_id=self.timesheet.pk, actor=self.owner, payload=self.payload())
        self.assertEqual(counts, (AttendanceSession.objects.count(), AttendanceEvent.objects.count(), self.timesheet.revisions.count()))
        self.assertFalse(ManagerAttendanceEventAudit.objects.exists())
        self.timesheet.refresh_from_db()
        self.assertFalse(self.timesheet.needs_rebuild)

    def test_failure_after_first_correction_rolls_back_both_clock_times(self):
        for event, moment in [(self.clock_in, self.start_dt+timedelta(minutes=20)), (self.clock_out, self.end_dt-timedelta(minutes=20))]:
            create_attendance_correction(self.owner, event.pk, corrected_timestamp=moment, reason="Previous review")
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        before = list(AttendanceCorrection.objects.values_list("pk", "corrected_timestamp"))
        real = create_attendance_correction
        calls = []
        def fail_second(*args, **kwargs):
            calls.append(args[1])
            if len(calls) == 2:
                raise RuntimeError("Second punch failed")
            return real(*args, **kwargs)
        with mock.patch("workforce.rostered_recovery.create_attendance_correction", side_effect=fail_second):
            with self.assertRaisesRegex(RuntimeError, "Second punch failed"):
                recover_rostered_times(timesheet_id=self.timesheet.pk, actor=self.owner, payload=self.payload(self.assignment, self.session.pk))
        self.assertEqual(len(calls), 2)
        self.assertEqual(before, list(AttendanceCorrection.objects.values_list("pk", "corrected_timestamp")))

    def test_break_outside_roster_span_is_not_erased_or_silently_moved(self):
        AttendanceEvent.objects.create(session=self.session, event_type="BREAK_START", occurred_at=self.start_dt-timedelta(minutes=30), source="QR_KIOSK")
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        response = self.post(self.payload(self.assignment, self.session.pk))
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn("break", response.data["error"])
        self.assertFalse(AttendanceCorrection.objects.exists())

    def test_overnight_recovery_cannot_modify_a_locked_adjacent_period(self):
        overnight = self.make_assignment(self.period.end_date, start=time(22), end=time(6))
        TimesheetPeriod.objects.create(pharmacy=self.pharmacy, start_date=self.period.end_date+timedelta(days=1), end_date=self.period.end_date+timedelta(days=7), status=TimesheetPeriod.Status.LOCKED, created_by=self.owner)
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        # Ensure this case exercises the locked-adjacent-period guard, not
        # the separate future-hours guard when CI runs before 06:00 on Monday.
        completed_at = datetime.combine(self.period.end_date + timedelta(days=1), time(7), tzinfo=self.tz)
        with mock.patch("workforce.rostered_recovery.timezone.now", return_value=completed_at):
            response = self.post(self.payload(overnight))
        self.assertEqual(response.status_code, 409, response.data)
        self.assertIn("locked period", response.data["error"])
        self.assertFalse(AttendanceSession.objects.filter(assignment=overnight).exists())

    def test_link_only_refuses_an_assignment_already_linked_to_another_session(self):
        session = self.kiosk_session(self.target_moment(8, 10), self.target_moment(15, 50))
        # Outside both spans, so only the assignment match can refuse the link.
        self.kiosk_session(self.target_moment(0, 30), self.target_moment(1), assignment=self.target)
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        response = self.post(self.link_payload(session))
        self.assertEqual(response.status_code, 409, response.data)
        self.assertIn("overlaps", response.data["error"])
        self.assert_not_linked(session)

    def test_link_only_refuses_another_session_overlapping_only_the_real_span(self):
        session = self.kiosk_session(self.target_moment(7), self.target_moment(15))
        self.kiosk_session(self.target_moment(6, 30), self.target_moment(7, 30))
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        response = self.post(self.link_payload(session))
        self.assertEqual(response.status_code, 409, response.data)
        self.assertIn("overlaps", response.data["error"])
        self.assert_not_linked(session)

    def test_link_only_cannot_move_a_session_from_its_assignment(self):
        session = self.kiosk_session(self.target_moment(8, 5), self.target_moment(15, 55), assignment=self.assignment)
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        day = next(day for day in self.revision.snapshot["days"] if day["session_id"] == session.pk)
        self.assertIn(self.target.pk, [row["assignment_id"] for row in self.revision.snapshot["roster"]])
        self.assertEqual(day["assignment_id"], self.assignment.pk)
        response = self.post(self.link_payload(session))
        self.assertEqual(response.status_code, 403, response.data)
        self.assert_not_linked(session, self.assignment.pk)

    def test_link_only_refuses_an_assignment_outside_the_reviewed_link_options(self):
        session = self.kiosk_session(self.target_moment(8, 10), self.target_moment(15, 50))
        others = self.make_assignment(self.target.slot_date)
        ShiftSlotAssignment.objects.filter(pk=others.pk).update(user=make_user("PHARMACIST"))
        evening = self.make_assignment(self.target.slot_date, start=time(18), end=time(20))
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        for label, assignment in [("another worker's", others), ("own, not overlapping", evening)]:
            with self.subTest(assignment=label):
                response = self.post(self.link_payload(session, assignment))
                self.assertEqual(response.status_code, 409, response.data)
                self.assert_not_linked(session)
        ShiftSlotAssignment.objects.filter(pk=self.target.pk).update(cover_released_at=self.target_moment(7))
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        with self.subTest(assignment="released"):
            response = self.post(self.link_payload(session))
            self.assertEqual(response.status_code, 409, response.data)
            self.assert_not_linked(session)

    def test_link_only_is_denied_to_a_worker_and_another_pharmacys_manager(self):
        session = self.kiosk_session(self.target_moment(8, 10), self.target_moment(15, 50))
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        other_owner, _ = make_owner_with_pharmacy("Unrelated link pharmacy")
        for actor in [self.worker, other_owner]:
            with self.subTest(actor=actor.username):
                response = self.post(self.link_payload(session), actor=actor)
                self.assertEqual(response.status_code, 403, response.data)
                self.assert_not_linked(session)
        response = self.post(self.link_payload(session))
        self.assertEqual(response.status_code, 200, response.data)
        session.refresh_from_db()
        self.assertEqual(session.assignment_id, self.target.pk)


@skipUnless(connection.vendor == "postgresql", "Real PostgreSQL row-lock acceptance")
class RosteredRecoveryPostgresContracts(RecoveryFixture, TransactionTestCase):
    def test_link_only_refuses_locked_punch_or_roster_span(self):
        boundary = self.period.end_date
        assignment = self.make_assignment(boundary, start=time(22), end=time(6))
        next_date = boundary + timedelta(days=1)
        locked = TimesheetPeriod.objects.create(pharmacy=self.pharmacy, start_date=next_date,
                                                end_date=next_date, created_by=self.owner)
        start = datetime.combine(boundary, time(22, 15), tzinfo=self.tz)
        finish = datetime.combine(boundary, time(23, 45), tzinfo=self.tz)
        session = AttendanceSession.objects.create(pharmacy=self.pharmacy, user=self.worker,
                                                    started_at=start, ended_at=finish)
        AttendanceEvent.objects.create(session=session, event_type="CLOCK_IN", occurred_at=start, source="QR_KIOSK")
        clock_out = AttendanceEvent.objects.create(session=session, event_type="CLOCK_OUT", occurred_at=finish, source="QR_KIOSK")
        for span in ("roster", "punches"):
            if span == "punches":
                TimesheetPeriod.objects.filter(pk=locked.pk).update(status=TimesheetPeriod.Status.OPEN)
                self.roster_period.status = RosterPeriod.Status.DRAFT
                self.roster_period.save(update_fields=["status"])
                assignment.slot.end_time = time(23, 55)
                assignment.slot.save(update_fields=["end_time"])
                self.roster_period.status = RosterPeriod.Status.PUBLISHED
                self.roster_period.save(update_fields=["status"])
                create_attendance_correction(self.owner, clock_out.pk, corrected_timestamp=finish + timedelta(hours=1),
                                             reason="Verified overnight finish")
            self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
            TimesheetPeriod.objects.filter(pk=locked.pk).update(status=TimesheetPeriod.Status.LOCKED)
            with self.subTest(span=span):
                response = self.post(self.payload(assignment, session.pk, mode="link_only", confirmed_worked=False))
                self.assertEqual(response.status_code, 409, response.data)
                self.assertIn("locked period", response.data["error"])
                session.refresh_from_db()
                self.assertIsNone(session.assignment_id)
                self.assertFalse(session.events.get(event_type="CLOCK_IN").corrections.exists())

    def test_concurrent_missing_session_recoveries_commit_only_one_session_and_one_revision(self):
        barrier, results = Barrier(2), Queue()
        before_revisions = self.timesheet.revisions.count()
        def recover():
            close_old_connections()
            try:
                barrier.wait(timeout=10)
                response = self.post()
                results.put((response.status_code, response.data))
            except BaseException as exc:
                results.put(exc)
            finally:
                close_old_connections()
        threads = [Thread(target=recover) for _ in range(2)]
        for thread in threads: thread.start()
        for thread in threads: thread.join(timeout=15)
        self.assertFalse(any(thread.is_alive() for thread in threads), "Recovery must not deadlock")
        outcomes = [results.get_nowait() for _ in threads]
        self.assertFalse(any(isinstance(outcome, BaseException) for outcome in outcomes), outcomes)
        self.assertEqual(sorted(outcome[0] for outcome in outcomes), [200, 409], outcomes)
        self.assertEqual(AttendanceSession.objects.filter(assignment=self.target).count(), 1)
        self.assertEqual(ManagerAttendanceEventAudit.objects.filter(event__session__assignment=self.target).count(), 2)
        self.assertEqual(self.timesheet.revisions.count(), before_revisions + 1)

    def test_concurrent_link_only_requests_link_the_assignment_once(self):
        session = self.kiosk_session(self.target_moment(8, 10), self.target_moment(15, 50))
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        barrier, results = Barrier(2), Queue()
        before_revisions = self.timesheet.revisions.count()
        def link():
            close_old_connections()
            try:
                barrier.wait(timeout=10)
                response = self.post(self.link_payload(session))
                results.put((response.status_code, response.data))
            except BaseException as exc:
                results.put(exc)
            finally:
                close_old_connections()
        threads = [Thread(target=link) for _ in range(2)]
        for thread in threads: thread.start()
        for thread in threads: thread.join(timeout=15)
        self.assertFalse(any(thread.is_alive() for thread in threads), "Linking must not deadlock")
        outcomes = [results.get_nowait() for _ in threads]
        self.assertFalse(any(isinstance(outcome, BaseException) for outcome in outcomes), outcomes)
        self.assertEqual(sorted(outcome[0] for outcome in outcomes), [200, 409], outcomes)
        session.refresh_from_db()
        self.assertEqual(session.assignment_id, self.target.pk)
        self.assertEqual(AttendanceCorrection.objects.filter(original_event__session=session).count(), 1)
        self.assertEqual(self.timesheet.revisions.count(), before_revisions + 1)

    def test_busy_attendance_source_returns_retryable_conflict_instead_of_waiting_on_reversed_lock(self):
        session = AttendanceSession.objects.create(pharmacy=self.pharmacy, user=self.worker, assignment=self.target, started_at=self.target_moment(8))
        AttendanceEvent.objects.create(session=session, event_type="CLOCK_IN", occurred_at=session.started_at, source="QR_KIOSK")
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        locked, release = Event(), Event()
        def hold_source():
            close_old_connections()
            try:
                with transaction.atomic():
                    AttendanceSession.objects.select_for_update().get(pk=session.pk)
                    locked.set()
                    release.wait(timeout=10)
            finally:
                close_old_connections()
        thread = Thread(target=hold_source); thread.start()
        self.assertTrue(locked.wait(timeout=5))
        try:
            response = self.post(self.payload(session_id=session.pk))
            self.assertEqual(response.status_code, 409, response.data)
            self.assertEqual(response.data["code"], "ROSTERED_RECOVERY_BUSY")
        finally:
            release.set(); thread.join(timeout=10)
        self.assertFalse(thread.is_alive())
        self.assertFalse(ManagerAttendanceEventAudit.objects.exists())

    def test_permission_is_rechecked_after_waiting_for_worker_mutex(self):
        started, results = Event(), Queue()
        def waiting_recovery():
            close_old_connections()
            def observe(execute, sql, params, many, context):
                if "FOR NO KEY UPDATE" in sql and "users_user" in sql:
                    started.set()
                return execute(sql, params, many, context)
            try:
                with connection.execute_wrapper(observe):
                    response = self.post()
                results.put(response.status_code)
            except BaseException as exc:
                results.put(exc)
            finally:
                close_old_connections()
        with transaction.atomic():
            get_user_model().objects.select_for_update(no_key=True).get(pk=self.worker.pk)
            thread = Thread(target=waiting_recovery); thread.start()
            self.assertTrue(started.wait(timeout=5))
            get_user_model().objects.filter(pk=self.owner.pk).update(is_active=False)
        thread.join(timeout=15)
        self.assertFalse(thread.is_alive())
        self.assertEqual(results.get_nowait(), 403)
        self.assertFalse(AttendanceSession.objects.filter(assignment=self.target).exists())
