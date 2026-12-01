from copy import deepcopy
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.core.exceptions import PermissionDenied, ValidationError
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from client_profile.characterization_support import make_assignment, make_owner_with_pharmacy, make_staff_member
from shifts.models import ShiftSlotAssignment
from shifts.leave import LeaveRequestViewSet
from workforce.leave_service import create_leave, decide_leave, serialize_leave
from workforce.leave_staffing import assignment_interval, staffing_preview
from workforce.models import RosterActionAudit, WorkforceLeaveRequest
from workforce.roster.serializers import RosterAssignmentSerializer
from workforce.views import WorkforceLeaveDecisionView
from workforce.tests.leave_classification_support import classification_balance_token
from workforce.models import EmploymentEngagement


class LeaveStaffingDecisionTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy("Leave staffing")
        self.pharmacy.timezone = "Australia/Brisbane"
        self.pharmacy.save(update_fields=["timezone"])
        self.worker, self.membership = make_staff_member(self.pharmacy)
        self.membership.employment_type = 'FULL_TIME'
        self.membership.save(update_fields=['employment_type'])
        self.member = self.membership
        self.work_date = timezone.now().date() + timedelta(days=10)
        EmploymentEngagement.objects.create(membership=self.member, employment_type='FULL_TIME',
            effective_from=timezone.now().date() - timedelta(days=1), role='ASSISTANT',
            pay_basis='ABOVE_AWARD', rate_weekday='50', rate_saturday='60',
            rate_sunday='70', rate_public_holiday='100', created_by=self.owner, updated_by=self.owner)
        self.shift, self.slot, self.assignment = make_assignment(
            self.pharmacy, self.owner, self.worker, self.work_date,
        )
        self.assignment.is_rostered = True
        self.assignment.engagement_kind = 'STAFF_EMPLOYMENT'
        self.assignment.settlement_channel = 'PAYROLL'
        self.assignment.payment_preference_snapshot = 'TFN'
        self.assignment.save(update_fields=["is_rostered", 'engagement_kind', 'settlement_channel',
                                            'payment_preference_snapshot'])
        self.leave = create_leave(self.worker, {
            "slot_assignment": self.assignment.pk, "leave_type": "ANNUAL",
        })

    def choices(self, action="KEEP", leave=None):
        return [
            {key: row[key] for key in ("assignment_id", "start_at", "end_at")} | {"action": action}
            for row in staffing_preview(leave or self.leave)
        ]

    def approve(self, leave=None, action='KEEP'):
        leave = leave or self.leave
        return decide_leave(self.owner, leave.pk, 'APPROVED',
                            staffing_decisions=self.choices(action, leave),
                            balance_token=classification_balance_token(self, leave))

    def assert_pending_without_evidence(self):
        self.leave.refresh_from_db()
        self.assertEqual(self.leave.status, "PENDING")
        self.assertEqual(self.leave.staffing_decisions, [])
        self.assertFalse(RosterActionAudit.objects.filter(details__leave_request_id=self.leave.pk).exists())

    def test_approval_requires_explicit_choice_for_every_affected_occurrence(self):
        for choices in (None, [], {}, [self.choices()[0], self.choices()[0]]):
            with self.subTest(choices=choices):
                with self.assertRaises(ValidationError):
                    decide_leave(self.owner, self.leave.pk, "APPROVED", staffing_decisions=choices)
                self.assert_pending_without_evidence()

    def test_keep_preserves_assignment_history_and_projects_the_exact_choice(self):
        before = ShiftSlotAssignment.objects.values().get(pk=self.assignment.pk)
        row = self.approve()
        self.assertEqual(ShiftSlotAssignment.objects.values().get(pk=self.assignment.pk), before)
        self.assertEqual(row.staffing_decisions[0]["action"], "KEEP")
        self.assertEqual(row.staffing_decisions[0]["user_id"], self.worker.pk)
        self.assertEqual(RosterAssignmentSerializer().get_leave_request(self.assignment)["staffing_action"], "KEEP")
        self.assertEqual(RosterActionAudit.objects.filter(details__leave_request_id=row.pk).count(), 1)
        # A retry cannot duplicate evidence or silently revise the original choice.
        with self.assertRaises(ValidationError):
            decide_leave(self.owner, row.pk, "APPROVED", staffing_decisions=self.choices("NEEDS_COVER"))
        self.assertEqual(RosterActionAudit.objects.filter(details__leave_request_id=row.pk).count(), 1)

    def test_cover_intent_preserves_original_shift_slot_worker_and_pay_terms(self):
        before = ShiftSlotAssignment.objects.values().get(pk=self.assignment.pk)
        row = self.approve(action='NEEDS_COVER')
        self.assertEqual(ShiftSlotAssignment.objects.values().get(pk=self.assignment.pk), before)
        self.assertEqual(row.staffing_decisions[0]["action"], "NEEDS_COVER")
        self.assertEqual(RosterAssignmentSerializer().get_leave_request(self.assignment)["staffing_action"], "NEEDS_COVER")
        self.assertEqual(serialize_leave(row)["staffing_decisions"], row.staffing_decisions)
        self.assertEqual(ShiftSlotAssignment.objects.filter(slot=self.slot).count(), 1)

    def test_preview_handles_overnight_leave_and_half_open_boundaries(self):
        self.slot.start_time, self.slot.end_time = time(22), time(6)
        self.slot.save(update_fields=["start_time", "end_time"])
        tz = ZoneInfo("Australia/Brisbane")
        next_day = self.work_date + timedelta(days=1)
        self.leave.start_at = datetime.combine(next_day, time(1), tzinfo=tz)
        self.leave.end_at = datetime.combine(next_day, time(6), tzinfo=tz)
        self.leave.save(update_fields=["start_at", "end_at"])
        _, adjacent_slot, adjacent = make_assignment(self.pharmacy, self.owner, self.worker, next_day)
        adjacent_slot.start_time = time(6)
        adjacent_slot.save(update_fields=["start_time"])
        rows = staffing_preview(self.leave)
        self.assertEqual([row["assignment_id"] for row in rows], [self.assignment.pk])
        self.assertNotIn(adjacent.pk, [row["assignment_id"] for row in rows])
        self.assertEqual(rows[0]["start_at"], datetime.combine(self.work_date, time(22), tzinfo=tz).isoformat())
        self.assertEqual(rows[0]['timezone'], 'Australia/Brisbane')

    def test_preview_uses_accepted_occurrence_times_and_timezone_after_slot_changes(self):
        self.assignment.engagement_terms_snapshot = {
            'booking_site': {'timezone': 'Australia/Perth'},
            'occurrences': [{'slot_id': self.slot.pk, 'date': str(self.work_date),
                             'start_time': '12:00:00', 'end_time': '20:00:00'}],
        }
        self.assignment.save(update_fields=['engagement_terms_snapshot'])
        self.slot.start_time, self.slot.end_time = time(6), time(10)
        self.slot.save(update_fields=['start_time', 'end_time'])
        # Leave overlaps the agreed work, even though the mutable slot no longer does.
        zone = ZoneInfo('Australia/Perth')
        self.leave.start_at = datetime.combine(self.work_date, time(18), tzinfo=zone)
        self.leave.end_at = datetime.combine(self.work_date, time(20), tzinfo=zone)
        self.leave.save(update_fields=['start_at', 'end_at'])
        [row] = staffing_preview(self.leave)
        self.assertEqual(row['start_at'], datetime.combine(self.work_date, time(12), tzinfo=zone).isoformat())
        self.assertEqual(row['end_at'], self.leave.end_at.isoformat())
        self.assertEqual(row['timezone'], 'Australia/Perth')

    def test_new_affected_assignment_or_changed_time_rejects_stale_review_atomically(self):
        reviewed = self.choices()
        self.slot.start_time = time(8)
        self.slot.save(update_fields=["start_time"])
        with self.assertRaisesMessage(ValidationError, "shift changed"):
            decide_leave(self.owner, self.leave.pk, "APPROVED", staffing_decisions=reviewed)
        self.assert_pending_without_evidence()
        reviewed = self.choices()
        make_assignment(self.pharmacy, self.owner, self.worker, self.work_date)
        with self.assertRaisesMessage(ValidationError, "affected shifts changed"):
            decide_leave(self.owner, self.leave.pk, "APPROVED", staffing_decisions=reviewed)
        self.assert_pending_without_evidence()

    def test_unauthorized_actor_and_foreign_assignment_cannot_mutate_approval(self):
        other_owner, other_pharmacy = make_owner_with_pharmacy("Foreign scope")
        _, _, other_assignment = make_assignment(other_pharmacy, other_owner, self.worker, self.work_date)
        self.assertEqual(len(self.choices()), 1)
        with self.assertRaises(PermissionDenied):
            decide_leave(other_owner, self.leave.pk, "APPROVED", staffing_decisions=self.choices())
        with self.assertRaises(PermissionDenied):
            decide_leave(self.worker, self.leave.pk, "APPROVED", staffing_decisions=self.choices())
        foreign = self.choices()
        foreign[0]["assignment_id"] = other_assignment.pk
        with self.assertRaises(ValidationError):
            decide_leave(self.owner, self.leave.pk, "APPROVED", staffing_decisions=foreign)
        self.assert_pending_without_evidence()

    def test_fractional_boolean_and_unknown_dispositions_are_rejected(self):
        for field, value in (("assignment_id", True), ("assignment_id", float(self.assignment.pk)), ("action", "DELETE")):
            invalid = deepcopy(self.choices())
            invalid[0][field] = value
            with self.subTest(field=field, value=value), self.assertRaises(ValidationError):
                decide_leave(self.owner, self.leave.pk, "APPROVED", staffing_decisions=invalid)
            self.assert_pending_without_evidence()

    def test_existing_booking_cannot_be_released_through_leave_disposition(self):
        from shifts.models import ShiftOffer
        offer = ShiftOffer.objects.create(shift=self.shift, user=self.worker, status="ACCEPTED")
        self.assignment.source_offer = offer
        self.assignment.save(update_fields=["source_offer"])
        self.assertFalse(staffing_preview(self.leave)[0]["can_request_cover"])
        with self.assertRaisesMessage(ValidationError, "booking workflow"):
            decide_leave(self.owner, self.leave.pk, "APPROVED", staffing_decisions=self.choices("NEEDS_COVER"))
        self.assert_pending_without_evidence()
        # Accepted outside bookings are not evidence of employee paid leave.
        # Retain the booking under an explicit unpaid absence; do not bypass the
        # paid annual-leave source gate to exercise the original staffing rule.
        self.leave.leave_type = 'UNPAID'
        self.leave.save(update_fields=['leave_type'])
        decide_leave(self.owner, self.leave.pk, 'APPROVED', staffing_decisions=self.choices('KEEP'))
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.source_offer_id, offer.pk)

    def test_no_existing_assignments_requires_no_invented_disposition(self):
        start, end = assignment_interval(self.assignment)
        empty = WorkforceLeaveRequest.objects.create(
            pharmacy=self.pharmacy, membership=self.membership, user=self.worker,
            leave_type="ANNUAL", start_at=start + timedelta(days=3), end_at=end + timedelta(days=3),
        )
        self.assertEqual(self.approve(empty).staffing_decisions, [])

    def test_canonical_and_compatibility_routes_enforce_identical_approval_contract(self):
        factory = APIRequestFactory()
        canonical = WorkforceLeaveDecisionView.as_view()
        request = factory.post("/leave/decision/", {"decision": "APPROVED"}, format="json")
        force_authenticate(request, self.owner)
        self.assertEqual(canonical(request, pk=self.leave.pk).status_code, 400)
        compatibility = LeaveRequestViewSet.as_view({"post": "approve"})
        request = factory.post("/leave/approve/", {}, format="json")
        force_authenticate(request, self.owner)
        self.assertEqual(compatibility(request, pk=self.leave.pk).status_code, 400)
        request = factory.post("/leave/approve/", {"staffing_decisions": self.choices("KEEP"),
            'balance_token': classification_balance_token(self, self.leave)}, format="json")
        force_authenticate(request, self.owner)
        self.assertEqual(compatibility(request, pk=self.leave.pk).status_code, 200)
        self.leave.refresh_from_db()
        self.assertEqual(self.leave.status, "APPROVED")
