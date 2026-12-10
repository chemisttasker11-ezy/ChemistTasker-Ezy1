"""Roster-vs-actual reconciliation: matching attendance to rostered shifts and raising the timesheet checks
(with their tolerances), and the effective state of a revision's checks."""
from django.db.models import F

from attendance.models import ProvisionalAttendance
from workforce.models import TimesheetCheckDecision, TimesheetPeriod
from workforce.timesheet_core import _check, _serialize_dt


CHECK_START_TOLERANCE_MINUTES = 5


CHECK_FINISH_TOLERANCE_MINUTES = 5


CHECK_DURATION_TOLERANCE_MINUTES = 5


CHECK_BREAK_TOLERANCE_MINUTES = 5


def payroll_cover_days(days):
    by_session = {}
    for day in days:
        if day.get("session_id") and not day.get("assignment_id") and day.get("actual_end") and day["worked_minutes"] > 0:
            by_session.setdefault(day["session_id"], []).append(day)
    return by_session


def approved_tfn_backfills(timesheet, session_ids):
    return ProvisionalAttendance.objects.filter(
        status=ProvisionalAttendance.Status.APPROVED,
        session_id__in=session_ids,
        session__user_id=timesheet.user_id,
        session__pharmacy_id=timesheet.period.pharmacy_id,
        session__is_provisional=False,
        backfill_assignment_id=F("session__assignment_id"),
        backfill_assignment__user_id=timesheet.user_id,
        backfill_assignment__shift__pharmacy_id=timesheet.period.pharmacy_id,
        backfill_assignment__is_rostered=False,
        backfill_assignment__payment_preference_snapshot="TFN",
        backfill_assignment__settlement_channel__in=("PAYROLL", "TIMESHEET_ONLY"),
    )


def payroll_cover_flags(timesheet, revision):
    snapshot = revision.snapshot
    period = timesheet.period
    payroll_enabled = (
        snapshot.get("pharmacy", {}).get("use_chemisttasker_payroll")
        if period.status == TimesheetPeriod.Status.LOCKED else period.payroll_preparation_enabled()
    )
    if not payroll_enabled:
        return []
    days = payroll_cover_days(snapshot.get("days", []))
    included = snapshot.get("payroll_cover_routing", {})
    covers = approved_tfn_backfills(timesheet, days.keys()).filter(decided_at__lte=revision.created_at)
    from django.core.exceptions import ValidationError
    from shifts.engagement import validate_tfn_payroll_profile
    try:  # the same rule the include action enforces
        validate_tfn_payroll_profile(timesheet.user)
        details_complete = True
    except ValidationError:
        details_complete = False
    return [
        {
            "session_id": session_id,
            "date": days[session_id][0]["date"],
            "worked_minutes": sum(day["worked_minutes"] for day in days[session_id]),
            "payroll_details_complete": details_complete,
            "message": "Approved cover hours are not in the payroll file",
        }
        for session_id in covers.order_by("session_id").values_list("session_id", flat=True)
        if str(session_id) not in included
    ]


def included_payroll_cover(timesheet, revision):
    # Read the reviewed routing, not today's profile. Managers must be able to
    # undo a mistaken selection even if the worker subsequently changes profile.
    days = payroll_cover_days(revision.snapshot.get("days", []))
    return [
        {"session_id": int(key), "date": days[int(key)][0]["date"],
         "worked_minutes": sum(day["worked_minutes"] for day in days[int(key)]),
         "payroll_details_complete": True, "message": "Approved cover hours included in payroll"}
        for key in revision.snapshot.get("payroll_cover_routing", {})
        if int(key) in days
    ]


def _nearest_roster(session_row, roster_rows, used_assignment_ids):
    if session_row.get("assignment_id"):
        for row in roster_rows:
            if row["assignment_id"] == session_row["assignment_id"]:
                return row
        return None
    candidates = [
        row for row in roster_rows
        if row["date"] == session_row["clock_in_date"] and row["assignment_id"] not in used_assignment_ids
        and not row["requires_attendance_link"]
    ]
    if not candidates:
        return None
    return min(candidates, key=lambda r: abs((r["start"] - session_row["actual_start"]).total_seconds()))


def _break_plan(roster):
    roster = roster or {}
    legacy = roster.get("planned_break_minutes", 0)
    return {"planned_break_minutes": legacy,
            "planned_breaks": roster.get("planned_breaks", []),
            "planned_paid_break_minutes": roster.get("planned_paid_break_minutes", 0),
            "planned_unpaid_break_minutes": roster.get("planned_unpaid_break_minutes", legacy),
            "planned_total_break_minutes": roster.get("planned_total_break_minutes", legacy)}


def _compare_roster_and_actual(session_rows, roster_rows, approved_legacy_assignment_ids, *, period):
    checks = []
    day_rows = []
    used = set()

    for session in session_rows:
        roster = _nearest_roster(session, roster_rows, used)
        unlinked_carryover = not session["assignment_id"] and session["crosses_period_boundary"]
        if period.payroll_preparation_enabled() and session["overlaps_period"] and (
            unlinked_carryover or (session["payroll_assignment"] and not roster)
        ):
            checks.append(_check(
                "UNLINKED_PAYROLL_CARRYOVER", "BLOCKER",
                "Link this attendance to its published payroll roster assignment before approval."
                if unlinked_carryover else
                "This attendance is linked to a shift whose roster week is not published. "
                "Publish that roster week before approval.",
                work_date=session["date"], identity_parts=["session", session["session_id"]],
                details={"session_id": session["session_id"]},
            ))
        owns_comparison = roster and period.start_date <= roster["date"] <= period.end_date
        if roster:
            used.add(roster["assignment_id"])
        else:
            checks.append(_check(
                "WORK_WITHOUT_ROSTER", "WARNING", "Worked attendance has no matching rostered shift.",
                work_date=session["date"], identity_parts=["session", session["session_id"]],
                details={"session_id": session["session_id"]},
            ))

        if owns_comparison:
            roster_date = roster["date"]
            full = session["full_totals"]
            start_diff = int(round(abs((session["actual_start"] - roster["start"]).total_seconds()) / 60.0))
            if start_diff > CHECK_START_TOLERANCE_MINUTES:
                checks.append(_check(
                    "START_DIFFERS_FROM_ROSTER", "WARNING",
                    f"Clock-in differs from rostered start by {start_diff} minutes.",
                    work_date=roster_date, identity_parts=["session", session["session_id"], "start"],
                    details={"session_id": session["session_id"], "assignment_id": roster["assignment_id"], "difference_minutes": start_diff},
                ))
            if session["actual_end"]:
                finish_diff = int(round(abs((session["actual_end"] - roster["end"]).total_seconds()) / 60.0))
                if finish_diff > CHECK_FINISH_TOLERANCE_MINUTES:
                    checks.append(_check(
                        "FINISH_DIFFERS_FROM_ROSTER", "WARNING",
                        f"Clock-out differs from rostered finish by {finish_diff} minutes.",
                        work_date=roster_date, identity_parts=["session", session["session_id"], "finish"],
                        details={"session_id": session["session_id"], "assignment_id": roster["assignment_id"], "difference_minutes": finish_diff},
                    ))
                duration_diff = abs(full["work_minutes"] - max(roster["minutes"] - roster["planned_break_minutes"], 0))
                if duration_diff > CHECK_DURATION_TOLERANCE_MINUTES:
                    checks.append(_check(
                        "DURATION_DIFFERS_FROM_ROSTER", "WARNING",
                        f"Worked duration differs from rostered span less planned break by {duration_diff} minutes.",
                        work_date=roster_date, identity_parts=["session", session["session_id"], "duration"],
                        details={"session_id": session["session_id"], "assignment_id": roster["assignment_id"], "difference_minutes": duration_diff},
                    ))
            break_diff = abs(full["break_minutes"] - roster.get("planned_total_break_minutes", roster["planned_break_minutes"]))
            if break_diff > CHECK_BREAK_TOLERANCE_MINUTES:
                checks.append(_check(
                    "BREAK_DIFFERS_FROM_PLAN", "WARNING",
                    f"Recorded break differs from the planned break by {break_diff} minutes.",
                    work_date=roster_date, identity_parts=["session", session["session_id"], "break"],
                    details={"session_id": session["session_id"], "assignment_id": roster["assignment_id"], "difference_minutes": break_diff},
                ))

        row = {
            "session_id": session["session_id"],
            "clock_out_note": session.get("clock_out_note", ""),
            "assignment_id": roster["assignment_id"] if roster else None,
            "actual_start": _serialize_dt(session["actual_start"]),
            "actual_end": _serialize_dt(session["actual_end"]),
            "rostered_start": _serialize_dt(roster["start"]) if roster else None,
            "rostered_end": _serialize_dt(roster["end"]) if roster else None,
            **_break_plan(roster),
            "start_variance_minutes": (
                (session["actual_start"] - roster["start"]).total_seconds() / 60
                if owns_comparison else None
            ),
            "finish_variance_minutes": (
                (session["actual_end"] - roster["end"]).total_seconds() / 60
                if owns_comparison and session["actual_end"] else None
            ),
        }
        for index, day in enumerate(session["days"]):
            day_rows.append({
                **row,
                "date": str(day["date"]),
                "worked_start": _serialize_dt(day.get("slice_start")),
                "worked_end": _serialize_dt(day.get("slice_end")),
                "start_variance_minutes": row["start_variance_minutes"] if index == 0 else None,
                "finish_variance_minutes": row["finish_variance_minutes"] if index == 0 else None,
                "recorded_break_minutes": day["break_minutes"],
                "worked_minutes": day["work_minutes"],
                "actual_work_minutes": day["actual_work_minutes"],
                "recorded_paid_break_minutes": day["paid_break_minutes"],
                "recorded_unpaid_break_minutes": day["unpaid_break_minutes"],
                "recorded_legacy_break_minutes": day["legacy_break_minutes"],
            })

    for roster in roster_rows:
        if roster["assignment_id"] in used or roster["assignment_id"] in approved_legacy_assignment_ids:
            continue
        checks.append(_check(
            "ROSTER_WITHOUT_ATTENDANCE", "BLOCKER", "Rostered shift has no attendance session or approved leave.",
            work_date=roster["date"], identity_parts=["assignment", roster["assignment_id"]],
            details={"assignment_id": roster["assignment_id"]},
        ))
        day_rows.append({
            "date": str(roster["date"]),
            "session_id": None,
            "assignment_id": roster["assignment_id"],
            "actual_start": None,
            "actual_end": None,
            "worked_start": None,
            "worked_end": None,
            "recorded_break_minutes": 0,
            "worked_minutes": 0,
            "actual_work_minutes": 0,
            "recorded_paid_break_minutes": 0,
            "recorded_unpaid_break_minutes": 0,
            "recorded_legacy_break_minutes": 0,
            "rostered_start": _serialize_dt(roster["start"]),
            "rostered_end": _serialize_dt(roster["end"]),
            **_break_plan(roster),
        })
    day_rows.sort(key=lambda row: (row["date"], row.get("actual_start") or row.get("rostered_start") or ""))
    return day_rows, checks


def _latest_revision(timesheet):
    return timesheet.revisions.order_by("-revision_number", "-id").first()


def latest_check_decision(check):
    return check.decisions.order_by("-created_at", "-id").first()


def effective_open_checks(revision):
    result = []
    for check in revision.checks.all().order_by("work_date", "severity", "code", "id"):
        decision = latest_check_decision(check)
        resolved = bool(decision and decision.decision in {
            TimesheetCheckDecision.Decision.RESOLVED,
            TimesheetCheckDecision.Decision.WAIVED,
        })
        if not resolved:
            result.append(check)
    return result
