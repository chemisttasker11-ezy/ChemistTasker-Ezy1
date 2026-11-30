"""GM-09 Q4: precise, own historical work context and current authorized recipients."""
from datetime import time, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.core.exceptions import PermissionDenied
from django.test import TestCase
from django.utils.dateparse import parse_datetime

from attendance.approvals import create_attendance_correction
from attendance.models import AttendanceCorrection, AttendanceEvent, AttendanceSession
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from notifications.alerts import deliver_alert_email
from notifications.models import AlertEvent, AlertPreference
from notifications.services import _deliver_notification
from organizations.models import PharmacyAdmin
from shifts.models import ShiftSlot, ShiftSlotAssignment
from users.models import DeviceToken, User
from workforce.correction_requests import decide_correction, request_correction
from workforce.models import Timesheet, TimesheetCorrectionRequest, TimesheetPeriod
from workforce.tests.test_rostered_corrections import WorkforceRosteredCorrectionFixture
from workforce.timesheet_builder import build_timesheet


class CorrectionContextFixture(WorkforceRosteredCorrectionFixture):
    def setUp(self):
        super().setUp()
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        self.other_owner, self.other_pharmacy = make_owner_with_pharmacy("Unrelated correction pharmacy")
        self.manager = make_user("OWNER")
        self.admin = PharmacyAdmin.objects.create(user=self.manager, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER, is_active=True)

    @property
    def url(self):
        return f"/api/v1/workforce/timesheets/{self.timesheet.pk}/correction-requests/"

    def workspace(self, actor=None):
        return client_for(actor or self.worker).get(self.url)

    def payload(self, **changes):
        response = self.workspace()
        self.assertEqual(response.status_code, 200, response.data)
        context = next(row for row in response.data["contexts"] if row["context"]["session_id"] == self.session.pk)
        return {"request_key": str(uuid4()), "revision_number": response.data["revision_number"],
                "context_key": context["key"], "event_id": self.clock_out.pk,
                "kind": "MISSING_PUNCH", "body": "I finished at 17:00 after helping the closing team.", **changes}

    def post(self, payload=None, actor=None):
        return client_for(actor or self.worker).post(self.url, payload or self.payload(), format="json")

    def respond(self, row_id, actor=None, **changes):
        return client_for(actor or self.manager).post(self.url + f"{row_id}/decision/", {
            "status": "RESOLVED", "manager_response": "Reviewed the original clock entry with the worker.", **changes,
        }, format="json")


class TimesheetCorrectionContextContracts(CorrectionContextFixture, TestCase):
    def test_real_request_has_exact_shift_event_and_two_current_manager_receipts_without_changing_hours(self):
        before = (AttendanceEvent.objects.count(), AttendanceCorrection.objects.count(), self.timesheet.revisions.count())
        reply = self.post()
        self.assertEqual(reply.status_code, 201, reply.data)
        self.assertEqual(reply["Cache-Control"], "private, no-store")
        context = reply.data["context"]
        self.assertEqual(context["assignment_id"], self.assignment.pk)
        self.assertEqual(context["shift_id"], self.shift.pk)
        self.assertEqual(context["session_id"], self.session.pk)
        self.assertEqual(context["event"]["event_id"], self.clock_out.pk)
        events = AlertEvent.objects.filter(kind="timesheet_correction_requested")
        self.assertEqual(set(events.values_list("user_id", flat=True)), {self.owner.pk, self.manager.pk})
        for event in events:
            self.assertIn("16:00", event.notification.body)
            self.assertIn("Australia/Brisbane", event.notification.body)
            self.assertIn(f"shift {self.shift.pk}", event.notification.body)
            self.assertIn(f"event {self.clock_out.pk}", event.notification.body)
            self.assertIn("finished at 17:00", event.notification.body)
            self.assertEqual(event.action_url, f"/dashboard/workforce/timesheets?timesheet={self.timesheet.pk}")
        self.assertEqual(before, (AttendanceEvent.objects.count(), AttendanceCorrection.objects.count(), self.timesheet.revisions.count()))
        self.timesheet.refresh_from_db()
        self.assertEqual(self.timesheet.worked_minutes, 480)

    def test_foreign_actor_manager_creation_and_foreign_event_are_refused(self):
        payload = self.payload()
        for actor in (self.other_owner, self.manager):
            self.assertEqual(self.post(payload, actor).status_code, 403)
        self.assertEqual(client_for().post(self.url, payload, format="json").status_code, 401)
        self.assertEqual(self.workspace(self.other_owner).status_code, 403)
        foreign_session = AttendanceSession.objects.create(pharmacy=self.other_pharmacy, user=self.other_owner,
            started_at=self.start_dt, ended_at=self.end_dt)
        event = AttendanceEvent.objects.create(session=foreign_session, event_type="CLOCK_OUT",
                                               occurred_at=self.end_dt, source="MANAGER")
        self.assertEqual(self.post({**payload, "event_id": event.pk}).status_code, 400)
        self.assertEqual(self.post({**payload, "context_key": "a" * 64}).status_code, 400)
        self.assertFalse(TimesheetCorrectionRequest.objects.exists())

    def test_own_invoice_track_history_survives_membership_removal_and_locked_period(self):
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(settlement_channel="INVOICE", payment_preference_snapshot="ABN")
        self.revision = build_timesheet(self.timesheet.pk, actor=self.owner)
        Membership.objects.filter(pk=self.membership.pk).update(is_active=False)
        TimesheetPeriod.objects.filter(pk=self.period.pk).update(status="LOCKED")
        Timesheet.objects.filter(pk=self.timesheet.pk).update(needs_rebuild=True)
        workspace = self.workspace()
        self.assertTrue(workspace.data["can_request"])
        reply = self.post()
        self.assertEqual(reply.status_code, 201, reply.data)
        response = self.respond(reply.data["id"])
        self.assertEqual(response.status_code, 200, response.data)
        worker = self.workspace()
        self.assertEqual(worker.data["requests"][0]["status"], "RESOLVED")
        self.assertFalse(self.pharmacy.use_chemisttasker_payroll)
        self.assertEqual(AttendanceCorrection.objects.count(), 0)
        self.assertEqual(self.timesheet.revisions.count(), 2)

    def test_rostered_row_without_attendance_can_be_requested_without_creating_a_session(self):
        self.roster_period.status = "DRAFT"
        self.roster_period.save(update_fields=["status"])
        slot = ShiftSlot.objects.create(shift=self.shift, date=self.work_date + timedelta(days=1),
            start_time=time(9), end_time=time(17))
        assignment = ShiftSlotAssignment.objects.create(shift=self.shift, slot=slot, user=self.worker,
            slot_date=slot.date, is_rostered=True)
        self.roster_period.status = "PUBLISHED"
        self.roster_period.save(update_fields=["status"])
        # Keep the additional date in this fixture's period and published week.
        if slot.date > self.period.end_date:
            self.period.end_date = slot.date
            self.period.save(update_fields=["end_date"])
            from workforce.models import RosterPeriod
            RosterPeriod.objects.create(pharmacy=self.pharmacy, week_start=slot.date, status="PUBLISHED", created_by=self.owner)
        build_timesheet(self.timesheet.pk, actor=self.owner)
        workspace = self.workspace().data
        selected = next(row for row in workspace["contexts"] if row["context"]["assignment_id"] == assignment.pk)
        self.assertEqual(selected["events"], [])
        before = AttendanceSession.objects.count()
        response = self.post({"request_key": str(uuid4()), "revision_number": workspace["revision_number"],
            "context_key": selected["key"], "event_id": None, "kind": "MISSING_PUNCH", "body": "The kiosk was unavailable."})
        self.assertEqual(response.status_code, 201, response.data)
        self.assertIsNone(response.data["context"]["session_id"])
        self.assertEqual(AttendanceSession.objects.count(), before)

    def test_stale_or_dirty_revision_requires_refresh_but_exact_retry_keeps_old_receipt(self):
        payload = self.payload()
        first = self.post(payload)
        self.assertEqual(first.status_code, 201)
        build_timesheet(self.timesheet.pk, actor=self.owner, force=True)
        self.assertEqual(self.post({**payload, "request_key": str(uuid4())}).status_code, 409)
        replay = self.post(payload)
        self.assertEqual((replay.status_code, replay.data["id"]), (200, first.data["id"]))
        self.assertEqual(self.post({**payload, "body": "Different request"}).status_code, 409)
        self.assertEqual(TimesheetCorrectionRequest.objects.count(), 1)
        self.assertEqual(AlertEvent.objects.filter(kind="timesheet_correction_requested").count(), 2)
        current = self.payload()
        Timesheet.objects.filter(pk=self.timesheet.pk).update(needs_rebuild=True)
        self.assertEqual(self.post(current).status_code, 409)
        self.assertFalse(self.workspace().data["can_request"])

    def test_newer_correction_cannot_rewrite_locked_reviewed_event_context(self):
        TimesheetPeriod.objects.filter(pk=self.period.pk).update(status="LOCKED")
        # Append evidence directly to model a later authorized adjustment period;
        # the old locked revision's context must remain its prior event time.
        AttendanceCorrection.objects.create(original_event=self.clock_out, corrected_by=self.owner,
            corrected_timestamp=self.end_dt + timedelta(hours=1), reason="Later adjustment evidence")
        response = self.post()
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(parse_datetime(response.data["context"]["event"]["effective_timestamp"]), self.clock_out.occurred_at)
        self.assertIsNone(response.data["context"]["event"]["correction_id"])

    def test_legacy_revision_preserves_exact_shift_context_without_guessing_event_evidence(self):
        self.revision.snapshot.pop("attendance_context")
        self.revision.save(update_fields=["snapshot"])
        TimesheetPeriod.objects.filter(pk=self.period.pk).update(status="LOCKED")
        choice = self.workspace().data["contexts"][0]
        self.assertEqual(choice["events"], [])
        self.assertEqual(parse_datetime(choice["context"]["actual_end"]), self.end_dt)
        response = self.post({"request_key": str(uuid4()), "revision_number": self.revision.revision_number,
            "context_key": choice["key"], "event_id": None, "kind": "GENERAL", "body": "Please review this historical shift."})
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["context"]["session_id"], self.session.pk)
        self.assertIsNone(response.data["context"]["event"])

    def test_event_appended_between_projection_and_revision_never_joins_its_frozen_choices(self):
        from workforce.timesheet_builder import _timesheet_projection
        late_events = []
        def append_after_read(*args, **kwargs):
            projection = _timesheet_projection(*args, **kwargs)
            late_events.append(AttendanceEvent.objects.create(session=self.session, event_type="BREAK_START",
                occurred_at=self.start_dt + timedelta(hours=1), source="MANAGER"))
            return projection
        # Force the evidence-read/revision-write interleaving without mutating
        # append-only timestamps or relaxing their production guard.
        with patch("workforce.timesheet_builder._timesheet_projection", side_effect=append_after_read):
            self.revision = build_timesheet(self.timesheet.pk, actor=self.owner, force=True)
        late = late_events[0]
        self.assertLess(late.recorded_at, self.revision.created_at)
        TimesheetPeriod.objects.filter(pk=self.period.pk).update(status="LOCKED")
        choice = self.workspace().data["contexts"][0]
        self.assertNotIn(late.pk, [event["event_id"] for event in choice["events"]])
        self.assertEqual(self.post({**self.payload(), "event_id": late.pk}).status_code, 400)

    def test_manager_response_is_replay_safe_visible_to_worker_and_does_not_correct_attendance(self):
        request = self.post().data
        response = self.respond(request["id"])
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(self.respond(request["id"]).status_code, 200)
        self.assertEqual(self.respond(request["id"], status="DECLINED").status_code, 409)
        self.assertEqual(AttendanceCorrection.objects.count(), 0)
        notice = AlertEvent.objects.get(kind="timesheet_correction_responded")
        self.assertEqual(notice.user_id, self.worker.pk)
        self.assertEqual(notice.action_url, f"/dashboard/my-hours?timesheet={self.timesheet.pk}")
        self.assertIn("Manager response (resolved)", notice.notification.body)
        self.assertIn("Reviewed the original clock entry", self.workspace().data["requests"][0]["manager_response"])

    def test_worker_foreign_and_revoked_manager_cannot_decide(self):
        row = self.post().data
        for actor in (self.worker, self.other_owner):
            self.assertEqual(self.respond(row["id"], actor).status_code, 403)
        PharmacyAdmin.objects.filter(pk=self.admin.pk).update(is_active=False)
        self.assertEqual(self.respond(row["id"]).status_code, 403)
        self.assertEqual(self.respond(row["id"], self.owner, manager_response="  ").status_code, 400)
        self.assertEqual(TimesheetCorrectionRequest.objects.get().status, "OPEN")

    def test_inactive_stale_actor_cannot_create_or_replay(self):
        payload = self.payload()
        self.post(payload)
        User.objects.filter(pk=self.worker.pk).update(is_active=False)
        with self.assertRaises(PermissionDenied):
            request_correction(timesheet_id=self.timesheet.pk, actor=self.worker, payload=payload)
        self.assertEqual(TimesheetCorrectionRequest.objects.count(), 1)

    def test_strict_input_rejects_freehand_context_and_invalid_ids(self):
        payload = self.payload()
        for changes in ({"event_id": True}, {"event_id": -1}, {"revision_number": "1"}, {"body": "  "},
                        {"body": "x" * 2001}, {"request_key": "invalid"}, {"kind": "MONEY"},
                        {"assignment_id": self.assignment.pk}):
            with self.subTest(changes=changes):
                self.assertEqual(self.post({**payload, **changes}).status_code, 400)
        self.assertFalse(TimesheetCorrectionRequest.objects.exists())

    def test_notification_failure_rolls_back_request_and_manager_response(self):
        payload = self.payload()
        with patch("notifications.receivers.emit_alert_for_current_recipients", side_effect=RuntimeError("Receipt unavailable")):
            with self.assertRaisesRegex(RuntimeError, "Receipt unavailable"):
                request_correction(timesheet_id=self.timesheet.pk, actor=self.worker, payload=payload)
        self.assertFalse(TimesheetCorrectionRequest.objects.exists())
        row = self.post(payload).data
        with patch("notifications.receivers.emit_alert_for_current_recipients", side_effect=RuntimeError("Receipt unavailable")):
            with self.assertRaisesRegex(RuntimeError, "Receipt unavailable"):
                decide_correction(timesheet_id=self.timesheet.pk, request_id=row["id"], actor=self.manager,
                    payload={"status": "RESOLVED", "manager_response": "Reviewed."})
        self.assertEqual(TimesheetCorrectionRequest.objects.get().status, "OPEN")
        self.assertFalse(AlertEvent.objects.filter(kind="timesheet_correction_responded").exists())

    def test_revoked_manager_loses_inbox_detail_read_push_and_queued_email(self):
        self.post()
        event = AlertEvent.objects.get(kind="timesheet_correction_requested", user=self.manager)
        notice = event.notification
        client = client_for(self.manager)
        DeviceToken.objects.create(user=self.manager, platform="android", token="ExponentPushToken[correction-fixture]")
        self.assertEqual(client.get(f"/api/v1/alerts/{notice.pk}/").status_code, 200)
        with patch("notifications.services._broadcast") as broadcast, patch("notifications.services._send_expo_push") as push:
            _deliver_notification(notice)
        broadcast.assert_called()
        push.assert_called_once()
        PharmacyAdmin.objects.filter(pk=self.admin.pk).update(is_active=False)
        self.assertEqual(client.get(f"/api/v1/alerts/{notice.pk}/").status_code, 404)
        self.assertEqual(client.get("/api/v1/alerts/").data["count"], 0)
        self.assertEqual(client.post("/api/v1/alerts/mark-read/", {"ids": [notice.pk]}, format="json").data["marked"], 0)
        with patch("notifications.services._broadcast") as broadcast, patch("notifications.services._send_expo_push") as push:
            _deliver_notification(notice)
        broadcast.assert_not_called()
        push.assert_not_called()
        with patch("notifications.alerts.send_mail") as mail:
            deliver_alert_email(event.pk)
        mail.assert_not_called()
        event.refresh_from_db()
        self.assertEqual(event.email_status, "skipped")

    def test_mutated_context_or_bound_revision_cannot_reveal_persisted_receipt(self):
        self.post()
        row = TimesheetCorrectionRequest.objects.get()
        event = AlertEvent.objects.get(kind="timesheet_correction_requested", user=self.manager)
        original = row.context.copy()
        TimesheetCorrectionRequest.objects.filter(pk=row.pk).update(context={**original, "worker_name": "Forged private worker"})
        self.assertEqual(client_for(self.manager).get(f"/api/v1/alerts/{event.notification_id}/").status_code, 404)
        TimesheetCorrectionRequest.objects.filter(pk=row.pk).update(context=original)
        self.revision.snapshot = {**self.revision.snapshot, "worker": {"id": self.worker.pk, "name": "Changed history"}}
        self.revision.save(update_fields=["snapshot"])
        self.assertEqual(client_for(self.manager).get(f"/api/v1/alerts/{event.notification_id}/").status_code, 404)

    def test_optional_email_only_keeps_exact_content_without_an_app_receipt(self):
        AlertPreference.objects.create(user=self.manager, category="roster", app_enabled=False, email_enabled=True)
        self.post()
        event = AlertEvent.objects.get(kind="timesheet_correction_requested", user=self.manager)
        self.assertIsNone(event.notification_id)
        with patch("notifications.alerts.send_mail", return_value=1) as mail:
            deliver_alert_email(event.pk)
        self.assertIn("finished at 17:00", mail.call_args.args[1])
        self.assertIn("timesheet=", mail.call_args.args[1])
