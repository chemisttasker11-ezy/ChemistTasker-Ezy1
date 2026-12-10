"""Timesheet state transitions: submit, approve, reopen, decide a check, comment and lock the period."""
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.utils import timezone
from organizations.models import Pharmacy
from workforce.models import (
    Timesheet,
    TimesheetApproval,
    TimesheetCheck,
    TimesheetCheckDecision,
    TimesheetComment,
    TimesheetManifest,
    TimesheetPayrollCoverInclusion,
    TimesheetPeriod,
)
from workforce.permissions import can_manage_pharmacy, can_view_worker_timesheet, require_manage_pharmacy
from users.presentation import user_display_name
from workforce.timesheet_builder import build_timesheet, ensure_period_timesheets, has_current_payroll_projection
from workforce.timesheet_checks import _latest_revision, approved_tfn_backfills, effective_open_checks, payroll_cover_days
from workforce.timesheet_core import _hash


def _locked_timesheet_and_period(timesheet):
    """Lock the period first, then this timesheet, so transitions serialize with period locking.

    Allow source invalidation's period FK check to commit and release the timesheet;
    the NO KEY UPDATE parent lock still excludes other period writers.
    The caller must already be inside transaction.atomic().
    """
    period = (
        TimesheetPeriod.objects.select_for_update(of=("self",), no_key=True)
        .select_related("pharmacy")
        .get(pk=timesheet.period_id)
    )
    locked_timesheet = (
        Timesheet.objects.select_for_update(of=("self",))
        .get(pk=timesheet.pk)
    )
    locked_timesheet.period = period
    return locked_timesheet, period


def submit_timesheet(timesheet, user, revision_number: int):
    with transaction.atomic():
        timesheet, period = _locked_timesheet_and_period(timesheet)
        if timesheet.user_id != user.pk:
            raise PermissionDenied("Workers can only submit their own timesheets.")
        if period.status == TimesheetPeriod.Status.LOCKED:
            raise ValidationError("Locked periods cannot be submitted again.")
        revision = _latest_revision(timesheet)
        if not revision or revision.revision_number != int(revision_number):
            raise ValidationError("Timesheet changed. Refresh before submitting.")
        if timesheet.needs_rebuild:
            raise ValidationError("Timesheet needs recalculation before submission.")
        TimesheetApproval.objects.create(revision=revision, kind=TimesheetApproval.Kind.EMPLOYEE_SUBMIT, actor=user)
        timesheet.status = Timesheet.Status.SUBMITTED
        timesheet.save(update_fields=["status", "updated_at"])
        return revision


def approve_timesheet(timesheet, user, revision_number: int, *, reason=""):
    with transaction.atomic():
        timesheet, period = _locked_timesheet_and_period(timesheet)
        require_manage_pharmacy(user, period.pharmacy)
        if period.status == TimesheetPeriod.Status.LOCKED:
            raise ValidationError("Locked periods cannot be approved again.")
        revision = _latest_revision(timesheet)
        if not revision or revision.revision_number != int(revision_number):
            raise ValidationError("Timesheet changed. Refresh and review the current revision.")
        if timesheet.needs_rebuild:
            raise ValidationError("Timesheet needs recalculation before approval.")
        if period.payroll_preparation_enabled() and not has_current_payroll_projection(revision):
            raise ValidationError("Recalculate and review the current payroll projection before approval.")
        blockers = [check for check in effective_open_checks(revision) if check.severity == TimesheetCheck.Severity.BLOCKER]
        if blockers:
            raise ValidationError({"code": "TIMESHEET_BLOCKERS", "check_ids": [check.pk for check in blockers]})
        TimesheetApproval.objects.create(
            revision=revision,
            kind=TimesheetApproval.Kind.TIME_APPROVAL,
            actor=user,
            reason=(reason or "").strip(),
        )
        timesheet.status = Timesheet.Status.APPROVED
        timesheet.reviewed_minutes = revision.worked_minutes
        timesheet.save(update_fields=["status", "reviewed_minutes", "updated_at"])
        return revision


def reopen_timesheet(timesheet, user, reason: str):
    with transaction.atomic():
        timesheet, period = _locked_timesheet_and_period(timesheet)
        require_manage_pharmacy(user, period.pharmacy)
        if period.status == TimesheetPeriod.Status.LOCKED:
            raise ValidationError("Locked periods require a later adjustment workflow; they cannot be reopened in place.")
        revision = _latest_revision(timesheet)
        if not revision:
            raise ValidationError("Timesheet has no revision to reopen.")
        if not (reason or "").strip():
            raise ValidationError("A reason is required to reopen a timesheet.")
        TimesheetApproval.objects.create(revision=revision, kind=TimesheetApproval.Kind.REOPEN, actor=user, reason=reason.strip())
        timesheet.status = Timesheet.Status.REOPENED
        timesheet.save(update_fields=["status", "updated_at"])
        return revision


def include_cover_in_payroll(timesheet, user, session_id, reason, revision_number, *, include=True):
    """Owner decision: approved TFN cover is flagged, and a roster manager may route it into payroll."""
    from shifts.engagement import validate_tfn_payroll_profile
    if type(include) is not bool:
        raise ValidationError("Choose whether to include or remove cover hours.")
    if type(session_id) is not int:
        raise ValidationError("Choose the cover hours to review.")
    if type(revision_number) is not int:
        raise ValidationError("Timesheet changed. Refresh and review the current revision.")
    if not isinstance(reason, str) or not reason.strip() or len(reason.strip()) > 1000:
        raise ValidationError("A reason of up to 1000 characters is required to change cover payroll routing.")
    with transaction.atomic():
        timesheet, period = _locked_timesheet_and_period(timesheet)
        require_manage_pharmacy(user, period.pharmacy)
        if period.status == TimesheetPeriod.Status.LOCKED:
            raise ValidationError("Locked periods cannot change which hours are in the payroll file.")
        if include and not period.payroll_preparation_enabled():
            raise ValidationError("Payroll preparation is not enabled for this period.")
        revision = _latest_revision(timesheet)
        # The same freshness approval demands: the manager decides on the hours they reviewed, as they stand now.
        if not revision or revision.revision_number != revision_number or timesheet.needs_rebuild:
            raise ValidationError("Timesheet changed. Refresh and review the current revision.")
        if not has_current_payroll_projection(revision):
            raise ValidationError("Recalculate and review the current payroll projection first.")
        if not include:
            # Only reverse an explicit inclusion on this sheet, not attendance or agreed work.
            inclusion = timesheet.payroll_cover_inclusions.filter(cover__session_id=session_id).first()
            if inclusion is None:
                return revision
            if str(session_id) not in revision.snapshot.get("payroll_cover_routing", {}):
                raise ValidationError("Recalculate and review the included cover hours before removing them.")
            TimesheetComment.objects.create(
                timesheet=timesheet, revision=revision, author=user, worker_visible=False,
                body=f"Cover session {session_id} removed from payroll. Previous inclusion by manager {inclusion.actor_id}: "
                     f"{inclusion.reason}. Removal reason: {reason.strip()}",
            )
            inclusion.delete()
            return build_timesheet(timesheet.pk, actor=user)
        days = payroll_cover_days(revision.snapshot.get("days", []))
        cover = approved_tfn_backfills(timesheet, days.keys()).filter(session_id=session_id).first()
        if cover is None:
            raise ValidationError("These hours are not approved TFN cover on this timesheet.")
        validate_tfn_payroll_profile(timesheet.user)
        _, created = TimesheetPayrollCoverInclusion.objects.get_or_create(
            timesheet=timesheet, cover=cover, defaults={"actor": user, "reason": reason.strip()},
        )
        if created:
            TimesheetComment.objects.create(
                timesheet=timesheet, revision=revision, author=user, worker_visible=False,
                body=f"Cover session {session_id} included in payroll. Reason: {reason.strip()}",
            )
        # The routing is part of the source fingerprint, so a new revision replaces any approval.
        return build_timesheet(timesheet.pk, actor=user) if created else revision


def decide_check(check, user, decision: str, reason: str):
    # Check decisions can change approval readiness. Lock the period before the
    # timesheet, as all approval and period-freeze writers do.
    with transaction.atomic():
        timesheet, period = _locked_timesheet_and_period(check.revision.timesheet)
        require_manage_pharmacy(user, period.pharmacy)
        if period.status == TimesheetPeriod.Status.LOCKED:
            raise ValidationError("Locked periods cannot change timesheet check decisions.")
        current = _latest_revision(timesheet)
        if not current or check.revision_id != current.pk:
            raise ValidationError("This check belongs to an earlier revision. Refresh and review the current timesheet.")
        source_required = {
            "MISSING_CLOCK_IN", "MISSING_CLOCK_OUT", "UNRESOLVED_PROVISIONAL_ATTENDANCE", "UNLINKED_PAYROLL_CARRYOVER",
            "CONTRADICTORY_PAYROLL_ROUTING",
        }
        if check.code in source_required and decision in {TimesheetCheckDecision.Decision.RESOLVED, TimesheetCheckDecision.Decision.WAIVED}:
            raise ValidationError("This blocker must be corrected at the attendance source; it cannot be waived from the timesheet.")
        if decision not in TimesheetCheckDecision.Decision.values:
            raise ValidationError("Invalid check decision.")
        if decision in {TimesheetCheckDecision.Decision.RESOLVED, TimesheetCheckDecision.Decision.WAIVED} and not (reason or "").strip():
            raise ValidationError("A reason is required to resolve or waive a timesheet check.")
        return TimesheetCheckDecision.objects.create(
            timesheet_check=check,
            decision=decision,
            reason=(reason or "").strip(),
            decided_by=user,
        )


def add_comment(timesheet, user, body: str, worker_visible=True):
    if not can_view_worker_timesheet(user, timesheet):
        raise PermissionDenied("You cannot comment on this timesheet.")
    if not (body or "").strip():
        raise ValidationError("Comment cannot be empty.")
    revision = _latest_revision(timesheet)
    comment = TimesheetComment.objects.create(
        timesheet=timesheet,
        revision=revision,
        author=user,
        body=body.strip(),
        worker_visible=bool(worker_visible) if can_manage_pharmacy(user, timesheet.period.pharmacy) else True,
    )
    if user.pk == timesheet.user_id:
        _notify_correction_request(timesheet, comment)
    return comment


def _notify_correction_request(timesheet, comment):
    """A worker's comment is a correction request: tell the managers who can act on this timesheet."""
    from notifications.services import notify_users
    from workforce.leave_service import pharmacy_manager_users
    period = timesheet.period
    pharmacy = period.pharmacy
    recipient_ids = [
        manager.pk for manager in pharmacy_manager_users(pharmacy)
        if manager.pk != comment.author_id and can_manage_pharmacy(manager, pharmacy)
    ]
    if not recipient_ids:
        return
    worker_name = user_display_name(comment.author)
    transaction.on_commit(
        lambda: notify_users(
            recipient_ids,
            title=f"Timesheet correction request: {pharmacy.name}",
            body=f"{worker_name} asked for a correction to their timesheet for {period.start_date} to {period.end_date}.",
            action_url=f"/dashboard/workforce/timesheets?timesheet={timesheet.pk}",
            payload={"timesheet_id": timesheet.pk, "comment_id": comment.pk, "pharmacy_id": pharmacy.pk,
                     "notification_kind": "timesheet_correction_request"},
        ),
        robust=True,
    )


def require_payroll_activation_preflight(pharmacy):
    """Refuse to switch payroll on while open reporting periods overlap: none of them could then be locked."""
    conflicts = [
        period for period in TimesheetPeriod.objects.filter(pharmacy=pharmacy)
        .exclude(status=TimesheetPeriod.Status.LOCKED).order_by("start_date", "pk")
        if not period.is_report_only_correction() and period.payroll_overlapping_periods().exists()
    ]
    if conflicts:
        names = ", ".join(f"{period.start_date} to {period.end_date}" for period in conflicts)
        raise ValidationError({"use_chemisttasker_payroll": (
            f"These open timesheet periods overlap: {names}. Lock the overlapping report as timesheet-only "
            "first, then switch on ChemistTasker payroll."
        )})


def lock_period(period, user):
    require_manage_pharmacy(user, period.pharmacy)
    with transaction.atomic():
        pharmacy = Pharmacy.objects.select_for_update(no_key=True).get(pk=period.pharmacy_id)
        period = TimesheetPeriod.objects.select_for_update().get(pk=period.pk)
        period.pharmacy = pharmacy
        existing = TimesheetManifest.objects.select_for_update().filter(period=period).first()
        # A repeat lock returns the existing immutable receipt, even if the
        # pharmacy has subsequently changed its payroll preference.
        require_manage_pharmacy(user, pharmacy)
        if period.status == TimesheetPeriod.Status.LOCKED:
            if existing is None:
                raise ValidationError("The locked period needs review before it can be exported.")
            return existing
        payroll_enabled = period.payroll_preparation_enabled()
        if (payroll_enabled and period.status != TimesheetPeriod.Status.LOCKED
                and period.payroll_overlapping_periods().exists()):
            raise ValidationError("Timesheet periods for this pharmacy cannot overlap when locking payroll.")
        ensure_period_timesheets(period)
        if period.timesheets.filter(needs_rebuild=True).exists():
            raise ValidationError("Recalculate all timesheets before locking this period.")
        unapproved = list(period.timesheets.exclude(status=Timesheet.Status.APPROVED).values_list("pk", flat=True))
        if unapproved:
            raise ValidationError({"code": "UNAPPROVED_TIMESHEETS", "timesheet_ids": unapproved})
        snapshots = []
        payroll_export = []
        for timesheet in period.timesheets.select_related("user").order_by("user_id"):
            revision = _latest_revision(timesheet)
            if (
                payroll_enabled and period.status != TimesheetPeriod.Status.LOCKED
                and not has_current_payroll_projection(revision)
            ):
                raise ValidationError("Recalculate and review timesheets before locking payroll settlement routing.")
            if payroll_enabled and period.status != TimesheetPeriod.Status.LOCKED and revision.checks.filter(
                code="UNLINKED_PAYROLL_CARRYOVER",
            ).exists():
                raise ValidationError("Resolve payroll attendance linkage before locking this period.")
            roster_rows = revision.snapshot.get("roster", []) or []
            # The approval blocker is not enough: a revision approved while payroll was off never got it.
            if payroll_enabled and any(row.get("settlement_channel") == "PAYROLL" and row.get("payment_preference") == "ABN"
                                       for row in roster_rows):
                raise ValidationError("An ABN (invoiced) booking is routed to payroll. Contact support to correct its "
                                      "routing before locking this period.")
            payroll_assignment_ids = [
                row.get("assignment_id")
                for row in roster_rows
                if row.get("assignment_id") and row.get("settlement_channel") == "PAYROLL"
            ]
            cover_routing = revision.snapshot.get("payroll_cover_routing", {})
            payroll_assignment_ids.extend(cover_routing.values())
            invoice_assignment_ids = [
                row.get("assignment_id")
                for row in roster_rows
                if row.get("assignment_id") and row.get("settlement_channel") == "INVOICE"
            ]
            timesheet_only_assignment_ids = [
                row.get("assignment_id")
                for row in roster_rows
                if row.get("assignment_id") and row.get("settlement_channel") == "TIMESHEET_ONLY"
            ]
            row_snapshot = {
                "timesheet_id": timesheet.pk,
                "worker_id": timesheet.user_id,
                "revision_number": revision.revision_number,
                "source_fingerprint": revision.source_fingerprint,
                "employment_engagement_public_ids": [
                    row["public_id"]
                    for row in revision.snapshot.get("employment_engagements", [])
                ],
                "reviewed_minutes": timesheet.reviewed_minutes,
                "approved_leave_minutes": timesheet.approved_leave_minutes,
                "settlement_routing": {
                    "payroll_assignment_ids": payroll_assignment_ids,
                    "invoice_assignment_ids": invoice_assignment_ids,
                    "timesheet_only_assignment_ids": timesheet_only_assignment_ids,
                },
            }
            snapshots.append(row_snapshot)

            if payroll_enabled and payroll_assignment_ids:
                payroll_days = [
                    day for day in (revision.snapshot.get("days", []) or []) if day.get("assignment_id") in payroll_assignment_ids
                ]
                payroll_days.extend(
                    {**day, "assignment_id": cover_routing[str(day["session_id"])]}
                    for day in revision.snapshot.get("days", [])
                    if day.get("assignment_id") is None and str(day.get("session_id")) in cover_routing
                    and day["worked_minutes"] > 0
                )
                payroll_export.append({
                    "timesheet_id": timesheet.pk,
                    "worker_id": timesheet.user_id,
                    "revision_number": revision.revision_number,
                    "assignment_ids": payroll_assignment_ids,
                    "days": payroll_days,
                    "employment_engagement_public_ids": row_snapshot["employment_engagement_public_ids"],
                })

        manifest_snapshot = {
            "period_id": period.pk,
            "pharmacy_id": period.pharmacy_id,
            "start_date": str(period.start_date),
            "end_date": str(period.end_date),
            "payroll_enabled": payroll_enabled,
            # Format 2 adds worked_start/worked_end; earlier manifests keep their original CSV bytes.
            "payroll_csv_format": 2,
            "timesheets": snapshots,
            "payroll_export": payroll_export,
            "payroll_exclusion_rule": (
                "Only assignments whose frozen settlement_channel is PAYROLL appear in payroll_export. "
                "INVOICE and TIMESHEET_ONLY assignments remain in the audit timesheet snapshot only."
            ),
        }
        corrections = list((existing.snapshot or {}).get("corrections", [])) if existing else []
        open_correction = corrections[-1] if corrections and not corrections[-1].get("closed_at") else None
        if existing and open_correction:
            # Re-locking after a deliberate correction: the manifest becomes an adjustment that names the content it
            # supersedes; the hash covers the payroll content only, the correction history travels with it.
            manifest_snapshot["adjustment"] = {
                "supersedes_manifest_hash": open_correction["superseded_manifest_hash"],
                "reason": open_correction["reason"],
            }
            manifest_hash = _hash(manifest_snapshot)
            open_correction["adjustment_manifest_hash"] = manifest_hash
            open_correction["closed_at"] = timezone.now().isoformat()
            existing.manifest_hash = manifest_hash
            existing.snapshot = {**manifest_snapshot, "corrections": corrections}
            existing.save(update_fields=["manifest_hash", "snapshot"])
            period.status = TimesheetPeriod.Status.LOCKED
            period.locked_by = user
            period.locked_at = timezone.now()
            period.save(update_fields=["status", "locked_by", "locked_at", "updated_at"])
            return existing
        if existing and "adjustment" in (existing.snapshot or {}):
            manifest_snapshot["adjustment"] = existing.snapshot["adjustment"]
        if existing and "payroll_csv_format" not in (existing.snapshot or {}):
            manifest_snapshot.pop("payroll_csv_format")  # a repeat lock of an older manifest keeps its hash and CSV
        # The hash covers the payroll content only, so an unchanged re-lock stays idempotent.
        manifest_hash = _hash(manifest_snapshot)
        if corrections:
            manifest_snapshot["corrections"] = corrections
        manifest, _ = TimesheetManifest.objects.get_or_create(
            period=period,
            defaults={"manifest_hash": manifest_hash, "snapshot": manifest_snapshot, "created_by": user},
        )
        if manifest.manifest_hash != manifest_hash:
            raise ValidationError("A different locked manifest already exists for this period.")
        period.status = TimesheetPeriod.Status.LOCKED
        period.locked_by = user
        period.locked_at = timezone.now()
        period.save(update_fields=["status", "locked_by", "locked_at", "updated_at"])
        return manifest


def correct_locked_period(period, user, reason: str):
    """Reopen a locked period on purpose to fix a mistake, keeping the superseded manifest content for audit.

    Only a pharmacy manager may do this, with a reason. The period's existing manifest records the correction (reason,
    who, when, and the superseded hash and content); the period returns to OPEN so timesheets can be reopened and
    recalculated. Locking again turns that manifest into an adjustment of the superseded content.
    """
    require_manage_pharmacy(user, period.pharmacy)
    reason = (reason or "").strip()
    if not reason:
        raise ValidationError("A reason is required to correct a locked period.")
    with transaction.atomic():
        # Serialize with creating periods, enabling payroll and locking a period.
        pharmacy = Pharmacy.objects.select_for_update(no_key=True).get(pk=period.pharmacy_id)
        period = TimesheetPeriod.objects.select_for_update(of=("self",)).get(pk=period.pk)
        period.pharmacy = pharmacy
        require_manage_pharmacy(user, pharmacy)
        if period.status != TimesheetPeriod.Status.LOCKED:
            raise ValidationError("Only a locked period can be corrected.")
        manifest = TimesheetManifest.objects.select_for_update().get(period=period)
        snapshot = dict(manifest.snapshot or {})
        corrections = list(snapshot.pop("corrections", []))
        # A never-payroll report may be corrected even if its dates overlap the
        # pharmacy's payroll periods. Pin that correction to reporting only.
        # Do not change the existing non-overlapping deferred payroll activation path.
        report_only = (
            not period.manifest_has_payroll_history(manifest.snapshot)
            and period.payroll_overlapping_periods().exists()
        )
        correction = {
            **({"report_only": True} if report_only else {}),
            "reason": reason,
            "requested_by_user_id": user.pk,
            "requested_at": timezone.now().isoformat(),
            "superseded_manifest_hash": manifest.manifest_hash,
            "superseded_manifest": snapshot,
            "superseded_locked_by_user_id": period.locked_by_id,
            "superseded_locked_at": period.locked_at.isoformat() if period.locked_at else None,
            "adjustment_manifest_hash": "",
            "closed_at": None,
        }
        manifest.snapshot = {**snapshot, "corrections": [*corrections, correction]}
        manifest.save(update_fields=["snapshot"])
        period.status = TimesheetPeriod.Status.OPEN
        period.locked_by = None
        period.locked_at = None
        period.save(update_fields=["status", "locked_by", "locked_at", "updated_at"])
        return correction
