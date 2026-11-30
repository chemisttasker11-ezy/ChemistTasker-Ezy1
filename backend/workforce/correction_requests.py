"""Own historical timesheet requests and explicit manager replies, without changing hours."""
from collections.abc import Mapping
from uuid import UUID

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.utils import timezone

from organizations.models import Pharmacy
from users.models import User
from workforce.correction_context import correction_contexts, selected_correction_context
from workforce.models import Timesheet, TimesheetCorrectionRequest, TimesheetPeriod
from workforce.permissions import can_manage_pharmacy, can_view_worker_timesheet, require_manage_pharmacy
from workforce.timesheet_checks import _latest_revision
from workforce.timesheet_core import _hash
from workforce.timesheet_transitions import _locked_timesheet_and_period


class CorrectionRequestConflict(Exception):
    pass


def current_actor(actor, *, lock=False):
    qs = User.objects
    if lock:
        # Cross-party notices reference the other actor; permit their FK reads.
        qs = qs.select_for_update(no_key=True)
    user = qs.filter(pk=getattr(actor, "pk", None), is_active=True, deleted_at__isnull=True).first()
    if user is None:
        raise PermissionDenied("Your account is no longer active.")
    return user


def authorized_timesheet(timesheet_id, actor):
    sheet = Timesheet.objects.select_related("period__pharmacy").get(pk=timesheet_id)
    if not can_view_worker_timesheet(actor, sheet):
        raise PermissionDenied("You cannot view this timesheet.")
    return sheet


def serialize_correction_request(row):
    return {
        "id": row.pk, "revision_number": row.revision.revision_number,
        "request_key": str(row.request_key) if row.request_key else None,
        "kind": row.kind, "body": row.body, "context": row.context,
        "status": row.status, "manager_response": row.manager_response,
        "decided_by": row.decided_by_id,
        "decided_at": row.decided_at.isoformat() if row.decided_at else None,
        "created_at": row.created_at.isoformat(),
    }


def correction_request_workspace(timesheet_id, actor):
    actor = current_actor(actor)
    sheet = authorized_timesheet(timesheet_id, actor)
    revision = _latest_revision(sheet)
    own = actor.pk == sheet.user_id
    reviewed = revision is not None and (not sheet.needs_rebuild or sheet.period.status == TimesheetPeriod.Status.LOCKED)
    return {
        "timesheet_id": sheet.pk, "worker_id": sheet.user_id,
        "revision_number": revision.revision_number if revision else None,
        "can_request": own and reviewed,
        "can_decide": can_manage_pharmacy(actor, sheet.period.pharmacy),
        "unavailable_reason": "" if reviewed else "Ask the manager to calculate the current timesheet before choosing a shift.",
        "contexts": correction_contexts(sheet, revision) if own and reviewed else [],
        "requests": [serialize_correction_request(row) for row in sheet.correction_requests.select_related("revision")],
    }


def _positive_id(value, label):
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        raise ValidationError(f"{label} must be a positive integer.")
    return value


def _text(value, label):
    if not isinstance(value, str) or not value.strip() or len(value) > 2000:
        raise ValidationError(f"{label} is required and must be at most 2000 characters.")
    return value.strip()


def request_correction(*, timesheet_id, actor, payload):
    if not isinstance(payload, Mapping) or set(payload) - {"request_key", "revision_number", "context_key", "event_id", "kind", "body"}:
        raise ValidationError("Supply only the correction request fields.")
    try:
        key = UUID(str(payload.get("request_key")))
    except (ValueError, AttributeError, TypeError):
        raise ValidationError("A valid request_key is required.")
    revision_number = _positive_id(payload.get("revision_number"), "revision_number")
    event_id = payload.get("event_id")
    if event_id is not None:
        event_id = _positive_id(event_id, "event_id")
    context_key = payload.get("context_key")
    if not isinstance(context_key, str) or len(context_key) != 64:
        raise ValidationError("Choose a shift from the timesheet.")
    kind = payload.get("kind", TimesheetCorrectionRequest.Kind.GENERAL)
    if kind not in TimesheetCorrectionRequest.Kind.values:
        raise ValidationError("Choose a valid correction request type.")
    body = _text(payload.get("body"), "A note describing the correction")
    fingerprint = _hash({"timesheet_id": timesheet_id, "revision_number": revision_number,
                         "context_key": context_key, "event_id": event_id, "kind": kind, "body": body})
    with transaction.atomic():
        actor = current_actor(actor, lock=True)
        sheet = authorized_timesheet(timesheet_id, actor)
        if sheet.user_id != actor.pk:
            raise PermissionDenied("Workers can only request corrections to their own timesheets.")
        sheet, period = _locked_timesheet_and_period(sheet)
        if sheet.user_id != actor.pk:
            raise PermissionDenied("Workers can only request corrections to their own timesheets.")
        existing = TimesheetCorrectionRequest.objects.filter(requested_by=actor, request_key=key).first()
        if existing:
            if existing.request_fingerprint != fingerprint:
                raise CorrectionRequestConflict("This request key already belongs to another request. Review the recorded request.")
            return existing, False
        revision = _latest_revision(sheet)
        if (not revision or revision.revision_number != revision_number
                or (sheet.needs_rebuild and period.status != TimesheetPeriod.Status.LOCKED)):
            raise CorrectionRequestConflict("The timesheet changed. Refresh and choose the current shift before sending.")
        context = selected_correction_context(sheet, revision, context_key, event_id)
        row = TimesheetCorrectionRequest.objects.create(
            timesheet=sheet, revision=revision, requested_by=actor, kind=kind, body=body,
            request_key=key, request_fingerprint=fingerprint, context=context,
        )
        from workforce.correction_notices import correction_fingerprint, publish_correction_notice
        row.context_fingerprint = correction_fingerprint(row)
        row.save(update_fields=["context_fingerprint"])
        publish_correction_notice(row, responded=False)
        return row, True


def decide_correction(*, timesheet_id, request_id, actor, payload):
    if not isinstance(payload, Mapping) or set(payload) != {"status", "manager_response"}:
        raise ValidationError("Supply status and manager_response.")
    status = payload.get("status")
    if status not in {TimesheetCorrectionRequest.Status.RESOLVED, TimesheetCorrectionRequest.Status.DECLINED}:
        raise ValidationError("Choose resolved or declined.")
    response = _text(payload.get("manager_response"), "A manager response")
    with transaction.atomic():
        actor = current_actor(actor, lock=True)
        sheet = authorized_timesheet(timesheet_id, actor)
        sheet, period = _locked_timesheet_and_period(sheet)
        # Query current scope after any period/timesheet wait, never cached role labels.
        period.pharmacy = Pharmacy.objects.get(pk=period.pharmacy_id)
        require_manage_pharmacy(actor, period.pharmacy)
        row = TimesheetCorrectionRequest.objects.select_for_update().select_related("revision").get(
            pk=request_id, timesheet=sheet,
        )
        if row.status != TimesheetCorrectionRequest.Status.OPEN:
            if row.status == status and row.manager_response == response:
                return row
            raise CorrectionRequestConflict("The manager already responded. Refresh to read that response.")
        row.status, row.manager_response = status, response
        row.decided_by, row.decided_at = actor, timezone.now()
        row.save(update_fields=["status", "manager_response", "decided_by", "decided_at"])
        from workforce.correction_notices import publish_correction_notice
        publish_correction_notice(row, responded=True)
        return row
