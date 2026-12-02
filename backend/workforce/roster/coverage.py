"""Compute pharmacy coverage once for roster planning and publication review."""
from collections import defaultdict
from datetime import date, datetime, timedelta

from shifts.models import ShiftSlotAssignment
from workforce.leave_staffing import assignment_interval
from workforce.models import CoverageRequirement, WorkforceLeaveRequest
from workforce.roster.validation import work_interval


def coverage_for_week(pharmacy, week_start: date, assignments: list[ShiftSlotAssignment], *, include_adjacent=False):
    requirements = list(CoverageRequirement.objects.filter(pharmacy=pharmacy, active=True).order_by("weekday", "start_time", "role", "pk"))
    if not requirements:
        return []

    if include_adjacent:
        # Overnight staffing can start on the preceding Sunday or continue
        # into the next Monday. Never count posted, non-rostered commitments.
        adjacent = ShiftSlotAssignment.objects.filter(
            shift__pharmacy=pharmacy,
            slot_date__in=(week_start - timedelta(days=1), week_start + timedelta(days=7)),
            is_rostered=True,
        ).select_related("slot", "shift__pharmacy")
        assignments = [*assignments, *adjacent]

    # Decision 52: approved leave retains the original roster assignment for
    # timesheets/payroll. Retention must not falsely count that worker as
    # available staffing during the leave window.
    planned = []
    for assignment in assignments:
        if assignment.cover_released_at:
            continue
        start, end = assignment_interval(assignment)
        planned.append((assignment, start, end))

    leave_by_worker = defaultdict(list)
    if planned:
        approved = WorkforceLeaveRequest.objects.filter(
            pharmacy_id=pharmacy.pk,
            user_id__in={assignment.user_id for assignment, _, _ in planned},
            status=WorkforceLeaveRequest.Status.APPROVED,
            start_at__lt=max(end for _, _, end in planned),
            end_at__gt=min(start for _, start, _ in planned),
        ).order_by("start_at", "end_at", "pk").values_list("user_id", "start_at", "end_at")
        for worker_id, start_at, end_at in approved:
            leave_by_worker[worker_id].append((start_at, end_at))

    # A shift can contribute to a requirement on a different work date.
    # Keep actual intervals (including overnight and adjacent-week work), not
    # buckets keyed by the date on which the assignment started.
    by_role = defaultdict(list)
    for assignment, start, end in planned:
        # Subtract every approved half-open leave interval without removing or
        # reassigning the source row. Multiple overlapping leave windows do
        # not produce duplicate staffing segments.
        cursor = start
        for leave_start, leave_end in leave_by_worker[assignment.user_id]:
            if leave_end <= cursor:
                continue
            if leave_start >= end:
                break
            if cursor < leave_start:
                by_role[assignment.shift.role_needed].append(
                    (cursor, min(leave_start, end), assignment.pk, assignment.user_id)
                )
            cursor = max(cursor, leave_end)
            if cursor >= end:
                break
        if cursor < end:
            by_role[assignment.shift.role_needed].append((cursor, end, assignment.pk, assignment.user_id))

    rows = []
    for offset in range(7):
        work_date = week_start + timedelta(days=offset)
        for requirement in [r for r in requirements if r.weekday == work_date.weekday()]:
            req_start, req_end = work_interval(pharmacy, work_date, requirement.start_time, requirement.end_time)
            hits = [(start, end, assignment_id, worker_id)
                    for start, end, assignment_id, worker_id in by_role[requirement.role]
                    if start < req_end and req_start < end]
            overlapping = list(dict.fromkeys(assignment_id for _, _, assignment_id, _ in hits))
            # Staffing is the lowest distinct-worker headcount at any moment of
            # the window, not the number of assignments touching it.
            edges = sorted({req_start, req_end, *(max(s, req_start) for s, _, _, _ in hits),
                            *(min(e, req_end) for _, e, _, _ in hits)})
            staffing = [(a, b, len({worker_id for s, e, _, worker_id in hits if s <= a and b <= e}))
                        for a, b in zip(edges, edges[1:])]
            staffed = min(count for _, _, count in staffing)
            gaps = []
            for start, end, count in staffing:
                if count >= requirement.minimum_staff:
                    continue
                if gaps and gaps[-1][1] == start and gaps[-1][2] == count:
                    gaps[-1] = (gaps[-1][0], end, count)
                else:
                    gaps.append((start, end, count))
            zone = req_start.tzinfo
            rows.append({
                "requirement_id": requirement.pk,
                "date": str(work_date),
                "role": requirement.role,
                "start_time": requirement.start_time.isoformat(timespec="minutes"),
                "end_time": requirement.end_time.isoformat(timespec="minutes"),
                "minimum_staff": requirement.minimum_staff,
                "scheduled_staff": staffed,
                "assignment_ids": overlapping,
                "is_covered": staffed >= requirement.minimum_staff,
                "shortfall": max(requirement.minimum_staff - staffed, 0),
                "uncovered_intervals": [
                    {"start_at": start.astimezone(zone).isoformat(), "end_at": end.astimezone(zone).isoformat(),
                     "scheduled_staff": count}
                    for start, end, count in gaps
                ],
            })
    return rows


def coverage_warnings(rows):
    """Return user-visible facts that the existing publish contract can key."""
    warnings = []
    for row in rows:
        if row["is_covered"]:
            continue
        work_date = row["date"]

        def local_label(value):
            instant = datetime.fromisoformat(value)
            precision = "microseconds" if instant.microsecond else "seconds" if instant.second else "minutes"
            clock = instant.time().isoformat(timespec=precision)
            return clock if str(instant.date()) == work_date else f"{instant.date()} {clock}"

        needed = row["minimum_staff"]
        windows = "; ".join(
            f"{local_label(gap['start_at'])} to {local_label(gap['end_at'])} "
            f"({gap['scheduled_staff']} scheduled, {needed} needed)"
            for gap in row["uncovered_intervals"]
        )
        role = "pharmacy assistant" if row["role"] == "ASSISTANT" else row["role"].lower().replace("_", " ")
        warnings.append({
            "type": "COVERAGE_SHORTFALL",
            "message": f"{work_date}, {role} staffing shortfall: {windows}.",
            **{field: row[field] for field in ("requirement_id", "date", "role", "start_time", "end_time",
                                              "minimum_staff", "scheduled_staff", "shortfall", "uncovered_intervals")},
        })
    return warnings
