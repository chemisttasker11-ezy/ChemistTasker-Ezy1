from datetime import datetime, time, timedelta
from importlib import import_module
from queue import Queue
from threading import Barrier, Thread, local
from unittest import skipUnless
from unittest.mock import Mock, patch
from zoneinfo import ZoneInfo

from django.apps import apps
from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import close_old_connections, connection
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from client_profile.models import (
    LeaveRequest,
    Membership,
    Organization,
    OwnerOnboarding,
    Pharmacy,
    PharmacyAdmin,
    Shift,
    ShiftSlot,
    ShiftSlotAssignment,
)
from workforce.models import RosterPeriod
from attendance.models import AttendanceEvent, AttendanceSession
from workforce.attendance_edits import append_missing_punch
from workforce.leave_service import create_leave, decide_leave
from workforce.models import (
    EmploymentEngagement, ManagerAttendanceEventAudit, Timesheet, TimesheetCheckDecision,
    TimesheetPeriod, WorkforceLeaveRequest,
)
from workforce.tests.leave_classification_support import classification_balance_token
from workforce.timesheets import build_timesheet, decide_check
from workforce.views import WorkforceLeaveListCreateView
from shifts.leave import LeaveRequestViewSet
from workforce.roster.validation import worker_issues
from users.models import OrganizationMembership


def create_dated_payroll_engagement(membership, start, actor):
    return EmploymentEngagement.objects.create(
        membership=membership, effective_from=start, role=membership.role,
        employment_type=membership.employment_type, pay_basis="ABOVE_AWARD",
        rate_weekday=50, rate_saturday=60, rate_sunday=70, rate_public_holiday=100,
        created_by=actor, updated_by=actor,
    )


class TimesheetProjectionTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.owner = User.objects.create(username="wf_owner", email="wf-owner@example.invalid", role="OWNER")
        self.worker = User.objects.create(username="wf_worker", email="wf-worker@example.invalid", role="PHARMACIST", first_name="Test", last_name="Pharmacist")
        org = Organization.objects.create(name="WF Test Org")
        profile = OwnerOnboarding.objects.create(user=self.owner, role="PHARMACIST", phone_number="0400000000", organization=org)
        self.pharmacy = Pharmacy.objects.create(name="WF Test Pharmacy", owner=profile, organization=org, timezone="Australia/Brisbane")
        self.membership = Membership.objects.create(
            user=self.worker, pharmacy=self.pharmacy, role="PHARMACIST",
            employment_type="FULL_TIME", status=Membership.Status.ACCEPTED, is_active=True,
        )
        self.work_date = datetime.now(ZoneInfo("Australia/Brisbane")).date()
        monday = self.work_date - timedelta(days=self.work_date.weekday())
        self.roster_period = RosterPeriod.objects.create(
            pharmacy=self.pharmacy, week_start=monday, status=RosterPeriod.Status.DRAFT, created_by=self.owner,
        )
        shift = Shift.objects.create(
            pharmacy=self.pharmacy, created_by=self.owner, dedicated_user=self.worker,
            role_needed="PHARMACIST", employment_type="FULL_TIME", min_hourly_rate=50, max_hourly_rate=50,
        )
        slot = ShiftSlot.objects.create(
            shift=shift, date=self.work_date, start_time=time(8, 0), end_time=time(16, 0), planned_break_minutes=30,
            roster_period=self.roster_period,
        )
        self.assignment = ShiftSlotAssignment.objects.create(
            shift=shift, slot=slot, slot_date=self.work_date, user=self.worker, is_rostered=True,
            engagement_kind='STAFF_EMPLOYMENT', settlement_channel='TIMESHEET_ONLY',
            payment_preference_snapshot='TFN',
        )
        self.roster_period.status = RosterPeriod.Status.PUBLISHED
        self.roster_period.save(update_fields=["status"])
        tz = ZoneInfo("Australia/Brisbane")
        start = datetime.combine(self.work_date, time(8, 9), tzinfo=tz)
        break_start = datetime.combine(self.work_date, time(12, 0), tzinfo=tz)
        break_end = datetime.combine(self.work_date, time(12, 30), tzinfo=tz)
        end = datetime.combine(self.work_date, time(16, 0), tzinfo=tz)
        self.session = AttendanceSession.objects.create(
            pharmacy=self.pharmacy, user=self.worker, assignment=self.assignment,
            source_membership=self.membership, started_at=start, ended_at=end,
        )
        for event_type, occurred_at in [
            (AttendanceEvent.EventType.CLOCK_IN, start),
            (AttendanceEvent.EventType.BREAK_START, break_start),
            (AttendanceEvent.EventType.BREAK_END, break_end),
            (AttendanceEvent.EventType.CLOCK_OUT, end),
        ]:
            AttendanceEvent.objects.create(
                session=self.session,
                event_type=event_type,
                occurred_at=occurred_at,
                source=AttendanceEvent.Source.QR_KIOSK,
            )
        self.period = TimesheetPeriod.objects.create(
            pharmacy=self.pharmacy, start_date=monday, end_date=monday + timedelta(days=6),
            timezone="Australia/Brisbane", created_by=self.owner,
        )
        self.timesheet = Timesheet.objects.create(period=self.period, user=self.worker, membership=self.membership)

    def test_unrevised_detail_keeps_period_scope_and_has_empty_sections(self):
        from workforce.timesheet_serialization import serialize_timesheet

        detail = serialize_timesheet(self.timesheet, detail=True, user=self.worker)
        self.assertIsNone(detail["snapshot"])
        self.assertEqual(detail["checks"], [])
        self.assertEqual(detail["comments"], [])
        self.assertEqual(detail["pharmacy"]["id"], self.pharmacy.pk)
        self.assertEqual(detail["period_status"], TimesheetPeriod.Status.OPEN)
        self.assertEqual(detail["period_timezone"], "Australia/Brisbane")
        self.assertIsNone(detail["revision_number"])

        self.period.status = TimesheetPeriod.Status.LOCKED
        self.period.save(update_fields=["status"])
        locked = serialize_timesheet(self.timesheet, detail=True, user=self.worker)
        self.assertEqual(locked["period_status"], TimesheetPeriod.Status.LOCKED)
        self.assertIsNone(locked["snapshot"])

    def test_check_decisions_respect_period_freeze_and_current_revision(self):
        from workforce.models import TimesheetCheck

        revision = build_timesheet(self.timesheet.pk, actor=self.owner, force=True)
        check = TimesheetCheck.objects.create(
            revision=revision, identity_key="mobile:noncritical:warning",
            code="MINOR_VARIANCE", severity=TimesheetCheck.Severity.WARNING,
            message="Review variance", details={},
        )

        self.period.status = TimesheetPeriod.Status.LOCKED
        self.period.save(update_fields=["status"])
        with self.assertRaisesMessage(ValidationError, "Locked periods"):
            decide_check(check, self.owner, TimesheetCheckDecision.Decision.RESOLVED, "Reviewed")

        self.period.status = TimesheetPeriod.Status.OPEN
        self.period.save(update_fields=["status"])
        decision = decide_check(check, self.owner, TimesheetCheckDecision.Decision.RESOLVED, "Reviewed")
        self.assertEqual(decision.timesheet_check_id, check.pk)

        build_timesheet(self.timesheet.pk, actor=self.owner, force=True)
        with self.assertRaisesMessage(ValidationError, "earlier revision"):
            decide_check(check, self.owner, TimesheetCheckDecision.Decision.RESOLVED, "Stale review")

    def test_shift_linked_leave_writes_only_canonical_workforce_record(self):
        row = create_leave(
            self.worker,
            {
                "slot_assignment": self.assignment.pk,
                "leave_type": "ANNUAL",
                "note": "Roster leave",
            },
        )
        self.assertEqual(row.slot_assignment_id, self.assignment.pk)
        self.assertEqual(row.membership_id, self.membership.pk)
        self.assertEqual(row.pharmacy_id, self.pharmacy.pk)
        self.assertEqual(row.user_id, self.worker.pk)
        self.assertEqual(row.start_at.astimezone(ZoneInfo("Australia/Brisbane")).time(), time(8, 0))
        self.assertEqual(row.end_at.astimezone(ZoneInfo("Australia/Brisbane")).time(), time(16, 0))
        self.assertEqual(LeaveRequest.objects.count(), 0)

    def test_compatibility_leave_list_honours_admin_scope(self):
        leave = create_leave(self.worker, {
            "slot_assignment": self.assignment.pk, "leave_type": "ANNUAL",
        })
        manager = get_user_model().objects.create(
            username="wf_scoped_admin", email="wf-scoped-admin@example.invalid", role="PHARMACIST",
        )
        assignment = PharmacyAdmin.objects.create(
            user=manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER,
        )
        view = LeaveRequestViewSet.as_view({"get": "list"})
        request = APIRequestFactory().get("/api/v1/leave-requests/")
        force_authenticate(request, user=manager)
        self.assertEqual(view(request).data, [])

        assignment.is_active = False
        assignment.save(update_fields=["is_active"])
        scoped = OrganizationMembership.objects.create(
            user=manager, organization=self.pharmacy.organization,
            role="REGION_ADMIN", admin_level="ROSTER_MANAGER",
            region="Brisbane", job_title="Regional Lead",
        )
        scoped.pharmacies.add(self.pharmacy)
        request = APIRequestFactory().get("/api/v1/leave-requests/")
        force_authenticate(request, user=manager)
        self.assertEqual([row["id"] for row in view(request).data], [leave.pk])

        scoped.pharmacies.clear()
        request = APIRequestFactory().get("/api/v1/leave-requests/")
        force_authenticate(request, user=manager)
        self.assertEqual(view(request).data, [])

    def test_canonical_approved_leave_blocks_roster_eligibility(self):
        self.member = self.membership
        EmploymentEngagement.objects.create(membership=self.member, employment_type='FULL_TIME',
            effective_from=self.work_date - timedelta(days=1), role='PHARMACIST',
            pay_basis='ABOVE_AWARD', rate_weekday='50', rate_saturday='60',
            rate_sunday='70', rate_public_holiday='100', created_by=self.owner, updated_by=self.owner)
        leave = create_leave(self.worker, {
            "slot_assignment": self.assignment.pk, "leave_type": "ANNUAL",
        })
        from workforce.leave_staffing import staffing_preview
        choices = [{"assignment_id": row["assignment_id"], "start_at": row["start_at"],
                    "end_at": row["end_at"], "action": "KEEP"} for row in staffing_preview(leave)]
        with self.assertRaises(ValidationError) as refused:
            decide_leave(self.owner, leave.pk, "APPROVED", staffing_decisions=choices)
        self.assertEqual(refused.exception.code, 'LEAVE_BALANCE_SOURCE_REQUIRED')
        leave.refresh_from_db()
        self.assertEqual((leave.status, leave.staffing_decisions), ('PENDING', []))
        decide_leave(self.owner, leave.pk, "APPROVED", staffing_decisions=choices,
                     balance_token=classification_balance_token(self, leave))
        errors, _warnings = worker_issues(
            self.pharmacy, self.worker, self.work_date,
            time(8, 0), time(16, 0), "PHARMACIST",
            exclude_assignment_id=self.assignment.pk,
        )
        self.assertIn("APPROVED_LEAVE_CONFLICT", {error["type"] for error in errors})

    def test_dated_leave_marks_existing_assignment_and_preserves_its_identity(self):
        from workforce.leave_service import assignment_interval, leave_for_assignment
        from workforce.roster.serializers import RosterAssignmentSerializer

        start, end = assignment_interval(self.assignment)
        leave = WorkforceLeaveRequest.objects.create(
            user=self.worker, pharmacy=self.pharmacy, membership=self.membership,
            start_at=start - timedelta(minutes=30), end_at=end,
            leave_type="ANNUAL", status=WorkforceLeaveRequest.Status.APPROVED,
        )
        self.assertEqual(leave_for_assignment(self.assignment).pk, leave.pk)
        self.assertEqual(RosterAssignmentSerializer().get_leave_request(self.assignment)["status"], "APPROVED")
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.user_id, self.worker.pk)
        leave.start_at, leave.end_at = end, end + timedelta(hours=1)
        leave.save(update_fields=["start_at", "end_at"])
        self.assertIsNone(leave_for_assignment(self.assignment))

    def test_dated_leave_notification_recipients_require_roster_authority(self):
        from workforce.leave_service import pharmacy_manager_users
        from organizations.models import PharmacyAdmin
        from django.contrib.auth import get_user_model

        other = get_user_model().objects.create(
            username="leave-communication", email="leave-communication@example.invalid", role="OWNER",
        )
        PharmacyAdmin.objects.create(
            user=other, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER, is_active=True,
        )
        ids = {user.pk for user in pharmacy_manager_users(self.pharmacy)}
        self.assertIn(self.owner.pk, ids)
        self.assertNotIn(other.pk, ids)

    def test_legacy_backfill_preserves_overnight_window_without_membership(self):
        self.roster_period.status = RosterPeriod.Status.DRAFT
        self.roster_period.save(update_fields=["status"])
        self.assignment.slot.start_time = time(22, 0)
        self.assignment.slot.end_time = time(6, 0)
        self.assignment.slot.save(update_fields=["start_time", "end_time"])
        self.membership.delete()
        legacy = LeaveRequest.objects.create(
            slot_assignment=self.assignment, user=self.worker,
            leave_type="SICK", status="APPROVED", note="Overnight shift",
        )
        backfill = import_module("workforce.migrations.0005_consolidate_legacy_leave").backfill_legacy_leave
        backfill(apps, None)
        row = WorkforceLeaveRequest.objects.get(legacy_leave_id=legacy.pk)
        self.assertIsNone(row.membership_id)
        self.assertEqual(row.slot_assignment_id, self.assignment.pk)
        self.assertEqual(row.end_at - row.start_at, timedelta(hours=8))

    def test_legacy_backfill_links_matching_canonical_row_once(self):
        legacy = LeaveRequest.objects.create(
            slot_assignment=self.assignment, user=self.worker,
            leave_type="ANNUAL", status="PENDING", note="Original request",
        )
        start = datetime.combine(self.work_date, time(8, 0), tzinfo=ZoneInfo("Australia/Brisbane"))
        existing = WorkforceLeaveRequest.objects.create(
            pharmacy=self.pharmacy, membership=self.membership, user=self.worker,
            leave_type="ANNUAL", status="PENDING", start_at=start,
            end_at=start + timedelta(hours=8),
        )
        backfill = import_module("workforce.migrations.0005_consolidate_legacy_leave").backfill_legacy_leave
        backfill(apps, None)
        backfill(apps, None)
        existing.refresh_from_db()
        self.assertEqual(existing.legacy_leave_id, legacy.pk)
        self.assertEqual(existing.slot_assignment_id, self.assignment.pk)
        self.assertEqual(WorkforceLeaveRequest.objects.count(), 1)

    def test_shift_leave_cannot_be_approved_after_assignment_transfer(self):
        leave = create_leave(
            self.worker,
            {
                "slot_assignment": self.assignment.pk,
                "leave_type": "ANNUAL",
                "note": "Pending leave",
            },
        )
        self.roster_period.status = RosterPeriod.Status.DRAFT
        self.roster_period.save(update_fields=["status"])
        replacement = get_user_model().objects.create(
            username="wf_replacement",
            email="wf-replacement@example.invalid",
            role="PHARMACIST",
        )
        self.assignment.user = replacement
        self.assignment.save(update_fields=["user"])

        with self.assertRaises(ValidationError):
            decide_leave(self.owner, leave.pk, "APPROVED")

    def test_worker_can_read_manager_rejection_reason(self):
        leave = create_leave(self.worker, {
            "slot_assignment": self.assignment.pk,
            "leave_type": "ANNUAL",
            "note": "Family appointment",
        })
        decide_leave(self.owner, leave.pk, "REJECTED", "Please choose another date.")

        request = APIRequestFactory().get("/api/v1/workforce/leave/")
        force_authenticate(request, user=self.worker)
        response = WorkforceLeaveListCreateView.as_view()(request)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data[0]["id"], leave.pk)
        self.assertEqual(response.data[0]["manager_note"], "Please choose another date.")

    def test_shift_linked_leave_does_not_require_fake_membership(self):
        self.roster_period.status = RosterPeriod.Status.DRAFT
        self.roster_period.save(update_fields=["status"])
        User = get_user_model()
        public_worker = User.objects.create(
            username="wf_public_leave",
            email="wf-public-leave@example.invalid",
            role="PHARMACIST",
        )
        shift = Shift.objects.create(
            pharmacy=self.pharmacy,
            created_by=self.owner,
            dedicated_user=public_worker,
            role_needed="PHARMACIST",
            employment_type="LOCUM",
            min_hourly_rate=50,
            max_hourly_rate=50,
        )
        slot = ShiftSlot.objects.create(
            shift=shift,
            date=self.work_date,
            start_time=time(17, 0),
            end_time=time(22, 0),
            roster_period=self.roster_period,
        )
        assignment = ShiftSlotAssignment.objects.create(
            shift=shift,
            slot=slot,
            slot_date=self.work_date,
            user=public_worker,
            is_rostered=True,
        )

        row = create_leave(
            public_worker,
            {
                "slot_assignment": assignment.pk,
                "leave_type": "SICK",
                "note": "Unable to work",
            },
        )
        self.assertIsNone(row.membership_id)
        self.assertEqual(row.slot_assignment_id, assignment.pk)
        self.assertEqual(row.pharmacy_id, self.pharmacy.pk)

    def test_projection_keeps_roster_actual_and_checks_separate(self):
        revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        self.timesheet.refresh_from_db()
        self.assertEqual(self.timesheet.rostered_minutes, 480)
        self.assertEqual(self.timesheet.planned_break_minutes, 30)
        self.assertEqual(self.timesheet.worked_minutes, 441)
        self.assertTrue(revision.checks.filter(code="START_DIFFERS_FROM_ROSTER").exists())
        self.assertFalse(revision.checks.filter(code="MISSING_CLOCK_OUT").exists())
        day = revision.snapshot["days"][0]
        self.assertIsNotNone(day["actual_start"])
        self.assertIsNotNone(day["rostered_start"])

    def test_published_roster_rows_cannot_be_changed(self):
        slot = self.assignment.slot
        slot.start_time = time(9, 0)
        with self.assertRaises(ValidationError):
            slot.save()

        self.assignment.user = self.owner
        with self.assertRaises(ValidationError):
            self.assignment.save()

        self.assignment.shift.description = "Changed after publication"
        with self.assertRaises(ValidationError):
            self.assignment.shift.save()

    def test_projection_is_idempotent_when_sources_unchanged(self):
        first = build_timesheet(self.timesheet.pk, actor=self.owner)
        second = build_timesheet(self.timesheet.pk, actor=self.owner)
        self.assertEqual(first.pk, second.pk)
        self.assertEqual(self.timesheet.revisions.count(), 1)

    def test_missing_clock_out_must_be_fixed_at_source(self):
        # Keep the clock and roster date deterministic and inside this timesheet period.
        self.roster_period.status = RosterPeriod.Status.DRAFT
        self.roster_period.save(update_fields=["status"])
        tz = ZoneInfo("Australia/Brisbane")
        work_date = self.period.start_date + timedelta(days=1 if self.work_date.weekday() != 1 else 2)
        now_local = datetime.combine(work_date, time(18, 0), tzinfo=tz)
        now_utc = now_local.astimezone(ZoneInfo("UTC"))
        started = datetime.combine(work_date, time(9, 0), tzinfo=tz)
        finished = datetime.combine(work_date, time(17, 5), tzinfo=tz)
        shift = Shift.objects.create(
            pharmacy=self.pharmacy, created_by=self.owner, dedicated_user=self.worker,
            role_needed="PHARMACIST", employment_type="FULL_TIME", min_hourly_rate=50, max_hourly_rate=50,
        )
        slot = ShiftSlot.objects.create(
            shift=shift, date=work_date, start_time=time(9, 0), end_time=time(17, 0),
            roster_period=self.roster_period,
        )
        assignment = ShiftSlotAssignment.objects.create(
            shift=shift, slot=slot, slot_date=work_date, user=self.worker, is_rostered=True,
        )
        self.roster_period.status = RosterPeriod.Status.PUBLISHED
        self.roster_period.save(update_fields=["status"])
        open_session = AttendanceSession.objects.create(
            pharmacy=self.pharmacy, user=self.worker, assignment=assignment, source_membership=self.membership,
            started_at=started, ended_at=None,
        )
        AttendanceEvent.objects.create(
            session=open_session, event_type=AttendanceEvent.EventType.CLOCK_IN, occurred_at=started,
            source=AttendanceEvent.Source.QR_KIOSK,
        )

        with patch("django.utils.timezone.now", return_value=now_utc):
            revision = build_timesheet(self.timesheet.pk, actor=self.owner, force=True)
            blocker = revision.checks.get(code="MISSING_CLOCK_OUT")
            open_day = next(day for day in revision.snapshot["days"] if day["date"] == work_date.isoformat())
            self.assertEqual(open_day["worked_minutes"], 480)
            self.assertIn("scheduled finish", blocker.message)
            self.assertIsNone(open_day["actual_end"])
            self.assertEqual(revision.snapshot["totals"]["reviewed_minutes"], 0)
            open_session.refresh_from_db()
            self.assertIsNone(open_session.ended_at)
            self.assertEqual(list(open_session.events.values_list("event_type", flat=True)),
                             [AttendanceEvent.EventType.CLOCK_IN])
            with self.assertRaises(ValidationError):
                decide_check(blocker, self.owner, TimesheetCheckDecision.Decision.WAIVED, "Ignore it")

            event = append_missing_punch(
                timesheet=self.timesheet, manager=self.owner, session_id=open_session.pk,
                event_type=AttendanceEvent.EventType.CLOCK_OUT,
                occurred_at=finished,
                reason="Worker confirmed finish; manager verified closing duties.",
            )
            self.assertEqual(event.source, AttendanceEvent.Source.MANAGER)
            self.assertTrue(ManagerAttendanceEventAudit.objects.filter(event=event, created_by=self.owner).exists())
            updated = build_timesheet(self.timesheet.pk, actor=self.owner, force=True)

        self.assertFalse(updated.checks.filter(code="MISSING_CLOCK_OUT").exists())
        closed_day = next(day for day in updated.snapshot["days"] if day["date"] == work_date.isoformat())
        self.assertEqual(closed_day["worked_minutes"], 485)
        self.assertIsNotNone(closed_day["actual_end"])

    def test_missing_clock_out_rechecks_roster_scope_after_the_session_lock(self):
        manager = get_user_model().objects.create(
            username="wf_roster_manager", email="wf-roster-manager@example.invalid", role="OWNER",
        )
        admin = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy,
                                            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        started = datetime.combine(self.period.start_date, time(9), tzinfo=ZoneInfo("Australia/Brisbane"))
        finished = started + timedelta(hours=8)
        session = AttendanceSession.objects.create(
            pharmacy=self.pharmacy, user=self.worker, source_membership=self.membership, started_at=started,
        )
        clock_in = AttendanceEvent.objects.create(session=session, event_type=AttendanceEvent.EventType.CLOCK_IN,
                                                  occurred_at=started, source=AttendanceEvent.Source.QR_KIOSK)

        select_for_update = AttendanceSession.objects.select_for_update

        args = dict(timesheet=self.timesheet, manager=manager, session_id=session.pk,
                    event_type=AttendanceEvent.EventType.CLOCK_OUT, occurred_at=finished, reason="Verified finish")
        with patch("django.utils.timezone.now", return_value=finished + timedelta(minutes=1)):
            for authority in (PharmacyAdmin.objects.filter(pk=admin.pk),
                              get_user_model().objects.filter(pk=manager.pk)):
                with self.subTest(authority=authority.model.__name__):
                    def lock_after_authority_change(**options):
                        # Simulate authority changing before obtaining the locked session.
                        authority.update(is_active=False)
                        return select_for_update(**options)

                    with patch("workforce.attendance_edits.AttendanceSession.objects.select_for_update",
                               side_effect=lock_after_authority_change) as lock:
                        with self.assertRaises(PermissionDenied):
                            append_missing_punch(**args)
                        lock.assert_called_once_with(of=("self",))
                    session.refresh_from_db()
                    self.assertIsNone(session.ended_at)
                    self.assertEqual(list(session.events.values_list("pk", flat=True)), [clock_in.pk])
                    self.assertFalse(ManagerAttendanceEventAudit.objects.filter(event__session=session).exists())

            # The simulated scope change was rolled back with the rejected operation.
            event = append_missing_punch(**args)
        self.assertEqual(event.source, AttendanceEvent.Source.MANAGER)
        self.assertTrue(ManagerAttendanceEventAudit.objects.filter(event=event, created_by=manager).exists())
        session.refresh_from_db()
        self.assertEqual(session.ended_at, finished)

    def test_missing_clock_out_uses_current_pharmacy_not_joined_snapshot(self):
        replacement = OwnerOnboarding.objects.create(
            user=get_user_model().objects.create(username="wf_owner_replacement",
                                                 email="wf-owner-replacement@example.invalid", role="OWNER"),
            role="PHARMACIST", phone_number="0400000000",
        )
        started = datetime.combine(self.period.start_date, time(9), tzinfo=ZoneInfo("Australia/Brisbane"))
        finished = started + timedelta(hours=8)
        open_session = AttendanceSession.objects.create(
            pharmacy=self.pharmacy, user=self.worker, source_membership=self.membership, started_at=started,
        )
        observed_before_transfer = AttendanceSession.objects.select_related("pharmacy__owner").get(pk=open_session.pk)
        selection = Mock()
        selection.select_related.return_value.prefetch_related.return_value.get.return_value = observed_before_transfer

        def lock_after_owner_change(**_options):
            Pharmacy.objects.filter(pk=self.pharmacy.pk).update(owner=replacement)
            return selection

        with (
            patch("django.utils.timezone.now", return_value=finished + timedelta(minutes=1)),
            patch("workforce.attendance_edits.AttendanceSession.objects.select_for_update",
                  side_effect=lock_after_owner_change),
            self.assertRaises(PermissionDenied),
        ):
            append_missing_punch(timesheet=self.timesheet, manager=self.owner, session_id=open_session.pk,
                                 event_type=AttendanceEvent.EventType.CLOCK_OUT, occurred_at=finished,
                                 reason="Verified finish")
        open_session.refresh_from_db()
        self.assertIsNone(open_session.ended_at)
        self.assertFalse(ManagerAttendanceEventAudit.objects.filter(event__session=open_session).exists())

    def test_unscheduled_open_attendance_keeps_existing_unapproved_estimate(self):
        tz = ZoneInfo("Australia/Brisbane")
        work_date = self.period.start_date + timedelta(days=1 if self.work_date.weekday() != 1 else 2)
        started = datetime.combine(work_date, time(9), tzinfo=tz)
        now = datetime.combine(work_date, time(12), tzinfo=tz).astimezone(ZoneInfo("UTC"))
        session = AttendanceSession.objects.create(
            pharmacy=self.pharmacy, user=self.worker, source_membership=self.membership,
            started_at=started, is_provisional=True,
        )
        AttendanceEvent.objects.create(
            session=session, event_type=AttendanceEvent.EventType.CLOCK_IN, occurred_at=started,
            source=AttendanceEvent.Source.QR_KIOSK,
        )
        with patch("django.utils.timezone.now", return_value=now):
            revision = build_timesheet(self.timesheet.pk, actor=self.owner, force=True)
        day = next(day for day in revision.snapshot["days"] if day["date"] == work_date.isoformat())
        self.assertEqual(day["worked_minutes"], 180)
        self.assertIsNone(day["actual_end"])
        self.assertEqual(revision.snapshot["totals"]["reviewed_minutes"], 0)
        self.assertTrue(revision.checks.filter(code="MISSING_CLOCK_OUT", severity="BLOCKER").exists())
        self.assertTrue(revision.checks.filter(code="UNRESOLVED_PROVISIONAL_ATTENDANCE", severity="BLOCKER").exists())

    def test_linked_open_overnight_cap_uses_frozen_finish_and_elapsed_dst_minutes(self):
        tz = ZoneInfo("Australia/Sydney")
        self.pharmacy.timezone = tz.key
        self.pharmacy.save(update_fields=["timezone"])
        work_date = datetime(2024, 10, 5).date()
        period_start = work_date + timedelta(days=1)
        period = TimesheetPeriod.objects.create(
            pharmacy=self.pharmacy, start_date=period_start, end_date=period_start,
            timezone=tz.key, created_by=self.owner,
        )
        timesheet = Timesheet.objects.create(period=period, user=self.worker)
        shift = Shift.objects.create(
            pharmacy=self.pharmacy, created_by=self.owner,
            role_needed="PHARMACIST", employment_type="FULL_TIME", min_hourly_rate=50, max_hourly_rate=50,
        )
        slot = ShiftSlot.objects.create(shift=shift, date=work_date, start_time=time(22), end_time=time(5))
        assignment = ShiftSlotAssignment.objects.create(
            shift=shift, slot=slot, slot_date=work_date, user=self.worker, is_rostered=True,
            engagement_terms_snapshot={"occurrences": [{"slot_id": slot.pk, "date": work_date.isoformat(),
                "start_time": "22:00:00", "end_time": "04:00:00"}]},
        )
        started = datetime.combine(work_date, time(22), tzinfo=tz)
        session = AttendanceSession.objects.create(
            pharmacy=self.pharmacy, user=self.worker, assignment=assignment, started_at=started,
        )
        AttendanceEvent.objects.create(
            session=session, event_type=AttendanceEvent.EventType.CLOCK_IN, occurred_at=started,
            source=AttendanceEvent.Source.QR_KIOSK,
        )
        now = datetime.combine(period_start, time(8), tzinfo=tz).astimezone(ZoneInfo("UTC"))

        with patch("django.utils.timezone.now", return_value=now):
            revision = build_timesheet(timesheet.pk, actor=self.owner)

        # The period begins at midnight, then local 02:00 jumps to 03:00.
        self.assertEqual(revision.snapshot["totals"]["worked_minutes"], 180)
        self.assertEqual(revision.snapshot["totals"]["reviewed_minutes"], 0)
        blocker = revision.checks.get(code="MISSING_CLOCK_OUT")
        self.assertEqual(blocker.details["scheduled_finish_at"], "2024-10-06T04:00:00+11:00")
        session.refresh_from_db()
        self.assertIsNone(session.ended_at)

    def test_full_day_leave_counts_only_published_roster_overlap(self):
        self.roster_period.status = RosterPeriod.Status.DRAFT
        self.roster_period.save(update_fields=["status"])
        User = get_user_model()
        worker = User.objects.create(
            username="wf_leave_worker", email="wf-leave@example.invalid", role="PHARMACIST",
            first_name="Leave", last_name="Worker",
        )
        membership = Membership.objects.create(
            user=worker, pharmacy=self.pharmacy, role="PHARMACIST",
            employment_type="FULL_TIME", status=Membership.Status.ACCEPTED, is_active=True,
        )
        shift = Shift.objects.create(
            pharmacy=self.pharmacy, created_by=self.owner, dedicated_user=worker,
            role_needed="PHARMACIST", employment_type="FULL_TIME", min_hourly_rate=50, max_hourly_rate=50,
        )
        slot = ShiftSlot.objects.create(
            shift=shift, date=self.work_date, start_time=time(8, 0), end_time=time(16, 0),
            roster_period=self.roster_period,
        )
        ShiftSlotAssignment.objects.create(
            shift=shift, slot=slot, slot_date=self.work_date, user=worker, is_rostered=True,
        )
        self.roster_period.status = RosterPeriod.Status.PUBLISHED
        self.roster_period.save(update_fields=["status"])
        tz = ZoneInfo("Australia/Brisbane")
        WorkforceLeaveRequest.objects.create(
            pharmacy=self.pharmacy, membership=membership, user=worker, leave_type="ANNUAL",
            start_at=datetime.combine(self.work_date, time.min, tzinfo=tz),
            end_at=datetime.combine(self.work_date + timedelta(days=1), time.min, tzinfo=tz),
            status=WorkforceLeaveRequest.Status.APPROVED,
        )
        timesheet = Timesheet.objects.create(period=self.period, user=worker, membership=membership)
        revision = build_timesheet(timesheet.pk, actor=self.owner, force=True)
        timesheet.refresh_from_db()
        self.assertEqual(timesheet.approved_leave_minutes, 480)
        self.assertFalse(revision.checks.filter(code="ROSTER_WITHOUT_ATTENDANCE").exists())

    def test_archiving_published_roster_keeps_rostered_and_leave_minutes(self):
        """C028-N5: an archived week is published history; rebuilding must not drop its work or leave."""
        tz = ZoneInfo("Australia/Brisbane")
        WorkforceLeaveRequest.objects.create(
            pharmacy=self.pharmacy, membership=self.membership, user=self.worker, leave_type="ANNUAL",
            start_at=datetime.combine(self.work_date, time(14, 0), tzinfo=tz),
            end_at=datetime.combine(self.work_date, time(16, 0), tzinfo=tz),
            status=WorkforceLeaveRequest.Status.APPROVED,
        )
        build_timesheet(self.timesheet.pk, actor=self.owner, force=True)
        self.timesheet.refresh_from_db()
        before = (self.timesheet.rostered_minutes, self.timesheet.approved_leave_minutes)
        self.assertEqual(before, (480, 120))

        self.roster_period.status = RosterPeriod.Status.ARCHIVED
        self.roster_period.save(update_fields=["status"])
        build_timesheet(self.timesheet.pk, actor=self.owner, force=True)
        self.timesheet.refresh_from_db()
        self.assertEqual((self.timesheet.rostered_minutes, self.timesheet.approved_leave_minutes), before)

class LeaveOverlapFixture:
    def setUp(self):
        from client_profile.characterization_support import make_owner_with_pharmacy, make_staff_member
        self.owner, self.pharmacy = make_owner_with_pharmacy("Leave Overlap")
        self.pharmacy.timezone = 'Australia/Brisbane'
        self.pharmacy.save(update_fields=['timezone'])
        self.worker, self.membership = make_staff_member(self.pharmacy, role="ASSISTANT")
        self.member = self.membership
        self.member.employment_type = 'FULL_TIME'
        self.member.is_active = True
        self.member.save(update_fields=['employment_type', 'is_active'])
        EmploymentEngagement.objects.create(membership=self.member, employment_type='FULL_TIME',
            effective_from=timezone.now().date() - timedelta(days=1), role='ASSISTANT',
            pay_basis='ABOVE_AWARD', rate_weekday='50', rate_saturday='60',
            rate_sunday='70', rate_public_holiday='100', created_by=self.owner, updated_by=self.owner)
        start = timezone.now() + timedelta(days=10)
        self.first = self.leave(start, start + timedelta(hours=8))
        self.second = self.leave(start + timedelta(hours=4), start + timedelta(hours=12))
        # Review both requests before either approval, including the two real
        # PostgreSQL transactions. A loser must fail for overlap, not missing
        # balance evidence or a newly generated stale balance token.
        self.balance_tokens = {row.pk: classification_balance_token(self, row)
                               for row in (self.first, self.second)}

    def leave(self, start, end):
        return WorkforceLeaveRequest.objects.create(
            pharmacy=self.pharmacy, membership=self.membership, user=self.worker,
            leave_type="ANNUAL", start_at=start, end_at=end)


class LeaveOverlapApprovalTests(LeaveOverlapFixture, TestCase):
    def test_overlapping_second_approval_is_refused_and_separate_leave_is_approved(self):
        decide_leave(self.owner, self.first.pk, "APPROVED", balance_token=self.balance_tokens[self.first.pk])
        with self.assertRaisesMessage(ValidationError, 'overlaps another approved leave request'):
            decide_leave(self.owner, self.second.pk, "APPROVED", balance_token=self.balance_tokens[self.second.pk])
        later = self.leave(self.first.end_at + timedelta(days=1), self.first.end_at + timedelta(days=2))
        self.assertEqual(decide_leave(self.owner, later.pk, "APPROVED",
                         balance_token=classification_balance_token(self, later)).status, "APPROVED")


@skipUnless(connection.vendor == "postgresql", "Requires independent PostgreSQL transactions and row locks.")
class LeaveOverlapApprovalPostgresTests(LeaveOverlapFixture, TransactionTestCase):
    def test_concurrent_overlapping_approvals_approve_one(self):
        # B60: each approval locks only its own row; both must not pass the overlap check.
        barrier = Barrier(2)
        permission_phase = local()
        results = Queue()
        from workforce.leave_service import can_manage_pharmacy as real_can_manage_pharmacy

        def synchronize_permission(*args, **kwargs):
            allowed = real_can_manage_pharmacy(*args, **kwargs)
            # Synchronize the two initial scope checks only. The winning
            # approval now rechecks current scope after its worker/terms waits;
            # waiting at the same barrier there would manufacture a deadlock.
            if not getattr(permission_phase, 'initial_checked', False):
                permission_phase.initial_checked = True
                barrier.wait(timeout=10)
            return allowed

        def approve(leave_id):
            close_old_connections()
            try:
                manager = get_user_model().objects.get(pk=self.owner.pk)
                decide_leave(manager, leave_id, "APPROVED", balance_token=self.balance_tokens[leave_id])
                results.put("approved")
            except ValidationError as exc:
                overlap = 'This leave request overlaps another approved leave request for the worker.'
                results.put("refused" if exc.messages == [overlap] else repr(exc))
            except Exception as exc:
                results.put(repr(exc))
            finally:
                connection.close()

        threads = [Thread(target=approve, args=(pk,), daemon=True) for pk in (self.first.pk, self.second.pk)]
        # A single patch encloses both threads. Thread-local patch contexts on
        # the same module attribute can restore one another's mocks and leak
        # the barrier into subsequent PostgreSQL tests.
        with patch("workforce.leave_service.can_manage_pharmacy",
                   side_effect=synchronize_permission) as permission_check:
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join(timeout=30)
            self.assertFalse(any(thread.is_alive() for thread in threads))
            self.assertEqual(permission_check.call_count, 3)  # two initial checks + winning post-lock check
        self.assertIs(import_module("workforce.leave_service").can_manage_pharmacy,
                      real_can_manage_pharmacy)
        self.assertEqual(sorted(results.get(timeout=2) for _ in threads), ["approved", "refused"])
        self.assertEqual(WorkforceLeaveRequest.objects.filter(user=self.worker, status="APPROVED").count(), 1)
