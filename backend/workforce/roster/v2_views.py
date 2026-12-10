"""Roster V2 API: periods, validation, publication, worker acknowledgement, copy/templates, bulk edits, swap and cover requests, action audits."""
from workforce.roster.acknowledgements import RosterAcknowledgementStale
from workforce.roster.permissions import is_authorized_attendance_manager
from organizations.models import Pharmacy
from organizations.timezone import get_known_pharmacy_timezone
from shifts.models import ShiftSlotAssignment, WorkerShiftRequest
from shifts.occurrences import assignment_occurrence
from shifts.breaks import planned_break_summary
from workforce.models import RosterActionAudit, RosterPeriod, RosterTemplate
from workforce.roster.services import (
    acknowledge_roster_period,
    apply_roster_template,
    archive_roster_period,
    bulk_edit_roster_period,
    copy_roster_week,
    create_roster_template,
    get_or_create_roster_period,
    get_roster_acknowledgement_status,
    get_roster_period_assignments,
    get_roster_period_grid,
    get_worker_published_roster,
    save_period_as_template,
    unpublish_roster_period,
)
from workforce.roster.worker_actions import (
    approve_cover_replacement,
    approve_direct_swap,
    reject_worker_shift_request,
    release_worker_from_assignment,
    request_direct_swap,
    submit_cover_request,
)
from workforce.roster.request_timing import assignment_request_window, request_window
from workforce.roster.command_api import (
    RosterPublishRevisionView as RosterPublishView,
    RosterValidateRevisionView as RosterValidateView,
)
from workforce.roster.revisions import revision_summary
from datetime import date, timedelta
from django.core.exceptions import (
    PermissionDenied as DjangoPermissionDenied,
    ValidationError as DjangoValidationError,
)
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from rest_framework import permissions, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView
from django.contrib.auth import get_user_model
from users.presentation import user_display_name

User = get_user_model()


class RosterPeriodDetailView(APIView):
    """
    GET /api/v1/attendance/roster/period/?pharmacy_id=X&week_start=YYYY-MM-DD
    Side-effect-free view: retrieves weekly roster period details without mutating database or creating drafts.

    POST /api/v1/attendance/roster/period/
    Body: {"pharmacy_id": int, "week_start": "YYYY-MM-DD"}
    Explicit write action to initialize or retrieve a persisted RosterPeriod draft.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        pharmacy_id = request.query_params.get("pharmacy_id")
        week_start_str = request.query_params.get("week_start")

        if not pharmacy_id or not week_start_str:
            return Response({"error": "pharmacy_id and week_start are required."}, status=status.HTTP_400_BAD_REQUEST)

        pharmacy = get_object_or_404(Pharmacy, pk=pharmacy_id)
        if not is_authorized_attendance_manager(request.user, pharmacy):
            raise PermissionDenied("You are not authorized to view or manage rosters for this pharmacy.")

        try:
            week_start = date.fromisoformat(week_start_str)
            if week_start.weekday() != 0:
                return Response({"error": "week_start must be a Monday."}, status=status.HTTP_400_BAD_REQUEST)
        except (ValueError, TypeError):
            return Response({"error": "Invalid week_start date format."}, status=status.HTTP_400_BAD_REQUEST)

        week_end = week_start + timedelta(days=6)

        # Side-effect-free read: query existing period without creating a draft
        period = RosterPeriod.objects.filter(pharmacy=pharmacy, week_start=week_start).first()
        rostered_count = ShiftSlotAssignment.objects.filter(
            shift__pharmacy=pharmacy,
            slot_date__gte=week_start,
            slot_date__lte=week_end,
            is_rostered=True,
        ).count()

        grid = get_roster_period_grid(pharmacy, week_start, week_end)

        if period:
            return Response({
                "period_id": period.id,
                **revision_summary(period),
                "pharmacy_id": period.pharmacy_id,
                "pharmacy_name": period.pharmacy.name,
                "week_start": str(period.week_start),
                "week_end": str(period.week_end),
                "status": period.status,
                "published_at": period.published_at.isoformat() if period.published_at else None,
                "published_by": user_display_name(period.published_by) if period.published_by else None,
                "total_assignments": rostered_count,
                "created": False,
                "assignments": grid["assignments"],
                "removed_member_work": grid["removed_member_work"],
                "vacant_slots": grid["vacant_slots"],
                "staff_view": grid["staff_view"],
                "stacked_view": grid["stacked_view"],
            })
        else:
            return Response({
                "period_id": None,
                **revision_summary(None),
                "pharmacy_id": pharmacy.id,
                "pharmacy_name": pharmacy.name,
                "week_start": str(week_start),
                "week_end": str(week_end),
                "status": "DRAFT",
                "published_at": None,
                "published_by": None,
                "total_assignments": rostered_count,
                "created": False,
                "assignments": grid["assignments"],
                "removed_member_work": grid["removed_member_work"],
                "vacant_slots": grid["vacant_slots"],
                "staff_view": grid["staff_view"],
                "stacked_view": grid["stacked_view"],
            })

    def post(self, request):
        """
        Explicit write action to initialize a RosterPeriod draft for a pharmacy and week.
        """
        pharmacy_id = request.data.get("pharmacy_id")
        week_start_str = request.data.get("week_start")

        if not pharmacy_id or not week_start_str:
            return Response({"error": "pharmacy_id and week_start are required."}, status=status.HTTP_400_BAD_REQUEST)

        pharmacy = get_object_or_404(Pharmacy, pk=pharmacy_id)
        if not is_authorized_attendance_manager(request.user, pharmacy):
            raise PermissionDenied("You are not authorized to view or manage rosters for this pharmacy.")

        try:
            period, created = get_or_create_roster_period(pharmacy, week_start_str, user=request.user)
            assignments = get_roster_period_assignments(period)
            grid = get_roster_period_grid(pharmacy, period.week_start, period.week_end)
            return Response({
                "period_id": period.id,
                **revision_summary(period),
                "pharmacy_id": period.pharmacy_id,
                "pharmacy_name": period.pharmacy.name,
                "week_start": str(period.week_start),
                "week_end": str(period.week_end),
                "status": period.status,
                "published_at": period.published_at.isoformat() if period.published_at else None,
                "published_by": user_display_name(period.published_by) if period.published_by else None,
                "total_assignments": assignments.count(),
                "created": created,
                "assignments": grid["assignments"],
                "vacant_slots": grid["vacant_slots"],
                "staff_view": grid["staff_view"],
                "stacked_view": grid["stacked_view"],
            }, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)
        except DjangoValidationError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)


class RosterUnpublishView(APIView):
    """
    POST /api/v1/attendance/roster/unpublish/
    Body: {"period_id": int}
    Reverts a published roster period to DRAFT.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        period_id = request.data.get("period_id")
        if not period_id:
            return Response({"error": "period_id is required."}, status=status.HTTP_400_BAD_REQUEST)

        period = get_object_or_404(RosterPeriod, pk=period_id)
        if not is_authorized_attendance_manager(request.user, period.pharmacy):
            raise PermissionDenied("You are not authorized to unpublish rosters for this pharmacy.")

        try:
            draft_period = unpublish_roster_period(period, unpublished_by=request.user)
            return Response({
                "status": "DRAFT",
                "period_id": draft_period.id,
                "week_start": str(draft_period.week_start),
            })
        except DjangoValidationError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)


class RosterShiftUnpublishView(APIView):
    """POST attendance/roster/shift/unpublish/ {"slot_id": int}: take one shift of a published week back to draft."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        from shifts.models import ShiftSlot
        from workforce.roster.publication import unpublish_roster_shift

        slot = get_object_or_404(ShiftSlot.objects.select_related("shift__pharmacy"), pk=request.data.get("slot_id"))
        try:
            slot = unpublish_roster_shift(slot, request.user)
        except DjangoPermissionDenied as e:
            raise PermissionDenied("You are not authorized to change rosters for this pharmacy.")
        except DjangoValidationError as e:
            return Response({"error": " ".join(e.messages)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({"slot_id": slot.pk, "is_unpublished": True, "unpublished_at": slot.unpublished_at.isoformat()})


class RosterShiftRepublishView(APIView):
    """Republish a shift, with optional review keys for retained approved leave."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        from shifts.models import ShiftSlot
        from workforce.roster.publication import republish_roster_shift
        from workforce.roster.publication_contract import RosterCommandConflict

        slot = get_object_or_404(ShiftSlot.objects.select_related("shift__pharmacy"), pk=request.data.get("slot_id"))
        try:
            slot = republish_roster_shift(slot, request.user, notify=request.data.get("notify", "worker"),
                acknowledged_warning_keys=request.data.get("acknowledged_warning_keys", ()))
        except DjangoPermissionDenied as e:
            raise PermissionDenied("You are not authorized to change rosters for this pharmacy.")
        except RosterCommandConflict as e:
            return Response({**e.payload, "message": "Review the approved leave warning before republishing. "
                             "If this version cannot show the review, use the web roster."},
                            status=status.HTTP_409_CONFLICT)
        except DjangoValidationError as e:
            return Response({"error": " ".join(e.messages)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({"slot_id": slot.pk, "is_unpublished": False})


class RosterArchiveView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        if not request.data.get("period_id"):
            return Response({"error": "period_id is required."}, status=400)
        period = get_object_or_404(RosterPeriod, pk=request.data["period_id"])
        if not is_authorized_attendance_manager(request.user, period.pharmacy):
            raise PermissionDenied("You are not authorized to archive this roster.")
        try:
            period = archive_roster_period(period, request.user)
            return Response({"period_id": period.pk, "status": period.status})
        except DjangoValidationError as exc:
            return Response({"error": str(exc)}, status=400)


@method_decorator(never_cache, name="dispatch")
class WorkerPublishedRosterView(APIView):
    """
    GET /api/v1/attendance/roster/worker/
    Params: ?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD
    Worker views their published roster shifts. Strictly excludes drafts.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            start = request.query_params.get("start_date")
            end = request.query_params.get("end_date")
            start_date = date.fromisoformat(start) if start else None
            end_date = date.fromisoformat(end) if end else None
        except ValueError:
            return Response({"error": "Use valid dates to open your roster."}, status=status.HTTP_400_BAD_REQUEST)
        if start_date and end_date and end_date < start_date:
            return Response({"error": "Choose an end date on or after the start date."},
                            status=status.HTTP_400_BAD_REQUEST)

        shifts = get_worker_published_roster(request.user, start_date=start_date, end_date=end_date)
        published_at_by_id = {
            assignment.roster_week_id: assignment.roster_week_published_at
            for assignment in shifts
            if assignment.roster_week_status == RosterPeriod.Status.PUBLISHED
            and assignment.roster_week_published_at is not None
        }

        reviewable_period_ids = {
            assignment.roster_week_id
            for assignment in shifts
            if assignment.roster_week_id in published_at_by_id
            and (start_date is None or start_date <= assignment.roster_week_start)
            and (end_date is None or end_date >= assignment.roster_week_start + timedelta(days=6))
        }

        return Response({
            "worker_id": request.user.id,
            "total_shifts": len(shifts),
            "shifts": [
                {
                    "assignment_id": a.id,
                    "period_id": pid,
                    "pharmacy_id": a.shift.pharmacy_id,
                    "pharmacy_name": a.shift.pharmacy.name,
                    "slot_date": str(a.slot_date),
                    "start_time": occurrence['start_time'],
                    "end_time": occurrence['end_time'],
                    "role": a.shift.role_needed,
                    "is_acknowledged": pid in published_at_by_id and a.roster_week_acknowledged,
                    "can_acknowledge": pid in reviewable_period_ids,
                    "published_at": published_at_by_id[pid].isoformat() if pid in reviewable_period_ids else None,
                    "cover_released_at": a.cover_released_at.isoformat() if a.cover_released_at else None,
                    "request_timing": assignment_request_window(a),
                    **planned_break_summary(a.slot, work_date=a.slot_date or a.slot.date,
                                            terms=a.engagement_terms_snapshot),
                }
                for a in shifts
                for pid in [a.roster_week_id]
                for occurrence in [assignment_occurrence(a)]
            ],
        })


@method_decorator(never_cache, name="dispatch")
class WorkerAcknowledgeRosterView(APIView):
    """
    POST /api/v1/attendance/roster/acknowledge/
    Body: {"period_id": int, "notes": str, "published_at": str}
    Worker records acknowledgement of their published shifts in a roster period.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        period_id = request.data.get("period_id")
        notes = request.data.get("notes", "")

        if not period_id:
            return Response({"error": "period_id is required."}, status=status.HTTP_400_BAD_REQUEST)

        period = get_object_or_404(RosterPeriod, pk=period_id)
        try:
            ack = acknowledge_roster_period(
                period, user=request.user, notes=notes, viewed_publication=request.data.get("published_at"),
            )
            return Response({
                "status": "ACKNOWLEDGED",
                "period_id": period.id,
                **revision_summary(period),
                "acknowledged_at": ack.acknowledged_at.isoformat(),
                "notes": ack.notes,
            })
        except RosterAcknowledgementStale as e:
            return Response(
                {"code": "ROSTER_ACK_PUBLICATION_CHANGED", "error": e.messages[0]},
                status=status.HTTP_409_CONFLICT,
            )
        except DjangoValidationError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)


class RosterAcknowledgementStatusView(APIView):
    """
    GET /api/v1/attendance/roster/acknowledgements/<int:period_id>/
    Manager views worker acknowledgement breakdown for a published period.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, period_id):
        period = get_object_or_404(RosterPeriod, pk=period_id)
        if not is_authorized_attendance_manager(request.user, period.pharmacy):
            raise PermissionDenied("You are not authorized to view acknowledgements for this pharmacy.")

        try:
            status_data = get_roster_acknowledgement_status(period, manager_user=request.user)
            zone = get_known_pharmacy_timezone(period.pharmacy)
            return Response({**status_data, "pharmacy_timezone": zone.key if zone else None})
        except DjangoValidationError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)


class RosterCopyWeekView(APIView):
    """
    POST /api/v1/attendance/roster/copy-week/
    Body: {
        "source_period_id": int,
        "target_week_start": "YYYY-MM-DD",
        "include_assignments": bool (default True),
        "overwrite": bool (default False)
    }
    Copies shifts and assignments from source period into a target week in DRAFT status.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        source_period_id = request.data.get("source_period_id")
        target_week_start = request.data.get("target_week_start")
        include_assignments = request.data.get("include_assignments", True)
        overwrite = request.data.get("overwrite", False)

        if not source_period_id or not target_week_start:
            return Response(
                {"error": "source_period_id and target_week_start are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        source_period = get_object_or_404(RosterPeriod, pk=source_period_id)
        if not is_authorized_attendance_manager(request.user, source_period.pharmacy):
            raise PermissionDenied("You are not authorized to copy rosters for this pharmacy.")

        try:
            target_period, counts = copy_roster_week(
                source_period=source_period,
                target_week_start=target_week_start,
                user=request.user,
                include_assignments=include_assignments,
                overwrite=overwrite,
            )
            return Response({
                "status": "DRAFT",
                "period_id": target_period.id,
                "target_week_start": str(target_period.week_start),
                "copied_from_period_id": source_period.id,
                "counts": counts,
            })
        except (DjangoValidationError, ValueError) as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)


class RosterTemplateView(APIView):
    """
    GET /api/v1/attendance/roster/templates/?pharmacy_id=<id>
    Lists templates for a pharmacy.

    POST /api/v1/attendance/roster/templates/
    Body:
      - Direct creation: {"pharmacy_id": int, "name": str, "template_data": list}
      - From existing period: {"from_period_id": int, "name": str, "include_users": bool}
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        pharmacy_id = request.query_params.get("pharmacy_id")
        if not pharmacy_id:
            return Response({"error": "pharmacy_id query param is required."}, status=status.HTTP_400_BAD_REQUEST)

        pharmacy = get_object_or_404(Pharmacy, pk=pharmacy_id)
        if not is_authorized_attendance_manager(request.user, pharmacy):
            raise PermissionDenied("You are not authorized to view templates for this pharmacy.")

        templates = RosterTemplate.objects.filter(pharmacy=pharmacy).order_by("-updated_at")
        data = [
            {
                "id": t.id,
                "name": t.name,
                "pharmacy_id": t.pharmacy_id,
                "template_data": t.template_data,
                "total_slots": len(t.template_data) if isinstance(t.template_data, list) else 0,
                "created_at": t.created_at.isoformat(),
                "updated_at": t.updated_at.isoformat(),
            }
            for t in templates
        ]
        return Response(data)

    def post(self, request):
        from_period_id = request.data.get("from_period_id")
        name = request.data.get("name")
        if not name or not str(name).strip():
            return Response({"error": "name is required."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            if from_period_id:
                period = get_object_or_404(RosterPeriod, pk=from_period_id)
                include_users = bool(request.data.get("include_users", True))
                template = save_period_as_template(period, name=name, user=request.user, include_users=include_users)
            else:
                pharmacy_id = request.data.get("pharmacy_id")
                if not pharmacy_id:
                    return Response({"error": "pharmacy_id or from_period_id is required."}, status=status.HTTP_400_BAD_REQUEST)
                pharmacy = get_object_or_404(Pharmacy, pk=pharmacy_id)
                template_data = request.data.get("template_data", [])
                template = create_roster_template(pharmacy, name=name, template_data=template_data, user=request.user)

            return Response({
                "id": template.id,
                "name": template.name,
                "pharmacy_id": template.pharmacy_id,
                "template_data": template.template_data,
                "total_slots": len(template.template_data) if isinstance(template.template_data, list) else 0,
                "created_at": template.created_at.isoformat(),
            }, status=status.HTTP_201_CREATED)
        except (DjangoValidationError, ValueError) as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)


class RosterTemplateApplyView(APIView):
    """
    POST /api/v1/attendance/roster/templates/apply/
    Body: {
        "template_id": int,
        "target_week_start": "YYYY-MM-DD",
        "include_assignments": bool (default True),
        "overwrite": bool (default False)
    }
    Applies a template to generate draft shifts for the given week.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        template_id = request.data.get("template_id")
        target_week_start = request.data.get("target_week_start")
        include_assignments = request.data.get("include_assignments", True)
        overwrite = request.data.get("overwrite", False)

        if not template_id or not target_week_start:
            return Response(
                {"error": "template_id and target_week_start are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        template = get_object_or_404(RosterTemplate, pk=template_id)
        if not is_authorized_attendance_manager(request.user, template.pharmacy):
            raise PermissionDenied("You are not authorized to apply templates for this pharmacy.")

        try:
            period, counts = apply_roster_template(
                pharmacy=template.pharmacy,
                template=template,
                target_week_start=target_week_start,
                user=request.user,
                include_assignments=include_assignments,
                overwrite=overwrite,
            )
            return Response({
                "status": "DRAFT",
                "period_id": period.id,
                **revision_summary(period),
                "target_week_start": str(period.week_start),
                "template_id": template.id,
                "counts": counts,
            })
        except (DjangoValidationError, ValueError) as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)


class RosterBulkEditView(APIView):
    """
    POST /api/v1/attendance/roster/bulk-edit/
    Body: {
        "period_id": int,
        "operations": [
            {"action": "create_shift", ...},
            {"action": "assign_worker", ...},
            {"action": "unassign_worker", ...},
            {"action": "delete_slot", ...},
            {"action": "update_slot_times", ...}
        ]
    }
    Executes a transactional batch of roster operations with all-or-nothing rollback.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        period_id = request.data.get("period_id")
        operations = request.data.get("operations")

        if not period_id or operations is None:
            return Response(
                {"error": "period_id and operations are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        period = get_object_or_404(RosterPeriod, pk=period_id)
        if not is_authorized_attendance_manager(request.user, period.pharmacy):
            raise PermissionDenied("You are not authorized to edit rosters for this pharmacy.")

        try:
            summary = bulk_edit_roster_period(period, operations=operations, user=request.user)
            return Response({
                "status": "SUCCESS",
                "period_id": period.id,
                **revision_summary(period),
                "summary": summary,
            })
        except (DjangoValidationError, ValueError) as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)


class RosterWorkerSwapRequestView(APIView):
    """
    POST /api/v1/attendance/roster/worker/swap-request/
    Body: {"assignment_id": int, "target_user_id": int, "notes": str}
    Worker requests direct swap. Assignment is preserved until approval.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        assignment_id = request.data.get("assignment_id")
        target_user_id = request.data.get("target_user_id")
        notes = request.data.get("notes", "")

        if not assignment_id or not target_user_id:
            return Response(
                {"error": "assignment_id and target_user_id are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        assignment = get_object_or_404(ShiftSlotAssignment, pk=assignment_id)
        target_user = get_object_or_404(User, pk=target_user_id)

        try:
            req, audit = request_direct_swap(
                assignment=assignment,
                requesting_user=request.user,
                target_user=target_user,
                notes=notes,
            )
            return Response({
                "status": "PENDING",
                "request_id": req.id,
                "audit_id": audit.id,
                "assignment_id": assignment.id,
                "target_user_id": target_user.id,
                "request_timing": request_window(req),
                "message": "Direct swap request submitted successfully. Assignment is retained until approval.",
            }, status=status.HTTP_201_CREATED)
        except DjangoValidationError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        except DjangoPermissionDenied as e:
            return Response({"error": str(e)}, status=status.HTTP_403_FORBIDDEN)


class RosterWorkerCoverRequestView(APIView):
    """
    POST /api/v1/attendance/roster/worker/cover-request/
    Body: {"assignment_id": int, "reason": str}
    Worker requests shift cover ("can't work"). Assignment is preserved.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        assignment_id = request.data.get("assignment_id")
        reason = request.data.get("reason", "")

        if not assignment_id:
            return Response(
                {"error": "assignment_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        assignment = get_object_or_404(ShiftSlotAssignment, pk=assignment_id)

        try:
            req, audit = submit_cover_request(
                assignment=assignment,
                requesting_user=request.user,
                reason=reason,
            )
            return Response({
                "status": "PENDING",
                "request_id": req.id,
                "audit_id": audit.id,
                "assignment_id": assignment.id,
                "message": "Cover request submitted successfully. Assignment is retained until replacement or release.",
                "request_timing": request_window(req),
            }, status=status.HTTP_201_CREATED)
        except DjangoValidationError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        except DjangoPermissionDenied as e:
            return Response({"error": str(e)}, status=status.HTTP_403_FORBIDDEN)


class RosterManagerApproveSwapView(APIView):
    """
    POST /api/v1/attendance/roster/manager/approve-swap/
    Body: {"request_id": int}
    Manager approves direct swap atomically.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        request_id = request.data.get("request_id")
        if not request_id:
            return Response({"error": "request_id is required."}, status=status.HTTP_400_BAD_REQUEST)

        req = get_object_or_404(WorkerShiftRequest, pk=request_id)
        if not is_authorized_attendance_manager(request.user, req.pharmacy):
            raise PermissionDenied("You are not authorized to approve roster actions for this pharmacy.")

        target_user = None
        target_user_id = request.data.get("target_user_id")
        if target_user_id:
            target_user = get_object_or_404(User, pk=target_user_id)

        try:
            assignment = approve_direct_swap(req, manager=request.user, target_user=target_user)
            return Response({
                "status": "APPROVED",
                "request_id": req.id,
                "assignment_id": assignment.id,
                "new_assigned_user_id": assignment.user_id,
                "message": "Swap approved and assignment atomically transferred.",
            })
        except DjangoValidationError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)


class RosterManagerApproveReplacementView(APIView):
    """
    POST /api/v1/attendance/roster/manager/approve-replacement/
    Body: {"request_id": int, "replacement_user_id": int}
    Manager approves replacement worker for cover request atomically.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        request_id = request.data.get("request_id")
        replacement_user_id = request.data.get("replacement_user_id")

        if not request_id or not replacement_user_id:
            return Response(
                {"error": "request_id and replacement_user_id are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        req = get_object_or_404(WorkerShiftRequest, pk=request_id)
        if not is_authorized_attendance_manager(request.user, req.pharmacy):
            raise PermissionDenied("You are not authorized to approve roster actions for this pharmacy.")

        replacement_user = get_object_or_404(User, pk=replacement_user_id)

        try:
            assignment = approve_cover_replacement(
                request_id_or_obj=req,
                replacement_user=replacement_user,
                manager=request.user,
            )
            return Response({
                "status": "APPROVED",
                "request_id": req.id,
                "assignment_id": assignment.id,
                "new_assigned_user_id": assignment.user_id,
                "message": "Replacement approved and assignment atomically updated.",
            })
        except DjangoValidationError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)


class RosterManagerReleaseWorkerView(APIView):
    """
    POST /api/v1/attendance/roster/manager/release-worker/
    Body: {"request_id": int, "escalate_to_visibility": str | null}
    Manager opens a linked vacancy and retains the original assignment history.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        request_id = request.data.get("request_id")
        escalate_to_visibility = request.data.get("escalate_to_visibility")

        if not request_id:
            return Response({"error": "request_id is required."}, status=status.HTTP_400_BAD_REQUEST)

        req = get_object_or_404(WorkerShiftRequest, pk=request_id)
        if not is_authorized_attendance_manager(request.user, req.pharmacy):
            raise PermissionDenied("You are not authorized to release workers for this pharmacy.")

        try:
            shift = release_worker_from_assignment(
                request_id_or_obj=req,
                manager=request.user,
                escalate_to_visibility=escalate_to_visibility,
                fixed_rate=request.data.get('fixed_rate'),
            )
            return Response({
                "status": "WORKER_RELEASED",
                "request_id": req.id,
                "shift_id": shift.id if shift else None,
                "visibility": shift.visibility if shift else None,
                "message": "A linked cover vacancy is open on the same shift. Original assignment history is retained.",
            })
        except DjangoValidationError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)


class RosterManagerRejectRequestView(APIView):
    """
    POST /api/v1/attendance/roster/manager/reject-request/
    Body: {"request_id": int, "reason": str}
    Manager rejects request; assignment remains with original worker.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        request_id = request.data.get("request_id")
        reason = request.data.get("reason", "")

        if not request_id:
            return Response({"error": "request_id is required."}, status=status.HTTP_400_BAD_REQUEST)

        req = get_object_or_404(WorkerShiftRequest, pk=request_id)
        if not is_authorized_attendance_manager(request.user, req.pharmacy):
            raise PermissionDenied("You are not authorized to reject roster actions for this pharmacy.")

        try:
            rejected_req = reject_worker_shift_request(
                request_id_or_obj=req,
                manager=request.user,
                reason=reason,
            )
            return Response({
                "status": "REJECTED",
                "request_id": rejected_req.id,
                "message": "Request rejected. Assignment remains with original worker.",
            })
        except DjangoValidationError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)


class RosterActionAuditListView(APIView):
    """
    GET /api/v1/attendance/roster/audits/?pharmacy_id=X
    Returns recent roster action audit logs for authorized managers.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        pharmacy_id = request.query_params.get("pharmacy_id")
        if not pharmacy_id:
            return Response({"error": "pharmacy_id is required."}, status=status.HTTP_400_BAD_REQUEST)

        pharmacy = get_object_or_404(Pharmacy, pk=pharmacy_id)
        if not is_authorized_attendance_manager(request.user, pharmacy):
            raise PermissionDenied("You are not authorized to view audits for this pharmacy.")

        audits = RosterActionAudit.objects.filter(pharmacy=pharmacy).select_related(
            "performed_by", "target_user"
        ).order_by("-created_at")[:50]

        data = [
            {
                "id": a.id,
                "action_type": a.action_type,
                "performed_by": user_display_name(a.performed_by) if a.performed_by else None,
                "target_user": user_display_name(a.target_user) if a.target_user else None,
                "shift_assignment_id": a.shift_assignment_id,
                "details": a.details,
                "created_at": a.created_at.isoformat(),
            }
            for a in audits
        ]
        zone = get_known_pharmacy_timezone(pharmacy)
        return Response({"audits": data, "pharmacy_timezone": zone.key if zone else None})
