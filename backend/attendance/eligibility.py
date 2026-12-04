"""Central attendance eligibility resolution service.

Evaluates whether a worker attempting to clock in at a pharmacy is authorized,
resolving the exact eligibility tier:
1. Confirmed Assignment: Scheduled ShiftSlotAssignment at target pharmacy.
   Rostered workers and confirmed marketplace locums clock normally (non-provisional).
   A confirmed assignment does not require permanent pharmacy membership.
2. Unscheduled Local Staff: Active, accepted employed staff (Full-Time, Part-Time,
   Casual) at the target pharmacy. Provisional (pending manager approval).
2b. Favourite emergency cover: an active accepted LOCUM or SHIFT_HERO favourite at the target
   pharmacy may clock in provisionally without an assignment, pending manager review.
3. Cross-Site Staff: Active, accepted employed staff at another pharmacy sharing
   the same owner chain (same owner or active Chain) or same organization.
   Provisional (pending manager approval). Records the source membership.
4. Unbooked locum cover (online live-QR clock-in only): a verified pharmacist account.
   Provisional (pending manager approval), no source membership.

Unauthorized attempts (inactive, pending, plain CONTACT favourites without an assignment,
unrelated staff, null-to-null owner/org matches, org-admin without membership)
are rejected. The service is strictly read-only and never auto-creates shifts
or memberships.
"""

from dataclasses import dataclass
from datetime import datetime, time, timedelta
from typing import Optional

from django.db.models import Q
from django.utils import timezone

from organizations.timezone import get_booking_timezone
from organizations.models import (
    Chain,
    Pharmacy,
)
from memberships.models import (
    FAVORITE_STAFF_EMPLOYMENT_TYPES,
    Membership,
    PHARMACY_STAFF_EMPLOYMENT_TYPES,
)
from shifts.models import (
    ShiftSlotAssignment,
)
from attendance.models import ProvisionalAttendance


class EligibilityType:
    CONFIRMED_ASSIGNMENT = "CONFIRMED_ASSIGNMENT"
    UNROSTERED_LOCAL = "UNROSTERED_LOCAL"
    CROSS_SITE_CHAIN = "CROSS_SITE_CHAIN"
    CROSS_SITE_ORG = "CROSS_SITE_ORG"
    FAVOURITE_COVER = "FAVOURITE_COVER"
    UNBOOKED_LOCUM_COVER = "UNBOOKED_LOCUM_COVER"
    REJECTED = "REJECTED"


@dataclass(frozen=True)
class AttendanceEligibilityResult:
    is_eligible: bool
    eligibility_type: str
    is_provisional: bool
    cover_type: Optional[str] = None
    assignment: Optional[ShiftSlotAssignment] = None
    source_membership: Optional[Membership] = None
    rejection_reason: Optional[str] = None

    def __bool__(self) -> bool:
        return self.is_eligible


def _is_staff_membership(membership: Membership) -> bool:
    """Return True if the membership represents active, accepted employed staff."""
    if not membership or not membership.is_active:
        return False
    if membership.status != Membership.Status.ACCEPTED:
        return False
    if membership.role == "CONTACT":
        return False
    return membership.employment_type in PHARMACY_STAFF_EMPLOYMENT_TYPES


def is_draft_roster_assignment(assignment: ShiftSlotAssignment) -> bool:
    """
    Check if an assignment belongs to an unpublished draft roster period.
    When an assignment has is_rostered=True, it is part of a planned roster.
    If the roster period for that pharmacy and week is in DRAFT status (or not published),
    it has not been published yet and cannot confer normal attendance eligibility.
    """
    if not getattr(assignment, "is_rostered", False):
        return False
    if getattr(getattr(assignment, "slot", None), "unpublished_at", None) is not None:
        return True

    slot_date = assignment.slot_date or getattr(assignment.slot, "date", None)
    if not slot_date:
        return False

    monday = slot_date - timedelta(days=slot_date.weekday())
    pharmacy = getattr(assignment.shift, "pharmacy", None) if assignment.shift else None
    if not pharmacy:
        return False

    try:
        from workforce.models import RosterPeriod
        draft_period = RosterPeriod.objects.filter(
            pharmacy=pharmacy,
            week_start=monday,
            status=RosterPeriod.Status.DRAFT,
        ).exists()
        if draft_period:
            return True

        period = RosterPeriod.objects.filter(
            pharmacy=pharmacy,
            week_start=monday,
        ).first()
        if period and period.status != RosterPeriod.Status.PUBLISHED:
            return True
    except Exception:
        pass

    return False


def _find_matching_assignment(
    user,
    pharmacy,
    target_time: datetime,
    assignment_id: Optional[int] = None,
    *,
    shift_id: Optional[int] = None,
) -> Optional[ShiftSlotAssignment]:
    """Find an assignment in its time window; a supplied shift must match uniquely."""
    base_qs = ShiftSlotAssignment.objects.filter(
        user=user,
        shift__pharmacy=pharmacy,
        cover_released_at__isnull=True,
    ).select_related("shift", "slot")

    if assignment_id is not None:
        # An explicit id only narrows the search; the event time must still fall in its shift window.
        base_qs = base_qs.filter(id=assignment_id)
    if shift_id is not None:
        base_qs = base_qs.filter(shift_id=shift_id)

    aware = timezone.is_aware(target_time)
    target_date = target_time.date()
    candidate_dates = [target_date + timedelta(days=offset) for offset in ((-2, -1, 0, 1) if aware else (-1, 0))]

    candidates = base_qs.filter(
        Q(slot_date__in=candidate_dates)
        | Q(slot_date__isnull=True, slot__date__in=candidate_dates)
    )

    matched = None
    for assignment in candidates:
        if is_draft_roster_assignment(assignment):
            continue

        slot = assignment.slot
        slot_date = assignment.slot_date or slot.date
        if not slot_date:
            continue

        start_time = slot.start_time or time(0, 0)
        end_time = slot.end_time or time(23, 59, 59)

        eval_local = target_time
        if aware:
            tz = get_booking_timezone(pharmacy, assignment.engagement_terms_snapshot)
            eval_local = target_time.astimezone(tz)
            start_dt = datetime.combine(slot_date, start_time, tzinfo=tz)
            if end_time <= start_time:
                end_dt = datetime.combine(slot_date + timedelta(days=1), end_time, tzinfo=tz)
            else:
                end_dt = datetime.combine(slot_date, end_time, tzinfo=tz)
        else:
            start_dt = datetime.combine(slot_date, start_time)
            if end_time <= start_time:
                end_dt = datetime.combine(slot_date + timedelta(days=1), end_time)
            else:
                end_dt = datetime.combine(slot_date, end_time)

        # Allow clock-in up to 2 hours before start and up to 2 hours after end
        window_start = start_dt - timedelta(hours=2)
        window_end = end_dt + timedelta(hours=2)

        if window_start <= eval_local <= window_end:
            if shift_id is None:
                return assignment
            if matched is not None:
                return None
            matched = assignment

    return matched


def resolve_attendance_eligibility(
    user,
    pharmacy: Pharmacy,
    target_time: Optional[datetime] = None,
    assignment_id: Optional[int] = None,
    allow_unbooked_cover: bool = False,
) -> AttendanceEligibilityResult:
    """
    Resolve attendance eligibility for a user at a given pharmacy.

    Strict Order of Precedence:
    1. Confirmed Assignment -> Eligible, non-provisional.
    2. Unscheduled Local Staff -> Eligible, provisional UNROSTERED_LOCAL.
    2b. Favourite-list locum / Shift Hero of this pharmacy covering an emergency -> Eligible, provisional
        FAVOURITE_COVER (pending owner review; paid by the worker's own invoice or TFN payroll preference).
    3. Cross-Site Staff under same owner chain -> Eligible, provisional CROSS_SITE_CHAIN.
    4. Cross-Site Staff under same organization -> Eligible, provisional CROSS_SITE_ORG.
    5. Only with allow_unbooked_cover (online live-QR clock-in): a verified PHARMACIST account
       (onboarding verification policy) -> Eligible, provisional UNBOOKED_LOCUM_COVER. An inactive,
       REJECTED or LEFT local membership blocks it.
    6. Rejection with reason.

    Negative Rules:
    - Never match on null owner or null organization.
    - Onboarding verification counts only for tier 5; never infer eligibility from org-admin roles
      or stored onboarding flags.
    - Plain contacts (role CONTACT) without an assignment are rejected.
    - Read-only evaluation; never creates shifts or memberships.
    """
    if user is None or pharmacy is None:
        return AttendanceEligibilityResult(
            is_eligible=False,
            eligibility_type=EligibilityType.REJECTED,
            is_provisional=False,
            rejection_reason="MISSING_USER_OR_PHARMACY",
        )

    eval_time = target_time or timezone.now()

    # -------------------------------------------------------------------------
    # Tier 1: Confirmed Assignment
    # -------------------------------------------------------------------------
    assignment = _find_matching_assignment(
        user=user,
        pharmacy=pharmacy,
        target_time=eval_time,
        assignment_id=assignment_id,
    )
    if assignment is not None:
        # Locums with a confirmed assignment clock normally without permanent membership
        local_membership = Membership.objects.filter(
            user=user,
            pharmacy=pharmacy,
        ).first()
        source_mem = local_membership if (local_membership and _is_staff_membership(local_membership)) else None
        return AttendanceEligibilityResult(
            is_eligible=True,
            eligibility_type=EligibilityType.CONFIRMED_ASSIGNMENT,
            is_provisional=False,
            assignment=assignment,
            source_membership=source_mem,
            cover_type=None,
        )

    # -------------------------------------------------------------------------
    # Tier 2: Unscheduled Local Staff
    # -------------------------------------------------------------------------
    local_membership = Membership.objects.filter(
        user=user,
        pharmacy=pharmacy,
    ).first()

    if local_membership is not None and _is_staff_membership(local_membership):
        return AttendanceEligibilityResult(
            is_eligible=True,
            eligibility_type=EligibilityType.UNROSTERED_LOCAL,
            is_provisional=True,
            cover_type=ProvisionalAttendance.CoverType.UNROSTERED_LOCAL,
            assignment=None,
            source_membership=local_membership,
        )

    # -------------------------------------------------------------------------
    # Tier 2b: Favourite-list emergency cover (owner decision 2026-10-04)
    # -------------------------------------------------------------------------
    if (
        local_membership is not None
        and local_membership.is_active
        and local_membership.status == Membership.Status.ACCEPTED
        and local_membership.role != "CONTACT"
        and local_membership.employment_type in FAVORITE_STAFF_EMPLOYMENT_TYPES
    ):
        return AttendanceEligibilityResult(
            is_eligible=True,
            eligibility_type=EligibilityType.FAVOURITE_COVER,
            is_provisional=True,
            cover_type=ProvisionalAttendance.CoverType.FAVOURITE_COVER,
            assignment=None,
            source_membership=local_membership,
        )

    # -------------------------------------------------------------------------
    # Tier 3: Cross-Site Staff (Same Owner Chain or Same Organization)
    # -------------------------------------------------------------------------
    remote_memberships = Membership.objects.filter(
        user=user,
        is_active=True,
        status=Membership.Status.ACCEPTED,
        employment_type__in=PHARMACY_STAFF_EMPLOYMENT_TYPES,
    ).exclude(role="CONTACT").exclude(pharmacy=pharmacy).select_related("pharmacy")

    # Tier 3A: Cross-Site Same Owner Chain
    for mem in remote_memberships:
        remote_pharmacy = mem.pharmacy
        if not remote_pharmacy:
            continue

        # Non-null same owner
        if (
            pharmacy.owner_id is not None
            and remote_pharmacy.owner_id is not None
            and pharmacy.owner_id == remote_pharmacy.owner_id
        ):
            return AttendanceEligibilityResult(
                is_eligible=True,
                eligibility_type=EligibilityType.CROSS_SITE_CHAIN,
                is_provisional=True,
                cover_type=ProvisionalAttendance.CoverType.CROSS_SITE_CHAIN,
                assignment=None,
                source_membership=mem,
            )

        # Or shared active Chain
        if (
            Chain.objects.filter(is_active=True, pharmacies=pharmacy)
            .filter(pharmacies=remote_pharmacy)
            .exists()
        ):
            return AttendanceEligibilityResult(
                is_eligible=True,
                eligibility_type=EligibilityType.CROSS_SITE_CHAIN,
                is_provisional=True,
                cover_type=ProvisionalAttendance.CoverType.CROSS_SITE_CHAIN,
                assignment=None,
                source_membership=mem,
            )

    # Tier 3B: Cross-Site Same Organization
    for mem in remote_memberships:
        remote_pharmacy = mem.pharmacy
        if not remote_pharmacy:
            continue

        # Non-null same organization
        if (
            pharmacy.organization_id is not None
            and remote_pharmacy.organization_id is not None
            and pharmacy.organization_id == remote_pharmacy.organization_id
        ):
            return AttendanceEligibilityResult(
                is_eligible=True,
                eligibility_type=EligibilityType.CROSS_SITE_ORG,
                is_provisional=True,
                cover_type=ProvisionalAttendance.CoverType.CROSS_SITE_ORG,
                assignment=None,
                source_membership=mem,
            )

    # -------------------------------------------------------------------------
    # Tier 5: Unbooked verified pharmacist cover (E8, E11; live QR only)
    # An inactive, REJECTED or LEFT local membership blocks it (owner decision).
    # -------------------------------------------------------------------------
    if (
        allow_unbooked_cover
        and user.is_active
        and getattr(user, "role", None) == "PHARMACIST"
        and not (
            local_membership is not None
            and (
                not local_membership.is_active
                or local_membership.status in (Membership.Status.REJECTED, Membership.Status.LEFT)
            )
        )
    ):
        from onboarding.models import PharmacistOnboarding
        from onboarding.verification.policy import evaluate

        profile = PharmacistOnboarding.objects.filter(user=user).first()
        if profile is not None and evaluate(profile)["verified"]:
            return AttendanceEligibilityResult(
                is_eligible=True,
                eligibility_type=EligibilityType.UNBOOKED_LOCUM_COVER,
                is_provisional=True,
                cover_type=ProvisionalAttendance.CoverType.UNBOOKED_LOCUM_COVER,
                assignment=None,
                source_membership=None,
            )

    # -------------------------------------------------------------------------
    # Rejections: Diagnose and report specific reason
    # -------------------------------------------------------------------------
    if local_membership is not None:
        if not local_membership.is_active:
            rejection_reason = "LOCAL_MEMBERSHIP_INACTIVE"
        elif local_membership.status == Membership.Status.PENDING:
            rejection_reason = "LOCAL_MEMBERSHIP_PENDING"
        elif local_membership.status in (Membership.Status.REJECTED, Membership.Status.LEFT):
            rejection_reason = f"LOCAL_MEMBERSHIP_{local_membership.status}"
        elif local_membership.role == "CONTACT":
            rejection_reason = "FAVORITE_CONTACT_WITHOUT_ASSIGNMENT"
        else:
            rejection_reason = "LOCAL_MEMBERSHIP_INELIGIBLE"
    elif remote_memberships.exists():
        rejection_reason = "REMOTE_MEMBERSHIP_NO_CHAIN_OR_ORG_MATCH"
    else:
        rejection_reason = "NO_ASSIGNMENT_OR_MEMBERSHIP"

    return AttendanceEligibilityResult(
        is_eligible=False,
        eligibility_type=EligibilityType.REJECTED,
        is_provisional=False,
        assignment=None,
        source_membership=None,
        cover_type=None,
        rejection_reason=rejection_reason,
    )
