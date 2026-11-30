from datetime import timedelta
import uuid

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.test import TestCase

from client_profile.models import Organization, OwnerOnboarding, Pharmacy
from workforce.models import RosterPeriod
from workforce.models import RosterOperation, RosterRevisionState
from workforce.roster.revisions import (
    get_revision_state,
    publish_period_command,
    validate_revision,
    warning_key,
)


class RosterRevisionTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.owner = User.objects.create(username="roster_owner", email="roster-owner@example.invalid", role="OWNER")
        org = Organization.objects.create(name="Roster Test Org")
        profile = OwnerOnboarding.objects.create(user=self.owner, role="PHARMACIST", phone_number="0400000001", organization=org)
        self.pharmacy = Pharmacy.objects.create(name="Roster Test Pharmacy", owner=profile, organization=org, timezone="Australia/Brisbane")
        today = __import__("datetime").date.today()
        monday = today - timedelta(days=today.weekday())
        self.period = RosterPeriod.objects.create(pharmacy=self.pharmacy, week_start=monday, created_by=self.owner)

    def test_stale_revision_is_rejected(self):
        state = get_revision_state(self.period)
        state.draft_revision = 4
        state.save(update_fields=["draft_revision"])
        with self.assertRaises(ValidationError):
            validate_revision(self.period, 3)

    def test_warning_key_is_deterministic(self):
        warning = {"type": "AVAILABILITY_CONFLICT", "assignment_id": 9, "user_id": 7, "date": "2026-09-17"}
        self.assertEqual(warning_key(warning), warning_key(dict(warning)))

    def test_publish_operation_is_idempotent_for_same_request(self):
        state = get_revision_state(self.period)
        operation_id = str(uuid.uuid4())
        first = publish_period_command(
            user=self.owner,
            period=self.period,
            expected_revision=state.draft_revision,
            operation_id=operation_id,
            acknowledged_warning_keys=[],
        )
        second = publish_period_command(
            user=self.owner,
            period=self.period,
            expected_revision=state.draft_revision,
            operation_id=operation_id,
            acknowledged_warning_keys=[],
        )
        self.assertEqual(first, second)
        self.assertEqual(RosterOperation.objects.filter(operation_id=operation_id).count(), 1)

    def coverage_with_assignment(self, start, end, *, leave_windows=()):
        from datetime import datetime, time
        from zoneinfo import ZoneInfo
        from client_profile.models import Shift, ShiftSlot, ShiftSlotAssignment
        from workforce.models import CoverageRequirement, WorkforceLeaveRequest
        from workforce.roster.revisions import _coverage_for_week

        CoverageRequirement.objects.create(pharmacy=self.pharmacy, weekday=0, start_time=time(9), end_time=time(17),
                                           role="PHARMACIST", minimum_staff=1)
        worker = get_user_model().objects.create(username="cover_omar", email="omar@example.invalid", role="PHARMACIST")
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed="PHARMACIST")
        slot = ShiftSlot.objects.create(shift=shift, date=self.period.week_start, start_time=start, end_time=end)
        assignment = ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date, user=worker)
        for leave_start, leave_end, status in leave_windows:
            WorkforceLeaveRequest.objects.create(
                user=worker, pharmacy=self.pharmacy, leave_type="ANNUAL", status=status,
                start_at=datetime.combine(slot.date, leave_start, tzinfo=ZoneInfo("Australia/Brisbane")),
                end_at=datetime.combine(slot.date, leave_end, tzinfo=ZoneInfo("Australia/Brisbane")),
            )
        row = _coverage_for_week(self.pharmacy, self.period.week_start, [assignment])[0]
        assignment.refresh_from_db()
        self.assertEqual(assignment.user_id, worker.pk)
        self.assertEqual(assignment.slot_id, slot.pk)
        return row

    def test_partly_staffed_requirement_is_not_covered(self):
        # C027-N2: one hour of a pharmacist does not cover a 09:00-17:00 requirement.
        from datetime import time
        row = self.coverage_with_assignment(time(9), time(10))
        self.assertEqual((row["is_covered"], row["shortfall"]), (False, 1))

    def test_fully_staffed_requirement_is_covered(self):
        from datetime import time
        row = self.coverage_with_assignment(time(8), time(18))
        self.assertEqual((row["is_covered"], row["shortfall"], row["scheduled_staff"]), (True, 0, 1))

    def test_approved_partial_leave_creates_coverage_shortfall_without_reassignment(self):
        from datetime import time
        row = self.coverage_with_assignment(time(8), time(18), leave_windows=[
            (time(12), time(13), "APPROVED"),
        ])
        self.assertEqual((row["is_covered"], row["shortfall"], row["scheduled_staff"]), (False, 1, 0))
        self.assertEqual(len(row["assignment_ids"]), 1, "Split work segments must not duplicate the assignment")

    def test_full_approved_leave_is_not_available_staff(self):
        from datetime import time
        row = self.coverage_with_assignment(time(8), time(18), leave_windows=[
            (time(8), time(18), "APPROVED"),
        ])
        self.assertEqual((row["is_covered"], row["scheduled_staff"]), (False, 0))
        self.assertEqual(row["assignment_ids"], [])

    def test_pending_and_adjacent_approved_leave_do_not_reduce_coverage(self):
        from datetime import time
        row = self.coverage_with_assignment(time(8), time(18), leave_windows=[
            (time(8), time(9), "APPROVED"),
            (time(12), time(13), "PENDING"),
            (time(17), time(18), "APPROVED"),
        ])
        self.assertEqual((row["is_covered"], row["scheduled_staff"]), (True, 1))

    def make_coverage_assignment(self, work_date, start, end, *, worker=None, is_rostered=True):
        from client_profile.models import Shift, ShiftSlot, ShiftSlotAssignment

        if worker is None:
            worker = get_user_model().objects.create(
                username="overnight_worker", email="overnight@example.invalid", role="PHARMACIST",
            )
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed="PHARMACIST")
        slot = ShiftSlot.objects.create(shift=shift, date=work_date, start_time=start, end_time=end)
        return ShiftSlotAssignment.objects.create(
            shift=shift, slot=slot, slot_date=work_date, user=worker, is_rostered=is_rostered,
        )

    def test_overnight_assignment_covers_following_day_without_becoming_a_new_assignment(self):
        from datetime import time
        from workforce.models import CoverageRequirement
        from workforce.roster.revisions import _coverage_for_week

        CoverageRequirement.objects.create(
            pharmacy=self.pharmacy, weekday=1, start_time=time(0), end_time=time(2),
            role="PHARMACIST", minimum_staff=1,
        )
        assignment = self.make_coverage_assignment(self.period.week_start, time(22), time(2))
        row = _coverage_for_week(self.pharmacy, self.period.week_start, [assignment])[0]
        self.assertEqual((row["is_covered"], row["scheduled_staff"]), (True, 1))
        self.assertEqual(row["assignment_ids"], [assignment.pk])
        assignment.refresh_from_db()
        self.assertEqual(assignment.slot_date, self.period.week_start)

    def test_prior_week_overnight_coverage_and_approved_leave_without_summary_leak(self):
        from datetime import datetime, time
        from zoneinfo import ZoneInfo
        from workforce.models import CoverageRequirement, WorkforceLeaveRequest
        from workforce.roster.revisions import serialize_workspace

        monday = self.period.week_start
        CoverageRequirement.objects.create(
            pharmacy=self.pharmacy, weekday=0, start_time=time(0), end_time=time(2),
            role="PHARMACIST", minimum_staff=1,
        )
        assignment = self.make_coverage_assignment(monday - timedelta(days=1), time(22), time(2))
        workspace = serialize_workspace(self.pharmacy, monday)
        self.assertEqual(workspace["summary"]["shift_count"], 0)
        self.assertEqual(workspace["summary"]["staff_count"], 0)
        self.assertTrue(workspace["coverage_view"][0]["is_covered"])
        self.assertEqual(workspace["coverage_view"][0]["assignment_ids"], [assignment.pk])

        WorkforceLeaveRequest.objects.create(
            user=assignment.user, pharmacy=self.pharmacy, leave_type="ANNUAL", status="APPROVED",
            start_at=datetime.combine(monday, time(0, 30), tzinfo=ZoneInfo("Australia/Brisbane")),
            end_at=datetime.combine(monday, time(1), tzinfo=ZoneInfo("Australia/Brisbane")),
        )
        workspace = serialize_workspace(self.pharmacy, monday)
        self.assertFalse(workspace["coverage_view"][0]["is_covered"])
        self.assertEqual(workspace["coverage_view"][0]["scheduled_staff"], 0)
        self.assertEqual(workspace["coverage_view"][0]["assignment_ids"], [assignment.pk])
        assignment.refresh_from_db()
        self.assertEqual(assignment.slot_date, monday - timedelta(days=1))

    def test_overnight_requirement_can_use_next_week_but_not_posted_booking(self):
        from datetime import time
        from workforce.models import CoverageRequirement
        from workforce.roster.revisions import serialize_workspace

        monday = self.period.week_start
        CoverageRequirement.objects.create(
            pharmacy=self.pharmacy, weekday=6, start_time=time(22), end_time=time(2),
            role="PHARMACIST", minimum_staff=1,
        )
        first = self.make_coverage_assignment(monday + timedelta(days=6), time(22), time(0))
        second = self.make_coverage_assignment(
            monday + timedelta(days=7), time(0), time(2), worker=first.user, is_rostered=False,
        )
        workspace = serialize_workspace(self.pharmacy, monday)
        self.assertFalse(workspace["coverage_view"][0]["is_covered"])
        self.assertEqual(workspace["coverage_view"][0]["assignment_ids"], [first.pk])
        # Use a real internal roster assignment rather than treating a posted booking as roster cover.
        worker = get_user_model().objects.create(
            username="next_week_worker", email="next-week@example.invalid", role="PHARMACIST",
        )
        third = self.make_coverage_assignment(
            monday + timedelta(days=7), time(0), time(2), worker=worker,
        )
        workspace = serialize_workspace(self.pharmacy, monday)
        self.assertTrue(workspace["coverage_view"][0]["is_covered"])
        self.assertCountEqual(workspace["coverage_view"][0]["assignment_ids"], [first.pk, third.pk])
        self.assertEqual(workspace["summary"]["shift_count"], 1)
        second.refresh_from_db()
        self.assertFalse(second.is_rostered)

    def test_overlapping_assignments_for_same_worker_do_not_double_count_staffing(self):
        from datetime import time
        from workforce.models import CoverageRequirement
        from workforce.roster.revisions import _coverage_for_week

        monday = self.period.week_start
        CoverageRequirement.objects.create(
            pharmacy=self.pharmacy, weekday=0, start_time=time(9), end_time=time(10),
            role="PHARMACIST", minimum_staff=2,
        )
        first = self.make_coverage_assignment(monday, time(8), time(11))
        second = self.make_coverage_assignment(monday, time(9), time(12), worker=first.user)
        row = _coverage_for_week(self.pharmacy, monday, [first, second])[0]
        self.assertEqual((row["scheduled_staff"], row["shortfall"]), (1, 1))
        self.assertFalse(row["is_covered"])
        worker = get_user_model().objects.create(
            username="independent_worker", email="independent@example.invalid", role="PHARMACIST",
        )
        third = self.make_coverage_assignment(monday, time(9), time(10), worker=worker)
        row = _coverage_for_week(self.pharmacy, monday, [first, second, third])[0]
        self.assertEqual((row["scheduled_staff"], row["shortfall"]), (2, 0))
        self.assertTrue(row["is_covered"])
