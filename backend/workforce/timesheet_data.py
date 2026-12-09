"""The inputs of a timesheet: the worker's active membership and employment engagements, rostered rows, leave
and attendance sessions, and the workers of a period."""
from datetime import date, timedelta, timezone as datetime_timezone
from django.db.models import Q
from django.utils import timezone
from attendance.approvals import get_effective_session_timeline
from memberships.models import Membership
from shifts.models import ShiftSlotAssignment
from workforce.models import (
    RosterPeriod,
    EmploymentEngagement,
    MembershipWorkSettings,
    TimesheetPeriod,
    WorkforceLeaveRequest,
)
from attendance.models import AttendanceCorrection, AttendanceEvent, AttendanceSession, ProvisionalAttendance
from workforce.employment_terms import correspondence_profile
from workforce.timesheet_core import _check, _local_date, _minutes, _period_bounds


def _active_membership(user_id, pharmacy_id):
    return (
        Membership.objects.filter(
            user_id=user_id,
            pharmacy_id=pharmacy_id,
            is_active=True,
            status=Membership.Status.ACCEPTED,
        )
        .exclude(role="CONTACT")
        .order_by("pk")
        .first()
    )


def _contracted_minutes(membership, period: TimesheetPeriod):
    if not membership:
        return None
    settings = MembershipWorkSettings.objects.filter(membership=membership).first()
    if not settings or settings.contracted_weekly_minutes is None:
        return None
    days = (period.end_date - period.start_date).days + 1
    return int(round(settings.contracted_weekly_minutes * (days / 7.0)))


EMPLOYEE_ENGAGEMENT_TYPES = {"FULL_TIME", "PART_TIME", "CASUAL"}


def _employment_engagements_for_period(membership, period: TimesheetPeriod):
    if (
        not getattr(period.pharmacy, "use_chemisttasker_payroll", False)
        or not membership
        or not membership.is_pharmacy_staff_member
        or membership.employment_type not in EMPLOYEE_ENGAGEMENT_TYPES
    ):
        return []
    return list(
        EmploymentEngagement.objects.filter(
            membership=membership,
            effective_from__lte=period.end_date,
        )
        .filter(Q(effective_to__isnull=True) | Q(effective_to__gte=period.start_date))
        .order_by("effective_from", "pk")
    )


def _serialize_pay_engagement(row: EmploymentEngagement):
    correspondence = (
        row.award_rate_snapshot.get("correspondence")
        or correspondence_profile(row.employment_type, row.pay_basis)
    )
    return {
        "public_id": str(row.public_id),
        "membership_id": row.membership_id,
        "effective_from": str(row.effective_from),
        "effective_to": str(row.effective_to) if row.effective_to else None,
        "role": row.role,
        "employment_type": row.employment_type,
        "job_title": row.job_title,
        "pay_basis": row.pay_basis,
        "award_code": row.award_code,
        "award_classification": row.award_classification,
        "award_source_label": row.award_source_label,
        "award_source_url": row.award_source_url,
        "award_effective_from": str(row.award_effective_from) if row.award_effective_from else None,
        "award_rate_snapshot": row.award_rate_snapshot,
        "adult_rate_confirmed": row.award_rate_snapshot.get("adult_rate_confirmed"),
        "ordinary_hours_pattern": row.ordinary_hours_pattern,
        "correspondence": correspondence,
        "rates": {
            "weekday": str(row.rate_weekday),
            "saturday": str(row.rate_saturday),
            "sunday": str(row.rate_sunday),
            "public_holiday": str(row.rate_public_holiday),
            "early_morning": str(row.rate_early_morning) if row.rate_early_morning is not None else None,
            "late_night": str(row.rate_late_night) if row.rate_late_night is not None else None,
            "early_morning_applicable": row.early_morning_applicable,
            "late_night_applicable": row.late_night_applicable,
        },
    }


def _attach_employment_engagements(day_rows, membership, period: TimesheetPeriod):
    engagements = _employment_engagements_for_period(membership, period)
    serialized = [_serialize_pay_engagement(row) for row in engagements]
    missing_dates = set()

    for day_row in day_rows:
        work_date = date.fromisoformat(day_row["date"])
        match = next(
            (
                row
                for row in engagements
                if row.effective_from <= work_date
                and (row.effective_to is None or row.effective_to >= work_date)
            ),
            None,
        )
        day_row["employment_engagement_public_id"] = str(match.public_id) if match else None
        if (
            membership
            and membership.is_pharmacy_staff_member
            and membership.employment_type in EMPLOYEE_ENGAGEMENT_TYPES
            and getattr(period.pharmacy, "use_chemisttasker_payroll", False)
            and match is None
        ):
            missing_dates.add(work_date)

    return serialized, sorted(missing_dates)


def _roster_rows(user_id, period: TimesheetPeriod, tz, *, attended_assignment_ids=(), overlapping_assignment_ids=()):
    in_period = Q(slot_date__range=(period.start_date, period.end_date))
    qs = (
        ShiftSlotAssignment.objects.filter(
            user_id=user_id,
            shift__pharmacy=period.pharmacy,
            is_rostered=True,
        )
        .filter(in_period | Q(pk__in=overlapping_assignment_ids))
        .annotate(requires_attendance_link=Q(cover_released_at__isnull=False, cover_vacancy__leave__isnull=True))
        .filter(Q(requires_attendance_link=False) | Q(pk__in=attended_assignment_ids))
        .select_related("slot", "shift", "shift__pharmacy")
        .order_by("slot_date", "slot__start_time", "pk")
    )
    rows = []
    published_week_cache = {}
    for assignment in qs:
        work_date = assignment.slot_date or assignment.slot.date
        monday = work_date - timedelta(days=work_date.weekday())
        if monday not in published_week_cache:
            # An archived week is published history (archive requires a published roster), not withdrawn work.
            published_week_cache[monday] = RosterPeriod.objects.filter(
                pharmacy=period.pharmacy, week_start=monday,
                status__in=(RosterPeriod.Status.PUBLISHED, RosterPeriod.Status.ARCHIVED),
            ).exists()
        if not published_week_cache[monday]:
            continue
        from workforce.leave_staffing import assignment_interval
        from shifts.breaks import planned_break_summary
        start, end = assignment_interval(assignment)
        rows.append({
            "assignment_id": assignment.pk,
            "requires_attendance_link": (
                assignment.requires_attendance_link or not period.start_date <= work_date <= period.end_date
            ),
            "shift_id": assignment.shift_id,
            "slot_id": assignment.slot_id,
            "date": work_date,
            "start": start,
            "end": end,
            "minutes": _minutes(start, end),
            **planned_break_summary(assignment.slot, work_date=work_date,
                                    terms=assignment.engagement_terms_snapshot),
            "role": assignment.shift.role_needed,
            "payment_preference": assignment.payment_preference_snapshot or None,
            "settlement_channel": assignment.settlement_channel or None,
            "engagement_kind": assignment.engagement_kind or None,
            "engagement_terms_accepted_at": (
                assignment.engagement_terms_accepted_at.isoformat()
                if assignment.engagement_terms_accepted_at else None
            ),
        })
    return rows


def _modern_leave(user_id, period: TimesheetPeriod, start_bound, end_bound):
    return list(
        WorkforceLeaveRequest.objects.filter(
            user_id=user_id,
            pharmacy=period.pharmacy,
            status=WorkforceLeaveRequest.Status.APPROVED,
            start_at__lt=end_bound,
            end_at__gt=start_bound,
        ).order_by("start_at", "pk")
    )


def _pending_leave_count(user_id, period: TimesheetPeriod, start_bound, end_bound):
    return WorkforceLeaveRequest.objects.filter(
        user_id=user_id,
        pharmacy=period.pharmacy,
        status=WorkforceLeaveRequest.Status.PENDING,
        start_at__lt=end_bound,
        end_at__gt=start_bound,
    ).count()


def _session_overlap(start_bound, end_bound):
    # Corrections can extend either raw bound, including across an entire period.
    corrections = AttendanceCorrection.objects.all()
    return (
        (Q(started_at__lt=end_bound) | Q(pk__in=corrections.filter(
            corrected_timestamp__lt=end_bound,
        ).values("original_event__session_id")))
        & (Q(ended_at__isnull=True) | Q(ended_at__gte=start_bound) | Q(pk__in=corrections.filter(
            corrected_timestamp__gte=start_bound,
        ).values("original_event__session_id")))
    )


def _linked_scheduled_finish(session):
    """Use only this worker's explicitly linked schedule; do not infer a match."""
    assignment = session.assignment
    if (assignment is None or assignment.user_id != session.user_id
            or assignment.shift.pharmacy_id != session.pharmacy_id
            or assignment.slot.shift_id != assignment.shift_id):
        return None
    from workforce.leave_staffing import assignment_interval

    try:
        return assignment_interval(assignment)[1]
    except (KeyError, TypeError, ValueError):
        return None  # Unusable schedule evidence cannot establish a finish.


def _session_rows(user_id, period: TimesheetPeriod, start_bound, end_bound, tz):
    sessions = list(
        AttendanceSession.objects.filter(
            user_id=user_id,
            pharmacy=period.pharmacy,
        )
        .filter(_session_overlap(start_bound, end_bound))
        # Rejected hours are not payable ("won't be added"); the raw evidence stays in attendance for audit.
        .exclude(provisional_review__status=ProvisionalAttendance.Status.REJECTED)
        .select_related("assignment__slot", "assignment__shift__pharmacy", "assignment__source_offer",
                        "pharmacy", "user")
        .prefetch_related("events__corrections")
        .order_by("started_at", "pk")
    )

    session_rows = []
    all_segments = []
    checks = []
    now = timezone.now()

    for session in sessions:
        timeline = get_effective_session_timeline(session)
        timeline.sort(key=lambda item: (item["effective_timestamp"], item["event_id"]))
        clock_ins = [e for e in timeline if e["event_type"] == AttendanceEvent.EventType.CLOCK_IN]
        clock_outs = [e for e in timeline if e["event_type"] == AttendanceEvent.EventType.CLOCK_OUT]
        actual_start = clock_ins[0]["effective_timestamp"] if clock_ins else session.started_at
        actual_end = clock_outs[-1]["effective_timestamp"] if clock_outs else None
        clipping_start = max(actual_start, start_bound)
        scheduled_finish = _linked_scheduled_finish(session) if actual_end is None else None
        clipping_end = min(actual_end or now, end_bound)
        if scheduled_finish is not None:
            # This is provisional display only, never an actual clock-out.
            clipping_end = min(clipping_end, scheduled_finish.astimezone(datetime_timezone.utc))
        overlaps_period = clipping_start < clipping_end
        clock_in_date = _local_date(actual_start, tz)
        work_date = _local_date(clipping_start, tz) if overlaps_period else clock_in_date

        if not clock_ins:
            checks.append(_check(
                "MISSING_CLOCK_IN", "BLOCKER", "Attendance session has no clock-in event.",
                work_date=work_date, identity_parts=["session", session.pk], details={"session_id": session.pk},
            ))
        if actual_end is None:
            missing_out_details = {"session_id": session.pk}
            message = "Attendance session has no clock-out event."
            if scheduled_finish is not None:
                message += " Displayed time is capped at the scheduled finish until the missing punch is reviewed."
                missing_out_details["scheduled_finish_at"] = scheduled_finish.isoformat()
            checks.append(_check(
                "MISSING_CLOCK_OUT", "BLOCKER", message,
                work_date=work_date, identity_parts=["session", session.pk], details=missing_out_details,
            ))
        if session.is_provisional:
            checks.append(_check(
                "UNRESOLVED_PROVISIONAL_ATTENDANCE", "BLOCKER",
                "Attendance is provisional and must be reviewed before time approval.",
                work_date=work_date, identity_parts=["session", session.pk], details={"session_id": session.pk},
            ))
        else:
            provisional = getattr(session, "provisional_review", None)
            if provisional and provisional.status == ProvisionalAttendance.Status.PENDING:
                checks.append(_check(
                    "UNRESOLVED_PROVISIONAL_ATTENDANCE", "BLOCKER",
                    "Attendance review is still pending.",
                    work_date=work_date, identity_parts=["session", session.pk], details={"session_id": session.pk},
                ))

        break_stack = []
        breaks = []
        for event in timeline:
            ts = event["effective_timestamp"]
            if event["event_type"] == AttendanceEvent.EventType.BREAK_START:
                break_stack.append((event["event_id"], ts, event.get("break_kind", "")))
            elif event["event_type"] == AttendanceEvent.EventType.BREAK_END:
                if break_stack:
                    start_event_id, break_start, break_kind = break_stack.pop(0)
                    if break_start < ts:
                        breaks.append((max(break_start, start_bound), min(ts, end_bound), start_event_id, event["event_id"], break_kind))
                else:
                    checks.append(_check(
                        "UNMATCHED_BREAK_END", "WARNING", "Break end has no matching break start.",
                        work_date=work_date if work_date != clock_in_date else _local_date(ts, tz),
                        identity_parts=["event", event["event_id"]],
                        details={"event_id": event["event_id"], "session_id": session.pk},
                    ))
        for start_event_id, break_start, _kind in break_stack:
            checks.append(_check(
                "UNMATCHED_BREAK_START", "WARNING", "Break start has no matching break end.",
                work_date=work_date if work_date != clock_in_date else _local_date(break_start, tz),
                identity_parts=["event", start_event_id],
                details={"event_id": start_event_id, "session_id": session.pk},
            ))

        valid_breaks = [(max(s, clipping_start), min(e, clipping_end), se, ee, kind)
                        for s, e, se, ee, kind in breaks if s < e and s < clipping_end and e > clipping_start]
        boundaries = sorted({stamp for row in valid_breaks for stamp in row[:2]})
        disjoint_breaks = []
        overlapping_event_ids = set()
        for start, end in zip(boundaries, boundaries[1:]):
            contributing = [row for row in valid_breaks if row[0] < end and row[1] > start]
            if not contributing:
                continue
            # Corrections can make separately recorded breaks overlap. Count
            # their union once. Contradictory paid/unpaid evidence stays non-paid
            # pending explicit review; retain every recorded type and event ID.
            source = next((row for row in contributing if row[4] != AttendanceEvent.BreakKind.PAID), contributing[0])
            overlap = {}
            if len(contributing) > 1:
                overlapping_event_ids.update(event_id for row in contributing for event_id in row[2:4])
                overlap = {"classification_source": "OVERLAPPING_EVIDENCE_REVIEW", "recorded_breaks": [
                    {"start_event_id": row[2], "end_event_id": row[3], "break_kind": row[4]}
                    for row in contributing
                ]}
            disjoint_breaks.append((start, end, source[2], source[3], source[4], overlap))
        if overlapping_event_ids:
            checks.append(_check(
                "OVERLAPPING_BREAK_EVIDENCE", "BLOCKER",
                "Effective break times overlap. Review attendance before approval; contested paid/unpaid minutes are held as unpaid.",
                work_date=work_date, identity_parts=["session", session.pk, "break-overlap"],
                details={"session_id": session.pk, "event_ids": sorted(overlapping_event_ids)},
            ))

        def segment_minutes(start, end):
            if overlapping_event_ids:
                # Splitting at extra correction boundaries must not create an
                # extra rounded minute. Valid legacy sessions keep their math.
                return max(0, _minutes(clipping_start, end) - _minutes(clipping_start, start))
            return _minutes(start, end)

        cursor = clipping_start
        session_work_minutes = 0
        session_break_minutes = 0
        session_paid_break_minutes = 0
        session_legacy_break_minutes = 0
        for break_start, break_end, start_event_id, end_event_id, break_kind, overlap in disjoint_breaks:
            if cursor < break_start:
                mins = segment_minutes(cursor, break_start)
                session_work_minutes += mins
                all_segments.append({
                    "segment_type": "WORK", "started_at": cursor, "ended_at": break_start,
                    "minutes": mins, "source_type": "ATTENDANCE_SESSION", "source_id": str(session.pk),
                    "metadata": {"session_id": session.pk},
                })
            if break_start < break_end:
                mins = segment_minutes(break_start, break_end)
                session_break_minutes += mins
                if break_kind == AttendanceEvent.BreakKind.PAID:
                    session_paid_break_minutes += mins
                elif not break_kind:
                    session_legacy_break_minutes += mins
                all_segments.append({
                    "segment_type": "BREAK", "started_at": break_start, "ended_at": break_end,
                    "minutes": mins, "source_type": "ATTENDANCE_BREAK", "source_id": f"{start_event_id}:{end_event_id}",
                    "metadata": {"session_id": session.pk, "start_event_id": start_event_id, "end_event_id": end_event_id,
                                 "break_kind": break_kind, "classification_source": "WORKER_RECORDED" if break_kind else "LEGACY",
                                 **overlap},
                })
            cursor = max(cursor, break_end)
        if cursor < clipping_end:
            mins = segment_minutes(cursor, clipping_end)
            session_work_minutes += mins
            all_segments.append({
                "segment_type": "WORK", "started_at": cursor, "ended_at": clipping_end,
                "minutes": mins, "source_type": "ATTENDANCE_SESSION", "source_id": str(session.pk),
                "metadata": {"session_id": session.pk, "open_session": actual_end is None},
            })

        session_rows.append({
            "session_id": session.pk,
            "assignment_id": session.assignment_id,
            "date": work_date,
            "clock_in_date": clock_in_date,
            "overlaps_period": overlaps_period,
            "actual_start": actual_start,
            "actual_end": actual_end,
            # Only an explicit recorded PAID choice adds paid time. A roster plan
            # never changes evidence or adds a second deduction.
            "work_minutes": session_work_minutes + session_paid_break_minutes,
            "actual_work_minutes": session_work_minutes,
            "paid_break_minutes": session_paid_break_minutes,
            "unpaid_break_minutes": session_break_minutes - session_paid_break_minutes,
            "legacy_break_minutes": session_legacy_break_minutes,
            "break_minutes": session_break_minutes,
            "is_provisional": session.is_provisional,
            "timeline": timeline,
            "clock_out_note": clock_outs[-1]["clock_out_note"] if clock_outs else "",
        })

    return session_rows, all_segments, checks


def _worker_ids_for_period(period):
    start_bound, end_bound, _ = _period_bounds(period)
    membership_ids = Membership.objects.filter(
        pharmacy=period.pharmacy,
        is_active=True,
        status=Membership.Status.ACCEPTED,
    ).exclude(role="CONTACT").values_list("user_id", flat=True)
    roster_ids = ShiftSlotAssignment.objects.filter(
        shift__pharmacy=period.pharmacy,
        is_rostered=True,
    ).filter(
        Q(slot_date__range=(period.start_date, period.end_date))
        | Q(slot_date__isnull=True, slot__date__range=(period.start_date, period.end_date))
    ).values_list("user_id", flat=True)
    attendance_ids = AttendanceSession.objects.filter(
        pharmacy=period.pharmacy,
    ).filter(_session_overlap(start_bound, end_bound)).values_list("user_id", flat=True)
    modern_leave_ids = WorkforceLeaveRequest.objects.filter(
        pharmacy=period.pharmacy,
        start_at__lt=end_bound,
        end_at__gt=start_bound,
    ).values_list("user_id", flat=True)
    return sorted(set(membership_ids) | set(roster_ids) | set(attendance_ids) | set(modern_leave_ids))
