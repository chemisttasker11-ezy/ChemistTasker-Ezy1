import csv
import io
from datetime import timedelta

from django.test import TestCase

from attendance.approvals import approve_provisional_attendance
from attendance.models import AttendanceEvent, AttendanceSession, ProvisionalAttendance
from client_profile.characterization_support import client_for
from onboarding.models import PharmacistOnboarding
from shifts.models import ShiftSlotAssignment
from workforce.tests import test_timesheets as projection
from workforce.timesheets import approve_timesheet, build_timesheet, lock_period


class PayrollCoverTests(TestCase):
    setUp = projection.TimesheetProjectionTests.setUp

    def approve_cover(self, *, preference="TFN", payroll=True, engagement=True):
        self.pharmacy.use_chemisttasker_payroll = payroll
        self.pharmacy.save(update_fields=["use_chemisttasker_payroll"])
        if engagement:
            projection.create_dated_payroll_engagement(self.membership, self.work_date, self.owner)
        PharmacistOnboarding.objects.create(user=self.worker, payment_preference=preference)
        start = self.session.ended_at + timedelta(hours=1)
        session = AttendanceSession.objects.create(
            pharmacy=self.pharmacy, user=self.worker, is_provisional=True,
            started_at=start, ended_at=start + timedelta(hours=1),
        )
        for event_type, stamp in (("CLOCK_IN", start), ("CLOCK_OUT", session.ended_at)):
            AttendanceEvent.objects.create(session=session, event_type=event_type, occurred_at=stamp, source="MOBILE_QR")
        review = ProvisionalAttendance.objects.create(session=session, cover_type="UNBOOKED_LOCUM_COVER")
        return approve_provisional_attendance(self.owner, review.pk, reason="Verified cover attendance")

    @property
    def url(self):
        return f"/api/v1/workforce/timesheets/{self.timesheet.pk}/"

    def lock_and_export(self):
        revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        approve_timesheet(self.timesheet, self.owner, revision.revision_number)
        lock_period(self.period, self.owner)
        response = client_for(self.owner).get(f"/api/v1/workforce/timesheet-periods/{self.period.pk}/payroll-export/")
        self.assertEqual(response.status_code, 200, response.content)
        return [(row["assignment_id"], row["worked_minutes"])
                for row in csv.DictReader(io.StringIO(response.content.decode("utf-8-sig")))]

    def test_approved_cover_is_excluded_without_manager_action_and_flagged(self):
        cover = self.approve_cover()
        self.assertEqual(cover.backfill_assignment.payment_preference_snapshot, "TFN")
        self.assertFalse(cover.backfill_assignment.is_rostered)
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(settlement_channel="PAYROLL")
        self.assertEqual(self.lock_and_export(), [(str(self.assignment.pk), "441")])
        self.timesheet.refresh_from_db()
        self.assertEqual(self.timesheet.reviewed_minutes, 501)
        detail = client_for(self.owner).get(self.url)
        self.assertEqual(detail.status_code, 200, detail.data)
        self.assertEqual(detail.data["payroll_cover_flags"][0]["worked_minutes"], 60)

    def complete_payroll_details(self):
        PharmacistOnboarding.objects.filter(user=self.worker).update(
            tfn_number="123456782", super_fund_name="Test Super", super_usi="TST0001AU", super_member_number="M-1",
        )

    def include(self, actor, cover, reason="Worked cover for the rostered pharmacist", **body):
        latest = self.timesheet.revisions.order_by("-revision_number").first()
        payload = {"session_id": cover.session_id, "reason": reason,
                   "revision_number": latest.revision_number if latest else None, **body}
        return client_for(actor).post(f"{self.url}include-cover-in-payroll/", payload, format="json")

    def test_include_needs_the_reviewed_current_revision_and_strict_types(self):
        cover = self.approve_cover()
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(settlement_channel="PAYROLL")
        revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        self.complete_payroll_details()
        for body in ({"reason": 123}, {"reason": ["r"]}, {"session_id": str(cover.session_id)},
                     {"session_id": float(cover.session_id)}, {"session_id": True},
                     {"revision_number": None}, {"revision_number": str(revision.revision_number)},
                     {"revision_number": revision.revision_number - 1}):
            with self.subTest(body=body):
                self.assertEqual(self.include(self.owner, cover, **body).status_code, 400)
        self.timesheet.__class__.objects.filter(pk=self.timesheet.pk).update(needs_rebuild=True)
        self.assertEqual(self.include(self.owner, cover).status_code, 400)  # source changed since review
        self.assertFalse(self.timesheet.payroll_cover_inclusions.exists())
        build_timesheet(self.timesheet.pk, actor=self.owner)
        self.assertEqual(self.include(self.owner, cover).status_code, 200)

    def flags(self, actor):
        return client_for(actor).get(self.url).data.get("payroll_cover_flags")

    def test_flag_is_for_roster_managers_only_and_reports_missing_payroll_details(self):
        from organizations.models import PharmacyAdmin
        from client_profile.characterization_support import make_owner_with_pharmacy, make_user
        cover = self.approve_cover()
        build_timesheet(self.timesheet.pk, actor=self.owner)
        roster_admin = make_user("OWNER")
        PharmacyAdmin.objects.create(user=roster_admin, pharmacy=self.pharmacy,
                                     admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER, is_active=True)
        for manager in (self.owner, roster_admin):
            flag, = self.flags(manager)
            self.assertEqual((flag["session_id"], flag["worked_minutes"], flag["payroll_details_complete"]),
                             (cover.session_id, 60, False))
        self.assertIsNone(self.flags(self.worker))
        self.complete_payroll_details()
        self.assertTrue(self.flags(self.owner)[0]["payroll_details_complete"])
        other_owner, _ = make_owner_with_pharmacy("Unrelated cover pharmacy")
        self.assertIn(client_for(other_owner).get(self.url).status_code, (403, 404))

    def test_include_needs_reason_and_complete_tfn_and_super_then_pays_each_minute_once(self):
        cover = self.approve_cover(engagement=False)
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(settlement_channel="PAYROLL")
        build_timesheet(self.timesheet.pk, actor=self.owner)
        self.assertEqual(self.include(self.owner, cover).status_code, 400)  # TFN and super missing
        self.complete_payroll_details()
        PharmacistOnboarding.objects.filter(user=self.worker).update(payment_preference="ABN")
        self.assertFalse(self.flags(self.owner)[0]["payroll_details_complete"])  # switched to ABN: no button
        self.assertEqual(self.include(self.owner, cover).status_code, 400)
        PharmacistOnboarding.objects.filter(user=self.worker).update(payment_preference="TFN")
        bad = client_for(self.owner).post(f"{self.url}include-cover-in-payroll/", {"session_id": "x", "reason": "r"}, format="json")
        self.assertEqual(bad.status_code, 400)
        self.assertEqual(self.include(self.owner, cover, reason="  ").status_code, 400)
        response = self.include(self.owner, cover)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["payroll_cover_flags"], [])
        self.assertEqual(self.include(self.owner, cover).status_code, 200)  # a retry adds nothing
        inclusion, = self.timesheet.payroll_cover_inclusions.all()
        self.assertEqual((inclusion.actor_id, inclusion.reason), (self.owner.pk, "Worked cover for the rostered pharmacist"))
        rows = self.lock_and_export()
        self.assertEqual(sorted(rows), sorted([(str(self.assignment.pk), "441"),
                                               (str(cover.backfill_assignment_id), "60")]))
        self.assertEqual(self.include(self.owner, cover).status_code, 400)  # locked period

    def test_manager_can_reverse_inclusion_without_losing_attendance_or_approval_history(self):
        cover = self.approve_cover()
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(settlement_channel="PAYROLL")
        build_timesheet(self.timesheet.pk, actor=self.owner)
        self.complete_payroll_details()
        self.assertEqual(self.include(self.owner, cover).status_code, 200)
        revision = self.timesheet.revisions.latest("revision_number")
        approve_timesheet(self.timesheet, self.owner, revision.revision_number)
        self.assertEqual(self.include(self.worker, cover, include=False).status_code, 403)
        self.assertEqual(self.include(self.owner, cover, include="false").status_code, 400)
        self.assertEqual(self.include(self.owner, cover, include=False, reason=" ").status_code, 400)
        self.assertEqual(self.include(self.owner, cover, include=False,
                                      revision_number=revision.revision_number - 1).status_code, 400)
        response = self.include(self.owner, cover, include=False, reason="Selected the wrong cover")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["included_payroll_cover"], [])
        self.assertEqual(response.data["payroll_cover_flags"][0]["session_id"], cover.session_id)
        self.assertGreater(response.data["revision_number"], revision.revision_number)
        self.timesheet.refresh_from_db()
        self.assertNotEqual(self.timesheet.status, "APPROVED")
        self.assertFalse(self.timesheet.payroll_cover_inclusions.exists())
        self.assertTrue(self.timesheet.comments.filter(worker_visible=False, body__contains="Selected the wrong cover").exists())
        self.assertTrue(AttendanceSession.objects.filter(pk=cover.session_id).exists())
        self.assertEqual(self.include(self.owner, cover, include=False).status_code, 200)
        self.assertEqual(self.lock_and_export(), [(str(self.assignment.pk), "441")])
        self.assertEqual(self.include(self.owner, cover, include=False).status_code, 400)

    def test_worker_cannot_include_and_abn_or_non_payroll_cover_is_never_flagged(self):
        cover = self.approve_cover()
        build_timesheet(self.timesheet.pk, actor=self.owner)
        self.complete_payroll_details()
        self.assertEqual(self.include(self.worker, cover).status_code, 403)
        self.assertFalse(self.timesheet.payroll_cover_inclusions.exists())
        for preference, payroll in (("ABN", True), ("TFN", False)):
            with self.subTest(preference=preference, payroll=payroll):
                PharmacistOnboarding.objects.filter(user=self.worker).delete()
                other = self.approve_cover(preference=preference, payroll=payroll, engagement=False)
                build_timesheet(self.timesheet.pk, actor=self.owner, force=True)
                self.assertNotIn(other.session_id, [flag["session_id"] for flag in self.flags(self.owner)])
                self.assertEqual(self.include(self.owner, other).status_code, 400)

    def test_included_cover_carries_the_workers_agreement_like_any_payroll_row(self):
        # Owner 2026-12-10: included cover goes into the CSV "as normal", with the worker's dated agreement.
        cover = self.approve_cover()
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(settlement_channel="PAYROLL")
        build_timesheet(self.timesheet.pk, actor=self.owner)
        self.complete_payroll_details()
        response = self.include(self.owner, cover)
        self.assertEqual(response.status_code, 200, response.data)
        revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        approve_timesheet(self.timesheet, self.owner, revision.revision_number)
        lock_period(self.period, self.owner)
        response = client_for(self.owner).get(f"/api/v1/workforce/timesheet-periods/{self.period.pk}/payroll-export/")
        rows = list(csv.DictReader(io.StringIO(response.content.decode("utf-8-sig"))))
        cover_row, = [row for row in rows if row["assignment_id"] == str(cover.backfill_assignment_id)]
        roster_row, = [row for row in rows if row["assignment_id"] == str(self.assignment.pk)]
        self.assertTrue(cover_row["employment_engagement_id"])
        self.assertEqual(cover_row["employment_engagement_id"], roster_row["employment_engagement_id"])
