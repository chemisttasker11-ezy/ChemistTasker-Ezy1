"""Safe correction choices from the exact timesheet revision the worker reviewed.

Timesheet days and roster times are frozen already. New revisions also capture
their exact event evidence. Legacy revisions permit a whole-entry request and
never guess which events were read by a historical build.
"""
from django.core.exceptions import ValidationError
from attendance.models import AttendanceEvent, AttendanceSession
from workforce.timesheet_core import _hash


DAY_FIELDS = (
    "date", "assignment_id", "session_id", "actual_start", "actual_end",
    "rostered_start", "rostered_end", "recorded_break_minutes", "planned_break_minutes",
)


def correction_contexts(timesheet, revision):
    if revision is None:
        return []
    snapshot = revision.snapshot
    if (not isinstance(snapshot, dict)
            or snapshot.get("worker", {}).get("id") != timesheet.user_id
            or snapshot.get("pharmacy", {}).get("id") != timesheet.period.pharmacy_id
            or snapshot.get("period", {}).get("id") != timesheet.period_id):
        raise ValidationError("This timesheet's recorded scope is unavailable. Ask the manager to review it.")
    days = snapshot.get("days", [])
    session_ids = {day.get("session_id") for day in days if day.get("session_id") is not None}
    sessions = set(AttendanceSession.objects.filter(
        pk__in=session_ids, user_id=timesheet.user_id, pharmacy_id=timesheet.period.pharmacy_id,
    ).values_list("pk", flat=True))
    event_sessions = dict(AttendanceEvent.objects.filter(session_id__in=sessions).values_list("pk", "session_id"))
    timelines = {row["session_id"]: [event for event in row.get("events", [])
        if event_sessions.get(event.get("event_id")) == row["session_id"]]
        for row in snapshot.get("attendance_context", []) if row.get("session_id") in sessions}
    roster = {row["assignment_id"]: row for row in snapshot.get("roster", [])}
    result = []
    for index, day in enumerate(days):
        session_id = day.get("session_id")
        if session_id is not None and session_id not in sessions:
            continue  # A retained snapshot is not authority over another worker's session.
        if session_id is None and day.get("assignment_id") is None:
            continue
        assignment = roster.get(day.get("assignment_id"), {})
        context = {
            **{key: day.get(key) for key in DAY_FIELDS},
            "shift_id": assignment.get("shift_id"), "slot_id": assignment.get("slot_id"),
            "pharmacy_id": timesheet.period.pharmacy_id,
            "pharmacy_name": str(snapshot["pharmacy"].get("name") or "Pharmacy"),
            "worker_id": timesheet.user_id,
            "worker_name": str(snapshot["worker"].get("name") or "Worker"),
            "timezone": str(snapshot["period"].get("timezone") or timesheet.period.timezone),
            "revision_number": revision.revision_number,
            "revision_fingerprint": revision.source_fingerprint,
            "revision_snapshot_fingerprint": _hash(snapshot),
        }
        result.append({
            "key": _hash({"revision": revision.pk, "index": index, "context": context}),
            "context": context, "events": timelines.get(session_id, []),
        })
    return result


def selected_correction_context(timesheet, revision, context_key, event_id):
    selected = next((row for row in correction_contexts(timesheet, revision) if row["key"] == context_key), None)
    if selected is None:
        raise ValidationError("Choose a shift from this timesheet's current revision.")
    event = None
    if event_id is not None:
        event = next((row for row in selected["events"] if row["event_id"] == event_id), None)
        if event is None:
            raise ValidationError("Choose an attendance event from the selected shift.")
    return {**selected["context"], "event": event}
