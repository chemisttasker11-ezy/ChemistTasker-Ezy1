"""Booked-day history and immutable quotes for the approved locum schedule.

The Shift lock serializes quotes/confirmations with existing booking, refund
and cancellation writers. Completed or released work stays in this history.
No new table is used to duplicate paid provider facts or old confirmations.
"""
from datetime import date

from django.utils import timezone
from rest_framework.exceptions import APIException

from shifts.models import ShiftOffer, ShiftSlotAssignment
from shifts.occurrences import accepted_occurrences, accepted_occurrence_pairs
from shifts.pricing import expand_shift_slots
from .models import BookingCancellationRefund, FulfillmentCheckout, LocumFeeConfirmation

LOCUM_FEE_POLICY = 'locum-booked-days-half-subscriber-2026-12-01'


class LocumFeeHistoryReview(APIException):
    status_code = 409
    default_code = 'locum_fee_history_review_required'

    def __init__(self):
        super().__init__({'code': self.default_code,
            'detail': 'The prior booking fee or refund needs review before these dates can be priced. No new charge was created.'})


def selected_worker_dates(shift, offers):
    expanded = expand_shift_slots(shift)
    dates = {}
    for offer in offers:
        dates.setdefault(offer.user_id, set()).update(
            str(row['date']) for row in accepted_occurrences(offer, expanded))
    return dates


def _dates(values):
    try:
        result = {date.fromisoformat(value).isoformat() for value in values}
        if result != set(values):
            raise ValueError
        return result
    except (ValueError, TypeError):
        raise LocumFeeHistoryReview() from None


def _snapshot_dates(snapshot, worker_ids):
    return {row['worker_id']: _dates(row.get('selected_dates', []))
            for row in snapshot.get('workers', []) if row.get('worker_id') in worker_ids}


def prior_worker_dates(shift, worker_ids):
    """Read canonical confirmations, including retained cancellation history.

    A partial refund has no day allocation in the established money model. An
    exactly attributed full refund preserves historical counts but does not
    grant an implicit free reconfirmation of the refunded dates.
    """
    from shifts.cancellation_models import BookingCancellation
    from .cancellation_payment_binding import complete_cancelled_payment

    historical = {worker_id: set() for worker_id in worker_ids}
    refunded = {worker_id: set() for worker_id in worker_ids}
    evidence = []

    def remember(worker_id, dates, source, source_id):
        if worker_id not in historical or not dates:
            return
        historical[worker_id].update(dates)
        evidence.append({'source': source, 'id': str(source_id), 'worker_id': worker_id,
                         'dates': sorted(dates)})

    # Do not filter cover_released_at or attendance/completion state: those
    # affect current availability, never the original per-worker fee schedule.
    for row in ShiftSlotAssignment.objects.filter(shift=shift, user_id__in=worker_ids,
            source_offer_id__isnull=False).select_related('slot'):
        remember(row.user_id, {str(row.slot_date or row.slot.date)}, 'assignment', row.pk)
    for offer in ShiftOffer.objects.filter(shift=shift, user_id__in=worker_ids, status=ShiftOffer.Status.ACCEPTED):
        pairs = accepted_occurrence_pairs(offer)
        days = _dates([day for _, day in pairs]) if pairs else selected_worker_dates(shift, [offer])[offer.user_id]
        remember(offer.user_id, days, 'accepted_offer', offer.pk)
    for receipt in LocumFeeConfirmation.objects.filter(original_shift_id=shift.pk):
        for worker_id, days in _snapshot_dates(receipt.snapshot, worker_ids).items():
            remember(worker_id, days, 'confirmation', receipt.pk)
    cases = list(BookingCancellation.objects.filter(shift=shift, worker_id__in=worker_ids,
                                                    cancelled_at__isnull=False).prefetch_related('occurrences'))
    for case in cases:
        remember(case.worker_id, _dates([row.snapshot['date'] for row in case.occurrences.all()]),
                 'cancellation', case.pk)

    for attempt in FulfillmentCheckout.objects.filter(original_shift_id=shift.pk,
            state=FulfillmentCheckout.State.COMPLETE).select_related('payment', 'bundle_refund'):
        snapshot = attempt.parameters.get('locum_fee_snapshot') or {}
        known = _snapshot_dates(snapshot, worker_ids)
        offers = list(ShiftOffer.objects.filter(pk__in=attempt.offer_ids).values_list('pk', 'user_id'))
        relevant = set(known) | ({worker_id for _, worker_id in offers} & worker_ids)
        if not relevant:
            if len(offers) != len(attempt.offer_ids) and not snapshot:
                raise LocumFeeHistoryReview()  # Cannot attribute an old charged selection.
            continue
        command = getattr(attempt, 'bundle_refund', None)
        if command is not None and command.state != BookingCancellationRefund.State.NOT_REFUNDED:
            raise LocumFeeHistoryReview()  # Never grant a new covered day while its old fee may be reversed.
        payment = attempt.payment
        if payment is None or payment.reconciliation_required or payment.status not in ('paid', 'refunded'):
            raise LocumFeeHistoryReview()
        if payment.refunded_amount_aud not in (0, payment.amount_aud):
            raise LocumFeeHistoryReview()
        if payment.refunded_amount_aud:
            matches = [case for case in cases if (matched := complete_cancelled_payment(case))
                       and matched.pk == payment.pk]
            if len(matches) != 1:
                raise LocumFeeHistoryReview()
            case = matches[0]
            refunded[case.worker_id].update(_dates([row.snapshot['date'] for row in case.occurrences.all()]))
        if attempt.parameters.get('locum_fee_confirmed_at'):
            for worker_id, days in known.items():
                remember(worker_id, days, 'paid_checkout', attempt.pk)
        elif any(not historical[worker_id] for worker_id in relevant):
            # A provider payment alone is not proof of successful assignment.
            raise LocumFeeHistoryReview()
    return historical, refunded, evidence


def subscriber_snapshot(subscription, eligible, as_of):
    from .subscription_grace import current_grace
    grace = current_grace(subscription, 'base') if subscription is not None else None
    return {'eligible': bool(eligible), 'as_of': as_of.isoformat(),
        'subscription_id': getattr(subscription, 'pk', None),
        'status': getattr(subscription, 'status', None),
        'current_period_end': (subscription.current_period_end.isoformat()
            if subscription is not None and subscription.current_period_end else None),
        'grace_until': grace.grace_until.isoformat() if grace else None}


def quote_locum_fee(shift, offers, *, is_subscriber, subscription=None, as_of=None):
    if shift.employment_type != 'LOCUM' or not offers:
        return None
    selected = selected_worker_dates(shift, offers)
    if not all(selected.values()):
        return None  # Historical slotless offers retain their existing fee basis.
    from .locum_fee_policy import locum_booking_fee_cents
    as_of = as_of or timezone.now()
    historical, refunded, evidence = prior_worker_dates(shift, set(selected))
    workers = []
    for worker_id, days in sorted(selected.items()):
        if days & refunded[worker_id]:
            raise LocumFeeHistoryReview()
        prior = historical[worker_id]
        combined = prior | days
        gross = locum_booking_fee_cents(len(combined), is_subscriber=is_subscriber)
        if prior:
            gross -= locum_booking_fee_cents(len(prior), is_subscriber=is_subscriber)
        workers.append({'worker_id': worker_id, 'selected_dates': sorted(days),
            'prior_dates': sorted(prior), 'prior_day_count': len(prior),
            'new_dates': sorted(days - prior), 'new_day_count': len(days - prior),
            'total_day_count': len(combined), 'gross_cents': gross})
    return {'version': LOCUM_FEE_POLICY, 'currency': 'AUD', 'original_shift_id': shift.pk,
        'subscriber': subscriber_snapshot(subscription, is_subscriber, as_of),
        'workers': workers, 'gross_cents': sum(row['gross_cents'] for row in workers),
        'history_sources': evidence}


def record_paid_locum_coverage(attempt):
    """Append proof only after the existing canonical paid finalizer succeeds."""
    if attempt is None or not attempt.parameters.get('locum_fee_snapshot') or attempt.parameters.get('locum_fee_confirmed_at'):
        return
    attempt.parameters = {**attempt.parameters, 'locum_fee_confirmed_at': timezone.now().isoformat()}
    attempt.save(update_fields=['parameters', 'updated_at'])


def record_free_locum_confirmation(*, shift, actor, offers, method, selection_hash, snapshot=None):
    if snapshot is None:
        snapshot = {'version': LOCUM_FEE_POLICY, 'currency': 'AUD', 'original_shift_id': shift.pk,
            'workers': [{'worker_id': worker_id, 'selected_dates': sorted(days)}
                for worker_id, days in sorted(selected_worker_dates(shift, offers).items())]}
    snapshot = {**snapshot, 'gross_cents': 0, 'source_type': method,
                'confirmed_at': timezone.now().isoformat(), 'finalized_offer_count': len(offers),
                'selection': {str(offer.pk): {'worker_id': offer.user_id, 'slot_id': offer.slot_id,
                    'occurrence_ids': sorted(f'{slot_id}:{day}' for slot_id, day in accepted_occurrence_pairs(offer))}
                    for offer in offers}}
    receipt, _ = LocumFeeConfirmation.objects.get_or_create(original_shift_id=shift.pk,
        selection_hash=selection_hash, defaults={'shift': shift, 'actor': actor,
            'offer_ids': sorted(offer.pk for offer in offers), 'method': method, 'snapshot': snapshot})
    return receipt


def replay_free_locum_confirmation(*, shift, actor, offer_ids, method, candidate_id=None,
                                   slot_ids=None, occurrence_ids=None):
    """Replay the original minimal outcome, never recreate cancelled work."""
    if shift.employment_type != 'LOCUM' or not method or not offer_ids:
        return None
    from django.db import transaction
    from rest_framework.exceptions import ValidationError
    from shifts.models import Shift
    from shifts.booking import lock_booking_participants, require_booking_accounts_active
    from .utils import user_can_pay_shift_charge_for_pharmacy
    with transaction.atomic():
        shift = Shift.objects.select_for_update().get(pk=shift.pk)
        receipt = LocumFeeConfirmation.objects.filter(original_shift_id=shift.pk,
            offer_ids=sorted(offer_ids), method=method).first()
        if receipt is None:
            return None
        lock_booking_participants(shift, {actor.pk})
        actor = type(actor).objects.get(pk=actor.pk)
        require_booking_accounts_active(shift, actor)
        if not user_can_pay_shift_charge_for_pharmacy(actor, shift.pharmacy):
            raise ValidationError({'detail': 'You no longer have permission to review this booking.'})
        selection = receipt.snapshot['selection']
        if candidate_id and any(str(row['worker_id']) != str(candidate_id) for row in selection.values()):
            raise ValidationError({'detail': 'The confirmation selection differs from the saved receipt.'})
        if slot_ids and set(slot_ids) != {row['slot_id'] for row in selection.values()}:
            raise ValidationError({'detail': 'The confirmation selection differs from the saved receipt.'})
        if occurrence_ids is not None:
            expected = {key: sorted(row['occurrence_ids']) for key, row in selection.items()}
            if (not isinstance(occurrence_ids, dict) or any(not isinstance(value, list)
                    or any(not isinstance(item, str) for item in value) for value in occurrence_ids.values())
                    or {str(key): sorted(value) for key, value in occurrence_ids.items()} != expected):
                raise ValidationError({'detail': 'The confirmation dates differ from the saved receipt.'})
        return receipt
