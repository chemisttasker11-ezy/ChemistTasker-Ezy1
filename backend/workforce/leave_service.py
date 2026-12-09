from __future__ import annotations
import re
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.db.models import Case, IntegerField, Q, Value, When
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from memberships.models import Membership
from organizations.models import PharmacyAdmin
from shifts.models import ShiftSlotAssignment
from organizations.timezone import get_booking_timezone, get_known_pharmacy_timezone, get_pharmacy_timezone, unambiguous_wall_time_utc
from shifts.emails import build_roster_email_link
from users.task_dispatch import async_task
from users.models import OrganizationMembership, User

from .models import WorkforceLeaveRequest
from .leave_staffing import assignment_interval, staffing_preview, record_staffing_decisions
from .leave_pay_treatment import freeze_leave_pay_treatment, leave_pay_treatment
from .leave_balance_estimates import leave_balance_projection, reserve_leave_balance
from .permissions import can_manage_pharmacy
from users.presentation import user_display_name


ACTIVE_SLOT_STATUSES = {
    WorkforceLeaveRequest.Status.PENDING,
    WorkforceLeaveRequest.Status.APPROVED,
}


def _required_datetime(value, label):
    parsed = parse_datetime(str(value or ""))
    if not parsed:
        raise ValidationError(f"{label} must be an ISO-8601 datetime.")
    if timezone.is_naive(parsed):
        raise ValidationError(f"{label} must include a timezone offset.")
    return parsed


def _requested_leave_interval(payload, pharmacy):
    local_keys = {"pharmacy_local_start", "pharmacy_local_end"}
    if not local_keys.intersection(payload):
        return _required_datetime(payload.get("start_at"), "start_at"), _required_datetime(payload.get("end_at"), "end_at")
    if {"start_at", "end_at"}.intersection(payload):
        raise ValidationError("Enter one start and end time for this leave request.")
    zone = get_known_pharmacy_timezone(pharmacy)
    if zone is None:
        raise ValidationError("This pharmacy’s time zone is not available. Ask your pharmacy to check its location before you submit.")
    def resolve(key, name):
        raw = payload.get(key)
        if not isinstance(raw, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}", raw):
            raise ValidationError(f"Enter a valid {name} date and time at the pharmacy.")
        try:
            local = parse_datetime(raw)
        except ValueError:
            local = None
        if local is None:
            raise ValidationError(f"Enter a valid {name} date and time at the pharmacy.")
        try:
            return unambiguous_wall_time_utc(local, zone)
        except ValueError:
            raise ValidationError(f"Choose a different {name} time. This time is skipped or occurs twice when the pharmacy’s clocks change.")
    return resolve("pharmacy_local_start", "start"), resolve("pharmacy_local_end", "end")


def _membership_for_assignment(user, pharmacy):
    queryset = Membership.objects.filter(user=user, pharmacy=pharmacy)
    return (
        queryset.filter(is_active=True, status=Membership.Status.ACCEPTED).order_by("-id").first()
        or queryset.filter(status=Membership.Status.ACCEPTED).order_by("-id").first()
        or queryset.order_by("-id").first()
    )


def leave_for_assignment(assignment):
    """Project both a slot-specific request and overlapping dated leave.

    An approved request takes precedence over a pending request. Half-open
    intervals avoid flagging the next shift when leave ends at its start.
    """
    start, end = assignment_interval(assignment)
    return WorkforceLeaveRequest.objects.filter(
        user_id=assignment.user_id,
        pharmacy_id=assignment.shift.pharmacy_id,
        status__in=ACTIVE_SLOT_STATUSES,
    ).filter(
        Q(slot_assignment_id=assignment.pk) |
        Q(slot_assignment__isnull=True, start_at__lt=end, end_at__gt=start)
    ).annotate(
        approval_priority=Case(
            When(status=WorkforceLeaveRequest.Status.APPROVED, then=Value(0)),
            default=Value(1),
            output_field=IntegerField(),
        ),
    ).order_by("approval_priority", "-created_at", "-id").first()


def _leave_window_label(row):
    tz = get_booking_timezone(row.pharmacy, {})
    start = row.start_at.astimezone(tz)
    end = row.end_at.astimezone(tz)
    label = str(start.date()) if start.date() == end.date() else f"{start.date()} – {end.date()}"
    return label, f"{start:%H:%M}–{end:%H:%M}"


def _slot_leave_recipients(row):
    return pharmacy_manager_users(row.pharmacy)


def pharmacy_manager_users(pharmacy):
    """Active users with actual roster management authority, once each."""
    users = []
    owner_user = getattr(getattr(pharmacy, "owner", None), "user", None)
    if owner_user:
        users.append(owner_user)
    if pharmacy.organization_id:
        users.extend(
            membership.user
            for membership in OrganizationMembership.objects.filter(
                organization_id=pharmacy.organization_id,
            ).select_related("user")
            if membership.user
        )
    users.extend(
        admin.user
        for admin in PharmacyAdmin.objects.filter(pharmacy=pharmacy, is_active=True).select_related("user")
        if admin.user
    )
    unique = {}
    for user in users:
        if getattr(user, "id", None) and can_manage_pharmacy(user, pharmacy):
            unique[user.id] = user
    return list(unique.values())


def _notify_slot_leave_created(row):
    recipients = _slot_leave_recipients(row)
    emails = [user.email for user in recipients if getattr(user, "email", None)]
    if not emails:
        return
    link_user = recipients[0] if recipients else None
    action_url = build_roster_email_link(link_user, row.pharmacy)
    worker_name = row.user.get_full_name() or row.user.email
    work_date, work_time = _leave_window_label(row)
    context = {
        "worker_name": worker_name,
        "worker_email": row.user.email,
        "leave_type": row.get_leave_type_display(),
        "note": row.note,
        "shift_date": work_date,
        "shift_time": work_time,
        "pharmacy_name": row.pharmacy.name,
        "shift_link": action_url,
    }
    notification = {
        "title": f"Leave request: {row.pharmacy.name}",
        "body": f"{worker_name} requested leave on {work_date}.",
        "action_url": action_url,
        "payload": {"leave_request_id": row.pk, "pharmacy_id": row.pharmacy_id},
        "user_ids": [user.id for user in recipients],
    }
    transaction.on_commit(
        lambda: async_task(
            "users.tasks.send_async_email",
            subject=f"Leave request from {worker_name} for {row.pharmacy.name}",
            recipient_list=emails,
            template_name="emails/leave_request.html",
            context=context,
            text_template="emails/leave_request.txt",
            notification=notification,
        ),
        robust=True,
    )


def _notify_slot_leave_decision(row):
    if not row.user.email:
        return
    work_date, _ = _leave_window_label(row)
    action_url = build_roster_email_link(row.user, row.pharmacy)
    approved = row.status == WorkforceLeaveRequest.Status.APPROVED
    context = {
        "leave_type": row.get_leave_type_display(),
        "shift_date": work_date,
        "pharmacy_name": row.pharmacy.name,
        "shift_link": action_url,
    }
    decision_word = "approved" if approved else "rejected"
    template = "leave_approved" if approved else "leave_rejected"
    transaction.on_commit(
        lambda: async_task(
            "users.tasks.send_async_email",
            subject=f"Your leave request for {row.pharmacy.name} was {decision_word}",
            recipient_list=[row.user.email],
            template_name=f"emails/{template}.html",
            context=context,
            text_template=f"emails/{template}.txt",
            notification={
                "title": f"Leave {decision_word}: {row.pharmacy.name}",
                "body": f"Your leave request for {work_date} was {decision_word}.",
                "action_url": action_url,
                "payload": {"leave_request_id": row.pk, "pharmacy_id": row.pharmacy_id},
                "user_ids": [row.user_id],
            },
        ),
        robust=True,
    )


def serialize_leave(row, *, include_manager_note=False):
    payload = {
        "id": row.pk,
        "pharmacy_id": row.pharmacy_id,
        "pharmacy_name": row.pharmacy.name,
        "timezone": (row.pay_treatment_snapshot or {}).get('timezone') or get_pharmacy_timezone(row.pharmacy).key,
        "user_id": row.user_id,
        "worker_name": user_display_name(row.user),
        "membership_id": row.membership_id,
        "slot_assignment_id": row.slot_assignment_id,
        "leave_type": row.leave_type,
        "start_at": row.start_at.isoformat(),
        "end_at": row.end_at.isoformat(),
        "status": row.status,
        "note": row.note,
        "created_at": row.created_at.isoformat(),
        "decided_at": row.decided_at.isoformat() if row.decided_at else None,
        "affected_assignments": staffing_preview(row),
        "staffing_decisions": row.staffing_decisions,
        "pay_treatment": leave_pay_treatment(row),
        "leave_balance": leave_balance_projection(row),
    }
    payload["manager_note"] = row.manager_note if include_manager_note else ""
    return payload


def serialize_legacy_leave(row):
    return {
        "id": row.pk,
        "slot_assignment": row.slot_assignment_id,
        "user": row.user_id,
        "leave_type": row.leave_type,
        "note": row.note,
        "status": row.status,
        "date_applied": row.created_at,
        "date_resolved": row.decided_at,
        "affected_assignments": staffing_preview(row),
        "staffing_decisions": row.staffing_decisions,
        "pay_treatment": leave_pay_treatment(row),
        "leave_balance": leave_balance_projection(row),
    }


@transaction.atomic
def create_leave(user, payload):
    if {'leave_balance', 'balance_snapshot', 'requested_quantity', 'balance_token'} & payload.keys():
        raise ValidationError('Leave balance evidence is calculated by the authoritative workflow.')
    if 'pay_treatment' in payload or 'pay_treatment_snapshot' in payload:
        raise ValidationError('Leave pay classification is recorded by the approval workflow.')
    raw_assignment_id = payload.get("slot_assignment_id") or payload.get("slot_assignment")
    leave_type = str(payload.get("leave_type") or "").upper()
    note = str(payload.get("note") or "").strip()

    if raw_assignment_id:
        if {"pharmacy_local_start", "pharmacy_local_end"}.intersection(payload):
            raise ValidationError("Use the rostered shift’s own time when requesting leave for that shift.")
        try:
            assignment = (
                ShiftSlotAssignment.objects.select_for_update()
                .select_related("shift__pharmacy", "slot")
                .get(pk=int(raw_assignment_id))
            )
        except (ShiftSlotAssignment.DoesNotExist, TypeError, ValueError):
            raise ValidationError("A valid roster assignment is required.")

        if assignment.user_id != user.pk:
            raise PermissionDenied("You can only request leave for your own assigned shifts.")

        existing = WorkforceLeaveRequest.objects.filter(
            slot_assignment=assignment,
            user=user,
            status__in=ACTIVE_SLOT_STATUSES,
        ).first()
        if existing:
            raise ValidationError("An active leave request already exists for this shift.")

        start_at, end_at = assignment_interval(assignment)
        membership = _membership_for_assignment(user, assignment.shift.pharmacy)
        row = WorkforceLeaveRequest(
            pharmacy=assignment.shift.pharmacy,
            membership=membership,
            user=user,
            slot_assignment=assignment,
            leave_type=leave_type,
            start_at=start_at,
            end_at=end_at,
            note=note,
        )
    else:
        try:
            membership = Membership.objects.select_related("pharmacy", "user").get(
                pk=payload.get("membership_id"),
                user=user,
                is_active=True,
                status=Membership.Status.ACCEPTED,
            )
        except Membership.DoesNotExist:
            raise PermissionDenied("Select one of your active pharmacy memberships.")

        start_at, end_at = _requested_leave_interval(payload, membership.pharmacy)
        if end_at <= start_at:
            raise ValidationError("end_at must be after start_at.")

        row = WorkforceLeaveRequest(
            pharmacy=membership.pharmacy,
            membership=membership,
            user=user,
            leave_type=leave_type,
            start_at=start_at,
            end_at=end_at,
            note=note,
        )

    row.full_clean()
    row.save()
    _notify_slot_leave_created(row)
    return row


@transaction.atomic
def update_pending_leave(user, leave_id, payload):
    if {'leave_balance', 'balance_snapshot', 'requested_quantity', 'balance_token'} & payload.keys():
        raise ValidationError('Leave balance evidence is calculated by the authoritative workflow.')
    if 'pay_treatment' in payload or 'pay_treatment_snapshot' in payload:
        raise ValidationError('Leave pay classification is recorded by the approval workflow.')
    try:
        row = WorkforceLeaveRequest.objects.select_for_update(of=("self",)).select_related(
            "pharmacy", "user", "membership", "slot_assignment"
        ).get(pk=leave_id)
    except WorkforceLeaveRequest.DoesNotExist:
        raise ValidationError("Leave request not found.")

    if row.user_id != user.pk:
        raise PermissionDenied("You can only manage your own leave requests.")
    if row.status != WorkforceLeaveRequest.Status.PENDING:
        raise ValidationError("Only pending leave requests can be updated or cancelled.")

    if "leave_type" in payload:
        row.leave_type = str(payload.get("leave_type") or "").upper()
    if "note" in payload:
        row.note = str(payload.get("note") or "").strip()

    if not row.slot_assignment_id:
        if "start_at" in payload:
            row.start_at = _required_datetime(payload.get("start_at"), "start_at")
        if "end_at" in payload:
            row.end_at = _required_datetime(payload.get("end_at"), "end_at")
        if row.end_at <= row.start_at:
            raise ValidationError("end_at must be after start_at.")

    row.full_clean()
    row.save()
    return row


@transaction.atomic
def decide_leave(actor, leave_id, decision, manager_note="", *, staffing_decisions=None, balance_token=None):
    try:
        row = WorkforceLeaveRequest.objects.select_for_update(of=("self",)).select_related(
            "pharmacy", "user", "membership", "slot_assignment__slot", "slot_assignment__shift__pharmacy"
        ).get(pk=leave_id)
    except WorkforceLeaveRequest.DoesNotExist:
        raise ValidationError("Leave request not found.")

    actor = User.objects.filter(pk=actor.pk, is_active=True, deleted_at__isnull=True).first()
    if actor is None:
        raise PermissionDenied('A current active account is required to decide leave.')
    decision = str(decision or "").upper()
    if decision == WorkforceLeaveRequest.Status.CANCELLED:
        if row.user_id != actor.pk:
            raise PermissionDenied("Workers can only cancel their own leave requests.")
        if row.status != WorkforceLeaveRequest.Status.PENDING:
            raise ValidationError("Only a pending leave request can be cancelled by the worker.")
    else:
        if not can_manage_pharmacy(actor, row.pharmacy):
            raise PermissionDenied("Not authorized to approve/reject this leave request.")
        if decision not in {WorkforceLeaveRequest.Status.APPROVED, WorkforceLeaveRequest.Status.REJECTED}:
            raise ValidationError("decision must be APPROVED, REJECTED, or worker-owned CANCELLED.")
        if row.status != WorkforceLeaveRequest.Status.PENDING:
            raise ValidationError("Only pending leave requests can be approved or rejected.")
        if (
            decision == WorkforceLeaveRequest.Status.APPROVED
            and row.slot_assignment_id
            and row.slot_assignment.user_id != row.user_id
        ):
            raise ValidationError(
                "This roster assignment has changed since leave was requested. Reject the stale leave request instead."
            )
        if decision == WorkforceLeaveRequest.Status.APPROVED:
            # Serialise one worker's approvals so two overlapping requests cannot both pass the check below.
            User.objects.select_for_update(no_key=True).filter(pk=row.user_id).first()
        if decision == WorkforceLeaveRequest.Status.APPROVED and WorkforceLeaveRequest.objects.filter(
            user_id=row.user_id,
            pharmacy_id=row.pharmacy_id,
            status=WorkforceLeaveRequest.Status.APPROVED,
            start_at__lt=row.end_at,
            end_at__gt=row.start_at,
        ).exclude(pk=row.pk).exists():
            raise ValidationError("This leave request overlaps another approved leave request for the worker.")

    if decision == WorkforceLeaveRequest.Status.APPROVED:
        assignments = record_staffing_decisions(row, actor, staffing_decisions)
        if row.slot_assignment_id and row.slot_assignment_id not in {assignment.pk for assignment, _, _ in assignments}:
            raise ValidationError('The requested assignment changed. Refresh and review the leave request.')
        row.pay_treatment_snapshot = freeze_leave_pay_treatment(row, assignments)
        # Approval may have waited for worker, assignment or employment writers.
        # Recheck the current actor and pharmacy delegation after every such wait.
        row.pharmacy.refresh_from_db()
        actor = User.objects.filter(pk=actor.pk, is_active=True, deleted_at__isnull=True).first()
        if not can_manage_pharmacy(actor, row.pharmacy):
            raise PermissionDenied('Not authorized to approve this leave request.')
        reserve_leave_balance(actor, row, balance_token)

    row.status = decision
    row.manager_note = str(manager_note or "").strip() if decision != WorkforceLeaveRequest.Status.CANCELLED else row.manager_note
    row.decided_by = actor
    row.decided_at = timezone.now()
    row.save(update_fields=["status", "manager_note", "staffing_decisions", "pay_treatment_snapshot", "decided_by", "decided_at", "updated_at"])
    if decision in {WorkforceLeaveRequest.Status.APPROVED, WorkforceLeaveRequest.Status.REJECTED}:
        _notify_slot_leave_decision(row)
    return row
