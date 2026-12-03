from __future__ import annotations

from datetime import date, datetime, time, timedelta
from decimal import Decimal, ROUND_HALF_UP

from django.core.exceptions import ValidationError
from django.db.models import Q
from django.db.models.functions import Coalesce
from django.utils import timezone

from memberships.models import FAVORITE_STAFF_EMPLOYMENT_TYPES, Membership, PHARMACY_STAFF_EMPLOYMENT_TYPES
from organizations.chains import active_owner_chains_for_pharmacy
from shifts.access import staff_membership_can_claim_role
from onboarding.models import OtherStaffOnboarding, PharmacistOnboarding

PAYMENT_TFN = "TFN"
PAYMENT_ABN = "ABN"
SETTLEMENT_PAYROLL = "PAYROLL"
SETTLEMENT_TIMESHEET_ONLY = "TIMESHEET_ONLY"
SETTLEMENT_INVOICE = "INVOICE"
KIND_STAFF_EMPLOYMENT = "STAFF_EMPLOYMENT"
KIND_SHIFT_EMPLOYMENT = "SHIFT_EMPLOYMENT"
KIND_INDEPENDENT_CONTRACTOR = "INDEPENDENT_CONTRACTOR"


def worker_onboarding(user):
    if str(getattr(user, "role", "") or "").upper() == "PHARMACIST":
        return PharmacistOnboarding.objects.filter(user=user).first()
    return OtherStaffOnboarding.objects.filter(user=user).first()


def direct_pharmacy_staff_membership(*, user, pharmacy):
    return Membership.objects.filter(
        user=user,
        pharmacy=pharmacy,
        is_active=True,
        status=Membership.Status.ACCEPTED,
        employment_type__in=PHARMACY_STAFF_EMPLOYMENT_TYPES,
    ).first()


def outside_booking_source(user, pharmacy):
    memberships = Membership.objects.filter(
        user=user, is_active=True, status=Membership.Status.ACCEPTED,
    )
    if memberships.filter(pharmacy=pharmacy, employment_type__in=FAVORITE_STAFF_EMPLOYMENT_TYPES).exists():
        return "FAVOURITE"
    staff = memberships.filter(employment_type__in=PHARMACY_STAFF_EMPLOYMENT_TYPES)
    if staff.filter(pharmacy__chains__in=active_owner_chains_for_pharmacy(pharmacy)).exists():
        return "CHAIN"
    if pharmacy.organization_id and staff.filter(pharmacy__organization_id=pharmacy.organization_id).exists():
        return "ORGANISATION"
    return "PUBLIC"


def assignment_allows_arrival_stamp(assignment, *, is_direct_staff):
    """Optional personal phone evidence belongs to locum bookings, not staff attendance.

    M1 marks its confirmed outside assignments is_rostered=True too; that flag
    alone does not identify an internal staff roster booking.
    """
    from shifts.models import ShiftOffer

    terms = assignment.engagement_terms_snapshot or {}
    if (is_direct_staff or assignment.shift.employment_type != 'LOCUM'
            or assignment.engagement_kind == KIND_STAFF_EMPLOYMENT
            or terms.get('booking_source') == 'STAFF'
            or getattr(assignment, 'cover_released_at', None) is not None
            or assignment.slot.unpublished_at is not None):
        return False
    if assignment.source_offer_id:
        return (assignment.source_offer.status == ShiftOffer.Status.ACCEPTED
                and (not assignment.shift.is_roster_container
                     or terms.get('booking_source') in ('PUBLIC', 'FAVOURITE', 'CHAIN', 'ORGANISATION')))
    # Keep existing confirmed non-roster locum records usable, without treating
    # a source-less staff roster row as a paid outside booking.
    return not assignment.is_rostered and not assignment.shift.is_roster_container


ACCEPTED_TERMS_FIELDS = (
    "payment_preference_snapshot", "settlement_channel", "engagement_kind",
    "engagement_terms_snapshot", "engagement_terms_accepted_at", "unit_rate", "rate_reason",
)


def keep_accepted_terms(defaults, *, slot, slot_date):
    """Re-rostering the same worker keeps the engagement terms (and agreed rate) that worker already accepted."""
    from shifts.models import ShiftSlotAssignment
    # Lock the occurrence (unfiltered by acceptance) so a concurrent acceptance commits first and is seen here;
    # the caller's transaction keeps the lock through its write. Order: slot -> assignment, as acceptance ends.
    current = ShiftSlotAssignment.objects.select_for_update(of=("self",)).filter(
        slot=slot, slot_date=slot_date, cover_released_at__isnull=True,
    ).values_list("user_id", "engagement_terms_accepted_at").first()
    user_id = getattr(defaults["user"], "pk", defaults["user"])
    if current and current[0] == user_id and current[1] is not None:
        return {key: value for key, value in defaults.items() if key not in ACCEPTED_TERMS_FIELDS}
    return defaults


def staff_assignment_defaults(*, user, pharmacy, work_date, allow_invited=False):
    """Build the immutable payroll snapshot for a direct pharmacy-staff roster assignment."""
    if isinstance(work_date, str):
        work_date = date.fromisoformat(work_date)

    membership = direct_pharmacy_staff_membership(user=user, pharmacy=pharmacy)
    if not membership and allow_invited:
        invite = Membership.objects.filter(Membership.roster_invite_filter(), user=user, pharmacy=pharmacy).first()
        if invite:
            return {
                "payment_preference_snapshot": PAYMENT_TFN,
                "settlement_channel": SETTLEMENT_TIMESHEET_ONLY,
                "engagement_kind": KIND_STAFF_EMPLOYMENT,
                "engagement_terms_snapshot": {"draft_invite_membership_id": invite.pk},
                "engagement_terms_accepted_at": None,
            }
    if not membership:
        raise ValidationError({
            "user": (
                "Only direct full-time, part-time or casual pharmacy staff can be assigned "
                "through roster tools. Locum, Shift Hero and external workers must use the "
                "offer acceptance flow so engagement/payment terms are recorded."
            )
        })

    if not getattr(pharmacy, "use_chemisttasker_payroll", False):
        snapshot = {
            "version": 1,
            "booking_source": "STAFF",
            "engagement_kind": KIND_STAFF_EMPLOYMENT,
            "settlement_channel": SETTLEMENT_TIMESHEET_ONLY,
            "payment_preference": PAYMENT_TFN,
            "membership_id": membership.id,
            "employment_type": membership.employment_type,
            "role": membership.role,
            "payroll_enabled": False,
            "notice": (
                "ChemistTasker Payroll is disabled for this pharmacy. The assignment remains "
                "in roster, attendance and timesheets without requiring ChemistTasker pay rates."
            ),
        }
        return {
            "payment_preference_snapshot": PAYMENT_TFN,
            "settlement_channel": SETTLEMENT_TIMESHEET_ONLY,
            "engagement_kind": KIND_STAFF_EMPLOYMENT,
            "engagement_terms_snapshot": snapshot,
            "engagement_terms_accepted_at": None,
        }

    validate_tfn_payroll_profile(user)

    from workforce.models import EmploymentEngagement

    engagement = (
        EmploymentEngagement.objects.filter(
            membership=membership,
            effective_from__lte=work_date,
        )
        .filter(Q(effective_to__isnull=True) | Q(effective_to__gte=work_date))
        .order_by("-effective_from", "-id")
        .first()
    )
    if not engagement:
        raise ValidationError({
            "employment_engagement": (
                f"No dated EmploymentEngagement covers {work_date}. "
                "Create the employee terms before rostering this worker."
            )
        })

    snapshot = {
        "version": 1,
        "booking_source": "STAFF",
        "engagement_kind": KIND_STAFF_EMPLOYMENT,
        "settlement_channel": SETTLEMENT_PAYROLL,
        "payment_preference": PAYMENT_TFN,
        "membership_id": membership.id,
        "employment_engagement_public_id": str(engagement.public_id),
        "effective_from": str(engagement.effective_from),
        "effective_to": str(engagement.effective_to) if engagement.effective_to else None,
        "employment_type": engagement.employment_type,
        "role": engagement.role,
        "pay_basis": engagement.pay_basis,
        "award_code": engagement.award_code,
        "award_classification": engagement.award_classification,
        "rates": {
            "weekday": str(engagement.rate_weekday),
            "saturday": str(engagement.rate_saturday),
            "sunday": str(engagement.rate_sunday),
            "public_holiday": str(engagement.rate_public_holiday),
            "early_morning": str(engagement.rate_early_morning) if engagement.early_morning_applicable and engagement.rate_early_morning is not None else None,
            "late_night": str(engagement.rate_late_night) if engagement.late_night_applicable and engagement.rate_late_night is not None else None,
        },
    }
    return {
        "payment_preference_snapshot": PAYMENT_TFN,
        "settlement_channel": SETTLEMENT_PAYROLL,
        "engagement_kind": KIND_STAFF_EMPLOYMENT,
        "engagement_terms_snapshot": snapshot,
        "engagement_terms_accepted_at": None,
    }


def _format_abn(value):
    raw = "".join(ch for ch in str(value or "") if ch.isdigit())
    return f"{raw[:2]} {raw[2:5]} {raw[5:8]} {raw[8:]}" if len(raw) == 11 else raw


def _money(value):
    if value in (None, ""):
        return None
    return str(Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def _tfn_payroll_status(onboarding):
    missing = []
    if not getattr(onboarding, "tfn_number", None):
        missing.append("tfn")
    if not getattr(onboarding, "super_fund_name", None):
        missing.append("super_fund_name")
    if not getattr(onboarding, "super_usi", None):
        missing.append("super_usi")
    if not getattr(onboarding, "super_member_number", None):
        missing.append("super_member_number")
    return {
        "ready": not missing,
        "missing_fields": missing,
        "tfn_present": bool(getattr(onboarding, "tfn_number", None)),
        "super": {
            "fund_name": getattr(onboarding, "super_fund_name", None),
            "usi": getattr(onboarding, "super_usi", None),
            "member_number_present": bool(getattr(onboarding, "super_member_number", None)),
        },
    }


def _abn_invoice_status(onboarding):
    missing = []
    if not getattr(onboarding, "abn", None):
        missing.append("abn")
    if not getattr(onboarding, "abn_verified", False):
        missing.append("abn_verified")
    if not getattr(onboarding, "abn_entity_confirmed", False):
        missing.append("abn_entity_confirmed")
    return {
        "ready": not missing,
        "missing_fields": missing,
    }


def worker_payment_profile_status(user):
    """Return a safe payment-path readiness summary without exposing secret identifiers."""
    onboarding = worker_onboarding(user)
    if not onboarding:
        return {
            "onboarding_complete": False,
            "payment_preference": None,
            "status": "ONBOARDING_INCOMPLETE",
            "payroll_ready": False,
            "invoice_ready": False,
            "missing_fields": ["onboarding", "payment_preference"],
        }

    preference = str(getattr(onboarding, "payment_preference", "") or "").strip().upper()
    if preference == PAYMENT_TFN:
        readiness = _tfn_payroll_status(onboarding)
        return {
            "onboarding_complete": True,
            "payment_preference": PAYMENT_TFN,
            "status": "READY" if readiness["ready"] else "TFN_SETUP_INCOMPLETE",
            "payroll_ready": readiness["ready"],
            "invoice_ready": False,
            "missing_fields": list(readiness["missing_fields"]),
        }

    if preference == PAYMENT_ABN:
        readiness = _abn_invoice_status(onboarding)
        return {
            "onboarding_complete": True,
            "payment_preference": PAYMENT_ABN,
            "status": "READY" if readiness["ready"] else "ABN_SETUP_INCOMPLETE",
            "payroll_ready": False,
            "invoice_ready": readiness["ready"],
            "missing_fields": list(readiness["missing_fields"]),
        }

    return {
        "onboarding_complete": True,
        "payment_preference": None,
        "status": "PAYMENT_PREFERENCE_REQUIRED",
        "payroll_ready": False,
        "invoice_ready": False,
        "missing_fields": ["payment_preference"],
    }


def validate_tfn_payroll_profile(user):
    onboarding = worker_onboarding(user)
    if not onboarding:
        raise ValidationError({"payment_profile": "Complete worker onboarding before creating payroll employment terms."})
    if str(onboarding.payment_preference or "").upper() != PAYMENT_TFN:
        raise ValidationError({
            "payment_preference": "Employee/payroll engagements require the TFN pathway. ABN service work is settled through invoicing."
        })
    status = _tfn_payroll_status(onboarding)
    labels = {
        "tfn": "TFN is required for payroll.",
        "super_fund_name": "Super fund name is required for payroll.",
        "super_usi": "Super fund USI is required for payroll.",
        "super_member_number": "Super member number is required for payroll.",
    }
    if status["missing_fields"]:
        raise ValidationError({key: labels[key] for key in status["missing_fields"]})
    return onboarding


def _external_payment_profile(user):
    onboarding = worker_onboarding(user)
    if not onboarding:
        raise ValidationError({"payment_profile": "Complete worker onboarding before accepting this external shift."})
    pref = str(onboarding.payment_preference or "").upper()
    if pref not in {PAYMENT_TFN, PAYMENT_ABN}:
        raise ValidationError({"payment_preference": "Select TFN or ABN in onboarding before accepting this shift."})
    if pref == PAYMENT_ABN:
        readiness = _abn_invoice_status(onboarding)
        labels = {
            "abn": "ABN is required for invoice settlement.",
            "abn_verified": "ABN must be verified before invoice settlement.",
            "abn_entity_confirmed": "Confirm the ABN entity before invoice settlement.",
        }
        if readiness["missing_fields"]:
            raise ValidationError({
                key: labels[key]
                for key in readiness["missing_fields"]
            })
    return onboarding, pref


def open_posted_occurrences(shift, rows, *, now=None):
    """Return future unbooked occurrences; share the same filter at offer and acceptance."""
    from organizations.timezone import get_pharmacy_timezone

    now = now if now is not None else timezone.now()
    zone = get_pharmacy_timezone(shift.pharmacy)
    assigned = set(shift.slot_assignments.filter(cover_released_at__isnull=True).values_list('slot_id', Coalesce('slot_date', 'slot__date')))
    return [
        row for row in rows
        if row['slot'].unpublished_at is None
        and datetime.combine(row['date'], row['start_time'], zone) > now
        and (row['slot'].pk, row['date']) not in assigned
    ]


def offer_occurrence_terms(shift, offer=None):
    if offer and offer.slot_id:
        if not shift.is_roster_container and offer.status == 'PENDING':
            from shifts.pricing import expand_shift_slots
            from organizations.timezone import get_pharmacy_timezone

            work_date = offer.offered_slot_date or offer.slot.date
            # An explicit occurrence may have disappeared from a recurrence,
            # or started, since the offer was created. Do not freeze it.
            if not any(row['slot'].pk == offer.slot_id and row['date'] == work_date
                       for row in expand_shift_slots(shift)):
                return []
            zone = get_pharmacy_timezone(shift.pharmacy)
            if datetime.combine(work_date, offer.offered_start_time or offer.slot.start_time, zone) <= timezone.now():
                return []
        return [{
            "slot_id": offer.slot_id,
            "date": str(offer.offered_slot_date or offer.slot.date),
            "start_time": str(offer.offered_start_time or offer.slot.start_time),
            "end_time": str(offer.offered_end_time or offer.slot.end_time),
            # The scalar is unpaid minutes only; paid scheduled breaks must
            # never reduce the base agreed pay or be reconstructed later.
            "unpaid_break_minutes": int(offer.slot.planned_break_minutes or 0),
            "agreed_rate": str(
                offer.offered_rate
                if offer.offered_rate is not None
                else (getattr(offer.slot, "rate", None) if offer.slot_id else None)
                or getattr(shift, "fixed_rate", None)
            ) if (
                offer.offered_rate is not None
                or (offer.slot_id and getattr(offer.slot, "rate", None) is not None)
                or getattr(shift, "fixed_rate", None) is not None
            ) else None,
        }]
    from shifts.pricing import expand_shift_slots

    rows = expand_shift_slots(shift)
    if offer and not shift.is_roster_container:
        rows = open_posted_occurrences(shift, rows)
    return [{
        "slot_id": row['slot'].pk,
        "date": str(row['date']),
        "start_time": str(row['start_time']),
        "end_time": str(row['end_time']),
        "unpaid_break_minutes": int(row['slot'].planned_break_minutes or 0),
        "agreed_rate": _money(row['slot'].rate if row['slot'].rate is not None else shift.fixed_rate),
    } for row in rows]



def _parse_time(value):
    if isinstance(value, time):
        return value
    raw = str(value or "").strip()
    for fmt, length in (("%H:%M:%S", 8), ("%H:%M", 5)):
        try:
            return datetime.strptime(raw[:length], fmt).time()
        except ValueError:
            continue
    raise ValidationError({"shift_time": f"Invalid shift time: {value}"})


def _other_staff_classification(onboarding, role):
    role = str(role or "").upper()
    onboard_role = str(getattr(onboarding, "role_type", "") or "").upper()
    if onboard_role and onboard_role != role:
        raise ValidationError({
            "role": (
                f"This worker onboarded to the public platform as {onboard_role.replace('_', ' ').title()} "
                f"and cannot accept a {role.replace('_', ' ').title()} shift."
            )
        })
    if role in {"ASSISTANT", "TECHNICIAN"}:
        return str(getattr(onboarding, "classification_level", "") or "").upper()
    if role == "INTERN":
        return str(getattr(onboarding, "intern_half", "") or "").upper()
    if role == "STUDENT":
        return str(getattr(onboarding, "student_year", "") or "").upper()
    return ""


def _segment_rate_key(day_type, clock_time):
    if day_type == "public_holiday":
        return ("public_holiday", "all_day")
    if day_type == "weekday":
        if clock_time < time(7, 0):
            return None
        if clock_time < time(8, 0):
            return ("weekday", "early_07_08")
        if clock_time < time(19, 0):
            return ("weekday", "daytime_08_19")
        if clock_time < time(21, 0):
            return ("weekday", "evening_19_21")
        return ("weekday", "late_21_24")
    if day_type == "saturday":
        if clock_time < time(7, 0):
            return None
        if clock_time < time(8, 0):
            return ("saturday", "early_07_08")
        if clock_time < time(18, 0):
            return ("saturday", "daytime_08_18")
        if clock_time < time(21, 0):
            return ("saturday", "evening_18_21")
        return ("saturday", "late_21_24")
    if clock_time < time(7, 0) or clock_time >= time(21, 0):
        return ("sunday", "outside_07_21")
    return ("sunday", "daytime_07_21")


def _award_floor_for_occurrence(award_snapshot, occurrence, pharmacy):
    # Legal public-holiday scope is owned by shifts.holidays, not the Award
    # minimum-rate calculator or its state-only legacy get_day_type wrapper.
    from shifts.holidays import day_type as classify_day, holiday_boundaries, resolve_public_holiday

    work_date = date.fromisoformat(str(occurrence["date"]))
    start_time = _parse_time(occurrence["start_time"])
    end_time = _parse_time(occurrence["end_time"])
    start_dt = datetime.combine(work_date, start_time)
    end_dt = datetime.combine(work_date, end_time)
    if end_dt <= start_dt:
        end_dt += timedelta(days=1)

    if end_dt - start_dt > timedelta(hours=12):
        return {
            "rate": None,
            "review_required": True,
            "review_reason": "Shift exceeds 12 hours and needs overtime review before ChemistTasker Payroll can process it.",
            "segments": [],
        }

    schedule = award_snapshot["schedule"]
    state = getattr(pharmacy, "state", "") or ""
    region = getattr(pharmacy, "public_holiday_region", "") or ""
    segments = []
    total_hours = Decimal("0")
    total_pay = Decimal("0")
    holiday_review_reason = None
    holiday_blocks_payroll = False
    cursor = start_dt

    while cursor < end_dt:
        day_end = datetime.combine(cursor.date() + timedelta(days=1), time.min)
        segment_end_limit = min(end_dt, day_end)
        holiday = resolve_public_holiday(
            cursor.date(), state, region, at_time=cursor.time(),
        )
        # The statewide floor still applies; an unresolved local date only
        # flags payroll review, it never removes the Award minimum.
        if holiday.needs_review and holiday_review_reason is None:
            holiday_review_reason = (
                "Verify the posting pharmacy's public-holiday district "
                "and regional substitution; statewide minimum applied: " + holiday.status
            )
        holiday_blocks_payroll |= holiday.blocks_payroll
        day_type = classify_day(cursor.date(), holiday)

        if day_type == "weekday":
            boundary_times = [time(7, 0), time(8, 0), time(19, 0), time(21, 0)]
        elif day_type == "saturday":
            boundary_times = [time(7, 0), time(8, 0), time(18, 0), time(21, 0)]
        elif day_type == "sunday":
            boundary_times = [time(7, 0), time(21, 0)]
        else:
            boundary_times = []

        # Region-scoped part-day boundaries (e.g. NSW 12:00/17:00,
        # Queensland 18:00 Christmas Eve) must split the Award floor.
        boundaries = [segment_end_limit]
        for boundary_time in (*boundary_times, *holiday_boundaries(cursor.date(), state, region)):
            boundary = datetime.combine(cursor.date(), boundary_time)
            if cursor < boundary < segment_end_limit:
                boundaries.append(boundary)
        next_boundary = min(boundaries)

        rate_key = _segment_rate_key(day_type, cursor.time())
        if rate_key is None:
            return {
                "rate": None,
                "review_required": True,
                "review_reason": (
                    "This occurrence includes hours before 7:00 am on a weekday/Saturday. "
                    "Overtime must be reviewed before ChemistTasker Payroll can process it."
                ),
                "segments": segments,
            }

        rate = Decimal(str(schedule[rate_key[0]][rate_key[1]]))
        hours = Decimal(str((next_boundary - cursor).total_seconds())) / Decimal("3600")
        line_total = rate * hours
        total_hours += hours
        total_pay += line_total
        segment = {
            "date": str(cursor.date()),
            "start_time": cursor.time().strftime("%H:%M:%S"),
            "end_time": next_boundary.time().strftime("%H:%M:%S"),
            "day_type": day_type,
            "rate_key": rate_key[1],
            "rate": _money(rate),
            "hours": _money(hours),
            "line_total": _money(line_total),
        }
        # Preserve provenance for holidays and unresolved local dates.
        if holiday.needs_review or holiday.scope != "NONE":
            segment.update({
                "holiday_scope": holiday.scope,
                "holiday_status": holiday.status,
                "holiday_source": holiday.source,
                "holiday_region": holiday.region,
            })
        segments.append(segment)
        cursor = next_boundary

    if total_hours <= 0:
        raise ValidationError({"shift_time": "Shift duration must be greater than zero."})
    return {
        "rate": _money(total_pay / total_hours),
        "review_required": holiday_review_reason is not None,
        "payroll_blocked": holiday_blocks_payroll,
        "review_reason": holiday_review_reason,
        "segments": segments,
    }


def _build_tfn_award_terms(*, shift, onboarding, occurrences):
    from workforce.award_rates import resolve_award_schedule

    role = str(shift.role_needed or "").upper()
    classification = "PHARMACIST" if role == "PHARMACIST" else _other_staff_classification(onboarding, role)
    if not classification:
        raise ValidationError({
            "award_classification": "Complete the worker's public-platform Award classification before accepting this TFN shift."
        })

    bonus = Decimal(str(getattr(shift, "owner_adjusted_rate", None) or "0"))
    if role == "PHARMACIST":
        bonus = Decimal("0")

    routed_occurrences = []
    payroll_review_required = False
    review_reasons = []
    first_award_snapshot = None

    for occurrence in occurrences:
        work_date = date.fromisoformat(str(occurrence["date"]))
        award_snapshot = resolve_award_schedule(
            role=role,
            classification=classification,
            employment_type="CASUAL",
            date_of_birth=getattr(onboarding, "date_of_birth", None),
            as_of=work_date,
        )
        if first_award_snapshot is None:
            first_award_snapshot = award_snapshot

        floor = _award_floor_for_occurrence(award_snapshot, occurrence, shift.pharmacy)
        posted_rate = (
            Decimal(str(occurrence.get("agreed_rate")))
            if occurrence.get("agreed_rate") not in (None, "")
            else None
        )
        routed = dict(occurrence)
        routed["posted_rate"] = _money(posted_rate)
        routed["award_classification"] = classification
        routed["award_floor_rate"] = floor["rate"]
        routed["award_floor_segments"] = floor["segments"]
        routed["owner_bonus"] = _money(bonus)
        routed["award_review_required"] = floor["review_required"]
        routed["award_review_reason"] = floor["review_reason"]

        if floor.get("payroll_blocked", floor["review_required"]):
            payroll_review_required = True
            if floor["review_reason"] and floor["review_reason"] not in review_reasons:
                review_reasons.append(floor["review_reason"])
        if floor["rate"] is None:
            if posted_rate is None:
                raise ValidationError({"agreed_rate": "The final agreed hourly rate must be recorded before accepting this shift."})
            routed["agreed_rate"] = _money(posted_rate)
        else:
            floor_rate = Decimal(str(floor["rate"]))
            if role == "PHARMACIST":
                if posted_rate is None:
                    raise ValidationError({"agreed_rate": "A final agreed pharmacist hourly rate is required before accepting the shift."})
                if posted_rate <= floor_rate:
                    raise ValidationError({
                        "agreed_rate": (
                            "Marketplace TFN pharmacist shifts are above-Award engagements. "
                            f"The agreed rate must be above the applicable casual Pharmacist Award floor of {floor_rate:.2f}/hr."
                        )
                    })
                routed["agreed_rate"] = _money(posted_rate)
            else:
                minimum_with_bonus = floor_rate + bonus
                routed["minimum_with_bonus"] = _money(minimum_with_bonus)
                routed["agreed_rate"] = _money(max(posted_rate or Decimal("0"), minimum_with_bonus))

        routed_occurrences.append(routed)

    return {
        "classification": classification,
        "pay_basis": "ABOVE_AWARD" if role == "PHARMACIST" else ("AWARD_PLUS_BONUS" if bonus > 0 else "AWARD_OR_HIGHER"),
        "owner_bonus": _money(bonus),
        "award_floor": first_award_snapshot,
        "occurrences": routed_occurrences,
        "payroll_review_required": payroll_review_required,
        "payroll_review_reasons": review_reasons,
    }

def resolve_commercial_occurrences(*, shift, user, offer, occurrences, frozen=False):
    """Freeze the actual provider/negotiated rate using the canonical calculator."""
    from shifts.commercial_rates import is_locum_pharmacist, validate_commercial_rate
    from rest_framework.exceptions import ValidationError as ApiValidationError
    if not is_locum_pharmacist(shift):
        return occurrences
    from datetime import date, time
    from types import SimpleNamespace
    from shifts.pricing import get_locked_rate_for_slot

    resolved = []
    for occurrence in occurrences:
        row = dict(occurrence)
        rate = row.get('agreed_rate')
        offered_rate = getattr(offer, 'offered_rate', None) if not frozen else None
        reason = None
        if offered_rate is not None:
            rate = offered_rate
        elif rate is None or (not frozen and shift.rate_type == 'PHARMACIST_PROVIDED'):
            slot = SimpleNamespace(date=date.fromisoformat(row['date']),
                start_time=time.fromisoformat(row['start_time']),
                end_time=time.fromisoformat(row['end_time']), rate=rate)
            rate, reason = get_locked_rate_for_slot(slot, shift, user)
            if reason.get('error'):
                raise ApiValidationError({'agreed_rate': 'Review the pharmacist rates before accepting this work. ' + reason['error']})
        validate_commercial_rate(rate, shift=shift, required=True, reason=reason)
        row['agreed_rate'] = str(Decimal(str(rate)).quantize(Decimal('0.01')))
        resolved.append(row)
    return resolved


def validate_accepted_shift_commercial_rates(offer):
    """Reject an unconfirmed low-rate booking before any platform charge.

    Worker consent already froze the offered rate. A later edit to their rate
    preferences must not change that accepted amount during checkout.
    """
    from shifts.commercial_rates import is_locum_pharmacist
    from shifts.occurrences import accepted_occurrence_pairs
    if not is_locum_pharmacist(offer.shift) or offer.engagement_kind == KIND_STAFF_EMPLOYMENT:
        return
    pairs = accepted_occurrence_pairs(offer)
    occurrences = (offer.engagement_terms_snapshot or {}).get('occurrences') or []
    if occurrences:
        occurrences = [row for row in occurrences if not pairs or (str(row.get('slot_id')), str(row.get('date'))) in pairs]
        resolve_commercial_occurrences(shift=offer.shift, user=offer.user, offer=offer,
                                       occurrences=occurrences, frozen=True)
    else:
        resolve_commercial_occurrences(shift=offer.shift, user=offer.user, offer=offer,
                                       occurrences=offer_occurrence_terms(offer.shift, offer))


def build_shift_engagement_terms(*, shift, user, offer=None, agreed_occurrences=None):
    from shifts.requirement_evidence import requirement_terms
    requested_conditions = requirement_terms(offer)
    staff_membership = direct_pharmacy_staff_membership(user=user, pharmacy=shift.pharmacy)
    # Completed cover supplies its canonical assignment occurrence and agreed
    # rate. It still passes every commercial/Award check below; later provider
    # defaults must not replace the manager's recorded assignment rate.
    occurrences = (offer_occurrence_terms(shift, offer) if agreed_occurrences is None
                   else [dict(row) for row in agreed_occurrences])
    pharmacy = shift.pharmacy

    if staff_membership:
        membership_role = str(staff_membership.role or "").upper()
        shift_role = str(shift.role_needed or "").upper()
        if not staff_membership_can_claim_role(staff_membership, shift_role):
            raise ValidationError({
                "role": (
                    f"This worker is a {membership_role.replace('_', ' ').title()} member of the pharmacy "
                    f"and cannot be directly allocated to a {shift_role.replace('_', ' ').title()} shift."
                )
            })

        payroll_enabled = bool(getattr(pharmacy, "use_chemisttasker_payroll", False))
        engagement_public_ids = []
        routed_occurrences = []
        for occurrence in occurrences:
            routed = {**occurrence, "agreed_rate": None}
            if payroll_enabled:
                assignment_defaults = staff_assignment_defaults(
                    user=user,
                    pharmacy=pharmacy,
                    work_date=occurrence["date"],
                )
                engagement_snapshot = assignment_defaults["engagement_terms_snapshot"]
                engagement_public_id = engagement_snapshot.get("employment_engagement_public_id")
                routed["employment_engagement_public_id"] = engagement_public_id
                if engagement_public_id and engagement_public_id not in engagement_public_ids:
                    engagement_public_ids.append(engagement_public_id)
            routed_occurrences.append(routed)

        return {
            "version": 1,
            "booking_source": "STAFF",
            **requested_conditions,
            "acceptance_required": False,
            "engagement_kind": KIND_STAFF_EMPLOYMENT,
            "settlement_channel": SETTLEMENT_PAYROLL if payroll_enabled else SETTLEMENT_TIMESHEET_ONLY,
            "payment_preference": PAYMENT_TFN,
            "membership_id": staff_membership.id,
            "pharmacy_id": pharmacy.id,
            "pharmacy_name": pharmacy.name,
            "worker_id": user.id,
            "worker_name": user.get_full_name() or user.email,
            "role": shift.role_needed,
            "occurrences": routed_occurrences,
            "employment_engagement_public_ids": engagement_public_ids,
            "payroll_enabled": payroll_enabled,
            "notice": (
                "Existing pharmacy staff employment uses the dated EmploymentEngagement covering each offered occurrence."
                if payroll_enabled
                else
                "ChemistTasker Payroll is disabled. This shift remains available in roster, attendance and timesheets for the pharmacy's own payroll process."
            ),
        }

    from billing.recruitment_policy import is_purchased_slotless_recruitment
    if is_purchased_slotless_recruitment(shift):
        from shifts.recruitment_terms import build_purchased_recruitment_terms
        return build_purchased_recruitment_terms(shift=shift, user=user, offer=offer,
            conditions=requested_conditions, booking_source=outside_booking_source(user, pharmacy),
            pharmacy_abn=_format_abn(getattr(pharmacy, 'abn', None)))

    onboarding, pref = _external_payment_profile(user)
    from shifts.commercial_rates import commercial_rate_policy, is_locum_pharmacist
    occurrences = resolve_commercial_occurrences(
        shift=shift, user=user, offer=offer, occurrences=occurrences,
        frozen=agreed_occurrences is not None,
    )
    posted_pref = str(getattr(shift, "payment_preference", "") or "").upper()
    if posted_pref in {PAYMENT_TFN, PAYMENT_ABN} and posted_pref != pref:
        raise ValidationError({
            "payment_preference": f"This shift is posted for {posted_pref} settlement, but the worker onboarding profile is {pref}. The pathways must match before acceptance."
        })

    base = {
        "version": 1,
        **requested_conditions,
        "acceptance_required": True,
        "pharmacy_id": pharmacy.id,
        "pharmacy_name": pharmacy.name,
        "pharmacy_abn": _format_abn(getattr(pharmacy, "abn", None)),
        "worker_id": user.id,
        "worker_name": user.get_full_name() or user.email,
        "role": shift.role_needed,
        "shift_id": shift.id,
        "source_visibility": shift.visibility,
        "booking_source": outside_booking_source(user, pharmacy),
        "occurrences": occurrences,
        **({'commercial_rate_policy': commercial_rate_policy()} if is_locum_pharmacist(shift) else {}),
        "accepted_at": None,
        "accepted_by_user_id": None,
        "legal_review_notice": "This electronic terms record captures the agreed shift details and routing; it is not a substitute for legal advice about employee/contractor classification.",
    }
    if offer is not None and shift.employment_type == 'LOCUM' and not shift.is_roster_container:
        from shifts.cancellation_policy import cancellation_terms
        base['cancellation_policy'] = cancellation_terms()

    if pref == PAYMENT_TFN:
        payroll_enabled = bool(getattr(pharmacy, "use_chemisttasker_payroll", False))
        award_terms = _build_tfn_award_terms(
            shift=shift,
            onboarding=onboarding,
            occurrences=occurrences,
        )
        profile_status = _tfn_payroll_status(onboarding)
        payroll_ready = bool(
            payroll_enabled
            and profile_status["ready"]
            and not award_terms["payroll_review_required"]
        )
        deferred_reasons = list(profile_status["missing_fields"])
        if award_terms["payroll_review_required"]:
            deferred_reasons.append("award_overtime_review")

        return {
            **base,
            "engagement_kind": KIND_SHIFT_EMPLOYMENT,
            "settlement_channel": SETTLEMENT_PAYROLL if payroll_ready else SETTLEMENT_TIMESHEET_ONLY,
            "payment_preference": PAYMENT_TFN,
            "payroll_enabled": payroll_enabled,
            "payroll_requested": payroll_enabled,
            "payroll_setup_status": "READY" if payroll_ready else ("DEFERRED" if payroll_enabled else "NOT_USED"),
            "payroll_target_settlement_channel": SETTLEMENT_PAYROLL if payroll_enabled else None,
            "payroll_missing_fields": deferred_reasons,
            "payroll_activation_required": bool(payroll_enabled and not payroll_ready),
            "employment_type": "CASUAL",
            "casual_agreement": {
                "employment_type": "CASUAL",
                "award_code": "MA000012",
                "classification": award_terms["classification"],
                "pay_basis": award_terms["pay_basis"],
                "payroll_may_be_activated_after_acceptance": True,
            },
            "award_code": "MA000012",
            "award_classification": award_terms["classification"],
            "pay_basis": award_terms["pay_basis"],
            "award_floor": award_terms["award_floor"],
            "owner_bonus": award_terms["owner_bonus"],
            "occurrences": award_terms["occurrences"],
            "award_payroll_review_required": award_terms["payroll_review_required"],
            "award_payroll_review_reasons": award_terms["payroll_review_reasons"],
            "super": profile_status["super"],
            "facilitator_notice": (
                "ChemistTasker facilitates the connection and records the agreed shift terms. "
                "The casual employment engagement for this shift is between the pharmacy/employer and the worker."
            ),
            "relationship_notice": (
                "ChemistTasker Payroll is available for this pharmacy. TFN/super setup may be completed after shift acceptance; "
                "until it is complete the assignment remains rostered and timesheet-only and is not released to ChemistTasker Payroll."
                if payroll_enabled and not payroll_ready
                else (
                    "The parties intend this shift to be a casual employee engagement settled through ChemistTasker Payroll. "
                    "Applicable Award/NES, tax withholding and superannuation obligations are not displaced by these terms."
                    if payroll_enabled
                    else
                    "The parties intend this shift to be a casual employee engagement. ChemistTasker records the agreed shift and timesheet, "
                    "while the pharmacy processes payroll in its own system. ChemistTasker facilitates the connection and is not the employer."
                )
            ),
            "payroll_setup_notice": (
                "Payroll details are deferred. Assignment is not blocked; complete TFN/super details later and activate payroll for this accepted offer."
                if payroll_enabled and not payroll_ready
                else None
            ),
        }

    return {
        **base,
        "engagement_kind": KIND_INDEPENDENT_CONTRACTOR,
        "settlement_channel": SETTLEMENT_INVOICE,
        "payment_preference": PAYMENT_ABN,
        "provider_abn": _format_abn(onboarding.abn),
        "provider_entity_name": getattr(onboarding, "abn_entity_name", None),
        "gst_registered": bool(getattr(onboarding, "gst_registered", False) or getattr(onboarding, "abn_gst_registered", False)),
        "super_review_required": True,
        "super_payable_confirmed": False,
        "facilitator_notice": "ChemistTasker provides the technology that facilitates the connection and records the agreed shift terms. The services engagement is between the pharmacy/principal and the assignee/provider; ChemistTasker is not the employer or engaging principal for the shift.",
        "relationship_notice": "The parties confirm they intend an independent services engagement. An ABN or invoice does not by itself determine legal contractor status, and these terms do not waive workplace rights that apply by law.",
        "super_notice": "Invoice settlement does not by itself remove superannuation obligations. The pharmacy/principal must review whether super is payable for a labour-only contractor.",
        "invoice_notice": "The worked shift remains visible in roster and timesheet records, but settlement is routed to the existing ChemistTasker invoicing system rather than payroll.",
    }


def shift_engagement_terms_version(terms):
    """Stable fingerprint of server-built offer terms shown to the worker."""
    import hashlib
    import json

    return hashlib.sha256(json.dumps(terms, sort_keys=True, default=str).encode()).hexdigest()


def preview_worker_shift_pay(shift, terms):
    """Project the scheduled pay from the same dated rates reviewed for acceptance."""
    from organizations.timezone import get_booking_timezone
    from worker_finance.calculations import CalculationError, calculate_invoice, shift_hours

    occurrences = terms.get('occurrences') or []
    preference = terms.get('payment_preference')
    if (shift.employment_type != 'LOCUM' or terms.get('engagement_kind') == KIND_STAFF_EMPLOYMENT
            or preference not in (PAYMENT_ABN, PAYMENT_TFN) or not occurrences):
        return None

    gst_registered = preference == PAYMENT_ABN and terms.get('gst_registered') is True
    zone = get_booking_timezone(shift.pharmacy, terms)
    gst = total = Decimal('0.00')
    try:
        for row in occurrences:
            day = date.fromisoformat(row.get('date'))
            start = time.fromisoformat(row.get('start_time'))
            end = time.fromisoformat(row.get('end_time'))
            last_day = day + timedelta(days=1) if end <= start else day
            hours = shift_hours(datetime.combine(day, start, zone), datetime.combine(last_day, end, zone),
                                row.get('unpaid_break_minutes', 0))
            calculated = calculate_invoice([{
                'description': 'Scheduled work', 'quantity': str(hours), 'unit_price': row.get('agreed_rate'),
                'tax_code': 'GST' if gst_registered else 'OUT_OF_SCOPE',
            }], gst_registered=gst_registered)
            total += Decimal(calculated['payable'])
            gst += Decimal(calculated['gst'])
    except (CalculationError, ValueError, TypeError):
        return None
    return {'gst': str(gst), 'total': str(total), 'super_review_required': preference == PAYMENT_ABN,
            'super_percent': _money(getattr(shift, 'super_percent', None)) if preference == PAYMENT_TFN else None}


def require_acceptance_payload(*, terms, data):
    if not terms.get("acceptance_required"):
        return
    if data.get("engagement_terms_accepted") is not True:
        raise ValidationError({"engagement_terms_accepted": "Review and accept the shift engagement terms before confirming the shift."})
    if terms.get("engagement_kind") == KIND_INDEPENDENT_CONTRACTOR and data.get("independent_contractor_status_confirmed") is not True:
        raise ValidationError({"independent_contractor_status_confirmed": "Confirm the intended independent-contractor relationship separately from the ABN/payment selection."})


def freeze_accepted_terms(*, terms, user):
    now = timezone.now()
    return {**terms, "accepted_at": now.isoformat(), "accepted_by_user_id": user.id}, now
