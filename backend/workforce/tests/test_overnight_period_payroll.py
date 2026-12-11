"""An overnight payroll shift that crosses a timesheet period boundary is paid in full."""
import csv
from datetime import date, datetime, time, timedelta
from queue import Queue
from threading import Event, Thread
from unittest import skipUnless
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError
from django.db import close_old_connections, connection, transaction
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient, APIRequestFactory, force_authenticate

from attendance.approvals import create_attendance_correction, get_effective_session_timeline
from attendance.models import AttendanceEvent, AttendanceSession
from memberships.models import Membership
from organizations.models import Pharmacy
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment
from workforce.models import (
    EmploymentEngagement, RosterPeriod, Timesheet, TimesheetCheckDecision, TimesheetPeriod, WorkforceLeaveRequest,
)
from workforce.attendance_edits import append_missing_punch
from workforce.payroll_export import payroll_csv
from workforce.rostered_recovery import TimesheetRosteredRecoveryView, recover_rostered_times
from workforce.tests.test_rostered_corrections import WorkforceRosteredCorrectionFixture
from workforce.timesheet_builder import build_timesheet, ensure_period_timesheets
from workforce.timesheet_core import _period_bounds
from workforce.timesheet_data import _session_rows, _worker_ids_for_period
from workforce.timesheet_serialization import serialize_timesheet
from workforce.timesheet_transitions import approve_timesheet, correct_locked_period, decide_check, lock_period
from workforce.views import PharmacyPayrollConfigurationView, TimesheetPeriodListCreateView


def post_period(actor, pharmacy, start, end):
    request = APIRequestFactory().post("/timesheet-periods/", {
        "pharmacy_id": pharmacy.pk, "start_date": str(start), "end_date": str(end),
    }, format="json")
    force_authenticate(request, user=actor)
    return TimesheetPeriodListCreateView.as_view()(request)


def set_payroll(actor, pharmacy, enabled):
    request = APIRequestFactory().patch("/payroll-configuration/", {
        "pharmacy_id": pharmacy.pk, "use_chemisttasker_payroll": enabled,
    }, format="json")
    force_authenticate(request, user=actor)
    return PharmacyPayrollConfigurationView.as_view()(request)


@skipUnless(connection.vendor == "postgresql", "requires PostgreSQL row locks")
class PeriodCreationConcurrency(WorkforceRosteredCorrectionFixture, TransactionTestCase):
    def test_overlapping_creates_serialize_on_pharmacy(self):
        # Owner rule 2026-12-09: only payroll pharmacies refuse overlapping periods.
        Pharmacy.objects.filter(pk=self.pharmacy.pk).update(use_chemisttasker_payroll=True)
        start = self.period.end_date + timedelta(days=1)
        entered, finished = Event(), Event()
        outcome = Queue()

        def create():
            try:
                entered.set()
                outcome.put(post_period(self.owner, self.pharmacy, start + timedelta(days=1),
                                        start + timedelta(days=2)).status_code)
            except Exception as exc:
                outcome.put(exc)
            finally:
                close_old_connections()
                finished.set()

        writer = Thread(target=create)
        with transaction.atomic():
            Pharmacy.objects.select_for_update(no_key=True).get(pk=self.pharmacy.pk)
            writer.start()
            self.assertTrue(entered.wait(5))
            completed_while_locked = finished.wait(0.5)
            self.assertEqual(post_period(self.owner, self.pharmacy, start, start + timedelta(days=1)).status_code, 201)
        writer.join(10)
        self.assertFalse(writer.is_alive())
        self.assertFalse(completed_while_locked)
        self.assertEqual(outcome.get_nowait(), 400)

    def test_punch_correction_refuses_a_period_currently_being_frozen(self):
        attempted = Event()
        outcome = Queue()

        def observe_period_lock(execute, sql, params, many, context):
            if "FOR NO KEY UPDATE" in sql and TimesheetPeriod._meta.db_table in sql:
                attempted.set()
            return execute(sql, params, many, context)

        def correct():
            try:
                with connection.execute_wrapper(observe_period_lock):
                    outcome.put(create_attendance_correction(
                        self.owner, self.clock_out.pk, corrected_timestamp=self.end_dt + timedelta(minutes=30),
                        reason="Confirmed finish",
                    ))
            except Exception as exc:
                outcome.put(exc)
            finally:
                close_old_connections()

        writer = Thread(target=correct)
        with transaction.atomic():
            TimesheetPeriod.objects.select_for_update(no_key=True).get(pk=self.period.pk)
            writer.start()
            attempted_period_lock = attempted.wait(5)
            TimesheetPeriod.objects.filter(pk=self.period.pk).update(status=TimesheetPeriod.Status.LOCKED)
        writer.join(10)
        self.assertTrue(attempted_period_lock)
        self.assertFalse(writer.is_alive())
        refusal = outcome.get_nowait()
        self.assertIsInstance(refusal, ValidationError)
        self.assertIn("locked period", str(refusal))
        self.assertFalse(self.clock_out.corrections.exists())


class OvernightPeriodBoundaryPayroll(WorkforceRosteredCorrectionFixture, TestCase):
    def setUp(self):
        super().setUp()
        self.pharmacy.use_chemisttasker_payroll = True
        self.pharmacy.save(update_fields=["use_chemisttasker_payroll"])
        # Two full weeks in the past, so every punch precedes "now" on any weekday.
        self.week_a = self.monday - timedelta(days=14)
        self.week_b = self.monday - timedelta(days=7)
        self.periods = {}
        for week in (self.week_a, self.week_b):
            roster = RosterPeriod.objects.create(pharmacy=self.pharmacy, week_start=week,
                                                 status=RosterPeriod.Status.DRAFT, created_by=self.owner)
            period = TimesheetPeriod.objects.create(pharmacy=self.pharmacy, start_date=week,
                                                    end_date=week + timedelta(days=6),
                                                    timezone="Australia/Brisbane", created_by=self.owner)
            timesheet = Timesheet.objects.create(period=period, user=self.worker, membership=self.membership)
            self.periods[week] = (roster, period, timesheet)

    def roster_assignment(self, week, work_date, start, end):
        roster = self.periods[week][0]
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, dedicated_user=self.worker,
                                     role_needed="PHARMACIST", employment_type="FULL_TIME",
                                     min_hourly_rate=50, max_hourly_rate=50)
        slot = ShiftSlot.objects.create(shift=shift, date=work_date, start_time=start, end_time=end,
                                        planned_break_minutes=0, roster_period=roster)
        return ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=work_date, user=self.worker,
                                                  is_rostered=True, settlement_channel="PAYROLL")

    def rostered_work(self, week, work_date, start, end, started_at, ended_at, *, missing_clock_out=False):
        assignment = self.roster_assignment(week, work_date, start, end)
        session = AttendanceSession.objects.create(pharmacy=self.pharmacy, user=self.worker, assignment=assignment,
                                                   source_membership=self.membership,
                                                   started_at=started_at, ended_at=ended_at)
        for kind, moment in ((AttendanceEvent.EventType.CLOCK_IN, started_at),
                             (AttendanceEvent.EventType.CLOCK_OUT, ended_at)):
            if missing_clock_out and kind == AttendanceEvent.EventType.CLOCK_OUT:
                continue
            AttendanceEvent.objects.create(session=session, event_type=kind, occurred_at=moment,
                                           source=AttendanceEvent.Source.QR_KIOSK)
        return assignment

    def at(self, day, hour):
        return datetime.combine(day, time(hour), tzinfo=self.tz)

    def engagement(self, start, end=None):
        return EmploymentEngagement.objects.create(
            membership=self.membership, effective_from=start, effective_to=end,
            role="PHARMACIST", employment_type="FULL_TIME", pay_basis="ABOVE_AWARD",
            rate_weekday=50, rate_saturday=60, rate_sunday=70, rate_public_holiday=100,
            created_by=self.owner, updated_by=self.owner,
        )

    def test_stale_roster_projection_requires_rebuild_and_reapproval(self):
        _, period, sheet = self.periods[self.week_b]
        stale = build_timesheet(sheet.pk, actor=self.owner)
        stale.snapshot.pop("payroll_projection_version", None)
        stale.save(update_fields=["snapshot"])
        with self.subTest(action="approve"), self.assertRaisesMessage(ValidationError, "Recalculate"):
            approve_timesheet(sheet, self.owner, stale.revision_number)
        Timesheet.objects.filter(pk=sheet.pk).update(status=Timesheet.Status.APPROVED)
        with self.subTest(action="lock"), self.assertRaisesMessage(ValidationError, "Recalculate"):
            lock_period(period, self.owner)
        current = build_timesheet(sheet.pk, actor=self.owner)
        self.assertGreater(current.revision_number, stale.revision_number)
        with self.assertRaises(ValidationError):
            lock_period(period, self.owner)
        approve_timesheet(sheet, self.owner, current.revision_number)
        lock_period(period, self.owner)

    def test_corrections_cannot_change_a_session_touching_a_locked_neighbour(self):
        sunday, monday = self.week_b - timedelta(days=1), self.week_b
        assignment = self.rostered_work(
            self.week_a, sunday, time(22), time(6), self.at(sunday, 22), self.at(monday, 6),
            missing_clock_out=True,
        )
        session = AttendanceSession.objects.get(assignment=assignment)
        _, locked, _ = self.periods[self.week_a]
        _, _, sheet = self.periods[self.week_b]
        TimesheetPeriod.objects.filter(pk=locked.pk).update(status=TimesheetPeriod.Status.LOCKED)
        clock_in = session.events.get(event_type="CLOCK_IN")
        with self.subTest(action="correct"), self.assertRaisesMessage(ValidationError, "locked period"):
            create_attendance_correction(
                self.owner, clock_in.pk, corrected_timestamp=self.at(monday, 1), reason="Confirmed punch",
            )
        with self.subTest(action="append"), self.assertRaisesMessage(ValidationError, "locked period"):
            append_missing_punch(
                timesheet=sheet, manager=self.owner, session_id=session.pk, event_type="CLOCK_OUT",
                occurred_at=self.at(monday, 7), reason="Confirmed punch",
            )

    def test_period_creation_and_payroll_lock_refuse_overlapping_dates(self):
        _, period, sheet = self.periods[self.week_b]
        revision = build_timesheet(sheet.pk, actor=self.owner)
        approve_timesheet(sheet, self.owner, revision.revision_number)
        self.assertEqual(post_period(self.owner, self.pharmacy, period.start_date, period.end_date).status_code, 200)
        with self.subTest(action="create"):
            self.assertEqual(post_period(self.owner, self.pharmacy, period.end_date,
                                         period.end_date + timedelta(days=1)).status_code, 400)
        TimesheetPeriod.objects.get_or_create(
            pharmacy=self.pharmacy, start_date=period.end_date, end_date=period.end_date + timedelta(days=1),
            defaults={"created_by": self.owner},
        )
        with self.subTest(action="lock"), self.assertRaisesMessage(ValidationError, "overlap"):
            lock_period(period, self.owner)

    def test_roster_publication_invalidates_and_payroll_mutations_guard_the_third_period(self):
        sunday, monday = self.week_b - timedelta(days=1), self.week_b
        third_day = monday + timedelta(days=7)
        roster, _, _ = self.periods[self.week_a]
        third = TimesheetPeriod.objects.create(
            pharmacy=self.pharmacy, start_date=third_day, end_date=third_day, created_by=self.owner,
        )
        sheet = Timesheet.objects.create(period=third, user=self.worker, membership=self.membership)
        assignment = self.rostered_work(
            self.week_a, sunday, time(22), time(6), self.at(sunday, 22), self.at(monday, 6),
        )
        clock_out = AttendanceEvent.objects.get(session__assignment=assignment, event_type="CLOCK_OUT")
        create_attendance_correction(
            self.owner, clock_out.pk, corrected_timestamp=self.at(third_day, 1), reason="Confirmed punch",
        )
        build_timesheet(sheet.pk, actor=self.owner)
        roster.status = RosterPeriod.Status.PUBLISHED
        roster.save(update_fields=["status"])
        sheet.refresh_from_db()
        with self.subTest(action="publish"):
            self.assertTrue(sheet.needs_rebuild)
        roster.status = RosterPeriod.Status.DRAFT
        roster.save(update_fields=["status"])

        TimesheetPeriod.objects.filter(pk=third.pk).update(status=TimesheetPeriod.Status.LOCKED)
        assignment.settlement_channel = "INVOICE"
        slot = assignment.slot
        slot.end_time = time(7)
        for action, write in (
            ("assignment", lambda: assignment.save(update_fields=["settlement_channel"])),
            ("slot", lambda: slot.save(update_fields=["end_time"])),
            ("delete", lambda: ShiftSlotAssignment.objects.filter(pk=assignment.pk).delete()),
        ):
            with self.subTest(action=action), self.assertRaisesMessage(ValidationError, "locked timesheet period"):
                with transaction.atomic():
                    write()
                    transaction.set_rollback(True)

    def test_unlinked_overnight_payroll_requires_reviewed_assignment_on_both_sheets(self):
        sunday, monday = self.week_b - timedelta(days=1), self.week_b
        self.engagement(self.week_a)
        assignment = self.rostered_work(
            self.week_a, sunday, time(22), time(6), self.at(sunday, 22), self.at(monday, 6),
        )
        session = AttendanceSession.objects.get(assignment=assignment)
        AttendanceSession.objects.filter(pk=session.pk).update(assignment=None)
        roster = self.periods[self.week_a][0]
        roster.status = RosterPeriod.Status.PUBLISHED
        roster.save(update_fields=["status"])
        for _, period, sheet in self.periods.values():
            revision = build_timesheet(sheet.pk, actor=self.owner)
            with self.subTest(period=period.pk, action="check"):
                blocker = revision.checks.get(code="UNLINKED_PAYROLL_CARRYOVER", severity="BLOCKER")
                with self.assertRaises(ValidationError):
                    decide_check(blocker, self.owner, TimesheetCheckDecision.Decision.WAIVED, "Review")
            # Lock must refuse even after a legacy approval or an inadvertent status change.
            Timesheet.objects.filter(pk=sheet.pk).update(status=Timesheet.Status.APPROVED)
            with self.subTest(period=period.pk, action="lock"), self.assertRaisesMessage(
                ValidationError, "link",
            ):
                lock_period(period, self.owner)
            Timesheet.objects.filter(pk=sheet.pk).update(status=Timesheet.Status.NEEDS_REVIEW)
        roster_sheet = self.periods[self.week_a][2]
        recover_rostered_times(timesheet_id=roster_sheet.pk, actor=self.owner, payload={
            "assignment_id": assignment.pk, "session_id": session.pk,
            "revision_number": roster_sheet.revisions.latest("revision_number").revision_number,
            "confirmed_worked": True, "reason": "Confirmed with worker",
        })
        session.refresh_from_db()
        self.assertEqual(session.assignment_id, assignment.pk)
        self.assertIn("Confirmed link", session.events.get(event_type="CLOCK_IN").corrections.get().reason)
        for _, period, sheet in self.periods.values():
            revision = build_timesheet(sheet.pk, actor=self.owner)
            approve_timesheet(sheet, self.owner, revision.revision_number)
            lock_period(period, self.owner)

    def test_link_only_replaces_deleted_assignment_and_pays_preserved_punches_on_both_sheets(self):
        sunday, monday = self.week_b - timedelta(days=1), self.week_b
        self.engagement(self.week_a)
        start = self.at(sunday, 23) + timedelta(minutes=20)
        finish = self.at(monday, 5) + timedelta(minutes=10)
        deleted = self.rostered_work(self.week_a, sunday, time(23), time(5), start, finish)
        session = AttendanceSession.objects.get(assignment=deleted)
        events = list(session.events.order_by("pk").values_list("pk", "occurred_at", "source"))
        deleted.delete()
        session.refresh_from_db()
        self.assertIsNone(session.assignment_id)

        roster, _, sheet = self.periods[self.week_b]
        assignment = self.roster_assignment(self.week_b, monday, time(0), time(6))
        roster.status = RosterPeriod.Status.PUBLISHED
        roster.save(update_fields=["status"])
        before = {}
        for _, period, affected in self.periods.values():
            revision = build_timesheet(affected.pk, actor=self.owner)
            self.assertTrue(revision.checks.filter(code="UNLINKED_PAYROLL_CARRYOVER").exists())
            before[period.pk] = revision.revision_number
        detail = serialize_timesheet(sheet, detail=True, user=self.owner)
        day = next(row for row in detail["snapshot"]["days"] if row["session_id"] == session.pk)
        self.assertIsNone(day["assignment_id"])

        request = APIRequestFactory().post("/", {
            "assignment_id": assignment.pk, "session_id": session.pk,
            "revision_number": detail["revision_number"], "mode": "link_only",
            "reason": "Confirmed the replacement assignment",
        }, format="json")
        force_authenticate(request, user=self.owner)
        response = TimesheetRosteredRecoveryView.as_view()(request, pk=sheet.pk)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual([option["assignment_id"] for option in day["attendance_link_options"]], [assignment.pk])
        session.refresh_from_db()
        self.assertEqual(session.assignment_id, assignment.pk)
        self.assertEqual((session.started_at, session.ended_at), (start, finish))
        self.assertEqual(list(session.events.order_by("pk").values_list("pk", "occurred_at", "source")), events)
        timeline = get_effective_session_timeline(session)
        self.assertEqual([row["effective_timestamp"] for row in timeline], [start, finish])
        audit = session.events.get(event_type="CLOCK_IN").corrections.get()
        self.assertEqual(audit.corrected_by_id, self.owner.pk)
        self.assertIn("Confirmed the replacement assignment", audit.reason)
        self.assertIn(str(assignment.pk), audit.reason)
        self.assertEqual(timeline[0]["correction_id"], audit.pk)

        for (_, period, affected), minutes in zip(self.periods.values(), [40, 310]):
            affected.refresh_from_db()
            self.assertFalse(affected.needs_rebuild)
            revision = affected.revisions.latest("revision_number")
            self.assertGreater(revision.revision_number, before[period.pk])
            self.assertFalse(revision.checks.filter(code="UNLINKED_PAYROLL_CARRYOVER").exists())
            approve_timesheet(affected, self.owner, revision.revision_number)
            lock_period(period, self.owner)
            content, _, _ = payroll_csv(period.pk, self.owner)
            rows = [row for row in csv.DictReader(content.splitlines()) if row["assignment_id"] == str(assignment.pk)]
            self.assertEqual([row["worked_minutes"] for row in rows], [str(minutes)])

    def test_timesheet_only_pharmacy_may_create_overlapping_periods(self):
        self.pharmacy.use_chemisttasker_payroll = False
        self.pharmacy.save(update_fields=["use_chemisttasker_payroll"])
        _, period, _ = self.periods[self.week_b]
        monthly = post_period(self.owner, self.pharmacy, self.week_a, period.end_date)
        self.assertEqual(monthly.status_code, 201, monthly.data)
        monthly = TimesheetPeriod.objects.get(pk=monthly.data["id"])
        self.assertEqual(monthly.overlapping_periods().count(), 2)
        # Both overlapping reports lock; neither produces a payroll file.
        for report in (period, monthly):
            ensure_period_timesheets(report)
            for sheet in report.timesheets.all():
                approve_timesheet(sheet, self.owner, build_timesheet(sheet.pk, actor=self.owner).revision_number)
            lock_period(report, self.owner)
            with self.assertRaisesMessage(ValidationError, "Payroll preparation was not enabled"):
                payroll_csv(report.pk, self.owner)

    def lock_report(self, report):
        ensure_period_timesheets(report)
        for sheet in report.timesheets.all():
            approve_timesheet(sheet, self.owner, build_timesheet(sheet.pk, actor=self.owner).revision_number)
        lock_period(report, self.owner)

    def test_switching_payroll_on_preflights_overlaps_and_locked_reports_do_not_dead_end(self):
        self.pharmacy.use_chemisttasker_payroll = False
        self.pharmacy.save(update_fields=["use_chemisttasker_payroll"])
        monthly = post_period(self.owner, self.pharmacy, self.week_a, self.week_b + timedelta(days=6))
        monthly = TimesheetPeriod.objects.get(pk=monthly.data["id"])
        # Preflight: open reports overlap, so payroll stays off and the conflict is named.
        response = set_payroll(self.owner, self.pharmacy, True)
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn(str(monthly.start_date), str(response.data))
        self.pharmacy.refresh_from_db()
        self.assertFalse(self.pharmacy.use_chemisttasker_payroll)
        from organizations.serializers import PharmacySerializer
        from rest_framework.exceptions import ValidationError as DRFValidationError
        profile = PharmacySerializer(instance=self.pharmacy, data={"use_chemisttasker_payroll": True}, partial=True)
        self.assertTrue(profile.is_valid(), profile.errors)
        with self.assertRaises(DRFValidationError) as refused:
            profile.save()
        self.assertIn(str(monthly.start_date), str(refused.exception.detail["use_chemisttasker_payroll"]))
        # Way out: the audited timesheet-only lock of the overlapping report, while payroll is still off.
        self.lock_report(monthly)
        self.assertEqual(set_payroll(self.owner, self.pharmacy, True).status_code, 200)
        # A locked timesheet-only report never pays, so it no longer blocks payroll locks of the weeks it covers.
        for week in (self.week_a, self.week_b):
            self.lock_report(TimesheetPeriod.objects.get(pk=self.periods[week][1].pk))
        # Double-pay protection stays: a payroll-locked week still blocks an overlapping open report.
        legacy = TimesheetPeriod.objects.create(pharmacy=self.pharmacy, start_date=self.week_a,
                                                end_date=self.week_a + timedelta(days=2),
                                                timezone="Australia/Brisbane", created_by=self.owner)
        with self.assertRaisesMessage(ValidationError, "cannot overlap when locking payroll"):
            lock_period(legacy, self.owner)

    def test_overlapping_never_payroll_report_can_be_corrected_without_duplicate_settlement(self):
        self.pharmacy.use_chemisttasker_payroll = False
        self.pharmacy.save(update_fields=["use_chemisttasker_payroll"])
        monthly = post_period(self.owner, self.pharmacy, self.week_a, self.week_b + timedelta(days=6))
        monthly = TimesheetPeriod.objects.get(pk=monthly.data["id"])
        self.lock_report(monthly)
        old_hash = monthly.manifest.manifest_hash
        self.assertEqual(set_payroll(self.owner, self.pharmacy, True).status_code, 200)
        weekly = TimesheetPeriod.objects.get(pk=self.periods[self.week_a][1].pk)
        self.lock_report(weekly)
        payroll_hash = weekly.manifest.manifest_hash
        correction = correct_locked_period(monthly, self.owner, "Correct the reporting record")
        self.assertTrue(correction["report_only"])
        monthly.refresh_from_db()
        self.assertFalse(monthly.payroll_preparation_enabled())
        self.assertFalse(weekly.payroll_overlapping_periods().filter(pk=monthly.pk).exists())
        self.lock_report(monthly)
        monthly.refresh_from_db()
        self.assertEqual(monthly.status, TimesheetPeriod.Status.LOCKED)
        self.assertFalse(monthly.manifest.snapshot["payroll_enabled"])
        self.assertEqual(monthly.manifest.snapshot["payroll_export"], [])
        self.assertEqual(monthly.manifest.snapshot["adjustment"]["supersedes_manifest_hash"], old_hash)
        self.assertEqual(lock_period(monthly, self.owner).manifest_hash, monthly.manifest.manifest_hash)
        weekly.refresh_from_db()
        self.assertEqual(weekly.manifest.manifest_hash, payroll_hash)
        with self.assertRaisesMessage(ValidationError, "Payroll preparation was not enabled"):
            payroll_csv(monthly.pk, self.owner)

    def test_profile_payroll_switch_rechecks_overlaps_when_it_saves(self):
        # Claude A P3-1: a period created between validation and save (a concurrent request) must still refuse it.
        from rest_framework.exceptions import ValidationError as DRFValidationError
        from organizations.serializers import PharmacySerializer
        self.pharmacy.use_chemisttasker_payroll = False
        self.pharmacy.save(update_fields=["use_chemisttasker_payroll"])
        profile = PharmacySerializer(instance=self.pharmacy, data={"use_chemisttasker_payroll": True}, partial=True)
        self.assertTrue(profile.is_valid(), profile.errors)
        post_period(self.owner, self.pharmacy, self.week_a, self.week_b + timedelta(days=6))
        with self.assertRaises(DRFValidationError):
            profile.save()
        self.pharmacy.refresh_from_db()
        self.assertFalse(self.pharmacy.use_chemisttasker_payroll)

    def test_a_payroll_lock_corrected_into_timesheet_only_still_blocks_overlaps(self):
        # Claude A P2-1: payroll lock, switch off, correct and re-lock timesheet-only, switch on: that week was paid once.
        week_a = TimesheetPeriod.objects.get(pk=self.periods[self.week_a][1].pk)
        self.lock_report(week_a)
        self.assertEqual(set_payroll(self.owner, self.pharmacy, False).status_code, 200)
        correct_locked_period(week_a, self.owner, "Fix a typo")
        self.lock_report(TimesheetPeriod.objects.get(pk=week_a.pk))
        self.assertFalse(week_a.manifest.__class__.objects.get(period=week_a).snapshot["payroll_enabled"])
        self.assertEqual(set_payroll(self.owner, self.pharmacy, True).status_code, 200)
        # Only the corrected week overlaps these new reports.
        response = post_period(self.owner, self.pharmacy, self.week_a, self.week_a + timedelta(days=2))
        self.assertEqual(response.status_code, 400, response.data)
        legacy = TimesheetPeriod.objects.create(pharmacy=self.pharmacy, start_date=self.week_a,
                                                end_date=self.week_a + timedelta(days=2),
                                                timezone="Australia/Brisbane", created_by=self.owner)
        with self.assertRaisesMessage(ValidationError, "cannot overlap when locking payroll"):
            self.lock_report(legacy)

    # Owner rule 2026-12-09 (Q5): a missing dated engagement is a waivable warning, never a payroll blocker.
    # This test asserted the old unwaivable blocker; it now asserts the owner's new rule.
    def test_same_period_midnight_uses_dated_engagement_and_flags_missing_terms(self):
        saturday, sunday = self.week_b - timedelta(days=2), self.week_b - timedelta(days=1)
        first_engagement = self.engagement(self.week_a, saturday)
        roster, period, sheet = self.periods[self.week_a]
        assignment = self.rostered_work(
            self.week_a, saturday, time(22), time(6), self.at(saturday, 22), self.at(sunday, 6),
        )
        roster.status = RosterPeriod.Status.PUBLISHED
        roster.save(update_fields=["status"])
        revision = build_timesheet(sheet.pk, actor=self.owner)
        flag = revision.checks.get(code="MISSING_EMPLOYMENT_ENGAGEMENT")
        self.assertEqual((flag.severity, str(flag.work_date)), ("WARNING", str(sunday)))
        self.assertFalse(revision.checks.filter(severity="BLOCKER").exists())
        decide_check(flag, self.owner, TimesheetCheckDecision.Decision.WAIVED, "Agreement is on paper")
        approve_timesheet(sheet, self.owner, revision.revision_number)
        lock_period(period, self.owner)
        content, _, _ = payroll_csv(period.pk, self.owner)
        self.assertEqual(
            [(row["work_date"], row["worked_minutes"], row["employment_engagement_id"])
             for row in csv.DictReader(content.splitlines()) if row["assignment_id"] == str(assignment.pk)],
            [(str(saturday), "120", str(first_engagement.public_id)), (str(sunday), "360", "")],
        )

    def test_former_employee_keeps_the_engagement_dated_for_past_hours(self):
        self.assert_leaver_keeps_engagement(is_active=False)  # removed by a manager: kept, deactivated

    def test_employee_who_quit_keeps_the_engagement_dated_for_past_hours(self):
        self.assert_leaver_keeps_engagement(is_active=False, status=Membership.Status.LEFT)

    def agreement_cutoff_clock(self):
        # Sydney is already on the next date while the Brisbane pharmacy is not.
        pharmacy_day = date(self.monday.year + 1, 1, 10)
        return datetime.combine(pharmacy_day, time(23, 30), tzinfo=ZoneInfo("Australia/Brisbane"))

    def test_leaving_ends_open_agreements_today_and_keeps_them_for_past_hours(self):
        from client_profile.characterization_support import client_for
        saturday = self.week_b - timedelta(days=2)
        roster, period, sheet = self.periods[self.week_a]
        assignment = self.rostered_work(
            self.week_a, saturday, time(9), time(17), self.at(saturday, 9), self.at(saturday, 17),
        )
        roster.status = RosterPeriod.Status.PUBLISHED
        roster.save(update_fields=["status"])
        engagement = self.engagement(self.week_a)  # open-ended: would otherwise cover work after leaving
        local_now = self.agreement_cutoff_clock()
        with timezone.override("Australia/Sydney"), patch("django.utils.timezone.now", return_value=local_now):
            response = client_for(self.worker).post(f"/api/v1/my-memberships/{self.membership.pk}/quit/")
        self.assertEqual(response.status_code, 200, response.content)
        engagement.refresh_from_db()
        self.assertEqual(engagement.effective_to, local_now.date())
        revision = build_timesheet(sheet.pk, actor=self.owner)
        approve_timesheet(sheet, self.owner, revision.revision_number)
        lock_period(period, self.owner)
        content, _, _ = payroll_csv(period.pk, self.owner)
        self.assertEqual(
            [row["employment_engagement_id"] for row in csv.DictReader(content.splitlines())
             if row["assignment_id"] == str(assignment.pk)],
            [str(engagement.public_id)],
        )

    def test_manager_removal_ends_open_agreements_today(self):
        local_now = self.agreement_cutoff_clock()
        engagement = self.engagement(self.week_a)
        later = self.engagement(local_now.date() + timedelta(days=1))  # not started: left as is
        with timezone.override("Australia/Sydney"), patch("django.utils.timezone.now", return_value=local_now):
            self.membership.remove()  # PROTECT keeps the membership, deactivated
        engagement.refresh_from_db(); later.refresh_from_db()
        self.assertEqual((engagement.effective_to, later.effective_to), (local_now.date(), None))

    def test_removal_keeps_agreements_until_the_last_kept_shift(self):
        kept_day = timezone.localdate() + timedelta(days=10)
        self.roster_assignment(self.week_a, kept_day, time(9), time(17))  # work the manager kept at removal
        released = self.roster_assignment(self.week_a, kept_day + timedelta(days=5), time(9), time(17))
        ShiftSlotAssignment.objects.filter(pk=released.pk).update(cover_released_at=timezone.now())  # not kept
        engagement = self.engagement(self.week_a)
        later = self.engagement(kept_day + timedelta(days=30))  # starts after the last day: kept, unused
        self.membership.remove()
        engagement.refresh_from_db(); later.refresh_from_db()
        self.assertEqual((engagement.effective_to, later.effective_to), (kept_day, None))

    def test_removal_keeps_agreements_for_a_kept_shift_dated_only_on_its_slot(self):
        kept_day = timezone.localdate() + timedelta(days=10)
        kept = self.roster_assignment(self.week_a, kept_day, time(9), time(17))
        ShiftSlotAssignment.objects.filter(pk=kept.pk).update(slot_date=None)  # single-date slot row
        engagement = self.engagement(self.week_a)
        self.membership.remove()
        engagement.refresh_from_db()
        self.assertEqual(engagement.effective_to, kept_day)

    def test_removal_keeps_agreements_through_an_overnight_last_shift(self):
        kept_day = timezone.localdate() + timedelta(days=10)
        self.roster_assignment(self.week_a, kept_day, time(22), time(6))  # ends the next morning
        engagement = self.engagement(self.week_a)
        self.membership.remove()
        engagement.refresh_from_db()
        self.assertEqual(engagement.effective_to, kept_day + timedelta(days=1))

    def test_removal_ends_agreements_on_the_pharmacy_local_day(self):
        self.pharmacy.timezone = "Australia/Perth"
        self.pharmacy.save(update_fields=["timezone"])
        engagement = self.engagement(self.week_a)
        # 01:00 in Sydney (server zone) is still the previous evening in Perth.
        sydney_now = datetime(2030, 1, 10, 1, 0, tzinfo=ZoneInfo("Australia/Sydney"))
        with patch("django.utils.timezone.now", return_value=sydney_now):
            self.membership.remove()
        engagement.refresh_from_db()
        self.assertEqual(engagement.effective_to, date(2030, 1, 9))

    def test_manager_deactivation_ends_open_agreements_today(self):
        from client_profile.characterization_support import client_for
        engagement = self.engagement(self.week_a)
        local_now = self.agreement_cutoff_clock()
        with timezone.override("Australia/Sydney"), patch("django.utils.timezone.now", return_value=local_now):
            response = client_for(self.owner).patch(
                f"/api/v1/memberships/{self.membership.pk}/", {"is_active": False, "job_title": "Pharmacist"}, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        engagement.refresh_from_db()
        self.assertEqual(engagement.effective_to, local_now.date())

    def test_manager_edit_that_keeps_the_member_leaves_agreements_open(self):
        from client_profile.characterization_support import client_for
        engagement = self.engagement(self.week_a)
        response = client_for(self.owner).patch(
            f"/api/v1/memberships/{self.membership.pk}/", {"job_title": "Senior Pharmacist"}, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        engagement.refresh_from_db()
        self.assertIsNone(engagement.effective_to)

    def assert_leaver_keeps_engagement(self, **membership_state):
        saturday, sunday = self.week_b - timedelta(days=2), self.week_b - timedelta(days=1)
        engagement = self.engagement(self.week_a, sunday)
        roster, period, sheet = self.periods[self.week_a]
        assignment = self.rostered_work(
            self.week_a, saturday, time(9), time(17), self.at(saturday, 9), self.at(saturday, 17),
        )
        roster.status = RosterPeriod.Status.PUBLISHED
        roster.save(update_fields=["status"])
        for field, value in membership_state.items():
            setattr(self.membership, field, value)
        self.membership.save(update_fields=list(membership_state))
        revision = build_timesheet(sheet.pk, actor=self.owner)
        self.assertFalse(revision.checks.filter(code="MISSING_EMPLOYMENT_ENGAGEMENT").exists())
        approve_timesheet(sheet, self.owner, revision.revision_number)
        lock_period(period, self.owner)
        content, _, _ = payroll_csv(period.pk, self.owner)
        self.assertEqual(
            [(row["work_date"], row["employment_engagement_id"])
             for row in csv.DictReader(content.splitlines()) if row["assignment_id"] == str(assignment.pk)],
            [(str(saturday), str(engagement.public_id))],
        )

    def test_fractional_paid_minutes_are_allocated_once_across_periods(self):
        sunday, monday = self.week_b - timedelta(days=1), self.week_b
        midnight = self.at(monday, 0)
        self.engagement(self.week_a)
        assignment = self.rostered_work(
            self.week_a, sunday, time(23, 59), time(0, 1),
            midnight - timedelta(seconds=45), midnight + timedelta(seconds=45),
        )
        session = AttendanceSession.objects.get(assignment=assignment)
        for kind, moment in (
            ("BREAK_START", midnight - timedelta(seconds=15)),
            ("BREAK_END", midnight + timedelta(seconds=15)),
        ):
            AttendanceEvent.objects.create(
                session=session, event_type=kind, occurred_at=moment, source="QR_KIOSK",
                break_kind="PAID" if kind == "BREAK_START" else "",
            )
        roster = self.periods[self.week_a][0]
        roster.status = RosterPeriod.Status.PUBLISHED
        roster.save(update_fields=["status"])
        self.assertEqual(
            [build_timesheet(sheet.pk, actor=self.owner).worked_minutes for _, _, sheet in self.periods.values()],
            [1, 1],
        )

    def test_leave_overlaps_work_on_carried_day_without_counting_scheduled_leave(self):
        sunday, monday = self.week_b - timedelta(days=1), self.week_b
        self.engagement(self.week_a)
        assignment = self.rostered_work(
            self.week_a, sunday, time(22), time(6), self.at(sunday, 22), self.at(monday, 6),
        )
        roster = self.periods[self.week_a][0]
        roster.status = RosterPeriod.Status.PUBLISHED
        roster.save(update_fields=["status"])
        for start, end in ((4, 5), (6, 7)):
            WorkforceLeaveRequest.objects.create(
                pharmacy=self.pharmacy, user=self.worker, membership=self.membership,
                slot_assignment=assignment, leave_type="SICK", status=WorkforceLeaveRequest.Status.APPROVED,
                start_at=self.at(monday, start), end_at=self.at(monday, end),
            )
        revision = build_timesheet(self.periods[self.week_b][2].pk, actor=self.owner)
        self.assertEqual(revision.approved_leave_minutes, 0)
        self.assertEqual(list(revision.checks.filter(code="WORK_OVERLAPS_APPROVED_LEAVE")
                              .values_list("work_date", flat=True)), [monday])

    def test_carried_row_exports_full_punches_and_clipped_worked_bounds(self):
        sunday, monday = self.week_b - timedelta(days=1), self.week_b
        start, finish = self.at(sunday, 22), self.at(monday, 6)
        self.engagement(self.week_a)
        self.rostered_work(self.week_a, sunday, time(22), time(6), start, finish)
        roster = self.periods[self.week_a][0]
        roster.status = RosterPeriod.Status.PUBLISHED
        roster.save(update_fields=["status"])
        _, period, sheet = self.periods[self.week_b]
        revision = build_timesheet(sheet.pk, actor=self.owner)
        day = revision.snapshot["days"][0]
        self.assertEqual(datetime.fromisoformat(day["actual_start"]), start)
        self.assertEqual(datetime.fromisoformat(day["actual_end"]), finish)
        approve_timesheet(sheet, self.owner, revision.revision_number)
        lock_period(period, self.owner)
        content, _, _ = payroll_csv(period.pk, self.owner)
        row = next(csv.DictReader(content.splitlines()))
        self.assertEqual(datetime.fromisoformat(row["worked_start"]), self.at(monday, 0))
        self.assertEqual(datetime.fromisoformat(row["worked_end"]), finish)
        self.assertEqual(row["actual_start"], day["actual_start"])
        self.assertEqual(row["actual_end"], day["actual_end"])
        self.assertEqual(day["worked_start"], row["worked_start"])

    def test_legacy_locked_overnight_csv_preserves_punches_without_guessing_worked_bounds(self):
        sunday, monday = self.week_b - timedelta(days=1), self.week_b
        start, finish = self.at(sunday, 22), self.at(monday, 6)
        self.engagement(self.week_a)
        self.rostered_work(self.week_a, sunday, time(22), time(6), start, finish)
        roster, period, sheet = self.periods[self.week_a]
        roster.status = RosterPeriod.Status.PUBLISHED
        roster.save(update_fields=["status"])
        revision = build_timesheet(sheet.pk, actor=self.owner)
        approve_timesheet(sheet, self.owner, revision.revision_number)
        manifest = lock_period(period, self.owner)
        day = manifest.snapshot["payroll_export"][0]["days"][0]
        day.pop("worked_start")
        day.pop("worked_end")
        manifest.save(update_fields=["snapshot"])

        content, _, manifest_hash = payroll_csv(period.pk, self.owner)
        row = next(csv.DictReader(content.splitlines()))
        self.assertEqual(manifest_hash, manifest.manifest_hash)
        self.assertEqual(row["actual_start"], day["actual_start"])
        self.assertEqual(row["actual_end"], day["actual_end"])
        self.assertEqual((row["worked_start"], row["worked_end"]), ("", ""))

    def export_both_weeks(self):
        exported = {}
        for week, (_, period, sheet) in self.periods.items():
            revision = build_timesheet(sheet.pk, actor=self.owner)
            approve_timesheet(sheet, self.owner, revision.revision_number)
            lock_period(TimesheetPeriod.objects.get(pk=period.pk), self.owner)
            content, _, digest = payroll_csv(period.pk, self.owner)
            exported[week] = (digest, list(csv.DictReader(content.splitlines())))
        return exported

    def test_correcting_locked_history_pays_each_minute_once_in_the_adjustment_csv(self):
        sunday, monday = self.week_b - timedelta(days=1), self.week_b
        self.engagement(self.week_a)
        overnight = self.rostered_work(self.week_a, sunday, time(22), time(6), self.at(sunday, 22), self.at(monday, 6))
        for roster, _, _ in self.periods.values():
            roster.status = RosterPeriod.Status.PUBLISHED
            roster.save(update_fields=["status"])
        original = self.export_both_weeks()
        paid = lambda exported: [(row["work_date"], int(row["worked_minutes"]))
                                 for _, rows in exported.values() for row in rows]
        self.assertEqual(paid(original), [(str(sunday), 120), (str(monday), 360)])

        # The session touches both locked weeks, so both are reopened on purpose before the punch changes.
        for _, period, _ in self.periods.values():
            correct_locked_period(TimesheetPeriod.objects.get(pk=period.pk), self.owner, "Confirmed late finish")
        clock_out = AttendanceEvent.objects.get(session__assignment=overnight, event_type="CLOCK_OUT")
        create_attendance_correction(self.owner, clock_out.pk, corrected_timestamp=self.at(monday, 7),
                                     reason="Confirmed finish")
        corrected = self.export_both_weeks()

        # Each adjustment file replaces exactly the file it supersedes, so the importer swaps rather than adds.
        for week, (digest, rows) in corrected.items():
            self.assertNotEqual(digest, original[week][0])
            self.assertEqual({row["supersedes_manifest_hash"] for row in rows}, {original[week][0]})
        # 22:00-07:00 = 540 minutes, each worked date exactly once across both current files.
        self.assertEqual(paid(corrected), [(str(sunday), 120), (str(monday), 420)])

    def test_legacy_locked_csv_without_new_columns_re_exports_unchanged(self):
        saturday = self.week_b - timedelta(days=2)
        self.engagement(self.week_a)
        self.rostered_work(self.week_a, saturday, time(9), time(17), self.at(saturday, 9), self.at(saturday, 17))
        roster, period, sheet = self.periods[self.week_a]
        roster.status = RosterPeriod.Status.PUBLISHED
        roster.save(update_fields=["status"])
        approve_timesheet(sheet, self.owner, build_timesheet(sheet.pk, actor=self.owner).revision_number)
        manifest = lock_period(period, self.owner)
        modern, _, _ = payroll_csv(period.pk, self.owner)
        # A manifest locked before the break-split and worked-bound columns existed.
        for day in manifest.snapshot["payroll_export"][0]["days"]:
            for key in ("actual_work_minutes", "recorded_paid_break_minutes", "recorded_unpaid_break_minutes",
                        "planned_paid_break_minutes", "planned_unpaid_break_minutes", "planned_breaks",
                        "worked_start", "worked_end"):
                day.pop(key)
        manifest.save(update_fields=["snapshot"])
        legacy, _, digest = payroll_csv(period.pk, self.owner)
        self.assertEqual(digest, manifest.manifest_hash)
        self.assertEqual(legacy, modern)
        self.assertEqual(payroll_csv(period.pk, self.owner)[0], legacy)

    def test_attendance_correction_overlap_subqueries_are_scoped(self):
        _, period, _ = self.periods[self.week_b]
        start, end, tz = _period_bounds(period)
        overlap_queries = []

        def capture_overlap(execute, sql, params, many, context):
            if '"attendance_attendancecorrection"' in sql and '"corrected_timestamp"' in sql:
                overlap_queries.append(sql)
            return execute(sql, params, many, context)

        with connection.execute_wrapper(capture_overlap):
            _session_rows(self.worker.pk, period, start, end, tz)
            _worker_ids_for_period(period)

        worker_query, period_query = overlap_queries
        # Each query filters the outer session and both correction subqueries by pharmacy.
        self.assertEqual(worker_query.count('"pharmacy_id" = %s'), 3)
        self.assertEqual(period_query.count('"pharmacy_id" = %s'), 3)
        self.assertEqual(worker_query.count('"user_id" = %s'), 3)

    def test_carried_row_routes_recovery_to_fresh_roster_date_sheet(self):
        sunday, monday = self.week_b - timedelta(days=1), self.week_b
        self.engagement(self.week_a)
        assignment = self.rostered_work(
            self.week_a, sunday, time(22), time(6), self.at(sunday, 22), self.at(monday, 5),
        )
        roster, _, roster_sheet = self.periods[self.week_a]
        roster.status = RosterPeriod.Status.PUBLISHED
        roster.save(update_fields=["status"])
        roster_revision = build_timesheet(roster_sheet.pk, actor=self.owner)
        _, _, carried_sheet = self.periods[self.week_b]
        build_timesheet(carried_sheet.pk, actor=self.owner)
        carried_sheet.refresh_from_db()
        detail = serialize_timesheet(carried_sheet, detail=True, user=self.owner)
        day = detail["snapshot"]["days"][0]
        self.assertEqual(day.get("recovery_timesheet_id"), roster_sheet.pk)
        self.assertNotIn(
            "recovery_timesheet_id",
            serialize_timesheet(carried_sheet, detail=True, user=self.worker)["snapshot"]["days"][0],
        )
        recovered = recover_rostered_times(timesheet_id=day["recovery_timesheet_id"], actor=self.owner, payload={
            "assignment_id": assignment.pk, "session_id": day["session_id"],
            "revision_number": roster_revision.revision_number,
            "confirmed_worked": True, "reason": "Confirmed with worker",
        })
        self.assertEqual(recovered["id"], roster_sheet.pk)
        carried_sheet.refresh_from_db()
        self.assertTrue(carried_sheet.needs_rebuild)

    def test_carried_row_has_a_direct_recovery_target_unless_no_period_covers_the_roster_date(self):
        # Owner review item 12: the affected row must never be a dead end.
        sunday, monday = self.week_b - timedelta(days=1), self.week_b
        self.engagement(self.week_a)
        assignment = self.rostered_work(
            self.week_a, sunday, time(22), time(6), self.at(sunday, 22), self.at(monday, 5),
        )
        roster, roster_period, roster_sheet = self.periods[self.week_a]
        roster.status = RosterPeriod.Status.PUBLISHED
        roster.save(update_fields=["status"])
        _, _, carried_sheet = self.periods[self.week_b]

        def carried_day():
            build_timesheet(carried_sheet.pk, actor=self.owner)
            carried_sheet.refresh_from_db()
            return serialize_timesheet(carried_sheet, detail=True, user=self.owner)["snapshot"]["days"][0]

        # The roster-date period exists but this worker's sheet there was never created.
        Timesheet.objects.filter(pk=roster_sheet.pk).delete()
        created = Timesheet.objects.get(pk=carried_day()["recovery_timesheet_id"])
        self.assertEqual((created.period_id, created.user_id), (roster_period.pk, self.worker.pk))
        # Overlapping weekly and monthly timesheet-only reports both cover the roster date.
        self.pharmacy.use_chemisttasker_payroll = False
        self.pharmacy.save(update_fields=["use_chemisttasker_payroll"])
        monthly = TimesheetPeriod.objects.create(
            pharmacy=self.pharmacy, start_date=self.week_a, end_date=self.week_b + timedelta(days=6),
            timezone="Australia/Brisbane", created_by=self.owner,
        )
        ensure_period_timesheets(monthly)
        day = carried_day()
        self.assertEqual(day["recovery_timesheet_id"], created.pk)  # the most specific report
        recovered = recover_rostered_times(timesheet_id=day["recovery_timesheet_id"], actor=self.owner, payload={
            "assignment_id": assignment.pk, "session_id": day["session_id"],
            "revision_number": build_timesheet(created.pk, actor=self.owner).revision_number,
            "confirmed_worked": True, "reason": "Confirmed with worker",
        })
        self.assertEqual(recovered["id"], created.pk)
        # An existing locked sheet must not be advertised as a writable target,
        # nor may a wider open report bypass the locked attendance source.
        TimesheetPeriod.objects.filter(pk=roster_period.pk).update(status=TimesheetPeriod.Status.LOCKED)
        blocked = carried_day()
        self.assertIsNone(blocked["recovery_timesheet_id"])
        self.assertEqual([item["id"] for item in blocked["recovery_blocking_periods"]], [roster_period.pk])
        self.assertEqual(blocked["recovery_roster_date"], str(sunday))
        TimesheetPeriod.objects.filter(pk=roster_period.pk).update(status=TimesheetPeriod.Status.OPEN)
        self.assertEqual(carried_day()["recovery_timesheet_id"], created.pk)
        # No period covers the roster date at all: nothing to open, and the clients explain why.
        Timesheet.objects.filter(period__in=[roster_period, monthly]).delete()
        TimesheetPeriod.objects.filter(pk__in=[roster_period.pk, monthly.pk]).delete()
        self.assertIsNone(carried_day()["recovery_timesheet_id"])
        # Claude A P3-2: a locked covering period gets no new sheet either; the clients' wording covers both cases.
        TimesheetPeriod.objects.create(pharmacy=self.pharmacy, start_date=self.week_a, end_date=self.week_a + timedelta(days=6),
                                       timezone="Australia/Brisbane", created_by=self.owner,
                                       status=TimesheetPeriod.Status.LOCKED)
        self.assertIsNone(carried_day()["recovery_timesheet_id"])

    def test_roster_date_sheet_compares_full_duration_and_break_once(self):
        sunday, monday = self.week_b - timedelta(days=1), self.week_b
        self.engagement(self.week_a)
        assignment = self.rostered_work(
            self.week_a, sunday, time(22), time(6), self.at(sunday, 22), self.at(monday, 6),
        )
        slot = assignment.slot
        slot.planned_break_minutes = 30
        slot.save(update_fields=["planned_break_minutes"])
        session = AttendanceSession.objects.get(assignment=assignment)
        for kind, moment in (
            ("BREAK_START", self.at(monday, 3)),
            ("BREAK_END", self.at(monday, 3) + timedelta(minutes=30)),
        ):
            break_event = AttendanceEvent.objects.create(
                session=session, event_type=kind, occurred_at=moment, source="QR_KIOSK",
            )
        roster = self.periods[self.week_a][0]
        roster.status = RosterPeriod.Status.PUBLISHED
        roster.save(update_fields=["status"])
        codes = ["BREAK_DIFFERS_FROM_PLAN", "DURATION_DIFFERS_FROM_ROSTER"]
        for _, _, sheet in self.periods.values():
            exact = build_timesheet(sheet.pk, actor=self.owner)
            with self.subTest(sheet=sheet.pk, evidence="exact"):
                self.assertFalse(exact.checks.filter(code__in=codes).exists())
        create_attendance_correction(
            self.owner, break_event.pk, corrected_timestamp=self.at(monday, 3) + timedelta(minutes=15),
            reason="Confirmed shorter break",
        )
        origin = build_timesheet(self.periods[self.week_a][2].pk, actor=self.owner)
        carryover = build_timesheet(self.periods[self.week_b][2].pk, actor=self.owner)
        self.assertCountEqual(origin.checks.filter(code__in=codes).values_list("code", "work_date"),
                              [(code, sunday) for code in codes])
        self.assertFalse(carryover.checks.filter(code__in=codes).exists())

    def test_spring_forward_uses_elapsed_time_for_roster_and_payroll(self):
        self.tz = ZoneInfo("Australia/Sydney")
        self.pharmacy.timezone = self.tz.key
        self.pharmacy.save(update_fields=["timezone"])
        saturday = datetime(2025, 10, 4).date()
        sunday = saturday + timedelta(days=1)
        week = saturday - timedelta(days=saturday.weekday())
        self.engagement(week)
        roster = RosterPeriod.objects.create(pharmacy=self.pharmacy, week_start=week, created_by=self.owner)
        period = TimesheetPeriod.objects.create(
            pharmacy=self.pharmacy, start_date=week, end_date=sunday, created_by=self.owner,
        )
        sheet = Timesheet.objects.create(period=period, user=self.worker, membership=self.membership)
        self.periods[week] = (roster, period, sheet)
        self.rostered_work(week, saturday, time(22), time(6), self.at(saturday, 22), self.at(sunday, 6))
        roster.status = RosterPeriod.Status.PUBLISHED
        roster.save(update_fields=["status"])
        revision = build_timesheet(sheet.pk, actor=self.owner)
        self.assertEqual([row["worked_minutes"] for row in revision.snapshot["days"]], [120, 300])
        self.assertEqual(revision.rostered_minutes, 420)
        self.assertFalse(revision.checks.filter(code="DURATION_DIFFERS_FROM_ROSTER").exists())

    def test_overnight_shift_across_the_period_boundary_exports_every_worked_minute(self):
        sunday, monday = self.week_b - timedelta(days=1), self.week_b
        engagements = [
            EmploymentEngagement.objects.create(
                membership=self.membership, effective_from=start, effective_to=end,
                role="PHARMACIST", employment_type="FULL_TIME", pay_basis="ABOVE_AWARD",
                rate_weekday=50, rate_saturday=60, rate_sunday=70, rate_public_holiday=100,
                created_by=self.owner, updated_by=self.owner,
            )
            for start, end in ((self.week_a, sunday), (monday, None))
        ]
        overnight = self.rostered_work(self.week_a, sunday, time(22), time(6), self.at(sunday, 22), self.at(monday, 6))
        # Ordinary week-B work so week B produces its own payroll export.
        tuesday = self.week_b + timedelta(days=1)
        self.rostered_work(self.week_b, tuesday, time(8), time(16), self.at(tuesday, 8), self.at(tuesday, 16))
        for roster, _, _ in self.periods.values():
            roster.status = RosterPeriod.Status.PUBLISHED
            roster.save(update_fields=["status"])

        exported = []
        for _, period, timesheet in self.periods.values():
            revision = build_timesheet(timesheet.pk, actor=self.owner)
            self.assertEqual(revision.rostered_minutes, 480)
            timesheet.refresh_from_db()
            approve_timesheet(timesheet, self.owner, revision.revision_number)
            lock_period(period, self.owner)
            content, _, _ = payroll_csv(period.pk, self.owner)
            exported += [row for row in csv.DictReader(content.splitlines())
                         if row["assignment_id"] == str(overnight.pk)]

        # 22:00-24:00 belongs to week A and 00:00-06:00 to week B: 480 minutes in total, none dropped.
        self.assertEqual(sum(int(row["worked_minutes"]) for row in exported), 480, exported)
        self.assertEqual(
            [(row["period_start"], row["work_date"], int(row["worked_minutes"]), row["employment_engagement_id"])
             for row in exported],
            [(self.week_a.isoformat(), sunday.isoformat(), 120, str(engagements[0].public_id)),
             (self.week_b.isoformat(), monday.isoformat(), 360, str(engagements[1].public_id))],
        )

    def test_payroll_rollout_requires_fresh_approval_before_exporting_both_periods(self):
        sunday, monday = self.week_b - timedelta(days=1), self.week_b
        EmploymentEngagement.objects.create(
            membership=self.membership, effective_from=self.week_a,
            role="PHARMACIST", employment_type="FULL_TIME", pay_basis="ABOVE_AWARD",
            rate_weekday=50, rate_saturday=60, rate_sunday=70, rate_public_holiday=100,
            created_by=self.owner, updated_by=self.owner,
        )
        overnight = self.rostered_work(
            self.week_a, sunday, time(22), time(6), self.at(sunday, 22), self.at(monday, 6),
        )
        for roster, _, _ in self.periods.values():
            roster.status = RosterPeriod.Status.PUBLISHED
            roster.save(update_fields=["status"])

        old_revisions = {}
        for _, period, sheet in self.periods.values():
            approved = build_timesheet(sheet.pk, actor=self.owner)
            approve_timesheet(sheet, self.owner, approved.revision_number)
            # The persisted pre-rollout shape has no payroll projection version.
            # Keep the approved revision and attendance evidence; only model that missing marker.
            legacy_snapshot = dict(approved.snapshot)
            del legacy_snapshot["payroll_projection_version"]
            type(approved).objects.filter(pk=approved.pk).update(snapshot=legacy_snapshot)
            old_revisions[period.pk] = approved.revision_number

        api = APIClient()
        api.force_authenticate(user=self.owner)
        prefix = "/api/v1/workforce"
        exported = []
        for _, period, sheet in self.periods.values():
            period_url = f"{prefix}/timesheet-periods/{period.pk}"
            sheet_url = f"{prefix}/timesheets/{sheet.pk}"
            old_revision = old_revisions[period.pk]

            stale_lock = api.post(f"{period_url}/lock/", {}, format="json")
            self.assertEqual(stale_lock.status_code, 400, stale_lock.data)
            self.assertIn("Recalculate and review", str(stale_lock.data))
            period.refresh_from_db()
            self.assertNotEqual(period.status, TimesheetPeriod.Status.LOCKED)

            refresh = api.post(f"{period_url}/recalculate/", {"sync": True}, format="json")
            self.assertEqual(refresh.status_code, 200, refresh.data)
            detail = api.get(f"{sheet_url}/")
            self.assertEqual(detail.status_code, 200, detail.data)
            new_revision = detail.data["revision_number"]
            self.assertGreater(new_revision, old_revision)
            self.assertEqual(detail.data["status"], Timesheet.Status.REOPENED)

            unapproved_lock = api.post(f"{period_url}/lock/", {}, format="json")
            self.assertEqual(unapproved_lock.status_code, 400, unapproved_lock.data)
            self.assertIn("UNAPPROVED_TIMESHEETS", str(unapproved_lock.data))
            stale_approval = api.post(
                f"{sheet_url}/approve-time/", {"revision_number": old_revision}, format="json",
            )
            self.assertEqual(stale_approval.status_code, 400, stale_approval.data)

            api.force_authenticate(user=self.worker)
            refused = api.post(
                f"{sheet_url}/approve-time/", {"revision_number": new_revision}, format="json",
            )
            self.assertEqual(refused.status_code, 403, refused.data)
            api.force_authenticate(user=self.owner)
            approval = api.post(
                f"{sheet_url}/approve-time/", {"revision_number": new_revision}, format="json",
            )
            self.assertEqual(approval.status_code, 200, approval.data)
            self.assertEqual(approval.data["status"], Timesheet.Status.APPROVED)
            lock = api.post(f"{period_url}/lock/", {}, format="json")
            self.assertEqual(lock.status_code, 200, lock.data)
            self.assertEqual(lock.data["status"], "LOCKED")

            payroll = api.get(f"{period_url}/payroll-export/")
            self.assertEqual(payroll.status_code, 200)
            self.assertIn("text/csv", payroll["Content-Type"])
            repeated = api.get(f"{period_url}/payroll-export/")
            self.assertEqual(repeated.status_code, 200)
            self.assertEqual(repeated.content, payroll.content)
            exported.extend(
                (row["work_date"], int(row["worked_minutes"]))
                for row in csv.DictReader(payroll.content.decode().splitlines())
                if row["assignment_id"] == str(overnight.pk)
            )

        self.assertEqual(exported, [(sunday.isoformat(), 120), (monday.isoformat(), 360)])
