"""Read-only scope and worker-pay preview for a pharmacy's whole posting."""
from collections import defaultdict
from datetime import date, datetime

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response

from organizations.timezone import get_pharmacy_timezone
from shifts.booking_cancellation import _preview, pharmacy_party_can_act
from shifts.cancellation_models import CancellationOccurrence
from shifts.cancellation_policy import cancellable_posted_assignment, occurrence_time_facts
from shifts.cancellation_port import cancellation_services
from shifts.cancellation_views import PrivateCancellationView
from shifts.models import Shift, ShiftOffer
from shifts.pricing import expand_shift_slots


def _released_assignments(shift, assignments):
    releases = {row.pk: (row.slot_id, row.slot_date or row.slot.date)
                for row in assignments if row.cover_released_at is not None}
    # M8 preserves the original assignment ID and dated snapshot even when the
    # nullable assignment FK disappears. Use only an exact recorded release
    # for this posting and this pharmacy; never infer one from an offer status.
    detached = CancellationOccurrence.objects.filter(
        active=True, assignment__isnull=True, case__shift_id=shift.pk,
        case__pharmacy_id=shift.pharmacy_id, case__cancelled_at__isnull=False,
    ).exclude(original_assignment_id__in=[row.pk for row in assignments])
    for assignment_id, snapshot in detached.values_list('original_assignment_id', 'snapshot'):
        if not isinstance(snapshot, dict) or type(snapshot.get('slot_id')) is not int or snapshot['slot_id'] <= 0:
            continue
        try:
            day = date.fromisoformat(snapshot.get('date'))
        except (TypeError, ValueError):
            continue
        releases[assignment_id] = (snapshot['slot_id'], day)
    return releases


def preview_whole_post(actor, *, shift_id, now=None):
    actor = get_user_model().objects.filter(pk=actor.pk).first()
    shift = Shift.objects.select_related('pharmacy').filter(pk=shift_id).first()
    if actor is None or shift is None or not pharmacy_party_can_act(actor, shift.pharmacy):
        raise NotFound()
    if shift.is_roster_container or shift.withdrawn_at or shift.slots.filter(roster_period__isnull=False).exists():
        raise ValidationError({'detail': 'This posting cannot be reviewed here.'})

    now = now or timezone.now()
    zone = get_pharmacy_timezone(shift.pharmacy)
    assignments = list(shift.slot_assignments.select_related('slot', 'source_offer', 'shift__pharmacy').order_by('pk'))
    rows = [row for row in assignments if row.cover_released_at is None]
    case_ids = set(CancellationOccurrence.objects.filter(
        active=True, original_assignment_id__in=[row.pk for row in rows],
    ).values_list('original_assignment_id', flat=True))
    occupied = {(row.slot_id, row.slot_date or row.slot.date) for row in rows}
    released = _released_assignments(shift, assignments)
    released_pairs = set(released.values())
    releases = [{'assignment_id': assignment_id, 'slot_id': slot_id, 'date': day.isoformat()}
                for assignment_id, (slot_id, day) in sorted(released.items())]
    advertised = sorted(expand_shift_slots(shift), key=lambda entry: (entry['date'], entry['slot'].pk))
    advertised_keys = {f"{shift.pk}:{entry['slot'].pk}:{entry['date']}" for entry in advertised}
    held_keys, unknown_payment_scope = cancellation_services().whole_post_checkout_review_scope(shift)
    # A legacy whole-post reservation, missing scope, or a stored key that no
    # longer maps to this post cannot prove that any unassigned date is clear.
    unknown_payment_scope = unknown_payment_scope or bool(held_keys - advertised_keys)
    unassigned, checkout_review = [], []
    for occurrence in advertised:
        slot, day = occurrence['slot'], occurrence['date']
        start = datetime.combine(day, occurrence['start_time'], zone)
        if slot.unpublished_at or (slot.pk, day) in occupied or start <= now:
            continue
        entry = {'slot_id': slot.pk, 'date': day.isoformat(), 'start_at': start.isoformat()}
        if unknown_payment_scope or f'{shift.pk}:{slot.pk}:{day}' in held_keys:
            checkout_review.append(entry)
        elif (slot.pk, day) not in released_pairs:
            unassigned.append(entry)

    groups, blocked, completed = defaultdict(list), [], []
    for row in rows:
        if row.pk in case_ids:
            blocked.append({'assignment_id': row.pk, 'reason': 'existing_case'})
            continue
        if row.user_id == actor.pk:
            blocked.append({'assignment_id': row.pk, 'reason': 'own_booking'})
            continue
        if not cancellable_posted_assignment(row):
            blocked.append({'assignment_id': row.pk, 'reason': 'unsupported_booking'})
            continue
        try:
            end = datetime.fromisoformat(occurrence_time_facts(row)['end_at'])
        except (TypeError, ValueError, ValidationError):
            blocked.append({'assignment_id': row.pk, 'reason': 'booking_review_required'})
            continue
        if end <= now:
            completed.append(row.pk)
            continue
        groups[row.user_id].append(row)

    worker_previews = []
    for worker_id in sorted(groups):
        group = groups[worker_id]
        try:
            preview = _preview(actor, shift, group, party='pharmacy', now=now)
        except ValidationError:
            blocked.extend({'assignment_id': row.pk, 'reason': 'booking_review_required'} for row in group)
            continue
        preview.pop('preview_token')  # A read-only scope review is not a cancellation authorization.
        worker_previews.append(preview)
    return {
        'shift_id': shift.pk,
        'worker_previews': worker_previews,
        'unassigned_future_occurrences': unassigned,
        'released_booking_occurrences': releases,
        'checkout_review_occurrences': checkout_review,
        'blocked_assignments': blocked,
        'completed_assignment_ids': completed,
        'has_offers_awaiting_payment': shift.offers.filter(status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT).exists(),
        'payment_review_note': 'Provider outcomes and platform booking-fee refunds are not checked in this preview.',
    }


class WholePostCancellationPreviewView(PrivateCancellationView):
    def get(self, request, shift_id):
        return Response(preview_whole_post(request.user, shift_id=shift_id))
