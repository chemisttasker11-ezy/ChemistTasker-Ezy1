"""Timesheet representations for the API: checks, a timesheet (list or detail, per viewer) and the period summary."""
from datetime import date
from organizations.timezone import get_pharmacy_timezone

from django.db.models import Q
from django.core.exceptions import PermissionDenied
from django.utils.dateparse import parse_datetime
from attendance.models import AttendanceSession
from workforce.models import Timesheet, TimesheetCheck, TimesheetPeriod, WorkforceLeaveRequest
from workforce.permissions import can_manage_pharmacy, can_view_worker_timesheet, require_manage_pharmacy
from workforce.timesheet_builder import ensure_period_timesheets
from workforce.timesheet_checks import _latest_revision, effective_open_checks, latest_check_decision, payroll_cover_flags, included_payroll_cover
from users.presentation import user_display_name


def serialize_check(check):
    decision = latest_check_decision(check)
    return {
        "id": check.pk,
        "identity_key": check.identity_key,
        "code": check.code,
        "severity": check.severity,
        "work_date": str(check.work_date) if check.work_date else None,
        "message": check.message,
        "details": check.details,
        "decision": None if not decision else {
            "decision": decision.decision,
            "reason": decision.reason,
            "decided_by": decision.decided_by_id,
            "created_at": decision.created_at.isoformat(),
        },
    }


def _with_recovery_targets(snapshot, timesheet):
    period = timesheet.period
    roster_dates = {
        row["assignment_id"]: date.fromisoformat(row["date"])
        for row in snapshot.get("roster", [])
    }
    carried_dates = {day for day in roster_dates.values() if not period.start_date <= day <= period.end_date}
    if not carried_dates:
        return snapshot
    covering = Q(pk__in=[])
    for day in carried_dates:
        covering |= Q(start_date__lte=day, end_date__gte=day)
    open_periods = TimesheetPeriod.objects.filter(covering, pharmacy_id=period.pharmacy_id).exclude(
        status=TimesheetPeriod.Status.LOCKED)
    # Listing a roster-date period creates an eligible worker's missing sheet.
    for other in open_periods.exclude(timesheets__user_id=timesheet.user_id):
        ensure_period_timesheets(other)
    sheets = list(Timesheet.objects.filter(
        user_id=timesheet.user_id, period__in=open_periods,
    ).values_list("pk", "period__start_date", "period__end_date"))
    zone = get_pharmacy_timezone(period.pharmacy)
    locked = list(TimesheetPeriod.objects.filter(
        pharmacy_id=period.pharmacy_id, status=TimesheetPeriod.Status.LOCKED,
    ).order_by("start_date", "pk").values("id", "start_date", "end_date"))

    def recovery(row):
        day = roster_dates.get(row.get("assignment_id"))
        if day not in carried_dates:
            return row
        # A source correction is forbidden if ANY locked period touches the
        # rostered or recorded span, even if another open report covers the date.
        dates = [day]
        for key in ("rostered_start", "rostered_end", "actual_start", "actual_end"):
            if row.get(key):
                stamp = parse_datetime(row[key])
                if stamp is not None:
                    dates.append(stamp.astimezone(zone).date())
        blockers = [
            {"id": item["id"], "start_date": str(item["start_date"]), "end_date": str(item["end_date"])}
            for item in locked if item["start_date"] <= max(dates) and item["end_date"] >= min(dates)
        ]
        matching = sorted((end - start, pk) for pk, start, end in sheets if start <= day <= end)
        return {
            **row, "recovery_roster_date": str(day),
            "recovery_timesheet_id": matching[0][1] if matching and not blockers else None,
            "recovery_blocking_periods": blockers,
        }

    return {**snapshot, "days": [recovery(row) for row in snapshot.get("days", [])]}

def attendance_link_options(snapshot, day):
    if not day.get("actual_start"):
        return []
    start = parse_datetime(day["actual_start"])
    end = parse_datetime(day["actual_end"]) if day.get("actual_end") else None
    return [
        {key: roster[key] for key in ("assignment_id", "start", "end")}
        for roster in snapshot.get("roster", [])
        if roster["assignment_id"] == day.get("assignment_id") or (
            start < parse_datetime(roster["end"]) and (end is None or end > parse_datetime(roster["start"]))
        )
    ]


def _with_attendance_link_options(snapshot, timesheet):
    days = {row["session_id"]: row for row in snapshot.get("days", []) if row.get("session_id")}
    unlinked_ids = AttendanceSession.objects.filter(
        pk__in=days, user_id=timesheet.user_id, pharmacy_id=timesheet.period.pharmacy_id,
        assignment__isnull=True, is_provisional=False,
    ).values_list("pk", flat=True)
    options = {pk: attendance_link_options(snapshot, days[pk]) for pk in unlinked_ids}
    return {**snapshot, "days": [
        {**row, "attendance_link_options": options[row["session_id"]]}
        if options.get(row.get("session_id")) else row for row in snapshot.get("days", [])
    ]}


def serialize_timesheet(timesheet, *, detail=False, user=None):
    if user is not None and not can_view_worker_timesheet(user, timesheet):
        raise PermissionDenied("You cannot view this timesheet.")
    revision = _latest_revision(timesheet)
    manager_view = bool(user) and can_manage_pharmacy(user, timesheet.period.pharmacy)
    effective = effective_open_checks(revision) if revision else []
    effective_blockers = sum(1 for check in effective if check.severity == TimesheetCheck.Severity.BLOCKER)
    effective_warnings = sum(1 for check in effective if check.severity == TimesheetCheck.Severity.WARNING)
    totals = (revision.snapshot.get("totals") or {}) if revision else {}
    data = {
        "id": timesheet.pk,
        "period_id": timesheet.period_id,
        "worker": {"id": timesheet.user_id, "name": user_display_name(timesheet.user)},
        "membership_id": timesheet.membership_id,
        "status": timesheet.status,
        "needs_rebuild": timesheet.needs_rebuild,
        "revision_number": revision.revision_number if revision else None,
        "rostered_minutes": timesheet.rostered_minutes,
        "planned_break_minutes": timesheet.planned_break_minutes,
        "planned_paid_break_minutes": totals.get("planned_paid_break_minutes", 0),
        "planned_unpaid_break_minutes": totals.get("planned_unpaid_break_minutes", timesheet.planned_break_minutes),
        "planned_total_break_minutes": totals.get("planned_total_break_minutes", timesheet.planned_break_minutes),
        "actual_work_minutes": totals.get("actual_work_minutes", timesheet.worked_minutes),
        "recorded_paid_break_minutes": totals.get("recorded_paid_break_minutes", 0),
        "recorded_unpaid_break_minutes": totals.get("recorded_unpaid_break_minutes", 0),
        "contracted_minutes": timesheet.contracted_minutes,
        "worked_minutes": timesheet.worked_minutes,
        "approved_leave_minutes": timesheet.approved_leave_minutes,
        "reviewed_minutes": timesheet.reviewed_minutes,
        "blocking_checks": effective_blockers,
        "warning_checks": effective_warnings,
        "generated_blocking_checks": timesheet.blocking_checks,
        "generated_warning_checks": timesheet.warning_checks,
        "comments_count": timesheet.comments.count(),
        "last_built_at": timesheet.last_built_at.isoformat() if timesheet.last_built_at else None,
    }
    if detail and manager_view and revision:
        data["payroll_cover_flags"] = payroll_cover_flags(timesheet, revision)
        data["included_payroll_cover"] = included_payroll_cover(timesheet, revision)
    if detail:
        snapshot = revision.snapshot if revision else None
        if snapshot:
            snapshot = {key: value for key, value in snapshot.items() if key != "payroll_cover_routing"}
            if manager_view:
                snapshot = _with_recovery_targets(snapshot, timesheet)
                snapshot = _with_attendance_link_options(snapshot, timesheet)
        # Newly opened periods can contain uncalculated timesheets without a revision.
        # Retain the pharmacy and locked-period authority even without snapshot data.
        data.update({
            "pharmacy": {"id": timesheet.period.pharmacy_id, "name": timesheet.period.pharmacy.name},
            "period_status": timesheet.period.status,
            "period_timezone": timesheet.period.timezone,
            "snapshot": snapshot,
            "checks": [serialize_check(check) for check in revision.checks.all().order_by("work_date", "severity", "code", "id")] if revision else [],
            "effective_blocking_checks": effective_blockers,
            "effective_warning_checks": effective_warnings,
            "comments": [
                {
                    "id": comment.pk,
                    "author_id": comment.author_id,
                    "author_name": user_display_name(comment.author),
                    "body": comment.body,
                    "worker_visible": comment.worker_visible,
                    "created_at": comment.created_at.isoformat(),
                }
                for comment in timesheet.comments.select_related("author").all()
                if comment.worker_visible or manager_view
            ],
        })
    return data


def period_summary(period, user):
    require_manage_pharmacy(user, period.pharmacy)
    ensure_period_timesheets(period)
    qs = list(period.timesheets.prefetch_related("revisions__checks__decisions").all())
    blocking_timesheets = 0
    warning_checks = 0
    for row in qs:
        revision = _latest_revision(row)
        if not revision:
            continue
        open_checks = effective_open_checks(revision)
        if any(check.severity == TimesheetCheck.Severity.BLOCKER for check in open_checks):
            blocking_timesheets += 1
        warning_checks += sum(1 for check in open_checks if check.severity == TimesheetCheck.Severity.WARNING)
    return {
        "period_id": period.pk,
        "pharmacy_id": period.pharmacy_id,
        "start_date": str(period.start_date),
        "end_date": str(period.end_date),
        "status": period.status,
        "total_timesheets": len(qs),
        "blocking_timesheets": blocking_timesheets,
        "warning_checks": warning_checks,
        "pending_leave_requests": WorkforceLeaveRequest.objects.filter(
            pharmacy=period.pharmacy,
            status=WorkforceLeaveRequest.Status.PENDING,
            start_at__date__lte=period.end_date,
            end_at__date__gte=period.start_date,
        ).count(),
        "open_sessions": AttendanceSession.objects.filter(
            pharmacy=period.pharmacy,
            ended_at__isnull=True,
            started_at__date__lte=period.end_date,
        ).count(),
        "ready_timesheets": sum(1 for row in qs if row.status in {Timesheet.Status.READY, Timesheet.Status.SUBMITTED, Timesheet.Status.APPROVED}),
    }
