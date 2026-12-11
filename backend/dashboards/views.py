"""Role dashboards: owner, pharmacist, other staff, organisation and explorer overviews."""
from rest_framework import permissions, status
from memberships.models import (
    FAVORITE_STAFF_EMPLOYMENT_TYPES,
    Membership,
    PHARMACY_STAFF_EMPLOYMENT_TYPES,
)
from organizations.models import Pharmacy, PharmacyClaim
from shifts.models import (
    Shift, ShiftCounterOffer, ShiftInterest, ShiftOffer, ShiftProfileAccessAudit,
    ShiftSlotAssignment,
)
from invoicing.models import Invoice, manager_visible_state
from invoicing.navigation import invoice_action_url
from pharmacy_hub.models import PharmacyHubPost
from organizations.serializers import PharmacyClaimSerializer
from shifts.serializers import ShiftSerializer
from users.permissions import IsExplorer, IsOtherstaff, IsPharmacist, OrganizationRolePermission
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.exceptions import PermissionDenied, ValidationError
from organizations.access import pharmacies_user_admins
from users.serializers import UserProfileSerializer
from django.db.models import Exists, F, OuterRef, Q, Subquery, Sum
from django.db.models.functions import Coalesce
from billing.utils import user_can_manage_billing_for_pharmacy
from django.utils import timezone
from users.role_labels import other_staff_role_label
from datetime import date
from datetime import time, timedelta
from decimal import Decimal
from urllib.parse import urlencode
from users.org_roles import membership_visible_pharmacy_ids
from shifts.access import _shift_roles_visible_to_user
from shifts.selectors import published_roster_assignment_q, slot_not_ended_q, slot_occurrence_ended
from shifts.escalation import COMMUNITY_LEVELS
from shifts.announcements import find_availability_matched_shifts
from shifts.private_blocks import filter_shift_opportunities


# Dashboards
def _parse_dashboard_pharmacy_id(request):
    raw = (
        request.query_params.get("pharmacy_id")
        or request.query_params.get("pharmacy")
        or request.query_params.get("pharmacyId")
    )
    if not raw:
        return None
    try:
        return int(raw)
    except (TypeError, ValueError):
        raise ValidationError({"pharmacy_id": "Invalid pharmacy id."})


def _parse_dashboard_workspace(request):
    raw = str(request.query_params.get("workspace") or "").strip().lower()
    if raw in {"internal", "platform"}:
        return raw
    return "internal" if _parse_dashboard_pharmacy_id(request) is not None else "platform"


def _scope_pharmacies(pharmacies, pharmacy_id):
    if pharmacy_id is None:
        return pharmacies
    scoped = pharmacies.filter(id=pharmacy_id)
    if not scoped.exists():
        raise PermissionDenied("You do not have access to this pharmacy.")
    return scoped


def _future_shift_filter(today, now):
    return slot_not_ended_q(today, now, date="slots__date", start="slots__start_time", end="slots__end_time")


def _active_shift_filter(today, now):
    return Q(slots__isnull=True) | _future_shift_filter(today, now)


def _public_platform_shifts(today, now, user=None):
    shifts = Shift.objects.filter(
        visibility="PLATFORM",
        is_roster_container=False,
        dedicated_user__isnull=True,
    ).exclude(slots__unpublished_at__isnull=False).exclude(pk__in=ShiftSlotAssignment.objects.filter(cover_released_at__isnull=True).values('shift_id')).filter(
        _future_shift_filter(today, now)
    ).distinct()
    return filter_shift_opportunities(shifts, user)


def _user_confirmed_platform_shifts(user, today, now):
    future_assignments = _worker_upcoming_activity(user, today, now)["assignments"]
    return Shift.objects.filter(
        visibility="PLATFORM",
        pk__in=future_assignments.values("shift_id"),
    ).filter(_future_shift_filter(today, now)).distinct()


def _confirmed_assignment_rows(*, user=None):
    rows = ShiftSlotAssignment.objects.filter(
        published_roster_assignment_q(), cover_released_at__isnull=True,
    )
    return rows.filter(user=user) if user is not None else rows


def _with_confirmed_assignment(shifts, *, user=None):
    # The ownership, release and publication checks must match one assignment.
    assignments = _confirmed_assignment_rows(user=user).filter(shift_id=OuterRef("pk"))
    return shifts.filter(Exists(assignments)).distinct()


def _open_active_shifts(shifts_qs, today, now):
    return shifts_qs.filter(
        _active_shift_filter(today, now),
    ).exclude(pk__in=ShiftSlotAssignment.objects.filter(cover_released_at__isnull=True).values('shift_id')).distinct()


def _all_active_shifts(shifts_qs, today, now):
    return shifts_qs.filter(_active_shift_filter(today, now)).distinct()


def _membership_visibility_levels(membership):
    employment_type = str(getattr(membership, "employment_type", "") or "").upper()
    if employment_type in PHARMACY_STAFF_EMPLOYMENT_TYPES:
        return ["FULL_PART_TIME"]
    if employment_type in FAVORITE_STAFF_EMPLOYMENT_TYPES:
        return ["LOCUM_CASUAL"]
    return []


def _membership_shift_employment_types(membership):
    employment_type = str(getattr(membership, "employment_type", "") or "").upper()
    if employment_type in PHARMACY_STAFF_EMPLOYMENT_TYPES:
        return ["FULL_TIME", "PART_TIME"]
    if employment_type in FAVORITE_STAFF_EMPLOYMENT_TYPES:
        return ["LOCUM"]
    return []


def _worker_visible_pharmacy_shifts(user, pharmacy_ids):
    memberships = Membership.objects.filter(
        user=user,
        is_active=True,
        pharmacy_id__in=pharmacy_ids,
    ).select_related("pharmacy__owner", "pharmacy__organization")
    eligible_filter = Q()
    for membership in memberships:
        employment_type = str(getattr(membership, "employment_type", "") or "").upper()
        if employment_type in PHARMACY_STAFF_EMPLOYMENT_TYPES:
            eligible_filter |= Q(
                pharmacy_id=membership.pharmacy_id,
                visibility="FULL_PART_TIME",
            )
            eligible_filter |= Q(
                pharmacy_id=membership.pharmacy_id,
                visibility__in=["LOCUM_CASUAL", "PLATFORM"],
                post_anonymously=False,
            )
        elif employment_type in FAVORITE_STAFF_EMPLOYMENT_TYPES:
            eligible_filter |= Q(
                pharmacy_id=membership.pharmacy_id,
                visibility="LOCUM_CASUAL",
            )
            eligible_filter |= Q(
                pharmacy_id=membership.pharmacy_id,
                visibility="PLATFORM",
                post_anonymously=False,
            )

        owner_id = getattr(getattr(membership, "pharmacy", None), "owner_id", None)
        if owner_id:
            eligible_filter |= Q(
                pharmacy_id__in=pharmacy_ids,
                visibility="OWNER_CHAIN",
                pharmacy__owner_id=owner_id,
            )

        organization_id = getattr(getattr(membership, "pharmacy", None), "organization_id", None)
        if organization_id:
            eligible_filter |= Q(
                pharmacy_id__in=pharmacy_ids,
                visibility="ORG_CHAIN",
                pharmacy__organization_id=organization_id,
            )

    if not eligible_filter:
        return Shift.objects.none()

    qs = Shift.objects.filter(
        eligible_filter,
        role_needed__in=_shift_roles_visible_to_user(user),
    )
    return filter_shift_opportunities(qs, user, preserve_existing=True)


def _dashboard_shift_box(shift):
    slot = shift.slots.order_by("date", "start_time").first()
    return {
        "id": shift.id,
        "pharmacy_name": shift.pharmacy.name if shift.pharmacy else "",
        "date": slot.date if slot else None,
    }


def _future_slot_date_filter(today, now):
    """Upcoming slots, including today's slots which have not ended."""
    return slot_not_ended_q(today, now)


def _worker_upcoming_activity(user, today, now):
    """Match a worker's action to its own upcoming slot, not another shift slot."""
    assignments = _confirmed_assignment_rows(user=user).filter(
        slot_not_ended_q(today, now, date="slot_date", start="slot__start_time", end="slot__end_time")
        | (Q(slot_date__isnull=True)
           & slot_not_ended_q(today, now, date="slot__date", start="slot__start_time", end="slot__end_time"))
    )
    interests = ShiftInterest.objects.filter(user=user).filter(
        Q(slot__isnull=True)
        | slot_not_ended_q(today, now, date="slot__date", start="slot__start_time", end="slot__end_time")
    )
    # Explicit offered dates and times supersede recurring/template slot ones; overnight occurrences end the next day.
    offers = ShiftOffer.objects.filter(
        user=user, status__in=["PENDING", "ACCEPTED_AWAITING_PAYMENT", "ACCEPTED"],
    ).annotate(
        occurrence_date=Coalesce("offered_slot_date", "slot__date"),
        occurrence_start=Coalesce("offered_start_time", "slot__start_time"),
        occurrence_end=Coalesce("offered_end_time", "slot__end_time"),
    ).filter(
        Q(slot__isnull=True, offered_slot_date__isnull=True)
        | slot_not_ended_q(today, now, date="occurrence_date", start="occurrence_start", end="occurrence_end")
    )
    # An offer without slot selections is shift-wide; otherwise match the
    # actual selected slot's proposed date and times.
    counter_offers = ShiftCounterOffer.objects.filter(
        user=user, status__in=["PENDING", "ACCEPTED"],
    ).annotate(
        # One annotate call shares one join, so date and times come from the same selected slot.
        occurrence_date=Coalesce("slots__slot_date", "slots__slot__date"),
        occurrence_start=F("slots__proposed_start_time"),
        occurrence_end=F("slots__proposed_end_time"),
    ).filter(
        Q(slots__isnull=True)
        | Q(slots__slot__isnull=True, slots__slot_date__isnull=True)
        | slot_not_ended_q(today, now, date="occurrence_date", start="occurrence_start", end="occurrence_end")
    ).distinct()
    return {
        "assignments": assignments,
        "interests": interests,
        "offers": offers,
        "counter_offers": counter_offers,
    }


def _worker_related_shifts(user, shifts_qs, today, now):
    """Only shifts with a worker action still relevant to an upcoming slot."""
    activity = _worker_upcoming_activity(user, today, now)
    shifts_qs = filter_shift_opportunities(shifts_qs, user, preserve_existing=True)
    return shifts_qs.filter(_future_shift_filter(today, now)).filter(
        Q(pk__in=activity["assignments"].values("shift_id"))
        | Q(pk__in=activity["interests"].values("shift_id"))
        | Q(pk__in=activity["counter_offers"].values("shift_id"))
        | Q(pk__in=activity["offers"].values("shift_id"))
        | Q(dedicated_user=user)
    ).distinct()


def _worker_shift_status(shift, user, activity):
    if activity["assignments"].filter(shift_id=shift.pk).exists():
        return "Confirmed"
    if activity["offers"].filter(shift_id=shift.pk, status__in=["ACCEPTED_AWAITING_PAYMENT", "ACCEPTED"]).exists():
        return "Committed"
    if activity["counter_offers"].filter(shift_id=shift.pk, status="ACCEPTED").exists():
        return "Committed"
    if activity["offers"].filter(shift_id=shift.pk, status="PENDING").exists() or shift.dedicated_user_id == user.id:
        return "Offer"
    if activity["counter_offers"].filter(shift_id=shift.pk, status="PENDING").exists():
        return "Applied"
    if activity["interests"].filter(shift_id=shift.pk).exists():
        return "Interested"
    return "In progress"


def _dashboard_worker_shift_box(shift, user, *, recommended=False, today=None, now=None):
    today = today if today is not None else date.today()
    now = now if now is not None else timezone.now().time()
    upcoming_slots = shift.slots.filter(_future_slot_date_filter(today, now)).order_by("date", "start_time")
    activity = None if recommended else _worker_upcoming_activity(user, today, now)
    slot = None
    if activity:
        # Prefer the upcoming slot assigned to or applied for by this worker.
        for source, field in (
            ("assignments", "slot_id"),
            ("offers", "slot_id"),
            ("counter_offers", "slots__slot_id"),
            ("interests", "slot_id"),
        ):
            slot = upcoming_slots.filter(
                pk__in=activity[source].filter(shift_id=shift.pk).values_list(field, flat=True)
            ).first()
            if slot is not None:
                break
    slot = slot or upcoming_slots.first()
    return {
        "id": shift.id,
        "pharmacy_name": shift.pharmacy.name if shift.pharmacy else "",
        "suburb": getattr(shift.pharmacy, "suburb", None) if shift.pharmacy else None,
        "date": slot.date if slot else None,
        "start_time": slot.start_time if slot else None,
        "end_time": slot.end_time if slot else None,
        "status": "Recommended" if recommended else _worker_shift_status(shift, user, activity),
        "reason": "Matches your availability and travel area" if recommended else None,
    }


def _format_money(value):
    amount = Decimal(value or 0)
    return f"${amount:,.2f}"


def _dashboard_shift_action_url(shift, dashboard_role):
    if not shift:
        return ""
    role = str(dashboard_role or "").lower()
    if role == "organization":
        return f"/dashboard/organization/shifts/{shift.id}"
    if role == "pharmacist":
        return f"/dashboard/pharmacist/shifts/{shift.id}"
    if role == "otherstaff":
        return f"/dashboard/otherstaff/shifts/{shift.id}"
    if role == "explorer":
        return f"/dashboard/explorer/shifts/{shift.id}"
    return f"/dashboard/owner/shifts/{shift.id}"


def _dashboard_invoice_action_url(invoice, dashboard_role):
    """Compatibility wrapper; new code should use invoicing.navigation.invoice_action_url."""
    return invoice_action_url(invoice, dashboard_role)


def _dashboard_hub_action_url(post):
    if not post:
        return ""
    params = {"post": post.id}
    if post.community_group_id:
        params.update({"scope": "group", "group_id": post.community_group_id})
    elif post.organization_id:
        params.update({"scope": "organization", "organization_id": post.organization_id})
    elif post.pharmacy_id:
        params.update({"scope": "pharmacy", "pharmacy_id": post.pharmacy_id})
    elif post.platform_hub:
        params.update({"scope": "platform", "platform_hub": post.platform_hub})
    return f"/dashboard/pharmacy-hub?{urlencode(params)}"


def _dashboard_activity_time(value):
    return value.strftime("%d %b") if value else ""


def _dashboard_activity(*, shifts_qs, confirmed_qs, invoices_qs, pharmacy_name, dashboard_role=None, selected_pharmacy=None, user=None):
    activity = []
    shift_scope = shifts_qs
    role = str(dashboard_role or "").lower()
    pharmacy_ids = list(
        shift_scope.exclude(pharmacy_id__isnull=True)
        .values_list("pharmacy_id", flat=True)
        .distinct()[:100]
    )

    latest_shift = shift_scope.select_related("pharmacy").order_by("-created_at").first()
    if latest_shift:
        activity.append({
            "title": "Recent shift posted",
            "description": latest_shift.pharmacy.name if latest_shift.pharmacy else pharmacy_name,
            "time": _dashboard_activity_time(latest_shift.created_at),
            "kind": "shift",
            "target_type": "shift",
            "target_id": latest_shift.id,
            "action_url": _dashboard_shift_action_url(latest_shift, dashboard_role),
            "created_at": latest_shift.created_at.isoformat() if latest_shift.created_at else None,
        })

    can_show_internal_hub = role not in {"explorer"} and selected_pharmacy is not None
    if can_show_internal_hub and role in {"pharmacist", "otherstaff"} and user is not None:
        can_show_internal_hub = Membership.objects.filter(
            user=user,
            pharmacy=selected_pharmacy,
            is_active=True,
            employment_type__in=PHARMACY_STAFF_EMPLOYMENT_TYPES,
        ).exists()
    if can_show_internal_hub:
        hub_qs = PharmacyHubPost.objects.filter(deleted_at__isnull=True)
        hub_qs = hub_qs.filter(
            Q(pharmacy=selected_pharmacy)
            | Q(community_group__pharmacy=selected_pharmacy)
            | Q(mentions__membership__user=user, mentions__membership__pharmacy=selected_pharmacy)
        ).distinct()
        latest_hub_post = hub_qs.select_related("pharmacy", "organization", "community_group").order_by("-created_at").first()
        if latest_hub_post:
            description = (
                getattr(latest_hub_post.pharmacy, "name", None)
                or getattr(latest_hub_post.organization, "name", None)
                or getattr(latest_hub_post.community_group, "name", None)
                or "ChemistTasker Hub"
            )
            activity.append({
                "title": "Recent Hub post",
                "description": description,
                "time": _dashboard_activity_time(latest_hub_post.created_at),
                "kind": "hub",
                "target_type": "hub_post",
                "target_id": latest_hub_post.id,
                "action_url": _dashboard_hub_action_url(latest_hub_post),
                "created_at": latest_hub_post.created_at.isoformat() if latest_hub_post.created_at else None,
            })

    reveal_qs = ShiftProfileAccessAudit.objects.filter(
        shift__in=shift_scope,
        action=ShiftProfileAccessAudit.Action.REVEAL_PROFILE,
    ).select_related("shift__pharmacy", "target_user")
    if str(dashboard_role or "").lower() in {"pharmacist", "otherstaff"} and user is not None:
        reveal_qs = reveal_qs.filter(target_user=user)
    latest_reveal = reveal_qs.order_by("-created_at").first()
    if latest_reveal:
        target_name = latest_reveal.target_user.get_full_name() or latest_reveal.target_user.email
        reveal_pharmacy_name = latest_reveal.shift.pharmacy.name if latest_reveal.shift and latest_reveal.shift.pharmacy else pharmacy_name
        activity.append({
            "title": "Shift profile revealed",
            "description": f"{target_name} - {reveal_pharmacy_name}",
            "time": _dashboard_activity_time(latest_reveal.created_at),
            "kind": "reveal",
            "target_type": "shift",
            "target_id": latest_reveal.shift_id,
            "action_url": _dashboard_shift_action_url(latest_reveal.shift, dashboard_role),
            "created_at": latest_reveal.created_at.isoformat() if latest_reveal.created_at else None,
        })

    assignment_user = user if dashboard_role in ("pharmacist", "otherstaff", "explorer") else None
    matching_assignments = _confirmed_assignment_rows(user=assignment_user).order_by("-assigned_at", "-pk")
    latest_confirmed = confirmed_qs.select_related("pharmacy").annotate(
        latest_confirmation_at=Subquery(matching_assignments.filter(shift_id=OuterRef("pk")).values("assigned_at")[:1])
    ).order_by(F("latest_confirmation_at").desc(nulls_last=True), "pk").first()
    if latest_confirmed:
        latest_assignment = matching_assignments.filter(shift_id=latest_confirmed.pk).first()
        activity.append({
            "title": "Shift confirmed",
            "description": latest_confirmed.pharmacy.name if latest_confirmed.pharmacy else pharmacy_name,
            "time": _dashboard_activity_time(latest_assignment.assigned_at if latest_assignment else None),
            "kind": "confirmed",
            "target_type": "shift",
            "target_id": latest_confirmed.id,
            "action_url": _dashboard_shift_action_url(latest_confirmed, dashboard_role),
            "created_at": latest_assignment.assigned_at.isoformat() if latest_assignment else None,
        })

    latest_invoice = invoices_qs.select_related("pharmacy").order_by("-created_at").first()
    if latest_invoice:
        status_label = dict(Invoice.STATUS_CHOICES).get(latest_invoice.status, latest_invoice.status).title()
        invoice_pharmacy_name = (
            getattr(latest_invoice.pharmacy, "name", None)
            or latest_invoice.pharmacy_name_snapshot
            or pharmacy_name
        )
        activity.append({
            "title": f"Invoice {status_label}",
            "description": f"{invoice_pharmacy_name} - {_format_money(latest_invoice.total)}",
            "time": _dashboard_activity_time(latest_invoice.created_at),
            "kind": "invoice",
            "target_type": "invoice",
            "target_id": latest_invoice.id,
            "status": latest_invoice.status,
            "status_label": status_label,
            "action_url": _dashboard_invoice_action_url(latest_invoice, dashboard_role),
            "created_at": latest_invoice.created_at.isoformat() if latest_invoice.created_at else None,
        })

    return sorted(
        activity,
        key=lambda item: item.get("created_at") or "",
        reverse=True,
    )[:4]


def _dashboard_invoice_summary(invoices_qs):
    unpaid_qs = invoices_qs.exclude(status="paid")
    paid_qs = invoices_qs.filter(status="paid")
    unpaid_total = unpaid_qs.aggregate(total=Sum("total")).get("total") or Decimal("0")
    paid_total = paid_qs.aggregate(total=Sum("total")).get("total") or Decimal("0")
    total = invoices_qs.aggregate(total=Sum("total")).get("total") or Decimal("0")
    return {
        "total_count": invoices_qs.count(),
        "unpaid_count": unpaid_qs.count(),
        "paid_count": paid_qs.count(),
        "total_billed": _format_money(total),
        "unpaid_total": _format_money(unpaid_total),
        "paid_total": _format_money(paid_total),
    }


def _dashboard_upcoming_stats(shifts_qs, today, now):
    week_end = today + timedelta(days=6)
    month_end = today + timedelta(days=30)
    return {
        "today": shifts_qs.filter(Q(slots__date=today) & _future_shift_filter(today, now)).distinct().count(),
        "week": shifts_qs.filter(slots__date__gte=today, slots__date__lte=week_end).distinct().count(),
        "month": shifts_qs.filter(slots__date__gte=today, slots__date__lte=month_end).distinct().count(),
    }


def _dashboard_payload_extras(*, shifts_qs, confirmed_qs, community_qs=None, invoices_qs=None, selected_pharmacy=None, today=None, now=None, open_qs=None, all_qs=None, dashboard_role=None, user=None):
    today = today or date.today()
    now = now or timezone.now().time()
    invoices_qs = invoices_qs if invoices_qs is not None else Invoice.objects.none()
    community_qs = community_qs if community_qs is not None else Shift.objects.none()
    open_qs = open_qs if open_qs is not None else _open_active_shifts(shifts_qs, today, now)
    all_qs = all_qs if all_qs is not None else _all_active_shifts(shifts_qs, today, now)
    pharmacy_name = selected_pharmacy.name if selected_pharmacy else "All pharmacies"
    upcoming_stats = _dashboard_upcoming_stats(shifts_qs, today, now)
    invoice_summary = _dashboard_invoice_summary(invoices_qs)
    return {
        "selected_pharmacy": (
            {"id": selected_pharmacy.id, "name": selected_pharmacy.name}
            if selected_pharmacy else None
        ),
        "upcoming_stats": upcoming_stats,
        "activity": _dashboard_activity(
            shifts_qs=all_qs,
            confirmed_qs=confirmed_qs,
            invoices_qs=invoices_qs,
            pharmacy_name=pharmacy_name,
            dashboard_role=dashboard_role,
            selected_pharmacy=selected_pharmacy,
            user=user,
        ),
        "shift_summary": {
            "upcoming_count": shifts_qs.count(),
            "confirmed_count": confirmed_qs.count(),
            "community_count": community_qs.count(),
            "open_count": open_qs.count(),
            "all_count": all_qs.count(),
        },
        "invoice_summary": invoice_summary,
        "bills_summary": {
            "total_billed": invoice_summary["total_billed"],
            "unpaid_total": invoice_summary["unpaid_total"],
            "unpaid_count": invoice_summary["unpaid_count"],
            "paid_count": invoice_summary["paid_count"],
        },
    }


class OrganizationDashboardView(APIView):
    """
    Any org-level member may view this dashboard.
    """
    required_roles     = ['ORG_ADMIN', 'CHIEF_ADMIN', 'REGION_ADMIN']
    permission_classes = [permissions.IsAuthenticated, OrganizationRolePermission]

    def get(self, request, organization_pk):
        membership = request.user.organization_memberships.filter(
            organization_id=organization_pk,
            role__in=self.required_roles,
        ).select_related('organization').prefetch_related('pharmacies').first()
        if not membership:
            raise PermissionDenied("You are not a member of this organization.")

        org = membership.organization
        scoped_pharmacy_ids = membership_visible_pharmacy_ids(membership)
        requested_pharmacy_id = _parse_dashboard_pharmacy_id(request)
        workspace = _parse_dashboard_workspace(request)

        claims_qs = PharmacyClaim.objects.filter(
            organization=org
        ).select_related(
            'pharmacy',
            'pharmacy__owner',
            'pharmacy__owner__user',
            'requested_by',
            'responded_by',
        ).order_by('-created_at')

        if membership.role == 'REGION_ADMIN':
            if scoped_pharmacy_ids:
                claims_qs = claims_qs.filter(pharmacy_id__in=scoped_pharmacy_ids)
            else:
                claims_qs = claims_qs.none()

        claims_data = PharmacyClaimSerializer(
            claims_qs,
            many=True,
            context={'request': request},
        ).data

        accepted_data = [
            {
                'claim_id': claim.id,
                'pharmacy_id': claim.pharmacy_id,
                'pharmacy_name': claim.pharmacy.name,
                'pharmacy_email': claim.pharmacy.email,
                'owner_email': getattr(getattr(claim.pharmacy.owner, 'user', None), 'email', None),
            }
            for claim in claims_qs
            if claim.status == PharmacyClaim.Status.ACCEPTED
        ]

        shifts_qs = Shift.objects.filter(pharmacy__organization=org)
        selected_pharmacy = None
        if workspace == "platform":
            shifts_qs = _public_platform_shifts(date.today(), timezone.now().time())
        else:
            if membership.role == 'REGION_ADMIN':
                if scoped_pharmacy_ids:
                    shifts_qs = shifts_qs.filter(pharmacy_id__in=scoped_pharmacy_ids)
                else:
                    shifts_qs = shifts_qs.none()
            if requested_pharmacy_id is not None:
                allowed_pharmacy = Pharmacy.objects.filter(id=requested_pharmacy_id, organization=org)
                if membership.role == 'REGION_ADMIN':
                    allowed_pharmacy = allowed_pharmacy.filter(id__in=scoped_pharmacy_ids)
                if not allowed_pharmacy.exists():
                    raise PermissionDenied("You do not have access to this pharmacy.")
                shifts_qs = shifts_qs.filter(pharmacy_id=requested_pharmacy_id)
                selected_pharmacy = allowed_pharmacy.first()
        shifts = ShiftSerializer(shifts_qs, many=True).data
        today = date.today()
        now = timezone.now().time()
        future_shifts = shifts_qs.filter(_future_shift_filter(today, now)).distinct()
        confirmed_shifts = _user_confirmed_platform_shifts(request.user, today, now) if workspace == "platform" else _with_confirmed_assignment(shifts_qs)
        if workspace == "platform":
            invoices_qs = Invoice.objects.filter(user=request.user, pharmacy__isnull=True)
        elif membership.role == "ORG_ADMIN":
            # Subscription/billing authority is intentionally narrower than
            # organization-wide operational authority. Chief and Region Admins
            # can operate shifts within their scope but do not receive finance
            # totals merely because they can open the organization dashboard.
            invoices_qs = Invoice.objects.filter(manager_visible_state(), pharmacy__organization=org).distinct()
            if requested_pharmacy_id is not None:
                invoices_qs = invoices_qs.filter(pharmacy_id=requested_pharmacy_id)
        else:
            invoices_qs = Invoice.objects.none()
        open_shifts = _open_active_shifts(shifts_qs, today, now)
        all_active_shifts = _all_active_shifts(shifts_qs, today, now)
        extras = _dashboard_payload_extras(
            shifts_qs=future_shifts,
            confirmed_qs=confirmed_shifts,
            invoices_qs=invoices_qs,
            selected_pharmacy=selected_pharmacy,
            today=today,
            now=now,
            open_qs=open_shifts,
            all_qs=all_active_shifts,
            dashboard_role="organization",
            user=request.user,
        )

        return Response({
            'organization': {
                'id':   org.id,
                'name': org.name,
                'role': membership.role,
                'admin_level': membership.admin_level,
                'job_title': membership.job_title,
                'region': membership.region,
            },
            'claimed_pharmacies': accepted_data,
            'pharmacy_claims': claims_data,
            'shifts':            shifts,
            'active_shifts':      future_shifts.count(),
            'confirmed_shifts_count': confirmed_shifts.count(),
            **extras,
        }, status=status.HTTP_200_OK)


class OwnerDashboard(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        user_serializer = UserProfileSerializer(user)
        requested_pharmacy_id = _parse_dashboard_pharmacy_id(request)
        workspace = _parse_dashboard_workspace(request)
        today = date.today()
        now = timezone.now().time()

        if workspace == "platform":
            public_shifts = _public_platform_shifts(today, now).filter(created_by=user).distinct()
            confirmed_shifts = public_shifts.filter(
                slot_assignments__isnull=False,
                slot_assignments__cover_released_at__isnull=True,
                payment_status__in=['PAID', 'NOT_REQUIRED'],
            ).distinct()
            invoices_qs = Invoice.objects.filter(user=user, pharmacy__isnull=True)
            extras = _dashboard_payload_extras(
                shifts_qs=public_shifts,
                confirmed_qs=confirmed_shifts,
                community_qs=public_shifts,
                invoices_qs=invoices_qs,
                selected_pharmacy=None,
                today=today,
                now=now,
                dashboard_role="owner",
                user=user,
            )
            return Response({
                "user": user_serializer.data,
                "upcoming_shifts_count": public_shifts.count(),
                "confirmed_shifts_count": confirmed_shifts.count(),
                "community_shifts_count": public_shifts.count(),
                "shifts": [_dashboard_shift_box(shift) for shift in public_shifts[:12]],
                **extras,
            })

        # Pharmacies I control: Owner pharmacies ∪ pharmacies where I’m PHARMACY_ADMIN
        owner_pharmacies = Pharmacy.objects.filter(owner__user=user)
        admin_pharmacies = pharmacies_user_admins(user)
        pharmacies = _scope_pharmacies((owner_pharmacies | admin_pharmacies).distinct(), requested_pharmacy_id)
        selected_pharmacy = pharmacies.filter(id=requested_pharmacy_id).first() if requested_pharmacy_id else None

        if not pharmacies.exists():
            # Keep your exact empty payload behavior for non-owners/non-admins
            data = {
                "user": user_serializer.data,
                "upcoming_shifts_count": 0,
                "confirmed_shifts_count": 0,
                "shifts": [],
                "bills_summary": {
                    "total_billed": "N/A",
                    "points": "N/A"
                },
            }
            return Response(data)

        # Same as before, just using the unified pharmacies set
        shifts_qs = Shift.objects.filter(pharmacy__in=pharmacies).distinct()
        open_shifts = _open_active_shifts(shifts_qs, today, now)
        all_active_shifts = _all_active_shifts(shifts_qs, today, now)
        personal_shift_scope = shifts_qs.filter(created_by=user).distinct()
        personal_upcoming_shifts = personal_shift_scope.filter(_future_shift_filter(today, now)).distinct()

        # Upcoming shifts
        upcoming_shifts = shifts_qs.filter(_future_shift_filter(today, now)).distinct()

        confirmed_shifts = _with_confirmed_assignment(
            shifts_qs.filter(payment_status__in=['PAID', 'NOT_REQUIRED'])
        )
        personal_confirmed_shifts = confirmed_shifts.filter(created_by=user)

        # Build shift summary boxes, soonest first, dated by each shift's next upcoming slot
        # (a multi-slot shift whose first slot has passed shows when it next happens).
        shift_boxes = []
        for shift in upcoming_shifts.select_related('pharmacy').prefetch_related('slots'):
            slots = sorted(shift.slots.all(), key=lambda s: (s.date, s.start_time))
            next_slot = next(
                (s for s in slots if not slot_occurrence_ended(s.date, s.start_time, s.end_time, today, now)),
                None,
            )
            shift_boxes.append({
                'id': shift.id,
                'pharmacy_name': shift.pharmacy.name if shift.pharmacy else '',
                'date': next_slot.date if next_slot else None,
                'start_time': next_slot.start_time if next_slot else None,
            })
        shift_boxes.sort(key=lambda box: (box['date'] is None, box['date'] or date.max, box['start_time'] or time.max, box['id']))
        for box in shift_boxes:
            box.pop('start_time')

        billing_pharmacy_ids = [
            pharmacy.id
            for pharmacy in pharmacies.select_related("owner__user", "organization")
            if user_can_manage_billing_for_pharmacy(user, pharmacy)
        ]
        invoices_qs = Invoice.objects.filter(manager_visible_state(), pharmacy_id__in=billing_pharmacy_ids).distinct()
        extras = _dashboard_payload_extras(
            shifts_qs=upcoming_shifts,
            confirmed_qs=confirmed_shifts,
            invoices_qs=invoices_qs,
            selected_pharmacy=selected_pharmacy,
            today=today,
            now=now,
            open_qs=open_shifts,
            all_qs=all_active_shifts,
            dashboard_role="owner",
            user=user,
        )
        extras["upcoming_stats"] = _dashboard_upcoming_stats(personal_upcoming_shifts, today, now)
        extras["workspace_upcoming_stats"] = _dashboard_upcoming_stats(upcoming_shifts, today, now)
        extras["shift_summary"]["upcoming_confirmed_count"] = confirmed_shifts.filter(_future_shift_filter(today, now)).distinct().count()

        data = {
            "user": user_serializer.data,
            "upcoming_shifts_count": upcoming_shifts.count(),
            "confirmed_shifts_count": confirmed_shifts.count(),
            "shifts": shift_boxes,
            **extras,
        }
        return Response(data)


class PharmacistDashboard(APIView):
    permission_classes = [IsAuthenticated, IsPharmacist]

    def get(self, request):
        user = request.user
        user_serializer = UserProfileSerializer(user)
        today = date.today()
        now = timezone.now().time()
        requested_pharmacy_id = _parse_dashboard_pharmacy_id(request)
        workspace = _parse_dashboard_workspace(request)
        member_pharmacy_ids = list(Membership.objects.filter(
            user=user, is_active=True
        ).values_list('pharmacy_id', flat=True))
        if workspace == "platform":
            platform_scope = Shift.objects.filter(
                visibility="PLATFORM",
                role_needed__in=_shift_roles_visible_to_user(user),
            ).filter(_future_shift_filter(today, now)).distinct()
            public_shifts = _public_platform_shifts(today, now, user).filter(role_needed__in=_shift_roles_visible_to_user(user))
            related_shifts = _worker_related_shifts(user, platform_scope, today, now)
            confirmed_shifts = _user_confirmed_platform_shifts(user, today, now)
            recommendation_candidates = public_shifts.exclude(id__in=related_shifts.values("id"))
            recommended_shifts = find_availability_matched_shifts(user, recommendation_candidates, limit=6)
            recommended_qs = Shift.objects.filter(id__in=[shift.id for shift in recommended_shifts])
            invoices_qs = Invoice.objects.filter(user=user, pharmacy__isnull=True)
            extras = _dashboard_payload_extras(
                shifts_qs=related_shifts,
                confirmed_qs=confirmed_shifts,
                community_qs=public_shifts,
                invoices_qs=invoices_qs,
                selected_pharmacy=None,
                today=today,
                now=now,
                open_qs=recommended_qs,
                all_qs=related_shifts,
                dashboard_role="pharmacist",
                user=user,
            )
            data = {
                "user": user_serializer.data,
                "message": "Welcome Pharmacist!",
                "upcoming_shifts_count": related_shifts.count(),
                "confirmed_shifts_count": confirmed_shifts.count(),
                "community_shifts_count": public_shifts.count(),
                "shifts": [_dashboard_worker_shift_box(shift, user) for shift in related_shifts[:12]],
                "recommended_shifts": [_dashboard_worker_shift_box(shift, user, recommended=True) for shift in recommended_shifts],
                "community_shifts": [_dashboard_shift_box(shift) for shift in public_shifts[:12]],
                **extras,
            }
            return Response(data)
        if requested_pharmacy_id is not None:
            if requested_pharmacy_id not in member_pharmacy_ids:
                raise PermissionDenied("You do not have access to this pharmacy.")
            member_pharmacy_ids = [requested_pharmacy_id]
        selected_pharmacy = Pharmacy.objects.filter(id=requested_pharmacy_id).first() if requested_pharmacy_id else None

        # Internal workspace: selected pharmacy behaves like that pharmacy's home page,
        # scoped to the worker's membership type and current escalation level.
        visible_shifts = _worker_visible_pharmacy_shifts(user, member_pharmacy_ids)
        related_shifts = _worker_related_shifts(user, visible_shifts, today, now)
        open_shifts = _open_active_shifts(visible_shifts, today, now).exclude(id__in=related_shifts.values("id"))
        recommended_shifts = find_availability_matched_shifts(user, open_shifts, limit=6)
        recommended_qs = Shift.objects.filter(id__in=[shift.id for shift in recommended_shifts])

        confirmed_shifts = _with_confirmed_assignment(Shift.objects.filter(pharmacy_id__in=member_pharmacy_ids), user=user)

        # Retained cover history is not the worker's current assignment.
        community_shifts = Shift.objects.filter(
            pharmacy_id__in=member_pharmacy_ids,
            visibility__in=COMMUNITY_LEVELS, # Use the constant you already have
            slots__date__gte=today
        ).exclude(
            pk__in=ShiftSlotAssignment.objects.filter(
                user=user, cover_released_at__isnull=True,
            ).values('shift_id')
        ).distinct()


        community_shifts = filter_shift_opportunities(community_shifts, user)
        shifts_data = [_dashboard_worker_shift_box(shift, user) for shift in related_shifts[:12]]

        community_shifts_data = []
        for shift in community_shifts:
            slot = shift.slots.order_by('date').first()
            shift_date = slot.date if slot else None
            community_shifts_data.append({
                'id': shift.id,
                'pharmacy_name': "Community",
                'date': shift_date,
            })

        invoices_qs = Invoice.objects.filter(user=user)
        if requested_pharmacy_id is not None:
            invoices_qs = invoices_qs.filter(pharmacy_id=requested_pharmacy_id)
        extras = _dashboard_payload_extras(
            shifts_qs=related_shifts,
            confirmed_qs=confirmed_shifts,
            community_qs=community_shifts,
            invoices_qs=invoices_qs,
            selected_pharmacy=selected_pharmacy,
            today=today,
            now=now,
            open_qs=recommended_qs,
            all_qs=related_shifts,
            dashboard_role="pharmacist",
            user=user,
        )

        data = {
            "user": user_serializer.data,
            "message": "Welcome Pharmacist!",
            "upcoming_shifts_count": related_shifts.count(),
            "confirmed_shifts_count": confirmed_shifts.count(),
            "community_shifts_count": community_shifts.count(),
            "shifts": shifts_data,
            "recommended_shifts": [_dashboard_worker_shift_box(shift, user, recommended=True) for shift in recommended_shifts],
            "community_shifts": community_shifts_data,
            **extras,
        }
        return Response(data)


class OtherStaffDashboard(APIView):
    permission_classes = [IsAuthenticated, IsOtherstaff]

    def get(self, request):
        user = request.user
        user_serializer = UserProfileSerializer(user)
        today = date.today()
        now = timezone.now().time()
        requested_pharmacy_id = _parse_dashboard_pharmacy_id(request)
        workspace = _parse_dashboard_workspace(request)
        member_pharmacy_ids = list(Membership.objects.filter(
            user=user, is_active=True
        ).values_list('pharmacy_id', flat=True))
        if workspace == "platform":
            platform_scope = Shift.objects.filter(
                visibility="PLATFORM",
                role_needed__in=_shift_roles_visible_to_user(user),
            ).filter(_future_shift_filter(today, now)).distinct()
            public_shifts = _public_platform_shifts(today, now, user).filter(role_needed__in=_shift_roles_visible_to_user(user))
            related_shifts = _worker_related_shifts(user, platform_scope, today, now)
            confirmed_shifts = _user_confirmed_platform_shifts(user, today, now)
            recommendation_candidates = public_shifts.exclude(id__in=related_shifts.values("id"))
            recommended_shifts = find_availability_matched_shifts(user, recommendation_candidates, limit=6)
            recommended_qs = Shift.objects.filter(id__in=[shift.id for shift in recommended_shifts])
            invoices_qs = Invoice.objects.filter(user=user, pharmacy__isnull=True)
            extras = _dashboard_payload_extras(
                shifts_qs=related_shifts,
                confirmed_qs=confirmed_shifts,
                community_qs=public_shifts,
                invoices_qs=invoices_qs,
                selected_pharmacy=None,
                today=today,
                now=now,
                open_qs=recommended_qs,
                all_qs=related_shifts,
                dashboard_role="otherstaff",
                user=user,
            )
            data = {
                "user": user_serializer.data,
                "message": f"Welcome {other_staff_role_label(getattr(getattr(user, 'otherstaffonboarding', None), 'role_type', None))}!",
                "upcoming_shifts_count": related_shifts.count(),
                "confirmed_shifts_count": confirmed_shifts.count(),
                "community_shifts_count": public_shifts.count(),
                "shifts": [_dashboard_worker_shift_box(shift, user) for shift in related_shifts[:12]],
                "recommended_shifts": [_dashboard_worker_shift_box(shift, user, recommended=True) for shift in recommended_shifts],
                "community_shifts": [_dashboard_shift_box(shift) for shift in public_shifts[:12]],
                **extras,
            }
            return Response(data)
        if requested_pharmacy_id is not None:
            if requested_pharmacy_id not in member_pharmacy_ids:
                raise PermissionDenied("You do not have access to this pharmacy.")
            member_pharmacy_ids = [requested_pharmacy_id]
        selected_pharmacy = Pharmacy.objects.filter(id=requested_pharmacy_id).first() if requested_pharmacy_id else None

        visible_shifts = _worker_visible_pharmacy_shifts(user, member_pharmacy_ids)
        related_shifts = _worker_related_shifts(user, visible_shifts, today, now)
        open_shifts = _open_active_shifts(visible_shifts, today, now).exclude(id__in=related_shifts.values("id"))
        recommended_shifts = find_availability_matched_shifts(user, open_shifts, limit=6)
        recommended_qs = Shift.objects.filter(id__in=[shift.id for shift in recommended_shifts])
        confirmed_shifts = _with_confirmed_assignment(Shift.objects.filter(pharmacy_id__in=member_pharmacy_ids), user=user)

        community_shifts = Shift.objects.filter(
            pharmacy_id__in=member_pharmacy_ids,
            visibility__in=COMMUNITY_LEVELS, # Use the constant you already have
            slots__date__gte=today
        ).exclude(
            pk__in=ShiftSlotAssignment.objects.filter(
                user=user, cover_released_at__isnull=True,
            ).values('shift_id')
        ).distinct()

        community_shifts = filter_shift_opportunities(community_shifts, user)
        shifts_data = [_dashboard_worker_shift_box(shift, user) for shift in related_shifts[:12]]

        community_shifts_data = []
        for shift in community_shifts:
            slot = shift.slots.order_by('date').first()
            shift_date = slot.date if slot else None
            community_shifts_data.append({
                'id': shift.id,
                'pharmacy_name': "Community",
                'date': shift_date,
            })

        invoices_qs = Invoice.objects.filter(user=user)
        if requested_pharmacy_id is not None:
            invoices_qs = invoices_qs.filter(pharmacy_id=requested_pharmacy_id)
        extras = _dashboard_payload_extras(
            shifts_qs=related_shifts,
            confirmed_qs=confirmed_shifts,
            community_qs=community_shifts,
            invoices_qs=invoices_qs,
            selected_pharmacy=selected_pharmacy,
            today=today,
            now=now,
            open_qs=recommended_qs,
            all_qs=related_shifts,
            dashboard_role="otherstaff",
            user=user,
        )

        data = {
            "user": user_serializer.data,
            "message": f"Welcome {other_staff_role_label(getattr(getattr(user, 'otherstaffonboarding', None), 'role_type', None))}!",
            "upcoming_shifts_count": related_shifts.count(),
            "confirmed_shifts_count": confirmed_shifts.count(),
            "community_shifts_count": community_shifts.count(),
            "shifts": shifts_data,
            "recommended_shifts": [_dashboard_worker_shift_box(shift, user, recommended=True) for shift in recommended_shifts],
            "community_shifts": community_shifts_data,
            **extras,
        }
        return Response(data)


class ExplorerDashboard(APIView):
    permission_classes = [IsAuthenticated, IsExplorer]

    def get(self, request):
        user = request.user
        user_serializer = UserProfileSerializer(user)
        today = date.today()
        now = timezone.now().time()

        platform_scope = Shift.objects.filter(
            visibility="PLATFORM",
            role_needed__in=_shift_roles_visible_to_user(user),
        ).filter(_future_shift_filter(today, now)).distinct()
        public_shifts = _public_platform_shifts(today, now, user).filter(
            role_needed__in=_shift_roles_visible_to_user(user)
        )
        related_shifts = _worker_related_shifts(user, platform_scope, today, now)
        confirmed_shifts = _user_confirmed_platform_shifts(user, today, now)
        recommendation_candidates = public_shifts.exclude(id__in=related_shifts.values("id"))
        recommended_shifts = find_availability_matched_shifts(
            user, recommendation_candidates, limit=6
        )
        recommended_qs = Shift.objects.filter(
            id__in=[shift.id for shift in recommended_shifts]
        )

        extras = _dashboard_payload_extras(
            shifts_qs=related_shifts,
            confirmed_qs=confirmed_shifts,
            community_qs=public_shifts,
            invoices_qs=Invoice.objects.none(),
            selected_pharmacy=None,
            today=today,
            now=now,
            open_qs=recommended_qs,
            all_qs=related_shifts,
            dashboard_role="explorer",
            user=user,
        )
        return Response({
            "user": user_serializer.data,
            "message": "Explore pharmacy opportunities, availability and your next step.",
            "upcoming_shifts_count": related_shifts.count(),
            "confirmed_shifts_count": confirmed_shifts.count(),
            "community_shifts_count": public_shifts.count(),
            "shifts": [
                _dashboard_worker_shift_box(shift, user)
                for shift in related_shifts[:12]
            ],
            "recommended_shifts": [
                _dashboard_worker_shift_box(shift, user, recommended=True)
                for shift in recommended_shifts
            ],
            "community_shifts": [
                _dashboard_shift_box(shift)
                for shift in public_shifts[:12]
            ],
            **extras,
        })
