"""Explicit manager recovery or linking from a reviewed timesheet revision.

Actual event evidence is never rewritten. Missing punches are attributed to the
manager; changes to existing punches use the established correction service.
"""
from collections.abc import Mapping
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import OperationalError, transaction
from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from attendance.approvals import create_attendance_correction, get_effective_session_timeline
from attendance.models import AttendanceEvent, AttendanceSession
from organizations.models import Pharmacy
from organizations.timezone import get_pharmacy_timezone
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment
from workforce.attendance_edits import (
    LOCKED_ATTENDANCE_MESSAGE, append_missing_punch, attendance_touches_locked_period,
)
from workforce.models import RosterPeriod, Timesheet, TimesheetPeriod, WorkforceLeaveRequest
from workforce.permissions import require_manage_pharmacy
from workforce.timesheet_builder import build_timesheet
from workforce.timesheet_data import _roster_rows, _session_overlap
from workforce.timesheet_serialization import attendance_link_options, serialize_timesheet


class RosteredRecoveryConflict(Exception):
    pass


def _positive_id(value, label):
    if (isinstance(value, bool) or not isinstance(value, (int, str)) or
            not str(value).isascii() or not str(value).isdigit() or int(value) <= 0):
        raise ValidationError(f"{label} must be a positive integer.")
    return int(value)


def recover_rostered_times(*, timesheet_id, actor, payload):
    """Lock the reviewed revision and record one atomic attendance change."""
    if not isinstance(payload, Mapping):
        raise ValidationError("An attendance recovery object is required.")
    mode = payload.get("mode", "use_rostered_times")
    if mode not in ("use_rostered_times", "link_only"):
        raise ValidationError("Choose a valid attendance recovery mode.")
    link_only = mode == "link_only"
    assignment_id = _positive_id(payload.get("assignment_id"), "assignment_id")
    revision_number = _positive_id(payload.get("revision_number"), "revision_number")
    session_id = payload.get("session_id")
    if session_id is not None:
        session_id = _positive_id(session_id, "session_id")
    reason = payload.get("reason")
    if not isinstance(reason, str) or not reason.strip() or len(reason) > 1000:
        raise ValidationError("A reason of at most 1000 characters is required.")
    if link_only and session_id is None:
        raise ValidationError("Select an existing attendance session to link.")
    if not link_only and payload.get("confirmed_worked") is not True:
        raise ValidationError("Confirm with the worker that these rostered hours were worked.")
    initial = Timesheet.objects.select_related("period__pharmacy").get(pk=timesheet_id)
    require_manage_pharmacy(actor, initial.period.pharmacy)

    with transaction.atomic():
        # Online clocking uses this first lock. Sync/correction paths which do
        # not take it are handled by NOWAIT below, never by a reversed wait.
        get_user_model().objects.select_for_update(no_key=True).get(pk=initial.user_id)
        periods = list(TimesheetPeriod.objects.select_for_update(of=("self",), no_key=True)
                       .select_related("pharmacy").filter(
                           pharmacy_id=initial.period.pharmacy_id,
                           start_date__lte=initial.period.end_date+timedelta(days=1),
                           end_date__gte=initial.period.start_date-timedelta(days=1),
                       ).order_by("pk"))
        period = next(row for row in periods if row.pk == initial.period_id)
        sheets = list(Timesheet.objects.select_for_update(of=("self",)).filter(
            period_id__in=[row.pk for row in periods], user_id=initial.user_id,
        ).order_by("pk"))
        sheet = next(row for row in sheets if row.pk == initial.pk)
        sheet.period = period
        # An actor/membership can change while a request waits for the worker or
        # payroll lock. Use current account and capability evidence afterwards.
        current_actor = get_user_model().objects.get(pk=actor.pk)
        require_manage_pharmacy(current_actor, period.pharmacy)
        if period.status == TimesheetPeriod.Status.LOCKED or sheet.status == Timesheet.Status.APPROVED:
            raise RosteredRecoveryConflict("Reopen the reviewed timesheet or correct its locked period before changing attendance.")
        revision = sheet.revisions.order_by("-revision_number", "-pk").first()
        if not revision or revision.revision_number != revision_number or sheet.needs_rebuild:
            raise RosteredRecoveryConflict("Timesheet changed. Recalculate and review the current revision before recovering times.")
        days = revision.snapshot.get("days", [])
        if link_only:
            reviewed_day = next((day for day in days if day.get("session_id") == session_id), None)
            reviewed_times = [(option["start"], option["end"])
                              for option in attendance_link_options(revision.snapshot, reviewed_day or {})
                              if option["assignment_id"] == assignment_id]
        else:
            reviewed_times = [(row.get("rostered_start"), row.get("rostered_end")) for row in days
                              if row.get("assignment_id") == assignment_id and row.get("session_id") == session_id]
        if not reviewed_times:
            raise RosteredRecoveryConflict("This attendance row no longer matches the reviewed timesheet.")
        assignment = (ShiftSlotAssignment.objects.select_for_update(of=("self",), nowait=True)
                      .select_related("slot", "shift__pharmacy").get(pk=assignment_id))
        if (assignment.user_id != sheet.user_id or assignment.shift.pharmacy_id != period.pharmacy_id
                or not assignment.is_rostered or assignment.cover_released_at is not None):
            raise PermissionDenied("This is not a current roster assignment for this worker and pharmacy.")
        # The roster writers may already own these rows and be waiting to
        # invalidate a timesheet. Refuse contention instead of forming a cycle.
        Shift.objects.select_for_update(of=("self",), nowait=True).get(pk=assignment.shift_id)
        ShiftSlot.objects.select_for_update(of=("self",), nowait=True).get(pk=assignment.slot_id)
        work_date = assignment.slot_date or assignment.slot.date
        list(RosterPeriod.objects.select_for_update(of=("self",), nowait=True).filter(
            pharmacy_id=period.pharmacy_id, week_start=work_date-timedelta(days=work_date.weekday()),
        ))
        zone = get_pharmacy_timezone(period.pharmacy)
        rows = [row for row in _roster_rows(sheet.user_id, period, zone) if row["assignment_id"] == assignment_id]
        if len(rows) != 1:
            raise RosteredRecoveryConflict("The assignment is no longer in the published roster. Recalculate and review.")
        start, end = rows[0]["start"], rows[0]["end"]
        if any(parse_datetime(reviewed_start or "") != start or parse_datetime(reviewed_end or "") != end
               for reviewed_start, reviewed_end in reviewed_times):
            raise RosteredRecoveryConflict("Rostered times changed. Recalculate and review before recovery.")
        if end > timezone.now() or start >= end:
            raise ValidationError("Only completed rostered hours can be recorded as worked.")
        scheduled_dates = [start.astimezone(zone).date(), end.astimezone(zone).date()]
        if attendance_touches_locked_period(period.pharmacy_id, scheduled_dates, periods=periods):
            raise RosteredRecoveryConflict(LOCKED_ATTENDANCE_MESSAGE)
        overlapping_leave = list(WorkforceLeaveRequest.objects.select_for_update(of=("self",), nowait=True).filter(
            pharmacy_id=period.pharmacy_id, user_id=sheet.user_id,
            start_at__lt=end, end_at__gt=start,
        ))
        if any(leave.status == WorkforceLeaveRequest.Status.APPROVED for leave in overlapping_leave):
            raise ValidationError("Review the approved leave before recording overlapping hours as worked.")

        session = None
        overlap_spans = [(start, end)]
        if session_id is not None:
            session = AttendanceSession.objects.select_for_update(of=("self",), nowait=True).get(pk=session_id)
            allowed_assignments = (None,) if link_only else (None, assignment_id)
            if (session.user_id != sheet.user_id or session.pharmacy_id != period.pharmacy_id
                    or session.assignment_id not in allowed_assignments or session.is_provisional):
                raise PermissionDenied("This attendance session cannot be recovered from this roster row.")
            list(session.events.select_for_update(of=("self",), nowait=True).order_by("pk"))
        if link_only:
            timeline = get_effective_session_timeline(session)
            clock_in = next((row for row in timeline if row["event_type"] == "CLOCK_IN"), None)
            clock_out = next((row for row in reversed(timeline) if row["event_type"] == "CLOCK_OUT"), None)
            audit_event = clock_in or clock_out
            if audit_event is None:
                raise ValidationError("The session must have a recorded clock time before it can be linked.")
            actual_start = clock_in["effective_timestamp"] if clock_in else session.started_at
            actual_end = clock_out["effective_timestamp"] if clock_out else None
            if (parse_datetime(reviewed_day["actual_start"]) != actual_start
                    or (parse_datetime(reviewed_day["actual_end"]) if reviewed_day.get("actual_end") else None) != actual_end):
                raise RosteredRecoveryConflict("Clock times changed. Recalculate and review before linking attendance.")
            overlap_spans.append((actual_start, actual_end or timezone.now()))
        overlap_query = Q(assignment_id=assignment_id)
        for span_start, span_end in overlap_spans:
            overlap_query |= _session_overlap(span_start, span_end, user_id=sheet.user_id)
        others = AttendanceSession.objects.filter(user_id=sheet.user_id).filter(overlap_query)
        if session is not None:
            others = others.exclude(pk=session.pk)
        for other in others.select_for_update(of=("self",), nowait=True).order_by("pk"):
            list(other.events.select_for_update(of=("self",), nowait=True).order_by("pk"))
            other_timeline = get_effective_session_timeline(other)
            other_start = next((row["effective_timestamp"] for row in other_timeline
                                if row["event_type"] == "CLOCK_IN"), other.started_at)
            other_end = next((row["effective_timestamp"] for row in reversed(other_timeline)
                              if row["event_type"] == "CLOCK_OUT"), other.ended_at)
            if other.assignment_id == assignment_id or any(
                other_start < span_end and (other_end is None or other_end > span_start)
                for span_start, span_end in overlap_spans
            ):
                raise RosteredRecoveryConflict(
                    "Another attendance session overlaps these hours. Review it before linking attendance."
                    if link_only else
                    "Another attendance session overlaps these hours. Review it before recovering the rostered times."
                )
        # Recheck authority without waiting on the pharmacy while period locks are held.
        period.pharmacy = Pharmacy.objects.select_for_update(of=("self",), nowait=True).get(pk=period.pharmacy_id)
        require_manage_pharmacy(current_actor, period.pharmacy)
        if session is None:
            session = AttendanceSession.objects.create(
                pharmacy_id=period.pharmacy_id, user_id=sheet.user_id, assignment=assignment,
                source_membership_id=sheet.membership_id, started_at=start, ended_at=end,
            )
        if not link_only:
            timeline = get_effective_session_timeline(session)
        moments = [session.started_at, session.ended_at, start, end]
        if link_only:
            moments.extend(overlap_spans[-1])
        moments.extend(row["effective_timestamp"] for row in timeline)
        moments.extend(session.events.values_list("corrections__corrected_timestamp", flat=True))
        dates = [moment.astimezone(zone).date() for moment in moments if moment]
        if min(dates) < period.start_date-timedelta(days=1) or max(dates) > period.end_date+timedelta(days=1):
            raise ValidationError("This session spans another timesheet period. Review its attendance individually before "
                                  + ("linking it to a roster assignment." if link_only else "using rostered times."))
        if attendance_touches_locked_period(period.pharmacy_id, dates, periods=periods):
            raise RosteredRecoveryConflict(LOCKED_ATTENDANCE_MESSAGE)
        if link_only:
            # Use the recovery audit at the effective timestamp, including any prior correction.
            create_attendance_correction(
                current_actor, audit_event["event_id"], corrected_timestamp=audit_event["effective_timestamp"],
                reason=f"Confirmed link to roster assignment {assignment_id}. {reason.strip()}",
            )
            session.assignment_id = assignment_id
            session.save(update_fields=["assignment", "updated_at"])
            first_date, last_date = min(dates), max(dates)
            periods_by_id = {row.pk: row for row in periods}
            for affected in sheets:
                affected_period = periods_by_id[affected.period_id]
                if affected_period.start_date <= last_date and affected_period.end_date >= first_date:
                    build_timesheet(affected.pk, actor=current_actor)
            sheet.refresh_from_db()
            return serialize_timesheet(sheet, detail=True, user=current_actor)
        if any(row["event_type"] in ("BREAK_START", "BREAK_END")
               and not start <= row["effective_timestamp"] <= end for row in timeline):
            raise ValidationError("A recorded break is outside these rostered hours. Review the break before changing the clock times.")
        events = {row["event_type"]: row for row in timeline if row["event_type"] in ("CLOCK_IN", "CLOCK_OUT")}
        if len(events) != sum(row["event_type"] in ("CLOCK_IN", "CLOCK_OUT") for row in timeline):
            raise ValidationError("The session has duplicate clock events and requires individual review.")
        if "CLOCK_OUT" not in events and "CLOCK_IN" in events and session.started_at > end:
            raise ValidationError("The recorded session starts after the rostered finish. Review its attendance individually.")
        if "CLOCK_IN" not in events and "CLOCK_OUT" in events and session.ended_at and session.ended_at < start:
            raise ValidationError("The recorded session ends before the rostered start. Review its attendance individually.")
        previous_finish = events.get("CLOCK_OUT", {}).get("effective_timestamp") or session.ended_at
        order = [("CLOCK_OUT", end), ("CLOCK_IN", start)] if previous_finish and start > previous_finish else [("CLOCK_IN", start), ("CLOCK_OUT", end)]
        audit_reason = reason.strip()
        linking = session.assignment_id is None
        if linking:
            audit_reason = f"Confirmed link to roster assignment {assignment_id}. {audit_reason}"
        audited = False
        for kind, target in order:
            event = events.get(kind)
            if event is None:
                append_missing_punch(timesheet=sheet, manager=current_actor, session_id=session.pk,
                                     event_type=kind, occurred_at=target, reason=audit_reason)
                audited = True
            elif event["effective_timestamp"] != target:
                create_attendance_correction(current_actor, event["event_id"], corrected_timestamp=target, reason=audit_reason)
                audited = True
        if linking:
            if not audited:
                create_attendance_correction(current_actor, events["CLOCK_IN"]["event_id"],
                                             corrected_timestamp=start, reason=audit_reason)
            session.assignment_id = assignment_id
            session.save(update_fields=["assignment", "updated_at"])
        # One transaction covers both punches and the recalculated revision.
        # A calculation failure cannot leave half a manager recovery committed.
        build_timesheet(sheet.pk, actor=current_actor, force=True)
        sheet.refresh_from_db()
        return serialize_timesheet(sheet, detail=True, user=current_actor)


class TimesheetRosteredRecoveryView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        return response

    def post(self, request, pk):
        try:
            result = recover_rostered_times(timesheet_id=pk, actor=request.user, payload=request.data)
            return Response(result)
        except (Timesheet.DoesNotExist, ShiftSlotAssignment.DoesNotExist, AttendanceSession.DoesNotExist):
            return Response({"error": "Timesheet or attendance row not found."}, status=status.HTTP_404_NOT_FOUND)
        except PermissionDenied:
            return Response({"error": "You cannot recover attendance for this pharmacy and worker."}, status=status.HTTP_403_FORBIDDEN)
        except RosteredRecoveryConflict as exc:
            return Response({"code": "ROSTERED_RECOVERY_CONFLICT", "error": str(exc)}, status=status.HTTP_409_CONFLICT)
        except ValidationError as exc:
            return Response({"error": "; ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)
        except OperationalError as exc:
            code = getattr(exc.__cause__, "sqlstate", None) or getattr(exc.__cause__, "pgcode", None)
            if code != "55P03":
                raise
            return Response({"code": "ROSTERED_RECOVERY_BUSY", "error": "Attendance is changing. Refresh and retry."}, status=status.HTTP_409_CONFLICT)
