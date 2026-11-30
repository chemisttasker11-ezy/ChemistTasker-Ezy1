from datetime import date, datetime, time, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.test import TestCase
from client_profile.characterization_support import make_owner_with_pharmacy, make_user
from notifications.models import AlertEvent, AlertPreference
from shifts.engagement import KIND_INDEPENDENT_CONTRACTOR, KIND_STAFF_EMPLOYMENT, KIND_SHIFT_EMPLOYMENT
from shifts.models import Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment
from shifts.reminders import emit_due_booking_reminders


class BookingReminderTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy()
        self.pharmacy.timezone = "Australia/Sydney"
        self.pharmacy.save(update_fields=["timezone"])
        self.worker = make_user("PHARMACIST")
        # DST begins on 4 Oct. 09:00 AEDT is 22:00 UTC on 3 Oct.
        self.start = datetime(2026, 10, 3, 22, tzinfo=dt_timezone.utc)

    def booking(self, *, kind=KIND_INDEPENDENT_CONTRACTOR, status=ShiftOffer.Status.ACCEPTED,
                visibility="PLATFORM", confirmed_at=None, roster_container=False):
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            role_needed="PHARMACIST", employment_type="LOCUM", visibility=visibility,
            is_roster_container=roster_container)
        slot = ShiftSlot.objects.create(shift=shift, date=date(2026, 10, 4),
            start_time=time(9), end_time=time(17))
        offer = ShiftOffer.objects.create(shift=shift, user=self.worker, slot=slot, status=status)
        assignment = ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date,
            user=self.worker, source_offer=offer, engagement_kind=kind,
            engagement_terms_snapshot={"booking_site": {"timezone": "Australia/Sydney"}})
        ShiftSlotAssignment.objects.filter(pk=assignment.pk).update(
            assigned_at=confirmed_at or self.start - timedelta(days=3))
        assignment.refresh_from_db()
        return assignment

    def run_at(self, instant):
        with patch("shifts.reminders.timezone.now", return_value=instant):
            emit_due_booking_reminders()

    def test_dst_windows_once_and_only_for_confirmed_outside_relationship(self):
        outside = self.booking()
        group = self.booking(kind=KIND_SHIFT_EMPLOYMENT, visibility="OWNER_CHAIN")
        favourite = self.booking(visibility="LOCUM_CASUAL")
        self.booking(kind=KIND_STAFF_EMPLOYMENT)
        self.booking(kind=KIND_STAFF_EMPLOYMENT, visibility="FULL_PART_TIME")
        self.booking(status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.run_at(self.start - timedelta(hours=24, seconds=1))
        self.assertFalse(AlertEvent.objects.exists())
        self.pharmacy.timezone = "Australia/Perth"
        self.pharmacy.save(update_fields=["timezone"])
        for _ in range(2):
            self.run_at(self.start - timedelta(hours=24))
        self.assertEqual(AlertEvent.objects.count(), 3)
        self.assertSetEqual(set(AlertEvent.objects.values_list("event_key", flat=True)),
            {f"reminder:{a.pk}:initial:24h" for a in (outside, group, favourite)})
        for _ in range(2):
            self.run_at(self.start - timedelta(hours=2))
        self.assertEqual(AlertEvent.objects.count(), 6)
        self.assertEqual(set(AlertEvent.objects.values_list("user_id", flat=True)), {self.worker.pk})
        self.run_at(self.start)
        self.assertEqual(AlertEvent.objects.count(), 6)

    def test_whole_post_reminder_uses_the_matching_frozen_occurrence_not_edited_slot(self):
        booking = self.booking()
        self.assertIsNone(booking.source_offer.offered_start_time)
        snapshot = booking.engagement_terms_snapshot
        snapshot["occurrences"] = [
            {"slot_id": booking.slot_id, "date": "2026-10-05", "start_time": "07:00:00"},
            {"slot_id": booking.slot_id, "date": "2026-10-04", "start_time": "09:00:00"},
        ]
        booking.engagement_terms_snapshot = snapshot
        booking.save(update_fields=["engagement_terms_snapshot"])
        # A synthetic mutation simulates later slot drift; the confirmed
        # occurrence's accepted time, not the current listing, is authoritative.
        ShiftSlot.objects.filter(pk=booking.slot_id).update(start_time=time(8))
        self.run_at(self.start - timedelta(hours=26))
        self.run_at(self.start - timedelta(hours=25))
        self.assertFalse(AlertEvent.objects.exists())
        self.run_at(self.start - timedelta(hours=24))
        self.assertEqual(AlertEvent.objects.get().event_key, f"reminder:{booking.pk}:initial:24h")
        self.run_at(self.start - timedelta(hours=3))
        self.assertEqual(AlertEvent.objects.count(), 1)
        self.run_at(self.start - timedelta(hours=2))
        self.assertEqual(AlertEvent.objects.count(), 2)

    def test_snapshot_with_no_matching_occurrence_does_not_guess_a_schedule(self):
        booking = self.booking()
        snapshot = booking.engagement_terms_snapshot
        snapshot["occurrences"] = [
            {"slot_id": booking.slot_id, "date": "2026-10-05", "start_time": "09:00:00"},
        ]
        booking.engagement_terms_snapshot = snapshot
        booking.save(update_fields=["engagement_terms_snapshot"])
        self.run_at(self.start - timedelta(hours=24))
        self.assertFalse(AlertEvent.objects.exists())

    def test_internal_roster_container_never_sends_posted_reminders(self):
        booking = self.booking(roster_container=True)
        # Legacy rows can carry outside engagement kinds; the actual roster
        # container still belongs to the roster-publication notification flow.
        from shifts.reminders import reminder_due
        self.assertIsNone(reminder_due(booking, self.start - timedelta(hours=24)))
        self.run_at(self.start - timedelta(hours=24))
        self.run_at(self.start - timedelta(hours=2))
        self.assertFalse(AlertEvent.objects.exists())

    def test_explicit_empty_or_invalid_occurrences_do_not_use_legacy_fallback(self):
        for occurrences in ([], None, [None], {"slot_id": 1}):
            with self.subTest(occurrences=occurrences):
                booking = self.booking()
                booking.engagement_terms_snapshot["occurrences"] = occurrences
                booking.save(update_fields=["engagement_terms_snapshot"])
        self.run_at(self.start - timedelta(hours=24))
        self.run_at(self.start - timedelta(hours=2))
        self.assertFalse(AlertEvent.objects.exists())

    def test_malformed_frozen_snapshot_does_not_guess_or_abort_other_bookings(self):
        from shifts.reminders import reminder_due
        for snapshot in (
            [], "invalid", {"booking_site": []},
            {"agreed_booking_changes": []},
            {"agreed_booking_changes": {"start_time": "25:00:00"}},
            {"agreed_booking_changes": {"start_time": None}},
            {"reminder_schedule": []},
            {"reminder_schedule": {"version": []}},
            {"reminder_schedule": {"confirmed_at": None}},
            {"reminder_schedule": {"confirmed_at": "2026-02-31T00:00:00Z"}},
        ):
            with self.subTest(snapshot=snapshot):
                booking = self.booking()
                booking.engagement_terms_snapshot = snapshot
                booking.save(update_fields=["engagement_terms_snapshot"])
                self.assertIsNone(reminder_due(booking, self.start - timedelta(hours=24)))
        good = self.booking()
        invalid_occurrence = self.booking()
        invalid_occurrence.engagement_terms_snapshot["occurrences"] = [
            {"slot_id": invalid_occurrence.slot_id, "date": "2026-10-04", "start_time": "25:00:00"},
        ]
        invalid_occurrence.save(update_fields=["engagement_terms_snapshot"])
        self.assertIsNone(reminder_due(invalid_occurrence, self.start - timedelta(hours=24)))
        self.run_at(self.start - timedelta(hours=24))
        self.assertEqual(list(AlertEvent.objects.values_list("event_key", flat=True)),
                         [f"reminder:{good.pk}:initial:24h"])

    def test_late_confirmation_and_cancellation_skip_stale_reminders(self):
        late = self.booking(confirmed_at=self.start - timedelta(hours=8))
        cancelled = self.booking()
        cancelled.delete()
        self.run_at(self.start - timedelta(hours=7))
        self.assertFalse(AlertEvent.objects.exists())
        self.run_at(self.start - timedelta(hours=1))
        self.assertEqual(AlertEvent.objects.get().event_key, f"reminder:{late.pk}:initial:2h")

    def test_optional_channel_preferences_and_accepted_start_version(self):
        booking = self.booking()
        AlertPreference.objects.create(user=self.worker, category="reminders", app_enabled=False, email_enabled=False)
        self.run_at(self.start - timedelta(hours=24))
        event = AlertEvent.objects.get()
        self.assertIsNone(event.notification)
        self.assertEqual(event.email_status, "skipped")
        snapshot = booking.engagement_terms_snapshot
        snapshot["agreed_booking_changes"] = {"start_time": "10:00:00", "notes": "Revised"}
        snapshot["reminder_schedule"] = {"version": "schedule-two",
                                         "confirmed_at": (self.start - timedelta(hours=25)).isoformat()}
        booking.engagement_terms_snapshot = snapshot
        booking.save(update_fields=["engagement_terms_snapshot"])
        self.run_at(self.start - timedelta(hours=23))
        self.assertTrue(AlertEvent.objects.filter(event_key=f"reminder:{booking.pk}:schedule-two:24h").exists())
        snapshot["agreed_booking_changes"]["notes"] = "Notes only"
        booking.save(update_fields=["engagement_terms_snapshot"])
        self.run_at(self.start - timedelta(hours=22))
        self.assertEqual(AlertEvent.objects.count(), 2)
