"""Manager disposition of the exact roster occurrences affected by approved leave."""
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError
from django.db.models import Q
from django.utils import timezone

from shifts.models import ShiftSlotAssignment
from shifts.occurrences import assignment_occurrence
from workforce.models import RosterActionAudit


def assignment_interval(assignment):
    occurrence = assignment_occurrence(assignment)
    work_date = date.fromisoformat(occurrence['date'])
    start_time, end_time = (time.fromisoformat(occurrence[key]) for key in ('start_time', 'end_time'))
    tz = ZoneInfo(occurrence['timezone'])
    start = datetime.combine(work_date, start_time, tzinfo=tz)
    end_date = work_date + timedelta(days=1) if end_time <= start_time else work_date
    end = datetime.combine(end_date, end_time, tzinfo=tz)
    return start, end


def affected_leave_assignments(leave, *, lock=False):
    # Include the previous local day for an overnight assignment. The exact
    # timezone-aware interval below, rather than this coarse date filter, decides.
    qs = ShiftSlotAssignment.objects.filter(
        user_id=leave.user_id, shift__pharmacy_id=leave.pharmacy_id,
    ).filter(
        Q(slot_date__range=(leave.start_at.date() - timedelta(days=2), leave.end_at.date() + timedelta(days=1)))
        | Q(slot_date__isnull=True, slot__date__range=(leave.start_at.date() - timedelta(days=2), leave.end_at.date() + timedelta(days=1)))
    ).select_related("shift__pharmacy", "slot", "source_offer").order_by("pk")
    if lock:
        qs = qs.select_for_update(of=("self",))
    result = []
    for assignment in qs:
        start, end = assignment_interval(assignment)
        if start < leave.end_at and end > leave.start_at:
            result.append((assignment, start, end))
    return result


def assignment_allows_internal_cover(assignment):
    """A historic accepted outside booking is not an internal staff vacancy."""
    from shifts.engagement import KIND_INDEPENDENT_CONTRACTOR, KIND_SHIFT_EMPLOYMENT, KIND_STAFF_EMPLOYMENT
    return not (
        assignment.source_offer_id or assignment.cover_released_at
        or assignment.engagement_kind in (KIND_INDEPENDENT_CONTRACTOR, KIND_SHIFT_EMPLOYMENT)
        or (assignment.engagement_terms_accepted_at and assignment.engagement_kind != KIND_STAFF_EMPLOYMENT)
    )


def staffing_preview(leave):
    from shifts.escalation import allowed_tiers
    from workforce.models import RosterCoverVacancy
    vacancies = {row.original_assignment_id: row for row in
                 RosterCoverVacancy.objects.filter(original_assignment__user_id=leave.user_id,
                                                  shift__pharmacy_id=leave.pharmacy_id)}
    return [
        {
            "assignment_id": assignment.pk,
            "shift_id": assignment.shift_id,
            "slot_id": assignment.slot_id,
            "start_at": start.isoformat(),
            "end_at": end.isoformat(),
            "timezone": start.tzinfo.key,
            "can_request_cover": assignment_allows_internal_cover(assignment) and end > timezone.now(),
            "role": assignment.shift.role_needed,
            "cover_audiences": allowed_tiers(leave.pharmacy)[1:],
            "cover_vacancy": ({"id": vacancies[assignment.pk].pk,
                               "status": vacancies[assignment.pk].status,
                               "audience": vacancies[assignment.pk].audience,
                               "shift_id": vacancies[assignment.pk].shift_id}
                              if assignment.pk in vacancies else None),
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
        if choice["action"] == "NEEDS_COVER" and (not assignment_allows_internal_cover(assignment) or end <= timezone.now()):
            raise ValidationError({"staffing_decisions": "Only current internal roster work can be marked for cover. Review booked work through its booking workflow."})
        snapshot = {
            "assignment_id": assignment.pk, "shift_id": assignment.shift_id,
            "slot_id": assignment.slot_id, "user_id": assignment.user_id,
            "start_at": start.isoformat(), "end_at": end.isoformat(),
            "timezone": start.tzinfo.key,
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
    return assignments


def assignment_staffing_action(leave, assignment):
    return next((row["action"] for row in leave.staffing_decisions
                 if row.get("assignment_id") == assignment.pk), None)


def retained_leave_publication_proof(assignment, approved_leaves, start, end):
    """Return reviewable facts only for the same occurrence explicitly kept on leave."""
    if not approved_leaves or not assignment.is_rostered or not assignment_allows_internal_cover(assignment):
        return None
    expected = {
        'assignment_id': assignment.pk, 'shift_id': assignment.shift_id, 'slot_id': assignment.slot_id,
        'user_id': assignment.user_id, 'start_at': start.isoformat(), 'end_at': end.isoformat(),
        'timezone': start.tzinfo.key, 'action': 'KEEP',
    }
    facts = []
    for leave in approved_leaves:
        if not (leave.start_at < end and leave.end_at > start) or not isinstance(leave.staffing_decisions, list):
            return None
        if not any(
                isinstance(row, dict) and all(row.get(key) == value for key, value in expected.items())
                for row in leave.staffing_decisions):
            return None
        facts.append({'leave_id': leave.pk, 'overlap_start_at': max(start, leave.start_at).isoformat(),
                      'overlap_end_at': min(end, leave.end_at).isoformat()})
    return {k: v for k, v in expected.items() if k != 'action'} | {'approved_overlaps': facts}
