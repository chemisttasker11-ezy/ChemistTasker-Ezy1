"""Retain roster history while a linked vacancy follows internal or M1 cover."""
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from shifts.assignment import guard_roster_assignment
from shifts.engagement import staff_assignment_defaults
from shifts.models import ShiftSlotAssignment
from workforce.leave_service import leave_for_assignment
from workforce.leave_staffing import assignment_interval, assignment_allows_internal_cover
from workforce.models import RosterActionAudit, RosterCoverVacancy, RosterPeriod, WorkforceLeaveRequest
from workforce.roster.slot_locking import locked_roster_slots


def serialize_vacancy(vacancy):
    return {
        'id': vacancy.pk, 'shift_id': vacancy.shift_id, 'slot_id': vacancy.slot_id,
        'assignment_id': vacancy.original_assignment_id, 'work_date': str(vacancy.work_date),
        'status': vacancy.status, 'audience': vacancy.audience,
        'filled_assignment_id': vacancy.filled_assignment_id,
        'requires_republish': bool(vacancy.slot.unpublished_at),
    }


def _snapshot(assignment):
    start, end = assignment_interval(assignment)
    return {
        'assignment_id': assignment.pk, 'worker_id': assignment.user_id,
        'shift_id': assignment.shift_id, 'slot_id': assignment.slot_id,
        'start_at': start.isoformat(), 'end_at': end.isoformat(),
        'roster_period_id': assignment.slot.roster_period_id,
        'unit_rate': str(assignment.unit_rate) if assignment.unit_rate is not None else None,
        'rate_reason': assignment.rate_reason,
        'engagement_terms_snapshot': assignment.engagement_terms_snapshot,
        'engagement_kind': assignment.engagement_kind,
        'settlement_channel': assignment.settlement_channel,
        'payment_preference_snapshot': assignment.payment_preference_snapshot,
        'employment_type': assignment.shift.employment_type,
        'slot_rate': str(assignment.slot.rate) if assignment.slot.rate is not None else None,
    }


def _require_editable(assignment):
    from datetime import timedelta
    day = assignment.slot_date or assignment.slot.date
    period = RosterPeriod.objects.filter(pharmacy_id=assignment.shift.pharmacy_id,
                                        week_start=day - timedelta(days=day.weekday())).first()
    if period and (period.status == RosterPeriod.Status.ARCHIVED or
                   (period.status == RosterPeriod.Status.PUBLISHED and not assignment.slot.unpublished_at)):
        raise ValidationError('Unpublish this shift or its roster week before opening cover, then republish the change.')


def _open_locked(assignment, actor, *, visibility=None, fixed_rate=None, expected_start_at=None,
                 expected_end_at=None, expected_worker_id=None, expected_pharmacy_id=None,
                 expected_role=None, escalation_region=None):
    if ((expected_pharmacy_id is not None and assignment.shift.pharmacy_id != expected_pharmacy_id)
            or (expected_role is not None and assignment.shift.role_needed != expected_role)):
        raise ValidationError('The roster assignment changed since review. Refresh before opening cover.')
    if expected_worker_id is not None and assignment.user_id != expected_worker_id:
        raise ValidationError('The requesting worker is no longer assigned to this occurrence.')
    existing = RosterCoverVacancy.objects.select_for_update().filter(original_assignment=assignment).first()
    if existing:
        if existing.status != RosterCoverVacancy.Status.OPEN:
            raise ValidationError('This vacancy is already filled. Review the booking before requesting more cover.')
        if visibility and existing.audience != visibility:
            if existing.audience != 'FULL_PART_TIME':
                raise ValidationError('This vacancy is already open. Change its audience through the posted shift workflow.')
            _require_editable(assignment)
            _validate_review(assignment, expected_start_at, expected_end_at)
            from shifts.roster_cover import prepare_roster_cover
            prepare_roster_cover(assignment.shift, assignment.slot, visibility=visibility, fixed_rate=fixed_rate,
                                 escalation_region=escalation_region)
            existing.audience = visibility
            existing.save(update_fields=['audience'])
            RosterActionAudit.objects.create(
                pharmacy=assignment.shift.pharmacy, shift_assignment=assignment,
                action_type=RosterActionAudit.ActionType.COVER_REQUESTED, performed_by=actor,
                details={'vacancy_id': existing.pk, 'audience': visibility, 'opened_outside': True},
            )
        elif visibility and expected_worker_id is not None:
            # A replay is safe only for the same reviewed outside-cover terms.
            start, end = assignment_interval(assignment)
            if expected_start_at != start.isoformat() or expected_end_at != end.isoformat():
                raise ValidationError('The shift changed since review. Refresh before opening cover.')
            if assignment.shift.role_needed == 'PHARMACIST':
                from shifts.posting import normalize_money_value
                from rest_framework.exceptions import ValidationError as ApiValidationError
                try:
                    rate = normalize_money_value(fixed_rate, field_name='fixed_rate', slot_index=1)
                except ApiValidationError as exc:
                    raise ValidationError(str(exc.detail)) from exc
                if rate != assignment.shift.fixed_rate:
                    raise ValidationError('Cover is already prepared at a different rate. Review the posted shift.')
            if visibility == 'REGION' and (not isinstance(escalation_region, str)
                    or escalation_region.strip().lower() != assignment.shift.escalation_region):
                raise ValidationError('Cover is already prepared for a different region. Review the posted shift.')
        return existing
    # This service owns the period/worker/shift/slot transaction. Never run the
    # booking guard from an unlocked HTTP preflight (PostgreSQL requires a TX).
    guard_roster_assignment(shift=assignment.shift, slot=assignment.slot, slot_date=assignment.slot_date or assignment.slot.date)
    if not assignment_allows_internal_cover(assignment):
        raise ValidationError('Only a current internal roster assignment can open a cover vacancy. Use the booking workflow for booked work.')
    if not assignment.is_rostered:
        raise ValidationError('Select an internal roster assignment.')
    _require_editable(assignment)
    _validate_review(assignment, expected_start_at, expected_end_at)
    if assignment.slot.is_recurring or assignment.shift.slots.count() != 1:
        raise ValidationError('Open cover from an individual roster occurrence; a recurring or multi-slot post needs occurrence-specific review.')
    snapshot = _snapshot(assignment)
    leave = leave_for_assignment(assignment)
    if leave and leave.status != WorkforceLeaveRequest.Status.APPROVED:
        leave = None
    if visibility:
        from shifts.roster_cover import prepare_roster_cover
        prepare_roster_cover(assignment.shift, assignment.slot, visibility=visibility, fixed_rate=fixed_rate,
                                 escalation_region=escalation_region)
    else:
        assignment.shift.is_roster_container = True
        assignment.shift.visibility = 'FULL_PART_TIME'
        assignment.shift.dedicated_user = None
        assignment.shift.save()
    # Keep the same worker, Shift, Slot, rate and settlement snapshot. Only its
    # current-staffing marker changes; payroll freeze guards still run here.
    assignment.cover_released_at = timezone.now()
    assignment.save(update_fields=['cover_released_at'])
    vacancy = RosterCoverVacancy.objects.create(
        original_assignment=assignment, shift=assignment.shift, slot=assignment.slot,
        work_date=assignment.slot_date or assignment.slot.date, leave=leave,
        audience=visibility or 'FULL_PART_TIME', original_terms=snapshot, opened_by=actor,
    )
    RosterActionAudit.objects.create(
        pharmacy=assignment.shift.pharmacy, shift_assignment=assignment,
        action_type=RosterActionAudit.ActionType.WORKER_RELEASED, performed_by=actor,
        target_user=assignment.user, details={'vacancy_id': vacancy.pk, 'original_terms': snapshot,
                                           'audience': vacancy.audience},
    )
    return vacancy


def _validate_review(assignment, expected_start_at, expected_end_at):
    start, end = assignment_interval(assignment)
    if start <= timezone.now():
        raise ValidationError('This work has started. Contact the manager; an existing work record cannot be reopened as a future vacancy.')
    if ((expected_start_at is not None and expected_start_at != start.isoformat())
            or (expected_end_at is not None and expected_end_at != end.isoformat())):
        raise ValidationError('The shift changed since review. Refresh before opening cover.')


def open_roster_cover(actor, assignment_id, **options):
    initial = ShiftSlotAssignment.objects.only('shift_id').filter(pk=assignment_id).first()
    if initial is None:
        raise ValidationError('Roster assignment not found.')
    with locked_roster_slots(initial.shift_id, actor) as (_shift, _slots, assignments, _periods, _workers):
        assignment = next((row for row in assignments if row.pk == assignment_id), None)
        if assignment is None:
            raise ValidationError('The roster changed. Refresh before opening cover.')
        return _open_locked(assignment, actor, **options)


def fill_internal_roster_cover(actor, assignment_id, replacement, *, expected_worker_id=None):
    initial = ShiftSlotAssignment.objects.only('shift_id').filter(pk=assignment_id).first()
    if initial is None:
        raise ValidationError('Roster assignment not found.')
    with locked_roster_slots(initial.shift_id, actor, extra_worker_ids=[replacement.pk]) as (_shift, _slots, assignments, _periods, _workers):
        assignment = next((row for row in assignments if row.pk == assignment_id), None)
        if assignment is None or replacement.pk == assignment.user_id:
            raise ValidationError('Choose another eligible member of this pharmacy.')
        from workforce.roster.worker_actions import validate_worker_replacement_eligibility
        from workforce.roster.assignment_rates import refresh_assignment_rate
        from memberships.models import Membership, PHARMACY_STAFF_EMPLOYMENT_TYPES
        if not Membership.objects.filter(user=replacement, pharmacy=assignment.shift.pharmacy,
                is_active=True, status=Membership.Status.ACCEPTED,
                employment_type__in=PHARMACY_STAFF_EMPLOYMENT_TYPES).exclude(role='CONTACT').exists():
            raise ValidationError('Outside cover must use the posted offer and payment workflow.')
        validate_worker_replacement_eligibility(
            assignment.shift.pharmacy, replacement, assignment.slot_date or assignment.slot.date,
            assignment.slot.start_time, assignment.slot.end_time, assignment.shift.role_needed,
        )
        vacancy = _open_locked(assignment, actor, expected_worker_id=expected_worker_id)
        if vacancy.audience != 'FULL_PART_TIME' or not assignment.shift.is_roster_container:
            raise ValidationError('This vacancy is already posted. Use its existing booking workflow.')
        defaults = staff_assignment_defaults(user=replacement, pharmacy=assignment.shift.pharmacy, work_date=vacancy.work_date)
        row = ShiftSlotAssignment.objects.create(
            shift=assignment.shift, slot=assignment.slot, slot_date=vacancy.work_date,
            user=replacement, is_rostered=True, **defaults,
        )
        refresh_assignment_rate(row)
        complete_vacancy(row)
        return row


def complete_vacancy(assignment):
    """Called inside the assignment transaction, including canonical M1 fulfillment."""
    if assignment.cover_released_at:
        return
    vacancy = RosterCoverVacancy.objects.select_for_update().filter(
        shift_id=assignment.shift_id, slot_id=assignment.slot_id,
        work_date=assignment.slot_date or assignment.slot.date, status=RosterCoverVacancy.Status.OPEN,
    ).first()
    if not vacancy:
        return
    if vacancy.audience != 'FULL_PART_TIME' and not assignment.source_offer_id:
        raise ValidationError('Outside cover must be booked by the canonical offer/payment workflow.')
    vacancy.status = RosterCoverVacancy.Status.FILLED
    vacancy.filled_assignment = assignment
    vacancy.filled_at = timezone.now()
    vacancy.filled_terms = {**_snapshot(assignment), 'source_offer_id': assignment.source_offer_id}
    vacancy.save(update_fields=['status', 'filled_assignment', 'filled_at', 'filled_terms'])
    RosterActionAudit.objects.create(
        pharmacy_id=assignment.shift.pharmacy_id, shift_assignment=assignment,
        action_type=RosterActionAudit.ActionType.COVER_APPROVED, performed_by=vacancy.opened_by,
        target_user=assignment.user, details={'vacancy_id': vacancy.pk,
            'original_assignment_id': vacancy.original_assignment_id, 'filled_terms': vacancy.filled_terms,
            'source_offer_id': assignment.source_offer_id},
    )


def assignment_cover_removed(assignment):
    """Project an already-authorized assignment deletion; make no cancellation decision."""
    vacancy = RosterCoverVacancy.objects.select_for_update().filter(filled_assignment=assignment).first()
    if not vacancy:
        return
    vacancy.status = RosterCoverVacancy.Status.OPEN
    vacancy.filled_assignment = None
    vacancy.filled_at = None
    vacancy.save(update_fields=['status', 'filled_assignment', 'filled_at'])
    RosterActionAudit.objects.create(
        pharmacy_id=assignment.shift.pharmacy_id, action_type=RosterActionAudit.ActionType.WORKER_RELEASED,
        target_user=assignment.user, details={'vacancy_id': vacancy.pk,
            'reason': 'Confirmed cover assignment removed by its owning workflow',
            'filled_terms': vacancy.filled_terms},
    )


def publish_cover_vacancies(slot_ids):
    from shifts.roster_cover import publish_prepared_roster_cover
    vacancies = RosterCoverVacancy.objects.filter(
        slot_id__in=slot_ids, status=RosterCoverVacancy.Status.OPEN,
    ).exclude(audience='FULL_PART_TIME').select_related('shift', 'slot')
    for vacancy in vacancies:
        publish_prepared_roster_cover(vacancy.shift, vacancy.slot)
