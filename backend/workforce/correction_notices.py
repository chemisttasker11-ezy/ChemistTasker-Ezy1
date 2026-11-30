"""Exact private correction context, bound to the existing alert delivery service."""
import re
from zoneinfo import ZoneInfo

from django.dispatch import Signal
from django.utils.dateparse import parse_datetime

from users.models import User
from workforce.models import TimesheetCorrectionRequest
from workforce.permissions import can_manage_pharmacy
from workforce.timesheet_core import _hash


KINDS = ("timesheet_correction_requested", "timesheet_correction_responded")
correction_notice = Signal()


def correction_fingerprint(row):
    return _hash({"timesheet_id": row.timesheet_id, "revision_id": row.revision_id,
                  "requested_by_id": row.requested_by_id, "kind": row.kind, "body": row.body,
                  "context": row.context})


def _event_key(row, responded):
    fingerprint = _hash({"context": row.context_fingerprint, "status": row.status,
        "response": row.manager_response, "actor": row.decided_by_id,
        "decided_at": row.decided_at.isoformat() if row.decided_at else None}) if responded else row.context_fingerprint
    return f'timesheet-correction:{row.pk}:{"responded" if responded else "requested"}:{fingerprint}'


def _url(row, responded):
    base = "/dashboard/my-hours" if responded else "/dashboard/workforce/timesheets"
    return f"{base}?timesheet={row.timesheet_id}"


def _current_receipt(*, kind, event_key, user_id):
    if kind not in KINDS:
        return None
    match = re.fullmatch(r"timesheet-correction:([1-9][0-9]*):(requested|responded):[a-f0-9]{64}", event_key or "")
    if match is None:
        return None
    row = TimesheetCorrectionRequest.objects.select_related("timesheet__period__pharmacy", "revision").filter(pk=int(match[1])).first()
    user = User.objects.filter(pk=user_id, is_active=True, deleted_at__isnull=True).first()
    responded = kind == KINDS[1]
    if row is None or user is None or _event_key(row, responded) != event_key:
        return None
    context = row.context
    if (not context or correction_fingerprint(row) != row.context_fingerprint
            or row.requested_by_id != row.timesheet.user_id
            or context.get("worker_id") != row.timesheet.user_id
            or context.get("pharmacy_id") != row.timesheet.period.pharmacy_id
            or context.get("revision_fingerprint") != row.revision.source_fingerprint
            or context.get("revision_snapshot_fingerprint") != _hash(row.revision.snapshot)):
        return None
    if responded:
        if (user.pk != row.requested_by_id or row.status not in {"RESOLVED", "DECLINED"}
                or row.decided_at is None or row.decided_by_id is None):
            return None
    elif not can_manage_pharmacy(user, row.timesheet.period.pharmacy):
        return None
    return row


def authorize_correction_notice(event):
    row = _current_receipt(kind=event.kind, event_key=event.event_key, user_id=event.user_id)
    return row is not None and event.action_url == _url(row, event.kind == KINDS[1])


def _moment(value, timezone):
    parsed = parse_datetime(value) if isinstance(value, str) else None
    if parsed is None or parsed.tzinfo is None:
        return "not recorded"
    return parsed.astimezone(ZoneInfo(timezone)).strftime("%d %b %Y %H:%M %Z")


def correction_notice_content(*, kind, event_key, user_id):
    row = _current_receipt(kind=kind, event_key=event_key, user_id=user_id)
    if row is None:
        return None
    context = row.context
    tz = context["timezone"]
    references = [f"timesheet {row.timesheet_id}, revision {row.revision.revision_number}"]
    for field, label in (("shift_id", "shift"), ("assignment_id", "assignment"), ("session_id", "session")):
        if context.get(field):
            references.append(f"{label} {context[field]}")
    parts = [
        f'{context["worker_name"]} · {context["pharmacy_name"]} · {context["date"]} ({tz}).',
        "; ".join(references) + ".",
        f'Rostered: {_moment(context.get("rostered_start"), tz)} to {_moment(context.get("rostered_end"), tz)}.',
        f'Recorded: {_moment(context.get("actual_start"), tz)} to {_moment(context.get("actual_end"), tz)}.',
    ]
    event = context.get("event")
    if event:
        parts.append(f'Selected event {event["event_id"]}: {event["event_type"].replace("_", " ").lower()} '
                     f'at {_moment(event["effective_timestamp"], tz)} in that revision.')
    parts.append(f'Worker note: {row.body}')
    if kind == KINDS[1]:
        parts.append(f'Manager response ({row.status.lower()}): {row.manager_response}')
    parts.append("This request and response do not change recorded attendance or payment.")
    return "\n".join(parts)


def publish_correction_notice(row, *, responded):
    if responded:
        recipients = [row.requested_by_id]
    else:
        from workforce.employment_lifecycle import _manager_users
        pharmacy = row.timesheet.period.pharmacy
        recipients = [user.pk for user in _manager_users(pharmacy)
                      if user.pk != row.requested_by_id and can_manage_pharmacy(user, pharmacy)]
    correction_notice.send(sender=correction_notice, event_key=_event_key(row, responded),
        kind=KINDS[int(responded)], recipient_ids=recipients, action_url=_url(row, responded))
