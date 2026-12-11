"""Publication parity for manager/worker dashboard reads and My Confirmed Shifts."""
from datetime import date, time, timedelta

from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_verified_pharmacist
from memberships.models import Membership
from organizations.proprietor_test_support import verified_publication_proprietor
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment
from workforce.models import RosterPeriod
from workforce.roster.copying import copy_roster_week


class ConfirmedRosterPublicationTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy("Confirmed roster pharmacy")
        verified_publication_proprietor(self.pharmacy, self.owner)
        self.pharmacy.timezone = "Australia/Brisbane"
        self.pharmacy.save(update_fields=["timezone"])
        self.worker = make_verified_pharmacist()
        Membership.objects.create(
            user=self.worker, pharmacy=self.pharmacy, role="PHARMACIST",
            employment_type="FULL_TIME", status=Membership.Status.ACCEPTED, is_active=True,
        )
        today = date.today()
        self.monday = today - timedelta(days=today.weekday())
        self.future_monday = self.monday + timedelta(days=14)
        self.owner_client = client_for(self.owner)
        self.worker_client = client_for(self.worker)

    def assignment(self, day, *, visibility="FULL_PART_TIME", period=None, shift=None, worker=None):
        if shift is None:
            shift = Shift.objects.create(
                pharmacy=self.pharmacy, created_by=self.owner, role_needed="PHARMACIST",
                employment_type="FULL_TIME" if period else "LOCUM", visibility=visibility,
                is_roster_container=period is not None, payment_status="NOT_REQUIRED" if period else "PAID",
            )
        slot = ShiftSlot.objects.create(
            shift=shift, roster_period=period, date=day, start_time=time(9), end_time=time(17),
        )
        return ShiftSlotAssignment.objects.create(
            shift=shift, slot=slot, slot_date=day, user=worker or self.worker,
            unit_rate=65, is_rostered=period is not None,
        )

    def dashboard(self, *, owner=False, workspace="internal"):
        client = self.owner_client if owner else self.worker_client
        role = "owner" if owner else "pharmacist"
        params = {"workspace": workspace}
        if workspace == "internal":
            params["pharmacy_id"] = self.pharmacy.pk
        response = client.get(f"/api/v1/dashboard/{role}/", params)
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def confirmed(self):
        response = self.worker_client.get("/api/v1/my-confirmed-shifts/")
        self.assertEqual(response.status_code, 200, response.data)
        results = response.data["results"] if isinstance(response.data, dict) else response.data
        return {row["id"]: row for row in results}

    def test_copied_draft_stays_off_confirmed_reads_until_published_without_hiding_bookings(self):
        source = RosterPeriod.objects.create(pharmacy=self.pharmacy, week_start=self.monday - timedelta(days=21))
        self.assignment(source.week_start, period=source)
        # Period creation/playback is local to the test; publication operation is covered by its own API suite.
        RosterPeriod.objects.filter(pk=source.pk).update(status=RosterPeriod.Status.PUBLISHED)
        draft, counts = copy_roster_week(source, self.future_monday, self.owner)
        self.assertEqual(counts["assignments_copied"], 1)
        copied = ShiftSlotAssignment.objects.get(slot__roster_period=draft)
        self.assertIsNone(copied.slot.unpublished_at)
        self.assertEqual(draft.status, RosterPeriod.Status.DRAFT)

        # Genuine locum assignments at the same pharmacy in the same draft week.
        public = self.assignment(self.future_monday + timedelta(days=1), visibility="PLATFORM")
        community = self.assignment(self.future_monday + timedelta(days=2), visibility="LOCUM_CASUAL")
        self.assertEqual(set(self.confirmed()), {public.shift_id, community.shift_id})
        for owner in (False, True):
            with self.subTest(owner=owner):
                data = self.dashboard(owner=owner)
                # The historic source week stays counted by the existing roll-up.
                self.assertEqual(data["confirmed_shifts_count"], 3)
                self.assertEqual(data["shift_summary"]["confirmed_count"], 3)
                self.assertNotIn(copied.shift_id, {
                    event.get("target_id") for event in data["activity"] if event.get("kind") == "confirmed"
                })
        self.assertEqual(self.dashboard(workspace="platform")["confirmed_shifts_count"], 1)

        RosterPeriod.objects.filter(pk=draft.pk).update(
            status=RosterPeriod.Status.PUBLISHED, published_at=timezone.now(), published_by=self.owner,
        )
        confirmed = self.confirmed()
        self.assertEqual(set(confirmed), {copied.shift_id, public.shift_id, community.shift_id})
        self.assertEqual(
            [item["assignment_id"] for item in confirmed[copied.shift_id]["assigned_occurrences"]], [copied.pk],
        )
        self.assertEqual(self.dashboard()["confirmed_shifts_count"], 4)
        self.assertEqual(self.dashboard(owner=True)["confirmed_shifts_count"], 4)
        self.assertEqual(self.dashboard(workspace="platform")["confirmed_shifts_count"], 1)

    def test_published_colleague_cannot_confirm_my_draft_and_mixed_payload_omits_draft(self):
        published_period = RosterPeriod.objects.create(pharmacy=self.pharmacy, week_start=self.future_monday)
        colleague = make_verified_pharmacist()
        published = self.assignment(self.future_monday, period=published_period, worker=colleague)
        RosterPeriod.objects.filter(pk=published_period.pk).update(status=RosterPeriod.Status.PUBLISHED)
        draft_day = self.future_monday + timedelta(days=7)
        draft = RosterPeriod.objects.create(pharmacy=self.pharmacy, week_start=draft_day)
        hidden = self.assignment(draft_day, period=draft, shift=published.shift)
        self.assertEqual(self.confirmed(), {})
        self.assertEqual(self.dashboard()["confirmed_shifts_count"], 0)
        self.assertEqual(self.dashboard(owner=True)["confirmed_shifts_count"], 1)

        ShiftSlotAssignment.objects.filter(pk=published.pk).update(user=self.worker)
        row = self.confirmed()[published.shift_id]
        self.assertEqual([slot["id"] for slot in row["slots"]], [published.slot_id])
        self.assertEqual([item["assignment_id"] for item in row["assigned_occurrences"]], [published.pk])
        self.assertNotIn(hidden.slot_id, [item["slot_id"] for item in row["assigned_occurrences"]])
        self.assertEqual(self.dashboard()["confirmed_shifts_count"], 1)
