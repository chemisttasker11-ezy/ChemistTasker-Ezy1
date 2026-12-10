"""Building and rebuilding timesheets: one per worker per period, each build a new revision when its inputs
changed."""
from copy import copy

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from attendance.models import AttendanceSession
from workforce.models import Timesheet, TimesheetCheck, TimesheetPeriod, TimesheetRevision, TimesheetSegment
from workforce.timesheet_checks import _compare_roster_and_actual, _latest_revision, approved_tfn_backfills, payroll_cover_days
from workforce.timesheet_core import _check, _hash, _local_date, _minutes, _period_bounds, _serialize_dt
from workforce.timesheet_data import _active_membership, _attach_employment_engagements, _contracted_minutes, _modern_leave, _pending_leave_count, _roster_rows, _session_rows, _worker_ids_for_period
from users.presentation import user_display_name


PAYROLL_PROJECTION_VERSION = 1


def has_current_payroll_projection(revision):
    return bool(revision and revision.snapshot.get("payroll_projection_version") == PAYROLL_PROJECTION_VERSION
                and "roster" in revision.snapshot)


def ensure_period_timesheets(period):
    with transaction.atomic():
        period = TimesheetPeriod.objects.select_for_update(of=("self",)).get(pk=period.pk)
        if period.status == TimesheetPeriod.Status.LOCKED:
            return
        for user_id in _worker_ids_for_period(period):
            membership = _active_membership(user_id, period.pharmacy_id)
            Timesheet.objects.get_or_create(period=period, user_id=user_id, defaults={"membership": membership})


def _locked_timesheet_and_period_for_build(timesheet_id):
    """Lock the period before the timesheet so builds share transition/lock order."""
    period_id = Timesheet.objects.values_list("period_id", flat=True).get(pk=timesheet_id)
    # Source invalidation holds the timesheet until its period FK check commits.
    # Keep period writers serialized while allowing that check's KEY SHARE lock.
    period = (
        TimesheetPeriod.objects.select_for_update(of=("self",), no_key=True)
        .select_related("pharmacy")
        .get(pk=period_id)
    )
    timesheet = (
        Timesheet.objects.select_for_update(of=("self",))
        .select_related("user", "membership")
        .get(pk=timesheet_id)
    )
    if timesheet.period_id != period.pk:
        raise ValidationError("Timesheet period changed. Refresh and retry.")
    timesheet.period = period
    return timesheet, period


def _timesheet_projection(timesheet, period, *, timezone_name=None):
    # Reproject legacy approvals in their original zone without changing stored location data.
    if timezone_name:
        period = copy(period)
        period.pharmacy = copy(period.pharmacy)
        period.pharmacy.timezone = timezone_name
    start_bound, end_bound, tz = _period_bounds(period)
    tz_name = str(tz)
    membership = _active_membership(timesheet.user_id, period.pharmacy_id)
    session_rows, segments, checks = _session_rows(timesheet.user_id, period, start_bound, end_bound, tz)
    roster_rows = _roster_rows(
        timesheet.user_id, period, tz,
        attended_assignment_ids={session["assignment_id"] for session in session_rows if session["assignment_id"]},
        overlapping_assignment_ids={
            session["assignment_id"] for session in session_rows
            if session["assignment_id"] and session["overlaps_period"]
        },
    )
    # Linked assignments from another period route attendance without adding scheduled time here.
    period_roster_rows = [row for row in roster_rows if period.start_date <= row["date"] <= period.end_date]
    modern_leave = _modern_leave(timesheet.user_id, period, start_bound, end_bound)
    slot_linked_assignment_ids = {
        leave.slot_assignment_id
        for leave in modern_leave
        if leave.slot_assignment_id
    }
    fully_leave_covered_assignment_ids = {
        roster["assignment_id"]
        for roster in period_roster_rows
        if any(leave.start_at <= roster["start"] and leave.end_at >= roster["end"] for leave in modern_leave)
    }
    approved_leave_assignment_ids = slot_linked_assignment_ids | fully_leave_covered_assignment_ids
    day_rows, comparison_checks = _compare_roster_and_actual(
        session_rows, roster_rows, approved_leave_assignment_ids,
        period=period,
    )
    for roster in roster_rows:
        del roster["requires_attendance_link"]
    checks.extend(comparison_checks)
    # Fail closed: an ABN (invoiced) booking routed to PAYROLL would be paid twice. Only a routing fix clears it.
    for roster in roster_rows:
        if (period.payroll_preparation_enabled() and roster["settlement_channel"] == "PAYROLL"
                and roster["payment_preference"] == "ABN"):
            checks.append(_check(
                "CONTRADICTORY_PAYROLL_ROUTING", "BLOCKER",
                "This booking is an ABN (invoiced) booking but is routed to payroll. "
                "Contact support to correct its routing before approval.",
                work_date=roster["date"], identity_parts=["assignment", roster["assignment_id"]],
                details={"assignment_id": roster["assignment_id"]},
            ))

    engagement_rows, missing_engagement_dates = _attach_employment_engagements(
        day_rows,
        timesheet.user_id,
        period,
        invoice_assignment_ids={row["assignment_id"] for row in roster_rows if row["settlement_channel"] == "INVOICE"},
    )
    # Approved TFN cover a manager chose to include in payroll. Its days took the worker's dated agreement
    # above like every payroll row (owner, 2026-12-10: "as normal"); a missing one is the usual warning.
    cover_routing = {}
    if period.payroll_preparation_enabled():
        cover_days = payroll_cover_days(day_rows)
        covers = approved_tfn_backfills(timesheet, cover_days.keys()).filter(
            pk__in=timesheet.payroll_cover_inclusions.values("cover_id"),
        )
        cover_routing = {
            str(session_id): assignment_id
            for session_id, assignment_id in covers.values_list("session_id", "backfill_assignment_id")
        }
    for missing_date in missing_engagement_dates:
        checks.append(_check(
            "MISSING_EMPLOYMENT_ENGAGEMENT",
            "WARNING",
            "No dated employment engagement covers this worked/rostered date. Add one, or resolve or waive this warning; payroll can still be approved.",
            work_date=missing_date,
            identity_parts=["employment-engagement", timesheet.user_id, missing_date],
            details={"membership_id": membership.pk if membership else None},
        ))

    pending_leave_count = _pending_leave_count(timesheet.user_id, period, start_bound, end_bound)
    if pending_leave_count:
        checks.append(_check(
            "PENDING_LEAVE", "WARNING", f"{pending_leave_count} leave request(s) are pending review.",
            identity_parts=["period", period.pk, "worker", timesheet.user_id],
            details={"pending_leave_count": pending_leave_count},
        ))

    leave_minutes = 0
    leave_rows = []
    counted_leave_intervals = []
    from workforce.leave_pay_treatment import projected_leave_pay_treatment
    for leave in modern_leave:
        requested_start = max(leave.start_at, start_bound)
        requested_end = min(leave.end_at, end_bound)
        scheduled_minutes = 0
        for roster in period_roster_rows:
            s = max(requested_start, roster["start"])
            e = min(requested_end, roster["end"])
            if s >= e:
                continue
            mins = _minutes(s, e)
            scheduled_minutes += mins
            counted_leave_intervals.append((s, e))
            segments.append({
                "segment_type": "LEAVE", "started_at": s, "ended_at": e, "minutes": mins,
                "source_type": "WORKFORCE_LEAVE", "source_id": str(leave.pk),
                "metadata": {"leave_type": leave.leave_type, "assignment_id": roster["assignment_id"],
                             **({'pay_treatment': projected_leave_pay_treatment(leave, s, e, roster=roster)}
                                if leave.pay_treatment_snapshot else {})},
            })
        leave_rows.append({
            "id": leave.pk, "leave_type": leave.leave_type,
            "start_at": requested_start.isoformat(), "end_at": requested_end.isoformat(),
            "minutes": scheduled_minutes,
            "note": "Approved leave minutes count only overlap with published rostered work in this non-payroll phase.",
            **({'pay_treatment': projected_leave_pay_treatment(leave, requested_start, requested_end)}
               if leave.pay_treatment_snapshot else {}),
        })

    # Sum the union of scheduled leave intervals so overlapping records cannot
    # inflate the summary. This is reviewed-time display, not a leave entitlement engine.
    merged_leave = []
    for start, end in sorted(counted_leave_intervals, key=lambda pair: pair[0]):
        if not merged_leave or start > merged_leave[-1][1]:
            merged_leave.append([start, end])
        else:
            merged_leave[-1][1] = max(merged_leave[-1][1], end)
    leave_minutes = sum(_minutes(start, end) for start, end in merged_leave)

    # Flag contradictory evidence instead of silently counting worked time and
    # approved leave for the same interval. A manager can investigate/waive the
    # warning, but the original attendance and leave records remain unchanged.
    for work_segment in segments:
        if work_segment["segment_type"] != "WORK" and work_segment["metadata"].get("break_kind") != "PAID":
            continue
        if any(work_segment["started_at"] < leave.end_at and leave.start_at < work_segment["ended_at"] for leave in modern_leave):
            checks.append(_check(
                "WORK_OVERLAPS_APPROVED_LEAVE", "WARNING",
                "Recorded work overlaps approved leave.",
                work_date=_local_date(work_segment["started_at"], tz),
                identity_parts=["work-leave", work_segment["source_id"], work_segment["started_at"].isoformat()],
                details={"source_id": work_segment["source_id"]},
            ))

    rostered_minutes = sum(r["minutes"] for r in period_roster_rows)
    planned_break_minutes = sum(r["planned_break_minutes"] for r in period_roster_rows)
    actual_work_minutes = sum(s["minutes"] for s in segments if s["segment_type"] == "WORK")
    recorded_paid_break_minutes = sum(s["minutes"] for s in segments
        if s["segment_type"] == "BREAK" and s["metadata"].get("break_kind") == "PAID")
    recorded_unpaid_break_minutes = sum(s["minutes"] for s in segments
        if s["segment_type"] == "BREAK" and s["metadata"].get("break_kind") != "PAID")
    worked_minutes = actual_work_minutes + recorded_paid_break_minutes
    contracted_minutes = _contracted_minutes(membership, period)

    source_payload = {
        "period": [period.pk, str(period.start_date), str(period.end_date)],
        "worker_id": timesheet.user_id,
        "membership_id": membership.pk if membership else None,
        "employment_engagements": engagement_rows,
        "roster": [{**r, "start": r["start"].isoformat(), "end": r["end"].isoformat(), "date": str(r["date"])} for r in roster_rows],
        "sessions": [
            {
                "session_id": row["session_id"],
                "assignment_id": row["assignment_id"],
                "actual_start": _serialize_dt(row["actual_start"]),
                "actual_end": _serialize_dt(row["actual_end"]),
                "timeline": [
                    {
                        "event_id": ev["event_id"],
                        "event_type": ev["event_type"],
                        "effective_timestamp": _serialize_dt(ev["effective_timestamp"]),
                        "correction_id": ev["correction_id"],
                        **({"clock_out_note": ev["clock_out_note"]} if ev["clock_out_note"] else {}),
                        **({"break_kind": ev["break_kind"]} if ev.get("break_kind") else {}),
                    } for ev in row["timeline"]
                ],
            } for row in session_rows
        ],
        "leave": leave_rows,
        "checks": [{**c, "work_date": str(c["work_date"]) if c["work_date"] else None} for c in checks],
    }
    # Report-only correction must never reuse a payroll-producing projection.
    if period.is_report_only_correction():
        source_payload["report_only_correction"] = True
    # The optional flag does not invalidate approvals. The explicit routing decision does.
    if cover_routing:
        source_payload["payroll_cover_routing"] = cover_routing
    snapshot = {
        "payroll_projection_version": PAYROLL_PROJECTION_VERSION,
        **({"payroll_cover_routing": cover_routing} if cover_routing else {}),
        "worker": {"id": timesheet.user_id, "name": user_display_name(timesheet.user)},
        "pharmacy": {
            "id": period.pharmacy_id,
            "name": period.pharmacy.name,
            "use_chemisttasker_payroll": period.payroll_preparation_enabled(),
        },
        "period": {"id": period.pk, "start_date": str(period.start_date), "end_date": str(period.end_date), "timezone": tz_name},
        "employment_engagements": engagement_rows,
        "roster": source_payload["roster"],
        # Capture exactly the evidence already used by this build. A later event
        # must never become a selectable correction event in a reviewed revision.
        "attendance_context": [{"session_id": row["session_id"], "events": [
            {"event_id": event["event_id"], "event_type": event["event_type"],
             "original_timestamp": _serialize_dt(event["original_timestamp"]),
             "effective_timestamp": _serialize_dt(event["effective_timestamp"]),
             "correction_id": event["correction_id"]}
            for event in row["timeline"]]} for row in session_rows],
        "days": day_rows,
        "leave": leave_rows,
        "totals": {
            "rostered_minutes": rostered_minutes,
            "planned_break_minutes": planned_break_minutes,
            "planned_paid_break_minutes": sum(r["planned_paid_break_minutes"] for r in period_roster_rows),
            "planned_unpaid_break_minutes": planned_break_minutes,
            "planned_total_break_minutes": sum(r["planned_total_break_minutes"] for r in period_roster_rows),
            "actual_work_minutes": actual_work_minutes,
            "recorded_paid_break_minutes": recorded_paid_break_minutes,
            "recorded_unpaid_break_minutes": recorded_unpaid_break_minutes,
            "contracted_minutes": contracted_minutes,
            "worked_minutes": worked_minutes,
            "approved_leave_minutes": leave_minutes,
            "reviewed_minutes": 0,
        },
    }
    return membership, source_payload, snapshot, segments, checks


def build_timesheet(timesheet_id: int, *, actor=None, force=False):
    with transaction.atomic():
        timesheet, period = _locked_timesheet_and_period_for_build(timesheet_id)
        if period.status == TimesheetPeriod.Status.LOCKED:
            raise ValidationError("Locked timesheet periods cannot be recalculated in place.")

        tz_name = str(_period_bounds(period)[2])
        if period.status not in {TimesheetPeriod.Status.LOCKED, TimesheetPeriod.Status.APPROVED} and period.timezone != tz_name:
            period.timezone = tz_name
            period.save(update_fields=["timezone", "updated_at"])
        previous = _latest_revision(timesheet)
        membership, source_payload, snapshot, segments, checks = _timesheet_projection(timesheet, period)
        fingerprint = _hash(source_payload)
        reusable = previous and "roster" in previous.snapshot and (
            not period.payroll_preparation_enabled() or has_current_payroll_projection(previous)
        )
        unchanged = reusable and previous.source_fingerprint == fingerprint
        previous_timezone = previous.snapshot.get("period", {}).get("timezone") if previous else None
        if (
            reusable and timesheet.status == Timesheet.Status.APPROVED
            and previous_timezone and previous_timezone != tz_name and not unchanged
        ):
            _, previous_zone_payload, _, _, _ = _timesheet_projection(
                timesheet, period, timezone_name=previous_timezone,
            )
            unchanged = previous.source_fingerprint == _hash(previous_zone_payload)
            if unchanged:
                boundary_session_ids = (
                    {row["session_id"] for row in source_payload["sessions"]}
                    - {row["session_id"] for row in previous_zone_payload["sessions"]}
                )
                # The old projection cannot detect new or changed evidence in newly included boundary sessions.
                unchanged = not AttendanceSession.objects.filter(pk__in=boundary_session_ids).filter(
                    Q(created_at__gt=previous.created_at)
                    | Q(updated_at__gt=previous.created_at)
                    | Q(events__recorded_at__gt=previous.created_at)
                    | Q(events__corrections__corrected_at__gt=previous.created_at)
                ).exists()
        if unchanged and not force:
            timesheet.needs_rebuild = False
            timesheet.last_built_at = timezone.now()
            timesheet.save(update_fields=["needs_rebuild", "last_built_at", "updated_at"])
            return previous

        revision_number = (previous.revision_number + 1) if previous else 1
        blockers = sum(1 for c in checks if c["severity"] == "BLOCKER")
        warnings = sum(1 for c in checks if c["severity"] == "WARNING")
        rostered_minutes = snapshot["totals"]["rostered_minutes"]
        planned_break_minutes = snapshot["totals"]["planned_break_minutes"]
        contracted_minutes = snapshot["totals"]["contracted_minutes"]
        worked_minutes = snapshot["totals"]["worked_minutes"]
        leave_minutes = snapshot["totals"]["approved_leave_minutes"]
        reviewed_minutes = 0
        revision = TimesheetRevision.objects.create(
            timesheet=timesheet,
            revision_number=revision_number,
            source_fingerprint=fingerprint,
            snapshot=snapshot,
            rostered_minutes=rostered_minutes,
            planned_break_minutes=planned_break_minutes,
            contracted_minutes=contracted_minutes,
            worked_minutes=worked_minutes,
            approved_leave_minutes=leave_minutes,
            reviewed_minutes=reviewed_minutes,
            created_by=actor,
        )
        TimesheetSegment.objects.bulk_create([
            TimesheetSegment(
                revision=revision,
                segment_type=s["segment_type"],
                started_at=s["started_at"],
                ended_at=s["ended_at"],
                minutes=s["minutes"],
                source_type=s["source_type"],
                source_id=s["source_id"],
                metadata=s["metadata"],
            ) for s in segments if s["ended_at"] > s["started_at"]
        ])
        TimesheetCheck.objects.bulk_create([
            TimesheetCheck(
                revision=revision,
                identity_key=c["identity_key"],
                code=c["code"],
                severity=c["severity"],
                work_date=c["work_date"],
                message=c["message"],
                details=c["details"],
            ) for c in checks
        ])

        timesheet.membership = membership
        timesheet.source_fingerprint = fingerprint
        timesheet.rostered_minutes = rostered_minutes
        timesheet.planned_break_minutes = planned_break_minutes
        timesheet.contracted_minutes = contracted_minutes
        timesheet.worked_minutes = worked_minutes
        timesheet.approved_leave_minutes = leave_minutes
        timesheet.reviewed_minutes = reviewed_minutes
        timesheet.blocking_checks = blockers
        timesheet.warning_checks = warnings
        timesheet.needs_rebuild = False
        timesheet.last_built_at = timezone.now()
        if timesheet.status in {Timesheet.Status.APPROVED, Timesheet.Status.SUBMITTED}:
            timesheet.status = Timesheet.Status.REOPENED
        elif blockers:
            timesheet.status = Timesheet.Status.NEEDS_REVIEW
        else:
            timesheet.status = Timesheet.Status.READY
        timesheet.save()
        return revision


def rebuild_period(period_id: int, *, actor=None, force=False):
    period = TimesheetPeriod.objects.select_related("pharmacy").get(pk=period_id)
    if period.status == TimesheetPeriod.Status.LOCKED:
        return []
    ensure_period_timesheets(period)
    results = []
    for timesheet_id in period.timesheets.order_by("user_id").values_list("pk", flat=True):
        results.append(build_timesheet(timesheet_id, actor=actor, force=force))
    return results
