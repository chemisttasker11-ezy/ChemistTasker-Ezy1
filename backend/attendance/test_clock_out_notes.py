"""Clock-out explanations belong to one immutable event, including unknown-outcome retries."""
from datetime import timedelta
from unittest.mock import patch

from django.core.exceptions import ValidationError
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from attendance.approvals import get_effective_session_timeline
from attendance.models import AttendanceEvent, AttendanceSession, PharmacyQRSession
from attendance.views import ManagerSessionTimelineView
from attendance.worker_api import WorkerClockOutView
from client_profile.characterization_support import make_owner_with_pharmacy, make_user
from workforce.models import Timesheet, TimesheetPeriod
from workforce.timesheet_builder import build_timesheet


class ClockOutNoteContracts(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy("Clock Note Pharmacy")
        self.worker = make_user("PHARMACIST")
        self.session = AttendanceSession.objects.create(
            pharmacy=self.pharmacy, user=self.worker,
            started_at=timezone.now() - timedelta(hours=3),
        )
        AttendanceEvent.objects.create(
            session=self.session, event_type="CLOCK_IN", source="MOBILE_QR",
            occurred_at=self.session.started_at,
        )
        self.qr = PharmacyQRSession.objects.create(
            pharmacy=self.pharmacy, code="clock-note-qr", expires_at=timezone.now() + timedelta(minutes=5),
        )
        self.factory = APIRequestFactory()
        verifier = patch("attendance.transitions.verify_signed_pharmacy_qr", return_value=(True, self.qr, ""))
        verifier.start()
        self.addCleanup(verifier.stop)

    def post(self, body=None, user=None):
        payload = {"qr_token": "test-token", "observed_session_id": self.session.pk, "note": "Closing stock count"}
        payload.update(body or {})
        request = self.factory.post("/attendance/worker/clock-out/", payload, format="json")
        force_authenticate(request, user=user or self.worker)
        return WorkerClockOutView.as_view()(request)

    def test_note_saved_atomically_with_clock_out_and_projection(self):
        response = self.post({"note": "  Closing stock count  "})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response["Cache-Control"], "private, no-store")
        event = self.session.events.get(event_type="CLOCK_OUT")
        self.assertEqual(event.clock_out_note, "Closing stock count")
        self.assertEqual(get_effective_session_timeline(self.session)[-1]["clock_out_note"], event.clock_out_note)
        event.clock_out_note = "Changed after completion"
        with self.assertRaises(ValidationError):
            event.save()
        self.session.refresh_from_db()
        work_date = self.session.started_at.date()
        period = TimesheetPeriod.objects.create(
            pharmacy=self.pharmacy, start_date=work_date-timedelta(days=1), end_date=work_date+timedelta(days=1),
            timezone="Australia/Brisbane", created_by=self.owner,
        )
        sheet = Timesheet.objects.create(period=period, user=self.worker)
        revision = build_timesheet(sheet.pk, actor=self.owner)
        self.assertEqual(revision.snapshot["days"][0]["clock_out_note"], "Closing stock count")

    def test_retry_after_later_shift_starts_does_not_close_later_shift(self):
        self.assertEqual(self.post().status_code, 200)
        later = AttendanceSession.objects.create(pharmacy=self.pharmacy, user=self.worker, started_at=timezone.now())
        with patch("attendance.transitions.timezone.now", return_value=timezone.now()+timedelta(hours=4)):
            response = self.post()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["session_id"], self.session.pk)
        later.refresh_from_db()
        self.assertIsNone(later.ended_at)
        self.assertEqual(self.session.events.filter(event_type="CLOCK_OUT").count(), 1)

    def test_changed_retry_note_is_conflict_and_preserves_original(self):
        self.assertEqual(self.post().status_code, 200)
        response = self.post({"note": "A different explanation"})
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data["code"], "CLOCK_OUT_NOTE_CONFLICT")
        self.assertEqual(self.session.events.get(event_type="CLOCK_OUT").clock_out_note, "Closing stock count")

    def test_stale_or_other_workers_session_cannot_receive_note(self):
        response = self.post({"observed_session_id": self.session.pk+100})
        self.assertEqual(response.status_code, 409)
        self.assertEqual(self.post(user=make_user("PHARMACIST")).status_code, 409)
        self.assertFalse(self.session.events.filter(event_type="CLOCK_OUT").exists())

    def test_invalid_note_and_session_leave_break_and_session_untouched(self):
        AttendanceEvent.objects.create(
            session=self.session, event_type="BREAK_START", source="IN_APP", occurred_at=timezone.now(),
        )
        for note in ["x"*1001, True, {"message": "note"}]:
            with self.subTest(note_type=type(note).__name__):
                self.assertEqual(self.post({"note": note}).status_code, 400)
        for session_id in [True, 0, "-1", "١"]:
            self.assertEqual(self.post({"observed_session_id": session_id}).status_code, 409)
        self.assertFalse(self.session.events.filter(event_type__in=["CLOCK_OUT", "BREAK_END"]).exists())

    def test_nonempty_note_requires_session_binding_and_blank_legacy_call_works(self):
        request = self.factory.post("/attendance/worker/clock-out/", {"qr_token": "test-token", "note": "late"}, format="json")
        force_authenticate(request, user=self.worker)
        self.assertEqual(WorkerClockOutView.as_view()(request).status_code, 400)
        request = self.factory.post("/attendance/worker/clock-out/", {"qr_token": "test-token"}, format="json")
        force_authenticate(request, user=self.worker)
        self.assertEqual(WorkerClockOutView.as_view()(request).status_code, 200)

    def test_manager_note_read_keeps_pharmacy_scope(self):
        self.assertEqual(self.post().status_code, 200)
        other_owner, _ = make_owner_with_pharmacy("Other Note Pharmacy")
        for actor, expected in [(self.owner, 200), (other_owner, 403), (self.worker, 403)]:
            request = self.factory.get("/attendance/manager/timeline/")
            force_authenticate(request, user=actor)
            response = ManagerSessionTimelineView.as_view()(request, session_id=self.session.pk)
            self.assertEqual(response.status_code, expected)
            self.assertEqual(response["Cache-Control"], "private, no-store")
            if expected == 200:
                self.assertEqual(response.data["timeline"][-1]["clock_out_note"], "Closing stock count")
