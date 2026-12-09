"""Versioned consent for amendments to already confirmed posted work."""
from datetime import datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from uuid import uuid4

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.fields import CharField, IntegerField, TimeField

from organizations.access import user_can_manage_pharmacy
from organizations.timezone import get_booking_timezone, get_known_booking_timezone
from shifts.booking import ensure_worker_booking_available, lock_booking_workers, lock_offer_for_acceptance
from shifts.events import publish_active_shift_alert
from shifts.history import _protect_assignment_history
from shifts.models import ShiftOffer, ShiftSlot, ShiftSlotAssignment
from shifts.occurrences import uses_posted_booking_policy


def agreed_pay_estimate(assignment, terms):
    """Estimate base pay at the frozen hourly rate, not a payroll calculation.

    The plan's agreed rate stays fixed. Taxes, award adjustments, allowances,
    super and invoice GST are not calculated here. Do not invent a rate when
    the assignment has none. Planned breaks are excluded from the estimate.
    """
    if assignment.unit_rate is None or assignment.unit_rate <= 0:
        return None
    day = assignment.slot_date or assignment.slot.date
    start = TimeField().run_validation(terms['start_time'])
    end = TimeField().run_validation(terms['end_time'])
    start_at = datetime.combine(day, start)
    end_at = datetime.combine(day, end)
    if end_at <= start_at:
        end_at += timedelta(days=1)
    seconds = Decimal(str((end_at - start_at).total_seconds())) - Decimal(terms['break_minutes']) * 60
    if seconds <= 0:
        return None
    return str((assignment.unit_rate * seconds / Decimal(3600)).quantize(
        Decimal('0.01'), rounding=ROUND_HALF_UP,
    ))


def amendment_terms(assignment):
    slot = assignment.slot
    proposal = assignment.booking_amendment or {}
    current = (assignment.engagement_terms_snapshot or {}).get('agreed_booking_changes') or {}
    offer = assignment.source_offer
    state = {
        'occurrence_id': f'{slot.pk}:{assignment.slot_date or slot.date}',
        'start_time': current.get('start_time') or str((offer and offer.offered_start_time) or slot.start_time),
        'end_time': current.get('end_time') or str((offer and offer.offered_end_time) or slot.end_time),
        'break_minutes': current.get('break_minutes', slot.planned_break_minutes),
        'notes': current.get('notes', ''),
        'version': current.get('version', ''),
        'proposal': proposal if proposal and parse_datetime(proposal['expires_at']) > timezone.now() else None,
    }
    state['estimated_base_pay'] = agreed_pay_estimate(assignment, state)
    if state['proposal']:
        state['proposal'] = {
            **state['proposal'],
            'estimated_base_pay': agreed_pay_estimate(assignment, state['proposal']['terms']),
        }
    return state


def upcoming_booking_changes(shift, viewer):
    if shift.is_roster_container or not getattr(viewer, 'is_authenticated', False):
        return []
    manager = user_can_manage_pharmacy(viewer, shift.pharmacy)
    recent = timezone.now().date() - timedelta(days=1)
    candidates = shift.slot_assignments.filter(
        source_offer__status=ShiftOffer.Status.ACCEPTED,
        source_offer__engagement_terms_snapshot__has_key='booking_occurrence_ids',
    ).filter(Q(slot_date__gte=recent) | Q(slot_date__isnull=True, slot__date__gte=recent))
    if not manager:
        candidates = candidates.filter(user=viewer)
    rows = []
    for assignment in candidates.select_related('user', 'slot', 'source_offer').order_by('slot_date', 'pk'):
        terms = amendment_terms(assignment)
        day = assignment.slot_date or assignment.slot.date
        start = TimeField().run_validation(terms['start_time'])
        zone = get_booking_timezone(shift.pharmacy, assignment.engagement_terms_snapshot)
        if datetime.combine(day, start, zone) <= timezone.now():
            continue
        display_zone = get_known_booking_timezone(shift.pharmacy, assignment.engagement_terms_snapshot)
        rows.append({
            **terms, 'date': str(day),
            'display_timezone': display_zone.key if display_zone is not None else None,
            'assignment_id': assignment.pk, 'offer_id': assignment.source_offer_id,
            'worker_name': assignment.user.get_full_name() if manager else None,
            'timing_changes_allowed': (
                not assignment.slot.is_recurring and assignment.settlement_channel != 'PAYROLL'
                and not assignment.slot.roster_period_id
            ),
        })
    return rows


def _actor_side(offer, actor):
    if actor.pk == offer.user_id:
        return 'worker'
    if user_can_manage_pharmacy(actor, offer.shift.pharmacy):
        return 'manager'
    raise PermissionDenied()


def _locked_assignment(offer, actor, assignment_id):
    shift, offer = lock_offer_for_acceptance(offer, offer.user)
    side = _actor_side(offer, actor)
    if offer.status != ShiftOffer.Status.ACCEPTED or not uses_posted_booking_policy(offer):
        raise ValidationError({'detail': 'Choose a confirmed posted booking.'})
    lock_booking_workers([offer.user_id])
    slot_id = ShiftSlotAssignment.objects.filter(pk=assignment_id, source_offer=offer).values_list('slot_id', flat=True).first()
    if slot_id is None:
        raise NotFound()
    slot = ShiftSlot.objects.select_for_update().get(pk=slot_id, shift=shift)
    assignment = ShiftSlotAssignment.objects.select_for_update().filter(pk=assignment_id, source_offer=offer).first()
    if not assignment:
        raise NotFound()
    assignment.slot = slot
    return shift, offer, assignment, side


def _validate_new_terms(assignment, terms):
    slot, offer = assignment.slot, assignment.source_offer
    day = assignment.slot_date or slot.date
    zone = get_booking_timezone(offer.shift.pharmacy, assignment.engagement_terms_snapshot)
    now = timezone.now()
    old = amendment_terms(assignment)
    start = TimeField().run_validation(terms['start_time'])
    end = TimeField().run_validation(terms['end_time'])
    old_start = TimeField().run_validation(old['start_time'])
    start_at = datetime.combine(day, start, zone)
    end_at = datetime.combine(day, end, zone)
    if start == end or min(start_at, datetime.combine(day, old_start, zone)) <= now:
        raise ValidationError({'detail': 'The agreed and proposed start times must both be in the future.'})
    if end_at <= start_at:
        end_at += timedelta(days=1)
    if terms['break_minutes'] >= (end_at - start_at).total_seconds() / 60:
        raise ValidationError({'break_minutes': 'The break must be shorter than the shift.'})

    timing_changes = tuple(terms[key] for key in ('start_time', 'end_time', 'break_minutes')) != (
        TimeField().run_validation(old['start_time']).isoformat(),
        TimeField().run_validation(old['end_time']).isoformat(), old['break_minutes'],
    )
    if timing_changes:
        if slot.is_recurring or assignment.settlement_channel == 'PAYROLL' or slot.roster_period_id:
            raise ValidationError({'detail': 'This booking needs a roster or payroll review before changing hours or breaks.'})
        if slot.assignments.exclude(pk=assignment.pk).exists():
            raise ValidationError({'detail': 'This shift slot has other assignments.'})
        proposal = ShiftOffer(shift=offer.shift, user=offer.user, offered_start_time=start, offered_end_time=end,
                              engagement_terms_snapshot=assignment.engagement_terms_snapshot)
        ensure_worker_booking_available(proposal, [{'slot': slot, 'date': day}], excluding_assignment=assignment.pk)
    try:
        _protect_assignment_history(assignment)
    except DjangoValidationError as exc:
        raise ValidationError({'detail': str(exc.messages[0])}) from exc
    return min(start_at, datetime.combine(day, old_start, zone)), timing_changes


def _amendment_recipients(shift, offer, side):
    """Only the booked worker or currently authorized roster managers."""
    from shifts.notifications import shift_manager_recipients

    if side == 'worker':
        return [offer.user]
    return [user for user in shift_manager_recipients(shift)
            if user.pk != offer.user_id and user_can_manage_pharmacy(user, shift.pharmacy)]


def _publish_amendment(shift, offer, assignment, version, outcome, sides):
    users = [user for side in sides for user in _amendment_recipients(shift, offer, side)]
    publish_active_shift_alert(
        event_key=f'booking:{assignment.pk}:amendment:{version}:{outcome}',
        kind=f'amendment_{outcome}', users=users, shift=shift,
    )


@transaction.atomic
def propose_amendment(*, offer, actor, assignment_id, requested):
    shift, offer, assignment, side = _locked_assignment(offer, actor, assignment_id)
    old = amendment_terms(assignment)
    if not isinstance(requested, dict) or not requested or set(requested) - {'start_time', 'end_time', 'break_minutes', 'notes'}:
        raise ValidationError({'detail': 'Choose revised hours, breaks or notes. Date and role changes require a new post.'})
    terms = {
        'start_time': TimeField().run_validation(requested.get('start_time', old['start_time'])).isoformat(),
        'end_time': TimeField().run_validation(requested.get('end_time', old['end_time'])).isoformat(),
        'break_minutes': IntegerField(min_value=0, max_value=1439).run_validation(requested.get('break_minutes', old['break_minutes'])),
        'notes': CharField(max_length=1500, allow_blank=True).run_validation(requested.get('notes', old['notes'])),
    }
    expires_at, _ = _validate_new_terms(assignment, terms)
    # An identical retry from the same side must retain its version and expiry,
    # not create a fresh alert or invalidate a response already in flight.
    pending = old['proposal']
    if (pending and pending['proposed_by'] == side
            and pending['base_version'] == old['version'] and pending['terms'] == terms):
        return old
    assignment.booking_amendment = {
        'version': str(uuid4()),
        'base_version': old['version'],
        'proposed_by': side,
        'terms': terms,
        'expires_at': min(expires_at, timezone.now() + timedelta(hours=48)).isoformat(),
    }
    assignment.save(update_fields=['booking_amendment'])
    _publish_amendment(shift, offer, assignment, assignment.booking_amendment['version'],
                       'proposed', ('worker' if side == 'manager' else 'manager',))
    return amendment_terms(assignment)


@transaction.atomic
def decide_amendment(*, offer, actor, assignment_id, version, decision):
    shift, offer, assignment, side = _locked_assignment(offer, actor, assignment_id)
    current = amendment_terms(assignment)
    proposal = current['proposal']
    if not proposal or version != proposal['version'] or proposal['base_version'] != current['version']:
        raise ValidationError({'detail': 'The booking proposal changed. Review it again.'})
    if proposal['proposed_by'] == side:
        raise PermissionDenied('Only the other party can agree to these changes.')
    if decision not in ('accept', 'decline'):
        raise ValidationError({'decision': 'Choose accept or decline.'})
    updates = ['booking_amendment']
    if decision == 'accept':
        terms = proposal['terms']
        _, timing_changes = _validate_new_terms(assignment, terms)
        retired_plan = None
        if timing_changes:
            # A posted booking may have originated as an unassigned roster slot.
            # Its new mutually agreed break duration is authoritative; the old
            # optional schedule must not silently override or survive changed terms.
            if assignment.slot.planned_breaks:
                retired_plan = {'amendment_version': version, 'slot_id': assignment.slot_id,
                    'date': str(assignment.slot_date or assignment.slot.date),
                    'start_time': str(assignment.slot.start_time), 'end_time': str(assignment.slot.end_time),
                    'planned_breaks': assignment.slot.planned_breaks,
                    'planned_break_minutes': assignment.slot.planned_break_minutes}
                assignment.slot.planned_breaks = []
            assignment.slot.start_time = TimeField().run_validation(terms['start_time'])
            assignment.slot.end_time = TimeField().run_validation(terms['end_time'])
            assignment.slot.planned_break_minutes = terms['break_minutes']
            try:
                assignment.slot.save(update_fields=['start_time', 'end_time', 'planned_break_minutes'] +
                    (['planned_breaks'] if retired_plan else []))
            except DjangoValidationError as exc:
                raise ValidationError(getattr(exc, 'message_dict', {'detail': exc.messages})) from exc
            if offer.slot_id == assignment.slot_id:
                offer.offered_start_time = assignment.slot.start_time
                offer.offered_end_time = assignment.slot.end_time
                offer.save(update_fields=['offered_start_time', 'offered_end_time', 'updated_at'])
        snapshot = assignment.engagement_terms_snapshot or {}
        occurrence_rows = [{**row, 'start_time': terms['start_time'], 'end_time': terms['end_time']}
                           if f"{row.get('slot_id')}:{row.get('date')}" == current['occurrence_id'] else row
                           for row in snapshot.get('occurrences', [])]
        # Track when the actual reminder schedule was mutually agreed.
        # Notes-only and end/break-only amendments preserve the start schedule.
        reminder_schedule = snapshot.get('reminder_schedule')
        if TimeField().run_validation(terms['start_time']) != TimeField().run_validation(current['start_time']):
            reminder_schedule = {'version': version, 'confirmed_at': timezone.now().isoformat()}
        assignment.engagement_terms_snapshot = {
            **snapshot, 'agreed_booking_changes': {**terms, 'version': version},
            **({'retired_roster_break_plans': [*(snapshot.get('retired_roster_break_plans') or []), retired_plan]}
               if retired_plan else {}),
            **({'reminder_schedule': reminder_schedule} if reminder_schedule else {}),
            'occurrences': occurrence_rows,
        }
        updates.append('engagement_terms_snapshot')
    assignment.booking_amendment = {}
    assignment.save(update_fields=updates)
    if decision == 'accept':
        from shifts.agreements import record_booking_agreement
        record_booking_agreement(offer, assignment=assignment)
        # Preserve existing confirmation event identity for compatibility.
        publish_active_shift_alert(
            event_key=f'booking:{assignment.pk}:amendment:{version}', kind='amendment_confirmed',
            users=[*_amendment_recipients(shift, offer, 'worker'),
                   *_amendment_recipients(shift, offer, 'manager')], shift=shift,
        )
    else:
        _publish_amendment(shift, offer, assignment, version, 'declined',
                           (proposal['proposed_by'],))
    return amendment_terms(assignment)
