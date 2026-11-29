"""Manager disposition of the exact roster occurrences affected by approved leave."""
from datetime import datetime, timedelta

from django.core.exceptions import ValidationError
from django.db.models import Q
from django.utils import timezone

from shifts.models import ShiftSlotAssignment
from organizations.timezone import get_booking_timezone
from workforce.models import RosterActionAudit


def assignment_interval(assignment):
    work_date = assignment.slot_date or assignment.slot.date
    tz = get_booking_timezone(assignment.shift.pharmacy, assignment.engagement_terms_snapshot)
    start = datetime.combine(work_date, assignment.slot.start_time, tzinfo=tz)
    end_date = work_date + timedelta(days=1) if assignment.slot.end_time <= assignment.slot.start_time else work_date
    end = datetime.combine(end_date, assignment.slot.end_time, tzinfo=tz)
    return start, end


def affected_leave_assignments(leave, *, lock=False):
    # Include the previous local day for an overnight assignment. The exact
    # timezone-aware interval below, rather than this coarse date filter, decides.
    qs = ShiftSlotAssignment.objects.filter(
        user_id=leave.user_id, shift__pharmacy_id=leave.pharmacy_id,
    ).filter(
        Q(slot_date__range=(leave.start_at.date() - timedelta(days=2), leave.end_at.date() + timedelta(days=1)))
        | Q(slot_date__isnull=True, slot__date__range=(leave.start_at.date() - timedelta(days=2), leave.end_at.date() + timedelta(days=1)))
    ).select_related("shift__pharmacy", "slot").order_by("pk")
    if lock:
        qs = qs.select_for_update(of=("self",))
    result = []
    for assignment in qs:
        start, end = assignment_interval(assignment)
        if start < leave.end_at and end > leave.start_at:
            result.append((assignment, start, end))
    return result


def staffing_preview(leave):
    return [
        {
            "assignment_id": assignment.pk,
            "shift_id": assignment.shift_id,
            "slot_id": assignment.slot_id,
            "start_at": start.isoformat(),
            "end_at": end.isoformat(),
            "can_request_cover": not assignment.source_offer_id and end > timezone.now(),
        }
        for assignment, start, end in affected_leave_assignments(leave)
    ]


def record_staffing_decisions(leave, actor, choices):
    """Require every affected occurrence, reject stale previews, preserve history.

    KEEP retains the leave-marked assignment without requesting replacement.
    NEEDS_COVER records an explicit gap for the roster manager. It grants no
    booking, cancellation, transfer or payment authority.
    """
    assignments = affected_leave_assignments(leave, lock=True)
    if choices is None and not assignments:
        choices = []
    if not isinstance(choices, list):
        raise ValidationError({"staffing_decisions": "Choose what happens to every affected shift before approving leave."})
    by_id = {}
    for choice in choices:
        if not isinstance(choice, dict) or type(choice.get("assignment_id")) is not int:
            raise ValidationError({"staffing_decisions": "Invalid staffing choice."})
        assignment_id = choice["assignment_id"]
        if assignment_id in by_id or choice.get("action") not in ("KEEP", "NEEDS_COVER"):
            raise ValidationError({"staffing_decisions": "Choose each affected shift once: KEEP or NEEDS_COVER."})
        by_id[assignment_id] = choice
    if set(by_id) != {assignment.pk for assignment, _, _ in assignments}:
        raise ValidationError({"staffing_decisions": "The affected shifts changed. Refresh and review every shift again."})

    snapshots = []
    for assignment, start, end in assignments:
        choice = by_id[assignment.pk]
        if choice.get("start_at") != start.isoformat() or choice.get("end_at") != end.isoformat():
            raise ValidationError({"staffing_decisions": "A shift changed since your review. Refresh before approving leave."})
        if choice["action"] == "NEEDS_COVER" and (assignment.source_offer_id or end <= timezone.now()):
            raise ValidationError({"staffing_decisions": "Only current internal roster work can be marked for cover. Review booked work through its booking workflow."})
        snapshot = {
            "assignment_id": assignment.pk, "shift_id": assignment.shift_id,
            "slot_id": assignment.slot_id, "user_id": assignment.user_id,
            "start_at": start.isoformat(), "end_at": end.isoformat(),
            "action": choice["action"],
        }
        snapshots.append(snapshot)
    # Validate the entire batch before writing evidence.
    for snapshot in snapshots:
        RosterActionAudit.objects.create(
            pharmacy_id=leave.pharmacy_id, shift_assignment_id=snapshot["assignment_id"],
            action_type=RosterActionAudit.ActionType.LEAVE_APPROVED,
            performed_by=actor, target_user_id=leave.user_id,
            details={"leave_request_id": leave.pk, "staffing_decision": snapshot},
        )
    leave.staffing_decisions = snapshots


def assignment_staffing_action(leave, assignment):
    return next((row["action"] for row in leave.staffing_decisions
                 if row.get("assignment_id") == assignment.pk), None)
