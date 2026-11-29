"""One shift of a published roster week: unpublish, edit, republish with a notification choice (owner decision)."""
from datetime import date, datetime, time, timedelta
from unittest import mock

from django.core.exceptions import PermissionDenied, ValidationError
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from client_profile.characterization_support import make_owner_with_pharmacy, make_user
from memberships.models import Membership
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment
from attendance.eligibility import EligibilityType, resolve_attendance_eligibility
from workforce.models import RosterActionAudit, RosterPeriod
from workforce.roster.serializers import RosterAssignmentSerializer
from workforce.roster.publication import (
    get_worker_published_roster,
    republish_roster_shift,
    unpublish_roster_shift,
)


class RosterShiftRepublishTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy("Roster Pharmacy")
        self.week = date(2030, 1, 7)  # a Monday
        self.period = RosterPeriod.objects.create(pharmacy=self.pharmacy, week_start=self.week, created_by=self.owner)
        self.workers = [make_user("PHARMACIST"), make_user("PHARMACIST")]
        self.slots = []
        for offset, worker in enumerate(self.workers):
            Membership.objects.create(user=worker, pharmacy=self.pharmacy, role="PHARMACIST",
                                      employment_type="FULL_TIME", status=Membership.Status.ACCEPTED, is_active=True)
            shift = Shift.objects.create(pharmacy=self.pharmacy, role_needed="PHARMACIST", created_by=self.owner)
            day = self.week + timedelta(days=offset)
            slot = ShiftSlot.objects.create(shift=shift, date=day, start_time=time(9), end_time=time(17))
            ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=day, user=worker, is_rostered=True)
            self.slots.append(slot)
        RosterPeriod.objects.filter(pk=self.period.pk).update(status=RosterPeriod.Status.PUBLISHED)

    def test_unpublish_edit_republish_one_shift(self):
        slot, worker = self.slots[0], self.workers[0]
        with self.assertRaises(ValidationError):
            slot.end_time = time(18)
            slot.save()

        with self.assertRaises(PermissionDenied):
            unpublish_roster_shift(slot, worker)
        unpublish_roster_shift(slot, self.owner)
        self.assertEqual(get_worker_published_roster(worker), [], "a shift being edited is hidden from its worker")
        self.assertEqual(len(get_worker_published_roster(self.workers[1])), 1, "the rest of the week stays published")

        slot.refresh_from_db()
        slot.end_time = time(18)
        slot.save()  # editable while unpublished

        with mock.patch("notifications.alerts.emit_alert") as notify, self.captureOnCommitCallbacks(execute=True):
            republish_roster_shift(slot, self.owner, notify="worker")
        self.assertEqual([call.kwargs['recipient_ids'] for call in notify.call_args_list], [[worker.pk]])
        self.assertEqual(len(get_worker_published_roster(worker)), 1)
        with self.assertRaises(ValidationError):
            slot.refresh_from_db()
            slot.save()  # published again: locked
        self.assertEqual(
            list(RosterActionAudit.objects.values_list("action_type", flat=True).order_by("created_at")),
            ["SHIFT_UNPUBLISHED", "SHIFT_REPUBLISHED"],
        )

    def test_republish_can_notify_the_whole_team_or_nobody(self):
        slot = self.slots[0]
        unpublish_roster_shift(slot, self.owner)
        with mock.patch("notifications.alerts.emit_alert") as notify, self.captureOnCommitCallbacks(execute=True):
            republish_roster_shift(slot, self.owner, notify="team")
        self.assertEqual({call.kwargs['recipient_ids'][0] for call in notify.call_args_list}, {w.pk for w in self.workers})

        unpublish_roster_shift(slot, self.owner)
        with mock.patch("notifications.alerts.emit_alert") as notify, self.captureOnCommitCallbacks(execute=True):
            republish_roster_shift(slot, self.owner, notify="none")
        notify.assert_not_called()
        with self.assertRaises(ValidationError):
            republish_roster_shift(slot, self.owner)

    def test_republish_alert_is_idempotent_for_the_same_audit(self):
        from notifications.alerts import emit_alert
        from notifications.models import AlertEvent

        slot, worker = self.slots[0], self.workers[0]
        unpublish_roster_shift(slot, self.owner)
        with self.captureOnCommitCallbacks(execute=True):
            republish_roster_shift(slot, self.owner, notify="worker")
        audit = RosterActionAudit.objects.get(action_type=RosterActionAudit.ActionType.SHIFT_REPUBLISHED)
        event_key = f'roster-shift:{audit.pk}:republished'
        emit_alert(event_key=event_key, kind='roster_republished', recipient_ids=[worker.pk],
                   action_url='/dashboard/pharmacist/roster')
        self.assertEqual(AlertEvent.objects.filter(user=worker, event_key=event_key).count(), 1)

    def test_republish_requires_the_edited_shift_to_still_belong_to_a_published_week(self):
        slot = self.slots[0]
        unpublish_roster_shift(slot, self.owner)
        slot.refresh_from_db()
        slot.date = slot.date + timedelta(days=7)
        slot.save()

        with self.assertRaisesMessage(
            ValidationError,
            "This shift must belong to a published roster week before it can be republished.",
        ):
            republish_roster_shift(slot, self.owner, notify="none")

        slot.refresh_from_db()
        self.assertIsNotNone(slot.unpublished_at)
        self.assertFalse(
            RosterActionAudit.objects.filter(action_type=RosterActionAudit.ActionType.SHIFT_REPUBLISHED).exists()
        )

    def test_republish_notification_failure_is_non_fatal_after_commit(self):
        slot = self.slots[0]
        unpublish_roster_shift(slot, self.owner)
        with mock.patch("notifications.alerts.emit_alert", side_effect=RuntimeError("broker unavailable")):
            with self.captureOnCommitCallbacks(execute=True):
                republish_roster_shift(slot, self.owner, notify="worker")

        slot.refresh_from_db()
        self.assertIsNone(slot.unpublished_at)
        audit = RosterActionAudit.objects.get(action_type=RosterActionAudit.ActionType.SHIFT_REPUBLISHED)
        self.assertEqual(audit.details["slot_id"], slot.id)

    def test_roster_assignment_contract_exposes_per_shift_publication_state(self):
        assignment = ShiftSlotAssignment.objects.select_related(
            "slot__roster_period", "shift__pharmacy", "user",
        ).get(slot=self.slots[0])
        before = RosterAssignmentSerializer(assignment).data
        self.assertTrue(before["is_published_roster"])
        self.assertFalse(before["is_unpublished"])

        unpublish_roster_shift(self.slots[0], self.owner)
        assignment = ShiftSlotAssignment.objects.select_related(
            "slot__roster_period", "shift__pharmacy", "user",
        ).get(pk=assignment.pk)
        after = RosterAssignmentSerializer(assignment).data
        self.assertTrue(after["is_published_roster"])
        self.assertTrue(after["is_unpublished"])

    def test_republish_can_move_to_another_published_week(self):
        next_week = self.week + timedelta(days=7)
        next_period = RosterPeriod.objects.create(
            pharmacy=self.pharmacy,
            week_start=next_week,
            created_by=self.owner,
            status=RosterPeriod.Status.PUBLISHED,
        )
        slot = self.slots[0]
        unpublish_roster_shift(slot, self.owner)
        slot.refresh_from_db()
        slot.date = next_week
        slot.save()
        slot.assignments.update(slot_date=next_week)

        republish_roster_shift(slot, self.owner, notify="none")

        slot.refresh_from_db()
        self.assertIsNone(slot.unpublished_at)
        audit = RosterActionAudit.objects.get(action_type=RosterActionAudit.ActionType.SHIFT_REPUBLISHED)
        self.assertEqual(audit.details["period_id"], next_period.pk)

    def test_published_roster_mutations_require_per_shift_unpublish(self):
        assignment = ShiftSlotAssignment.objects.get(slot=self.slots[0])
        client = APIClient()
        client.force_authenticate(self.owner)

        denied_assignment_update = client.patch(
            f"/api/v1/roster-owner/{assignment.pk}/",
            {"user": self.workers[1].pk},
            format="json",
        )
        self.assertEqual(denied_assignment_update.status_code, 400, denied_assignment_update.content)
        assignment.refresh_from_db()
        self.assertEqual(assignment.user_id, self.workers[0].pk)

        denied_shift_update = client.patch(
            f"/api/v1/roster-shifts/{self.slots[0].shift_id}/",
            {"user_id": self.workers[1].pk},
            format="json",
        )
        self.assertEqual(denied_shift_update.status_code, 400, denied_shift_update.content)
        assignment.refresh_from_db()
        self.assertEqual(assignment.user_id, self.workers[0].pk)

        denied_delete = client.delete(f"/api/v1/roster-owner/{assignment.pk}/")
        self.assertEqual(denied_delete.status_code, 400, denied_delete.content)
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=assignment.pk).exists())

        denied_escalate = client.post(
            f"/api/v1/roster-shifts/{self.slots[0].shift_id}/escalate/",
            {"target_visibility": "PLATFORM"},
            format="json",
        )
        self.assertEqual(denied_escalate.status_code, 400, denied_escalate.content)
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=assignment.pk).exists())

        unpublish_roster_shift(self.slots[0], self.owner)
        allowed_delete = client.delete(f"/api/v1/roster-owner/{assignment.pk}/")
        self.assertEqual(allowed_delete.status_code, 204, allowed_delete.content)

    def test_unpublished_shift_is_hidden_from_legacy_worker_and_open_shift_apis(self):
        worker = self.workers[0]
        assignment = ShiftSlotAssignment.objects.get(slot=self.slots[0])
        client = APIClient()
        client.force_authenticate(worker)

        visible = client.get(f"/api/v1/roster-worker/?pharmacy={self.pharmacy.pk}")
        self.assertEqual(visible.status_code, 200, visible.content)
        visible_rows = visible.data.get("results", visible.data) if isinstance(visible.data, dict) else visible.data
        self.assertIn(assignment.pk, {row["id"] for row in visible_rows})

        unpublish_roster_shift(self.slots[0], self.owner)

        hidden = client.get(f"/api/v1/roster-worker/?pharmacy={self.pharmacy.pk}")
        self.assertEqual(hidden.status_code, 200, hidden.content)
        hidden_rows = hidden.data.get("results", hidden.data) if isinstance(hidden.data, dict) else hidden.data
        self.assertNotIn(assignment.pk, {row["id"] for row in hidden_rows})

        # Vacant roster slots are created while the period is still draft, then become locked when the week is published.
        RosterPeriod.objects.filter(pk=self.period.pk).update(status=RosterPeriod.Status.DRAFT)
        vacant_shift = Shift.objects.create(
            pharmacy=self.pharmacy,
            role_needed="PHARMACIST",
            visibility="FULL_PART_TIME",
            is_roster_container=True,
            created_by=self.owner,
        )
        vacant_slot = ShiftSlot.objects.create(
            shift=vacant_shift,
            date=self.week + timedelta(days=2),
            start_time=time(9),
            end_time=time(17),
            roster_period=self.period,
        )
        RosterPeriod.objects.filter(pk=self.period.pk).update(status=RosterPeriod.Status.PUBLISHED)
        open_before = client.get(
            f"/api/v1/community-shifts/?pharmacy={self.pharmacy.pk}&unassigned=true"
        )
        self.assertEqual(open_before.status_code, 200, open_before.content)
        open_before_rows = open_before.data.get("results", open_before.data) if isinstance(open_before.data, dict) else open_before.data
        self.assertIn(vacant_shift.pk, {row["id"] for row in open_before_rows})

        unpublish_roster_shift(vacant_slot, self.owner)
        open_after = client.get(
            f"/api/v1/community-shifts/?pharmacy={self.pharmacy.pk}&unassigned=true"
        )
        self.assertEqual(open_after.status_code, 200, open_after.content)
        open_after_rows = open_after.data.get("results", open_after.data) if isinstance(open_after.data, dict) else open_after.data
        self.assertNotIn(vacant_shift.pk, {row["id"] for row in open_after_rows})

    def test_unpublished_roster_assignment_cannot_confer_normal_clock_in_eligibility(self):
        worker = self.workers[0]
        assignment = ShiftSlotAssignment.objects.get(slot=self.slots[0])
        target_time = timezone.make_aware(
            datetime.combine(self.slots[0].date, time(10)),
            timezone.get_current_timezone(),
        )
        before = resolve_attendance_eligibility(
            worker,
            self.pharmacy,
            target_time=target_time,
            assignment_id=assignment.pk,
        )
        self.assertTrue(before.is_eligible)
        self.assertEqual(before.eligibility_type, EligibilityType.CONFIRMED_ASSIGNMENT)

        unpublish_roster_shift(self.slots[0], self.owner)

        after = resolve_attendance_eligibility(
            worker,
            self.pharmacy,
            target_time=target_time,
            assignment_id=assignment.pk,
        )
        self.assertNotEqual(after.eligibility_type, EligibilityType.CONFIRMED_ASSIGNMENT)
