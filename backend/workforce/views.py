from __future__ import annotations

import logging
from datetime import datetime, timedelta

from django.core import signing
from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import DatabaseError, transaction
from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime, parse_time
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from memberships.models import Membership
from organizations.models import Pharmacy
from workforce.models import RosterPeriod
from attendance.models import AttendanceSession
from organizations.timezone import get_pharmacy_timezone

from .attendance_edits import append_missing_punch
from .award_rates import (
    AWARD_CODE,
    AWARD_EFFECTIVE_FROM,
    AWARD_SOURCE_LABEL,
    AWARD_SOURCE_URL,
    classification_options,
    default_membership_classification,
    resolve_award_schedule,
)

from .employment_terms import correspondence_profile
from .employment_engagement_service import (
    build_employment_engagement_payload,
    membership_date_of_birth,
    require_end_before_rate_review,
)

from .leave_service import create_leave, decide_leave, serialize_leave
from .leave_balance_policy import LeaveBalanceConflict
from .models import (
    CoverageRequirement,
    EmploymentEngagement,
    MembershipWorkSettings,
    Timesheet,
    TimesheetCheck,
    TimesheetCheckDecision,
    TimesheetDetailReadAudit,
    TimesheetPeriod,
    WorkforceLeaveRequest,
)
from .permissions import can_manage_pharmacy, can_view_worker_timesheet, require_manage_pharmacy, require_manage_workforce_pharmacy
from workforce.roster.revisions import serialize_workspace
from workforce.roster.command_api import RosterPublishRevisionView, RosterValidateRevisionView
from .tasks import rebuild_timesheet_period_task, rebuild_timesheet_task
from users.presentation import user_display_name
from users.models import User
from .timesheets import (
    add_comment,
    approve_timesheet,
    build_timesheet,
    decide_check,
    correct_locked_period,
    ensure_period_timesheets,
    include_cover_in_payroll,
    lock_period,
    period_summary,
    rebuild_period,
    reopen_timesheet,
    serialize_timesheet,
    submit_timesheet,
)


logger = logging.getLogger(__name__)


def _validation_response(exc, default_status=status.HTTP_400_BAD_REQUEST):
    if hasattr(exc, "message_dict"):
        payload = exc.message_dict
        if payload.get("code") == ["ROSTER_REVISION_CONFLICT"] or payload.get("code") == "ROSTER_REVISION_CONFLICT":
            return Response(payload, status=status.HTTP_409_CONFLICT)
        return Response(payload, status=default_status)
    messages = getattr(exc, "messages", None)
    return Response({"error": "; ".join(messages) if messages else str(exc)}, status=default_status)


def _pharmacy(pk):
    try:
        return Pharmacy.objects.get(pk=int(pk))
    except (Pharmacy.DoesNotExist, TypeError, ValueError):
        raise DjangoValidationError("Valid pharmacy_id is required.")


def _parse_required_date(value, label):
    parsed = parse_date(str(value or ""))
    if not parsed:
        raise DjangoValidationError(f"{label} must be YYYY-MM-DD.")
    return parsed


def _parse_required_datetime(value, label):
    parsed = parse_datetime(str(value or ""))
    if not parsed:
        raise DjangoValidationError(f"{label} must be an ISO-8601 datetime.")
    if timezone.is_naive(parsed):
        raise DjangoValidationError(f"{label} must include a timezone offset.")
    return parsed


def _serialize_engagement(row):
    membership = row.membership
    user = membership.user
    correspondence = (
        row.award_rate_snapshot.get("correspondence")
        or correspondence_profile(row.employment_type, row.pay_basis)
    )
    return {
        "id": row.pk,
        "public_id": str(row.public_id),
        "membership_id": membership.pk,
        "pharmacy_id": membership.pharmacy_id,
        "worker_id": membership.user_id,
        "worker_name": user.get_full_name() or user.email,
        "role": row.role,
        "employment_type": row.employment_type,
        "job_title": row.job_title,
        "effective_from": str(row.effective_from),
        "effective_to": str(row.effective_to) if row.effective_to else None,
        "pay_basis": row.pay_basis,
        "award_code": row.award_code,
        "award_classification": row.award_classification,
        "award_source_label": row.award_source_label,
        "award_source_url": row.award_source_url,
        "award_effective_from": str(row.award_effective_from) if row.award_effective_from else None,
        "award_rate_snapshot": row.award_rate_snapshot,
        "adult_rate_confirmed": row.award_rate_snapshot.get("adult_rate_confirmed"),
        "ordinary_hours_pattern": row.ordinary_hours_pattern,
        "correspondence": {
            **correspondence,
            "employment_type": row.employment_type,
            "pay_basis": row.pay_basis,
            "award_code": row.award_code,
            "award_classification": row.award_classification,
            "award_source_label": row.award_source_label,
            "award_source_url": row.award_source_url,
            "ordinary_hours_pattern": row.ordinary_hours_pattern,
            "rates": {
                "weekday": str(row.rate_weekday),
                "saturday": str(row.rate_saturday),
                "sunday": str(row.rate_sunday),
                "public_holiday": str(row.rate_public_holiday),
                "early_morning": str(row.rate_early_morning) if row.rate_early_morning is not None else None,
                "late_night": str(row.rate_late_night) if row.rate_late_night is not None else None,
            },
        },
        "rate_weekday": str(row.rate_weekday),
        "rate_saturday": str(row.rate_saturday),
        "rate_sunday": str(row.rate_sunday),
        "rate_public_holiday": str(row.rate_public_holiday),
        "rate_early_morning": str(row.rate_early_morning) if row.rate_early_morning is not None else None,
        "rate_late_night": str(row.rate_late_night) if row.rate_late_night is not None else None,
        "early_morning_applicable": row.early_morning_applicable,
        "late_night_applicable": row.late_night_applicable,
        "notes": row.notes,
        "created_at": row.created_at.isoformat(),
        "updated_at": row.updated_at.isoformat(),
        "terms_editable": row.effective_from > timezone.localdate(),
    }


def _engagement_membership(pk):
    try:
        return Membership.objects.select_related("pharmacy", "user").get(pk=int(pk))
    except (Membership.DoesNotExist, TypeError, ValueError):
        raise DjangoValidationError({"membership_id": "Valid membership_id is required."})


class PharmacyPayrollConfigurationView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @staticmethod
    def _serialize(pharmacy):
        return {
            "pharmacy_id": pharmacy.pk,
            "pharmacy_name": pharmacy.name,
            "use_chemisttasker_payroll": bool(pharmacy.use_chemisttasker_payroll),
            "requirements": {
                "staff_employment_terms": (
                    "When enabled, each TFN pharmacy staff member needs a dated EmploymentEngagement "
                    "with employment type, Award classification, Award or above-award rates, and "
                    "part-time ordinary hours where applicable."
                ),
                "worker_payment_details": (
                    "Before ChemistTasker payroll can process a worker, their onboarding must contain "
                    "TFN details plus super fund name, USI and member number."
                ),
                "when_disabled": (
                    "Award classifications and ChemistTasker pay rates are not required. Roster, "
                    "attendance and timesheets continue and can be handed to the pharmacy's own payroll system."
                ),
                "abn_workers": (
                    "ABN assignees remain outside payroll and are routed to invoicing after their "
                    "per-shift terms are accepted."
                ),
            },
        }

    def get(self, request):
        try:
            pharmacy = _pharmacy(request.query_params.get("pharmacy_id"))
            require_manage_workforce_pharmacy(request.user, pharmacy)
            return Response(self._serialize(pharmacy))
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)

    def patch(self, request):
        try:
            pharmacy = _pharmacy(request.data.get("pharmacy_id"))
            require_manage_workforce_pharmacy(request.user, pharmacy)
            raw = request.data.get("use_chemisttasker_payroll")
            if not isinstance(raw, bool):
                raise DjangoValidationError({
                    "use_chemisttasker_payroll": "Provide true or false."
                })
            from workforce.timesheet_transitions import require_payroll_activation_preflight
            with transaction.atomic():
                # Period creation locks the pharmacy too, so no overlap can slip in during the preflight.
                pharmacy = Pharmacy.objects.select_for_update(no_key=True).get(pk=pharmacy.pk)
                if raw and not pharmacy.use_chemisttasker_payroll:
                    require_payroll_activation_preflight(pharmacy)
                pharmacy.use_chemisttasker_payroll = raw
                pharmacy.save(update_fields=["use_chemisttasker_payroll"])
            return Response(self._serialize(pharmacy))
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)


class EmploymentEngagementAwardPreviewView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        try:
            membership = _engagement_membership(request.data.get("membership_id"))
            require_manage_workforce_pharmacy(request.user, membership.pharmacy)
            role = str(membership.role or "").upper()
            employment_type = str(request.data.get("employment_type") or membership.employment_type or "").upper()
            classification = str(
                request.data.get("award_classification")
                or default_membership_classification(membership)
                or ""
            ).upper()
            effective_from = _parse_required_date(
                request.data.get("effective_from") or timezone.localdate(),
                "effective_from",
            )
            resolved = resolve_award_schedule(
                role=role,
                classification=classification,
                employment_type=employment_type,
                date_of_birth=membership_date_of_birth(membership),
                as_of=effective_from,
            )
            return Response({
                **resolved,
                "classification_options": classification_options(role),
                "default_classification": default_membership_classification(membership),
            })
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)


class EmploymentEngagementListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            pharmacy = _pharmacy(request.query_params.get("pharmacy_id"))
            require_manage_workforce_pharmacy(request.user, pharmacy)
            qs = EmploymentEngagement.objects.filter(
                membership__pharmacy=pharmacy
            ).select_related("membership__user", "membership__pharmacy")
            membership_id = request.query_params.get("membership_id")
            if membership_id:
                qs = qs.filter(membership_id=membership_id)
            rows = [_serialize_engagement(row) for row in qs.order_by("membership_id", "-effective_from")]
            return Response(rows)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)

    def post(self, request):
        try:
            membership = _engagement_membership(request.data.get("membership_id"))
            require_manage_workforce_pharmacy(request.user, membership.pharmacy)
            effective_from = _parse_required_date(request.data.get("effective_from"), "effective_from")
            effective_to_raw = request.data.get("effective_to")
            effective_to = _parse_required_date(effective_to_raw, "effective_to") if effective_to_raw else None
            supersedes_public_id = request.data.get("supersedes_public_id")

            with transaction.atomic():
                # Serialize dated-term changes with roster publication and
                # membership removal in the shared worker -> membership order.
                User.objects.select_for_update(no_key=True).only("pk").get(pk=membership.user_id)
                membership = Membership.objects.select_for_update(of=("self",)).select_related(
                    "pharmacy", "user").get(pk=membership.pk)
                require_manage_workforce_pharmacy(request.user, membership.pharmacy)
                payload = build_employment_engagement_payload(request.data, membership,
                    effective_from=effective_from, effective_to=effective_to)

                if supersedes_public_id:
                    try:
                        previous = EmploymentEngagement.objects.select_for_update().get(
                            public_id=supersedes_public_id,
                            membership=membership,
                        )
                    except (EmploymentEngagement.DoesNotExist, ValueError) as exc:
                        raise DjangoValidationError(
                            {"supersedes_public_id": "The engagement being superseded was not found for this worker."}
                        ) from exc
                    if effective_from <= previous.effective_from:
                        raise DjangoValidationError(
                            {"effective_from": "Successor engagement must start after the engagement it supersedes."}
                        )
                    if effective_from < timezone.localdate():
                        raise DjangoValidationError(
                            {"effective_from": "A successor cannot retroactively rewrite historical employment terms."}
                        )
                    previous_end_target = effective_from - timedelta(days=1)
                    if previous.effective_to and previous.effective_to < previous_end_target:
                        raise DjangoValidationError(
                            {
                                "supersedes_public_id": (
                                    "The selected engagement ended before these new terms. "
                                    "Create the new engagement without superseding it."
                                )
                            }
                        )
                    previous.effective_to = previous_end_target
                    previous.updated_by = request.user
                    previous.full_clean()
                    previous.save(update_fields=["effective_to", "updated_by", "updated_at"])

                row = EmploymentEngagement(
                    membership=membership,
                    effective_from=effective_from,
                    effective_to=effective_to,
                    created_by=request.user,
                    updated_by=request.user,
                    **payload,
                )
                row.full_clean()
                row.save()
            row = EmploymentEngagement.objects.select_related(
                "membership__user", "membership__pharmacy"
            ).get(pk=row.pk)
            return Response(_serialize_engagement(row), status=status.HTTP_201_CREATED)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)


class EmploymentEngagementDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, public_id):
        try:
            initial = EmploymentEngagement.objects.select_related("membership__pharmacy").get(public_id=public_id)
            require_manage_workforce_pharmacy(request.user, initial.membership.pharmacy)
            with transaction.atomic():
                User.objects.select_for_update(no_key=True).only("pk").get(pk=initial.membership.user_id)
                Membership.objects.select_for_update().only("pk").get(pk=initial.membership_id)
                # Lock only the engagement row: Postgres refuses FOR UPDATE across nullable joins.
                row = EmploymentEngagement.objects.select_for_update(of=("self",)).select_related(
                    "membership__pharmacy", "membership__user"
                ).get(public_id=public_id)
                require_manage_workforce_pharmacy(request.user, row.membership.pharmacy)

                started = row.effective_from <= timezone.localdate()
                if started:
                    allowed = {"effective_to", "notes"}
                    forbidden = sorted(set(request.data.keys()) - allowed)
                    if forbidden:
                        raise DjangoValidationError(
                            {
                                "error": (
                                    "An engagement that has started is payroll-historical. "
                                    "Only its end date and notes may be changed; create a "
                                    "successor engagement for new employment or pay terms."
                                ),
                                "immutable_fields": forbidden,
                            }
                        )
                    if "effective_to" in request.data:
                        if row.effective_to and row.effective_to < timezone.localdate():
                            raise DjangoValidationError(
                                {"effective_to": "A completed historical engagement end date is immutable."}
                            )
                        next_effective_to = (
                            _parse_required_date(request.data.get("effective_to"), "effective_to")
                            if request.data.get("effective_to")
                            else None
                        )
                        if next_effective_to and next_effective_to < timezone.localdate():
                            raise DjangoValidationError(
                                {"effective_to": "An active engagement may only be closed today or on a future date."}
                            )
                        require_end_before_rate_review(row.award_rate_snapshot, next_effective_to)
                        row.effective_to = next_effective_to
                    if "notes" in request.data:
                        row.notes = str(request.data.get("notes") or "").strip()
                else:
                    if "effective_from" in request.data:
                        row.effective_from = _parse_required_date(
                            request.data.get("effective_from"), "effective_from"
                        )
                    if "effective_to" in request.data:
                        row.effective_to = (
                            _parse_required_date(request.data.get("effective_to"), "effective_to")
                            if request.data.get("effective_to")
                            else None
                        )
                    payload = build_employment_engagement_payload(
                        request.data,
                        row.membership,
                        effective_from=row.effective_from,
                        effective_to=row.effective_to,
                        existing=row,
                    )
                    for key, value in payload.items():
                        setattr(row, key, value)

                row.updated_by = request.user
                row.full_clean()
                row.save()

            return Response(_serialize_engagement(row))
        except EmploymentEngagement.DoesNotExist:
            return Response({"error": "Employment engagement not found."}, status=status.HTTP_404_NOT_FOUND)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)


class RosterWorkspaceView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            pharmacy = _pharmacy(request.query_params.get("pharmacy_id"))
            require_manage_pharmacy(request.user, pharmacy)
            week_start = _parse_required_date(request.query_params.get("week_start"), "week_start")
            if week_start.weekday() != 0:
                raise DjangoValidationError("week_start must be a Monday.")
            return Response(serialize_workspace(pharmacy, week_start))
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)


class MembershipWorkSettingsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            pharmacy = _pharmacy(request.query_params.get("pharmacy_id"))
            require_manage_workforce_pharmacy(request.user, pharmacy)
            memberships = Membership.objects.filter(
                pharmacy=pharmacy, is_active=True, status=Membership.Status.ACCEPTED
            ).exclude(role="CONTACT").select_related("user").order_by("user__first_name", "user__last_name", "pk")
            rows = []
            for membership in memberships:
                settings = MembershipWorkSettings.objects.filter(membership=membership).first()
                rows.append({
                    "membership_id": membership.pk,
                    "worker_id": membership.user_id,
                    "worker_name": user_display_name(membership.user),
                    "role": membership.role,
                    "employment_type": membership.employment_type,
                    "employment_engagement_eligible": membership.employment_type in {"FULL_TIME", "PART_TIME", "CASUAL"},
                    "award_classification_options": classification_options(membership.role),
                    "default_award_classification": default_membership_classification(membership),
                    "contracted_weekly_minutes": settings.contracted_weekly_minutes if settings else None,
                    "effective_from": str(settings.effective_from) if settings and settings.effective_from else None,
                    "work_pattern": settings.work_pattern if settings else {},
                })
            return Response(rows)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)

    @transaction.atomic
    def post(self, request):
        try:
            membership = Membership.objects.select_related("pharmacy", "user").get(pk=request.data.get("membership_id"))
            require_manage_workforce_pharmacy(request.user, membership.pharmacy)
            # The roster publication comparison and dated engagement writers use
            # this worker mutex. Freeze a reviewed agreement before either can
            # change it, including a part-timer with zero assigned shifts.
            User.objects.select_for_update(no_key=True).get(pk=membership.user_id)
            membership = Membership.objects.select_for_update(of=("self",)).select_related(
                "pharmacy", "user"
            ).get(pk=membership.pk)
            actor = User.objects.filter(pk=request.user.pk, is_active=True, deleted_at__isnull=True).first()
            require_manage_workforce_pharmacy(actor, membership.pharmacy)
            raw_minutes = request.data.get("contracted_weekly_minutes")
            minutes = None if raw_minutes in (None, "") else int(raw_minutes)
            if minutes is not None and (minutes < 0 or minutes > 7 * 24 * 60):
                raise DjangoValidationError("contracted_weekly_minutes is outside the supported range.")
            raw_effective_from = request.data.get("effective_from")
            effective_from = parse_date(str(raw_effective_from or "")) if raw_effective_from else None
            if raw_effective_from and not effective_from:
                raise DjangoValidationError("effective_from must be YYYY-MM-DD.")
            work_pattern = request.data.get("work_pattern") or {}
            if not isinstance(work_pattern, dict):
                raise DjangoValidationError("work_pattern must be an object.")
            row, _ = MembershipWorkSettings.objects.update_or_create(
                membership=membership,
                defaults={
                    "contracted_weekly_minutes": minutes,
                    "effective_from": effective_from,
                    "work_pattern": work_pattern,
                },
            )
            return Response({
                "membership_id": membership.pk,
                "contracted_weekly_minutes": row.contracted_weekly_minutes,
                "effective_from": str(row.effective_from) if row.effective_from else None,
                "work_pattern": row.work_pattern,
            })
        except Membership.DoesNotExist:
            return Response({"error": "Membership not found."}, status=status.HTTP_404_NOT_FOUND)
        except (TypeError, ValueError, DjangoValidationError) as exc:
            return _validation_response(exc)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)


class CoverageRequirementListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            pharmacy = _pharmacy(request.query_params.get("pharmacy_id"))
            require_manage_pharmacy(request.user, pharmacy)
            rows = CoverageRequirement.objects.filter(pharmacy=pharmacy).order_by("weekday", "start_time", "role")
            return Response([{ 
                "id": row.pk, "pharmacy_id": row.pharmacy_id, "weekday": row.weekday,
                "start_time": row.start_time.isoformat(timespec="minutes"), "end_time": row.end_time.isoformat(timespec="minutes"),
                "role": row.role, "minimum_staff": row.minimum_staff, "active": row.active,
            } for row in rows])
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)

    def post(self, request):
        try:
            pharmacy = _pharmacy(request.data.get("pharmacy_id"))
            require_manage_pharmacy(request.user, pharmacy)
            start_time = parse_time(str(request.data.get("start_time") or ""))
            end_time = parse_time(str(request.data.get("end_time") or ""))
            if not start_time or not end_time:
                raise DjangoValidationError("start_time and end_time must be HH:MM.")
            role = str(request.data.get("role") or "").upper()
            if role not in {"PHARMACIST", "INTERN", "TECHNICIAN", "ASSISTANT", "STUDENT", "EXPLORER"}:
                raise DjangoValidationError("role is not a supported ChemistTasker roster role.")
            row = CoverageRequirement(
                pharmacy=pharmacy,
                weekday=int(request.data.get("weekday")),
                start_time=start_time,
                end_time=end_time,
                role=role,
                minimum_staff=int(request.data.get("minimum_staff") or 1),
                active=bool(request.data.get("active", True)),
            )
            row.full_clean()
            row.save()
            return Response({"id": row.pk}, status=status.HTTP_201_CREATED)
        except (TypeError, ValueError, DjangoValidationError) as exc:
            return _validation_response(exc)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)


class CoverageRequirementDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, pk):
        try:
            row = CoverageRequirement.objects.select_related("pharmacy").get(pk=pk)
            require_manage_pharmacy(request.user, row.pharmacy)
            row.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        except CoverageRequirement.DoesNotExist:
            return Response({"error": "Coverage requirement not found."}, status=status.HTTP_404_NOT_FOUND)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)


class WorkforceLeaveListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        pharmacy_id = request.query_params.get("pharmacy_id")
        qs = WorkforceLeaveRequest.objects.select_related(
            "pharmacy", "user", "membership", "decided_by", "slot_assignment"
        )
        try:
            if pharmacy_id:
                pharmacy = _pharmacy(pharmacy_id)
                if can_manage_pharmacy(request.user, pharmacy):
                    qs = qs.filter(pharmacy=pharmacy)
                else:
                    qs = qs.filter(pharmacy=pharmacy, user=request.user)
            else:
                qs = qs.filter(user=request.user)
        except DjangoValidationError as exc:
            return _validation_response(exc)
        if request.query_params.get("status"):
            qs = qs.filter(status=request.query_params["status"])
        return Response([
            serialize_leave(
                row,
                include_manager_note=(
                    row.user_id == request.user.pk
                    or can_manage_pharmacy(request.user, row.pharmacy)
                ),
            )
            for row in qs.order_by("-start_at", "-id")[:500]
        ])

    def post(self, request):
        try:
            row = create_leave(request.user, request.data)
            return Response(serialize_leave(row), status=status.HTTP_201_CREATED)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)


class WorkforceLeaveDecisionView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            row = decide_leave(
                request.user,
                pk,
                request.data.get("decision"),
                request.data.get("manager_note") or "",
                staffing_decisions=request.data.get("staffing_decisions"),
                balance_token=request.data.get("balance_token"),
            )
            return Response({"id": row.pk, "status": row.status})
        except LeaveBalanceConflict as exc:
            return Response({'error': '; '.join(exc.messages), 'code': exc.code}, status=status.HTTP_409_CONFLICT)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            message = "; ".join(getattr(exc, "messages", [])) or str(exc)
            if message == "Leave request not found.":
                return Response({"error": message}, status=status.HTTP_404_NOT_FOUND)
            return _validation_response(exc)


class TimesheetPeriodListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            pharmacy = _pharmacy(request.query_params.get("pharmacy_id"))
            require_manage_pharmacy(request.user, pharmacy)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)
        rows = TimesheetPeriod.objects.filter(pharmacy=pharmacy).order_by("-start_date", "-id")
        return Response([{
            "id": row.pk, "pharmacy_id": row.pharmacy_id, "start_date": str(row.start_date),
            "end_date": str(row.end_date), "status": row.status, "timezone": row.timezone,
            "locked_at": row.locked_at.isoformat() if row.locked_at else None,
        } for row in rows])

    def post(self, request):
        try:
            pharmacy = _pharmacy(request.data.get("pharmacy_id"))
            require_manage_pharmacy(request.user, pharmacy)
            start_date = _parse_required_date(request.data.get("start_date"), "start_date")
            end_date = _parse_required_date(request.data.get("end_date"), "end_date")
            if end_date < start_date:
                raise DjangoValidationError("end_date cannot be before start_date.")
            if (end_date - start_date).days > 30:
                raise DjangoValidationError("A reviewed-time period cannot exceed 31 days.")
            with transaction.atomic():
                pharmacy = Pharmacy.objects.select_for_update(no_key=True).get(pk=pharmacy.pk)
                period = TimesheetPeriod(pharmacy=pharmacy, start_date=start_date, end_date=end_date)
                existing = period.overlapping_periods().filter(start_date=start_date, end_date=end_date).first()
                if existing:
                    period, created = existing, False
                else:
                    # Timesheet-only reports may overlap (weekly and monthly); payroll settlement may not.
                    if pharmacy.use_chemisttasker_payroll and period.payroll_overlapping_periods().exists():
                        raise DjangoValidationError("Timesheet periods for this pharmacy cannot overlap.")
                    period.timezone = str(get_pharmacy_timezone(pharmacy))
                    period.created_by = request.user
                    period.save()
                    created = True
                ensure_period_timesheets(period)
                transaction.on_commit(lambda: rebuild_timesheet_period_task.delay(period.pk), robust=True)
            return Response({"id": period.pk, "created": created, "status": period.status}, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)


class TimesheetPeriodSummaryView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        try:
            period = TimesheetPeriod.objects.select_related("pharmacy").get(pk=pk)
            return Response(period_summary(period, request.user))
        except TimesheetPeriod.DoesNotExist:
            return Response({"error": "Timesheet period not found."}, status=status.HTTP_404_NOT_FOUND)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)


class TimesheetPeriodRecalculateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            period = TimesheetPeriod.objects.select_related("pharmacy").get(pk=pk)
            require_manage_pharmacy(request.user, period.pharmacy)
            if request.data.get("sync") is True:
                revisions = rebuild_period(period.pk, actor=request.user, force=bool(request.data.get("force")))
                return Response({"status": "rebuilt", "count": len(revisions)})
            rebuild_timesheet_period_task.delay(period.pk)
            return Response({"status": "queued"}, status=status.HTTP_202_ACCEPTED)
        except TimesheetPeriod.DoesNotExist:
            return Response({"error": "Timesheet period not found."}, status=status.HTTP_404_NOT_FOUND)
        except (DjangoPermissionDenied, DjangoValidationError) as exc:
            return _validation_response(exc, status.HTTP_403_FORBIDDEN if isinstance(exc, DjangoPermissionDenied) else status.HTTP_400_BAD_REQUEST)


class TimesheetPeriodCorrectView(APIView):
    """POST timesheet-periods/<pk>/correct/ {"reason": "..."}: reopen a locked period on purpose to fix a mistake."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            period = TimesheetPeriod.objects.select_related("pharmacy").get(pk=pk)
            correction = correct_locked_period(period, request.user, request.data.get("reason", ""))
            return Response({
                "status": TimesheetPeriod.Status.OPEN,
                "superseded_manifest_hash": correction["superseded_manifest_hash"],
            })
        except TimesheetPeriod.DoesNotExist:
            return Response({"error": "Timesheet period not found."}, status=status.HTTP_404_NOT_FOUND)
        except DjangoPermissionDenied:
            return Response({"error": "You do not have permission to correct this timesheet period."}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)


class TimesheetPeriodLockView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            period = TimesheetPeriod.objects.select_related("pharmacy").get(pk=pk)
            manifest = lock_period(period, request.user)
            return Response({"status": "LOCKED", "manifest_hash": manifest.manifest_hash, "manifest": manifest.snapshot})
        except TimesheetPeriod.DoesNotExist:
            return Response({"error": "Timesheet period not found."}, status=status.HTTP_404_NOT_FOUND)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)


class TimesheetListView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        period_id = request.query_params.get("period_id")
        if not period_id:
            return Response({"error": "period_id is required."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            period = TimesheetPeriod.objects.select_related("pharmacy").get(pk=period_id)
            require_manage_pharmacy(request.user, period.pharmacy)
            ensure_period_timesheets(period)
            qs = period.timesheets.select_related("user", "membership").all()
            if request.query_params.get("status"):
                qs = qs.filter(status=request.query_params["status"])
            search = (request.query_params.get("search") or "").strip()
            if search:
                qs = qs.filter(Q(user__first_name__icontains=search) | Q(user__last_name__icontains=search) | Q(user__email__icontains=search))
            return Response([serialize_timesheet(row, user=request.user) for row in qs.order_by("user__first_name", "user__last_name", "user_id")])
        except TimesheetPeriod.DoesNotExist:
            return Response({"error": "Timesheet period not found."}, status=status.HTTP_404_NOT_FOUND)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)


class TimesheetDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        own_only = request.query_params.get("own_only") == "1"
        try:
            rows = Timesheet.objects.select_related("period__pharmacy", "user", "membership")
            if own_only:
                rows = rows.filter(user=request.user)
            timesheet = rows.get(pk=pk)
            if (
                not own_only
                and timesheet.needs_rebuild
                and timesheet.period.status != TimesheetPeriod.Status.LOCKED
                and can_manage_pharmacy(request.user, timesheet.period.pharmacy)
            ):
                build_timesheet(timesheet.pk, actor=request.user)
                timesheet.refresh_from_db()
            payload = serialize_timesheet(timesheet, detail=True, user=request.user)
            if own_only:
                payload["comments"] = [row for row in payload["comments"] if row["worker_visible"]]
                payload["comments_count"] = len(payload["comments"])
            elif request.method == "GET" and (
                # The serializer only returns another worker's sheet to an authorized manager.
                # A later authority change must not leave an already-authorized response unaudited.
                timesheet.user_id != request.user.pk
                or any(not row["worker_visible"] for row in payload["comments"])
                or can_manage_pharmacy(request.user, timesheet.period.pharmacy)
            ):
                try:
                    with transaction.atomic():
                        TimesheetDetailReadAudit.objects.create(
                            actor_id=request.user.pk,
                            pharmacy_id=timesheet.period.pharmacy_id,
                            timesheet_id=timesheet.pk,
                        )
                except DatabaseError:
                    logger.error("Could not record a manager timesheet-detail read.")
                    return Response(
                        {"error": "We couldn't open this timesheet right now. Please try again."},
                        status=status.HTTP_503_SERVICE_UNAVAILABLE,
                        headers={"Cache-Control": "private, no-store"},
                    )
            return Response(payload, headers={"Cache-Control": "private, no-store"})
        except Timesheet.DoesNotExist:
            return Response({"error": "Timesheet not found."}, status=status.HTTP_404_NOT_FOUND)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)


class TimesheetRecalculateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            timesheet = Timesheet.objects.select_related("period__pharmacy").get(pk=pk)
            require_manage_pharmacy(request.user, timesheet.period.pharmacy)
            revision = build_timesheet(timesheet.pk, actor=request.user, force=bool(request.data.get("force")))
            timesheet.refresh_from_db()
            return Response(serialize_timesheet(timesheet, detail=True, user=request.user))
        except Timesheet.DoesNotExist:
            return Response({"error": "Timesheet not found."}, status=status.HTTP_404_NOT_FOUND)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)


class TimesheetMissingPunchView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            timesheet = Timesheet.objects.select_related("period__pharmacy", "user").get(pk=pk)
            occurred_at_local = str(request.data.get("occurred_at_local") or "").strip()
            if occurred_at_local:
                try:
                    local_value = datetime.fromisoformat(occurred_at_local)
                except ValueError as exc:
                    raise DjangoValidationError("occurred_at_local must be YYYY-MM-DDTHH:MM.") from exc
                if timezone.is_aware(local_value):
                    raise DjangoValidationError("occurred_at_local must not include a timezone offset.")
                occurred_at = timezone.make_aware(local_value, get_pharmacy_timezone(timesheet.period.pharmacy))
            else:
                occurred_at = _parse_required_datetime(request.data.get("occurred_at"), "occurred_at")
            event = append_missing_punch(
                timesheet=timesheet,
                manager=request.user,
                session_id=int(request.data.get("session_id")),
                event_type=request.data.get("event_type"),
                occurred_at=occurred_at,
                reason=request.data.get("reason") or "",
            )
            build_timesheet(timesheet.pk, actor=request.user, force=True)
            timesheet.refresh_from_db()
            return Response({
                "created_event_id": event.pk,
                "timesheet": serialize_timesheet(timesheet, detail=True, user=request.user),
            }, status=status.HTTP_201_CREATED)
        except Timesheet.DoesNotExist:
            return Response({"error": "Timesheet not found."}, status=status.HTTP_404_NOT_FOUND)
        except AttendanceSession.DoesNotExist:
            return Response({"error": "Attendance session not found."}, status=status.HTTP_404_NOT_FOUND)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except (DjangoValidationError, TypeError, ValueError) as exc:
            return _validation_response(exc)


class TimesheetSubmitView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            timesheet = Timesheet.objects.select_related("period__pharmacy", "user").get(pk=pk)
            submit_timesheet(timesheet, request.user, request.data.get("revision_number"))
            timesheet.refresh_from_db()
            return Response(serialize_timesheet(timesheet, detail=True, user=request.user))
        except Timesheet.DoesNotExist:
            return Response({"error": "Timesheet not found."}, status=status.HTTP_404_NOT_FOUND)
        except (DjangoPermissionDenied, DjangoValidationError, TypeError, ValueError) as exc:
            return _validation_response(exc)


class TimesheetApproveView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            timesheet = Timesheet.objects.select_related("period__pharmacy", "user").get(pk=pk)
            approve_timesheet(
                timesheet,
                request.user,
                request.data.get("revision_number"),
                reason=request.data.get("reason") or "",
            )
            timesheet.refresh_from_db()
            return Response(serialize_timesheet(timesheet, detail=True, user=request.user))
        except Timesheet.DoesNotExist:
            return Response({"error": "Timesheet not found."}, status=status.HTTP_404_NOT_FOUND)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except (DjangoValidationError, TypeError, ValueError) as exc:
            return _validation_response(exc)


class TimesheetCoverPayrollView(APIView):
    """A roster manager routes flagged, approved TFN cover hours into the payroll file."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            timesheet = Timesheet.objects.select_related("period__pharmacy", "user").get(pk=pk)
            include_cover_in_payroll(
                timesheet, request.user, request.data.get("session_id"), request.data.get("reason"),
                request.data.get("revision_number"), include=request.data.get("include", True),
            )
            timesheet.refresh_from_db()
            return Response(serialize_timesheet(timesheet, detail=True, user=request.user))
        except Timesheet.DoesNotExist:
            return Response({"error": "Timesheet not found."}, status=status.HTTP_404_NOT_FOUND)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)


class TimesheetReopenView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            timesheet = Timesheet.objects.select_related("period__pharmacy", "user").get(pk=pk)
            reopen_timesheet(timesheet, request.user, request.data.get("reason") or "")
            timesheet.refresh_from_db()
            return Response(serialize_timesheet(timesheet, detail=True, user=request.user))
        except Timesheet.DoesNotExist:
            return Response({"error": "Timesheet not found."}, status=status.HTTP_404_NOT_FOUND)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)


class TimesheetCheckDecisionView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            check = TimesheetCheck.objects.select_related("revision__timesheet__period__pharmacy").get(pk=pk)
            row = decide_check(
                check,
                request.user,
                str(request.data.get("decision") or "").upper(),
                request.data.get("reason") or "",
            )
            return Response({"id": row.pk, "decision": row.decision, "created_at": row.created_at.isoformat()})
        except TimesheetCheck.DoesNotExist:
            return Response({"error": "Timesheet check not found."}, status=status.HTTP_404_NOT_FOUND)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)


class TimesheetCommentView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            timesheet = Timesheet.objects.select_related("period__pharmacy", "user").get(pk=pk)
            comment = add_comment(
                timesheet,
                request.user,
                request.data.get("body") or "",
                worker_visible=request.data.get("worker_visible", True),
            )
            return Response({"id": comment.pk, "created_at": comment.created_at.isoformat()}, status=status.HTTP_201_CREATED)
        except Timesheet.DoesNotExist:
            return Response({"error": "Timesheet not found."}, status=status.HTTP_404_NOT_FOUND)
        except DjangoPermissionDenied as exc:
            return Response({"error": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except DjangoValidationError as exc:
            return _validation_response(exc)


class MyHoursView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    history_page_size = 50
    history_cursor_salt = "workforce.my-hours.history.v1"

    @staticmethod
    def private(data, *, response_status=status.HTTP_200_OK):
        return Response(data, status=response_status, headers={"Cache-Control": "private, no-store"})

    def get(self, request):
        qs = Timesheet.objects.filter(user=request.user).select_related("period__pharmacy", "user", "membership")
        filters = {}
        for name, field in (("pharmacy_id", "period__pharmacy_id"), ("period_id", "period_id"),
                            ("timesheet_id", "pk")):
            value = request.query_params.get(name)
            if value in (None, ""):
                continue
            if not value.isascii() or not value.isdigit() or len(value) > 19 or not 0 < int(value) < 2**63:
                return self.private({"error": f"Valid {name} is required."}, response_status=status.HTTP_400_BAD_REQUEST)
            filters[field] = int(value)
        qs = qs.filter(**filters)
        cursor = request.query_params.get("cursor")
        if request.query_params.get("history") != "1":
            if cursor is not None:
                return self.private({"error": "Invalid hours history cursor."}, response_status=status.HTTP_400_BAD_REQUEST)
            # Old clients use the unwrapped recent list on dashboard cards.
            return self.private([self.row(item) for item in qs.order_by("-period__start_date", "period__pharmacy__name")[:100]])

        scope = {"user": request.user.pk, "filters": filters}
        if cursor is not None:
            try:
                if len(cursor) > 500:
                    raise ValueError("Invalid cursor length")
                decoded = signing.loads(cursor, salt=self.history_cursor_salt)
                if decoded["scope"] != scope:
                    raise ValueError("Invalid scope")
                before = parse_date(decoded["date"])
                last_id = decoded["id"]
                if before is None or type(last_id) is not int or last_id <= 0:
                    raise ValueError("Invalid anchor")
            except (KeyError, TypeError, ValueError, signing.BadSignature):
                return self.private({"error": "Invalid hours history cursor."}, response_status=status.HTTP_400_BAD_REQUEST)
            qs = qs.filter(Q(period__start_date__lt=before) | Q(period__start_date=before, pk__lt=last_id))

        candidates = list(qs.order_by("-period__start_date", "-pk")[:self.history_page_size + 1])
        page = candidates[:self.history_page_size]
        next_cursor = None
        if len(candidates) > len(page):
            last = page[-1]
            next_cursor = signing.dumps({"scope": scope, "date": last.period.start_date.isoformat(), "id": last.pk},
                                        salt=self.history_cursor_salt)
        return self.private({"items": [self.row(item) for item in page], "next_cursor": next_cursor})

    def row(self, timesheet):
        return {
            **serialize_timesheet(timesheet, user=self.request.user),
            "pharmacy": {"id": timesheet.period.pharmacy_id, "name": timesheet.period.pharmacy.name},
            "start_date": str(timesheet.period.start_date),
            "end_date": str(timesheet.period.end_date),
        }
