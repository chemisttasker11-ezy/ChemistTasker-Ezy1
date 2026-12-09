"""An overnight payroll shift that crosses a timesheet period boundary is paid in full."""
import csv
from datetime import datetime, time, timedelta

from django.test import TestCase

from attendance.models import AttendanceEvent, AttendanceSession
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment
from workforce.models import EmploymentEngagement, RosterPeriod, Timesheet, TimesheetPeriod
from workforce.payroll_export import payroll_csv
from workforce.tests.test_rostered_corrections import WorkforceRosteredCorrectionFixture
from workforce.timesheet_builder import build_timesheet
from workforce.timesheet_transitions import approve_timesheet, lock_period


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

    def rostered_work(self, week, work_date, start, end, started_at, ended_at):
        roster = self.periods[week][0]
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, dedicated_user=self.worker,
                                     role_needed="PHARMACIST", employment_type="FULL_TIME",
                                     min_hourly_rate=50, max_hourly_rate=50)
        slot = ShiftSlot.objects.create(shift=shift, date=work_date, start_time=start, end_time=end,
                                        planned_break_minutes=0, roster_period=roster)
        assignment = ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=work_date, user=self.worker,
                                                        is_rostered=True, settlement_channel="PAYROLL")
        session = AttendanceSession.objects.create(pharmacy=self.pharmacy, user=self.worker, assignment=assignment,
                                                   source_membership=self.membership,
                                                   started_at=started_at, ended_at=ended_at)
        for kind, moment in ((AttendanceEvent.EventType.CLOCK_IN, started_at),
                             (AttendanceEvent.EventType.CLOCK_OUT, ended_at)):
            AttendanceEvent.objects.create(session=session, event_type=kind, occurred_at=moment,
                                           source=AttendanceEvent.Source.QR_KIOSK)
        return assignment

    def at(self, day, hour):
        return datetime.combine(day, time(hour), tzinfo=self.tz)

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
