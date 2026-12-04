"""Shared roster eligibility and dated-interval validation."""
from datetime import datetime, timedelta

from django.apps import apps
from django.db.models import Q

from memberships.models import Membership
from shifts.models import ShiftSlotAssignment
from talent.models import PharmacyUnavailability, UserAvailability
from talent.availability_rules import dates_off_conflict
from talent.personal_calendar import personal_busy_conflict
from organizations.timezone import get_booking_timezone
from users.presentation import user_display_name


def work_interval(pharmacy, work_date, start_time, end_time, *, terms=None):
    tz = get_booking_timezone(pharmacy, terms)
    start = datetime.combine(work_date, start_time, tzinfo=tz)
    end = datetime.combine(work_date, end_time, tzinfo=tz)
    if end <= start:
        end += timedelta(days=1)
    return start, end


def worker_issues(pharmacy, worker, work_date, start_time, end_time, role, exclude_assignment_id=None, *,
                  allow_invited=False, _publication_assignment=None):
    """Validate planning/replacement eligibility; attendance has its own locum exception."""
    errors, warnings = [], []
    name = user_display_name(worker)

    def error(kind, message, **details):
        errors.append({"type": kind, "message": message, "user_id": worker.pk,
                       "date": str(work_date), **details})

    eligible = Q(is_active=True, status=Membership.Status.ACCEPTED)
    if allow_invited:
        eligible |= Membership.roster_invite_filter()
    memberships = list(Membership.objects.filter(eligible, user=worker, pharmacy=pharmacy).exclude(role="CONTACT"))
    if not worker.is_active or not memberships:
        error("INACTIVE_MEMBERSHIP", f"Worker {name} requires an active accepted membership at this pharmacy.")

    # Membership roles remain pharmacy-specific, while the canonical shift
    # access helper owns the product-wide Other Staff visibility matrix.
    roles = {m.role for m in memberships}
    matches = role in roles or getattr(worker, "role", "") == role
    if not matches and getattr(worker, "role", "") == "OTHER_STAFF":
        from shifts.access import _user_can_perform_shift_role
        matches = _user_can_perform_shift_role(worker, role)
    if not matches:
        error("ROLE_MISMATCH", f"Worker {name} role does not match required role {role}.", required_role=role)

    start, end = work_interval(pharmacy, work_date, start_time, end_time)
    from workforce.employment_lifecycle import uncovered_employment_date
    uncovered = uncovered_employment_date(memberships, start, end)
    if uncovered is not None:
        error("EMPLOYMENT_TERMS_EXPIRED", f"Worker {name} needs employment terms covering {uncovered}. "
              "Review or renew their dated terms before rostering or publishing this shift.",
              uncovered_date=str(uncovered))
    nearby = ShiftSlotAssignment.objects.filter(user=worker, cover_released_at__isnull=True).filter(
        Q(slot_date__range=(work_date - timedelta(days=2), work_date + timedelta(days=2)))
        | Q(slot_date__isnull=True, slot__date__range=(work_date - timedelta(days=2), work_date + timedelta(days=2)))
    ).exclude(pk=exclude_assignment_id).select_related("slot", "shift__pharmacy")
    for other in nearby:
        other_start, other_end = work_interval(other.shift.pharmacy, other.slot_date or other.slot.date,
                                               other.slot.start_time, other.slot.end_time,
                                               terms=other.engagement_terms_snapshot)
        if start < other_end and other_start < end:
            error("SHIFT_OVERLAP", f"Worker {name} has an overlapping shift at {other.shift.pharmacy.name}.",
                  conflicting_assignment_id=other.pk)

    if apps.is_installed("workforce"):
        from workforce.models import WorkforceLeaveRequest
        leave_start, leave_end = start, end
        if _publication_assignment is not None:
            # The current slot's local times must match the original review.
            # Its frozen site zone remains authoritative even after relocation.
            leave_start, leave_end = work_interval(pharmacy, work_date, start_time, end_time,
                                                  terms=_publication_assignment.engagement_terms_snapshot)
        overlaps = Q(start_at__lt=end, end_at__gt=start)
        if (leave_start, leave_end) != (start, end):
            overlaps |= Q(start_at__lt=leave_end, end_at__gt=leave_start)
        approved = WorkforceLeaveRequest.objects.filter(overlaps,
            user=worker,
            pharmacy=pharmacy,
            status=WorkforceLeaveRequest.Status.APPROVED,
        )
        if _publication_assignment is None:
            if approved.exists():
                error("APPROVED_LEAVE_CONFLICT", f"Worker {name} has approved leave overlapping this shift.")
        else:
            from workforce.leave_staffing import retained_leave_publication_proof
            approved_leaves = list(approved.order_by('pk'))
            if approved_leaves:
                proof = retained_leave_publication_proof(_publication_assignment, approved_leaves, leave_start, leave_end)
                if proof is None:
                    error("APPROVED_LEAVE_CONFLICT", f"Worker {name} has approved leave overlapping this shift.")
                else:
                    warnings.append({"type": "APPROVED_LEAVE_RETAINED", "date": str(work_date), "role": role,
                                     "message": f"Worker {name} is retained on approved leave, not counted as cover during that time.",
                                     **proof})

    availabilities = list(UserAvailability.objects.filter(user=worker).filter(
        Q(date__in=(work_date, work_date + timedelta(days=1))) | Q(is_recurring=True, date__lte=work_date)
    ))
    applicable = []
    for av in availabilities:
        if av.is_unavailable:
            continue
        if av.date == work_date or (av.is_recurring
                and (av.recurring_end_date is None or av.recurring_end_date >= work_date)
                and (work_date.weekday() + 1) % 7 in av.recurring_days):
            applicable.append(av)
    date_off = dates_off_conflict(availabilities, work_date, start_time, end_time)
    if date_off or (applicable and not any(av.is_all_day or (
        work_interval(pharmacy, work_date, av.start_time, av.end_time)[0] <= start
        and end <= work_interval(pharmacy, work_date, av.start_time, av.end_time)[1]
    ) for av in applicable)):
        warnings.append({"type": "AVAILABILITY_CONFLICT", "user_id": worker.pk, "date": str(work_date),
                         "message": (f"Worker {name} has marked a whole date off overlapping this shift."
                                     if date_off else f"Shift is outside worker {name}'s declared availability.")})

    # A negative preference wins over a positive recurring pattern for this
    # pharmacy only. It remains a planning warning, never approved leave or an
    # automatic cancellation/change to an existing roster assignment.
    for block in PharmacyUnavailability.objects.filter(
        user=worker, pharmacy=pharmacy,
        date__range=(work_date - timedelta(days=1), work_date + timedelta(days=1)),
    ):
        block_start, block_end = work_interval(pharmacy, block.date, block.start_time, block.end_time)
        if start < block_end and block_start < end:
            warnings.append({
                "type": "PHARMACY_UNAVAILABILITY", "user_id": worker.pk, "date": str(work_date),
                "message": f"Worker {name} has marked unavailable time at this pharmacy overlapping this shift.",
                "start_at": block_start.isoformat(), "end_at": block_end.isoformat(),
            })
    if personal_busy_conflict(worker.pk, start, end):
        warnings.append({"type": "AVAILABILITY_CONFLICT", "user_id": worker.pk, "date": str(work_date),
                         "message": f"Worker {name} is unavailable during this shift."})
    return errors, warnings


def publication_worker_issues(assignment, *, allow_invited=False):
    """Only publication of a persisted assignment can review a KEEP disposition."""
    return worker_issues(assignment.shift.pharmacy, assignment.user, assignment.slot_date or assignment.slot.date,
                         assignment.slot.start_time, assignment.slot.end_time, assignment.shift.role_needed,
                         exclude_assignment_id=assignment.pk, allow_invited=allow_invited,
                         _publication_assignment=assignment)
