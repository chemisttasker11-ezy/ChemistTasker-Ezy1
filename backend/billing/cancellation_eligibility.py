"""Read canonical checkout facts without inventing partial refund allocations."""
from datetime import datetime, timedelta, timezone as utc
from decimal import Decimal, InvalidOperation
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db.models import Q
from django.utils import timezone

from billing.cancellation_payment_binding import complete_cancelled_payment
from billing.models import FulfillmentCheckout, LocumFeeConfirmation, ShiftPayment
from billing.utils import user_can_pay_shift_charge_for_pharmacy
from shifts.cancellation_models import BookingCancellation, CancellationReplacementOccurrence
from shifts.models import ShiftSlotAssignment


# Frozen scope for this approved commercial refund; not the live price list.
ORIGINAL_STANDARD_BUNDLE_CENTS = 5000
RETAINED_STANDARD_DAY_CENTS = 3000
APPROVED_STANDARD_BUNDLE_REFUND_CENTS = ORIGINAL_STANDARD_BUNDLE_CENTS - RETAINED_STANDARD_DAY_CENTS


def visible_refund_payment_ids(actor, payment_ids):
    payments = ShiftPayment.objects.filter(pk__in=payment_ids).select_related('shift__pharmacy__owner')
    return {
        payment.pk for payment in payments
        if payment.owner_id == actor.pk or (
            payment.shift_id and user_can_pay_shift_charge_for_pharmacy(actor, payment.shift.pharmacy)
        )
    }


def standard_two_to_one_refund_cents(*, paid_cents, original_day_count, surviving_day_count,
                                    is_subscriber, prior_day_count, already_refunded_cents,
                                    initiator, kind, notice):
    """Quote the platform refund on a pharmacy's two-to-one standard bundle cancellation.

    Inputs must come from a verified frozen quote and booking/payment history.
    Notice is elapsed time to the accepted start. Worker cancellation pay is
    separate, never deducted here. Zero means late, None means outside scope.
    """
    if (initiator != 'pharmacy' or kind != 'cancel' or not isinstance(notice, timedelta)
            or is_subscriber is not False or any(type(value) is not int for value in (
                paid_cents, original_day_count, surviving_day_count, prior_day_count, already_refunded_cents))):
        return None
    if (original_day_count, surviving_day_count, prior_day_count, already_refunded_cents) != (2, 1, 0, 0):
        return None
    if paid_cents != ORIGINAL_STANDARD_BUNDLE_CENTS:
        return None
    if notice < timedelta(hours=24):
        return 0
    return APPROVED_STANDARD_BUNDLE_REFUND_CENTS


def _aware_instant(value):
    try:
        parsed = datetime.fromisoformat(value)
        return parsed.astimezone(utc.utc) if parsed.utcoffset() is not None else None
    except (OverflowError, TypeError, ValueError):
        return None


def confirmed_standard_bundle_refund_quote(case):
    """Read the exact settled checkout and quote; never change records or submit a refund.

    A command caller must recheck under the canonical shift lock. This bounded
    proof deliberately sends non-canonical or ambiguous histories to review.
    """
    from billing.checkout_reservations import BOOKING_POLICY
    from billing.locum_fees import LOCUM_FEE_POLICY
    from shifts.booking_cancellation import _hash
    from shifts.cancellation_policy import occurrence_time_facts
    from shifts.models import ShiftOffer

    data = case.snapshot
    if (case.initiator != 'pharmacy' or case.kind != 'cancel' or case.state != 'cancelled'
            or not case.shift_id or not case.pharmacy_id or not case.worker_id
            or not case.cancelled_at or case.cancelled_at.utcoffset() is None
            or not isinstance(data, dict) or data.get('shift_id') != case.shift_id
            or data.get('pharmacy_id') != case.pharmacy_id or data.get('worker_id') != case.worker_id
            or data.get('party') != 'pharmacy' or data.get('kind') != 'cancel'
            or case.shift.pharmacy_id != case.pharmacy_id or case.shift.employment_type != 'LOCUM'):
        return None

    checkouts = list(FulfillmentCheckout.objects.filter(original_shift_id=case.shift_id)
                     .exclude(state=FulfillmentCheckout.State.EXPIRED, payment__isnull=True)
                     .select_related('payment'))
    earlier = list(LocumFeeConfirmation.objects.filter(original_shift_id=case.shift_id)
                   .values_list('offer_ids', flat=True))
    selections = [row.offer_ids for row in checkouts] + earlier
    if any(not isinstance(ids, list) or not ids or any(type(pk) is not int for pk in ids)
           or len(set(ids)) != len(ids) for ids in selections):
        return None
    offers = {row.pk: row for row in ShiftOffer.objects.filter(shift_id=case.shift_id,
              pk__in={pk for ids in selections for pk in ids}).only('pk', 'user_id', 'status')}
    owners = {pk: row.user_id for pk, row in offers.items()}
    if any(pk not in owners for ids in selections for pk in ids):
        return None
    if any(case.worker_id in {owners[pk] for pk in ids} for ids in earlier):
        return None
    matches = [row for row in checkouts if case.worker_id in {owners[pk] for pk in row.offer_ids}]
    if len(matches) != 1:
        return None
    attempt = matches[0]
    payment = attempt.payment
    if (attempt.state != FulfillmentCheckout.State.COMPLETE or attempt.shift_id != case.shift_id
            or not attempt.stripe_session_id
            or any(owners[pk] != case.worker_id for pk in attempt.offer_ids) or not payment
            or payment.shift_id != case.shift_id or payment.payment_type != 'fulfillment'
            or payment.payment_method != 'card' or payment.status != 'paid'
            or not payment.stripe_payment_intent_id or payment.stripe_refund_id
            or payment.reconciliation_required or payment.reconciliation_reason
            or payment.refunded_amount_aud != 0
            or payment.amount_aud * 100 != attempt.expected_amount_cents):
        return None
    if (ShiftPayment.objects.filter(shift_id=case.shift_id, payment_type='fulfillment',
            fulfillment_checkout__isnull=True).exclude(status='failed').exists()):
        return None  # A captured or unresolved legacy fee cannot be attributed to a worker.
    params = attempt.parameters
    if not isinstance(params, dict):
        return None
    snapshot = params.get('locum_fee_snapshot')
    confirmed_at = _aware_instant(params.get('locum_fee_confirmed_at'))
    metadata = params.get('metadata')
    if (not isinstance(snapshot, dict) or not confirmed_at or not payment.paid_at
            or payment.paid_at.utcoffset() is None or not payment.paid_at <= confirmed_at <= case.cancelled_at
            or not isinstance(metadata, dict) or metadata.get('booking_policy') != BOOKING_POLICY
            or snapshot.get('version') != LOCUM_FEE_POLICY or snapshot.get('currency') != 'AUD'
            or snapshot.get('original_shift_id') != case.shift_id
            or snapshot.get('gross_cents') != attempt.expected_amount_cents):
        return None
    workers, subscriber = snapshot.get('workers'), snapshot.get('subscriber')
    if (not isinstance(workers, list) or len(workers) != 1 or not isinstance(workers[0], dict)
            or not isinstance(subscriber, dict) or subscriber.get('eligible') is not False):
        return None
    worker = workers[0]
    if (worker.get('worker_id') != case.worker_id or worker.get('prior_dates') != []
            or worker.get('gross_cents') != attempt.expected_amount_cents
            or worker.get('new_day_count') != 2 or worker.get('total_day_count') != 2):
        return None

    booked = list(ShiftSlotAssignment.objects.filter(shift_id=case.shift_id, user_id=case.worker_id)
                  .select_related('slot', 'source_offer', 'shift__pharmacy'))
    if not booked or any(row.slot_date is None for row in booked):
        return None
    original_dates = sorted({row.slot_date.isoformat() for row in booked})
    keys = {f'{case.shift_id}:{row.slot_id}:{row.slot_date}' for row in booked}
    reserved_keys = list(attempt.reservations.values_list('occurrence_key', flat=True))
    if (len(keys) != len(booked) or sorted(keys) != sorted(reserved_keys)
            or {row.source_offer_id for row in booked} != set(attempt.offer_ids)
            or original_dates != worker.get('selected_dates') or original_dates != worker.get('new_dates')):
        return None

    occurrences = {row.original_assignment_id: row for row in case.occurrences.filter(active=True)}
    released = {row.pk for row in booked if row.cover_released_at is not None}
    if not occurrences or set(occurrences) != released:
        return None
    surviving = [row for row in booked if row.pk not in released]
    if any(offers[row.source_offer_id].status != ShiftOffer.Status.ACCEPTED for row in surviving):
        return None
    surviving_dates = {row.slot_date.isoformat() for row in surviving}
    removed_dates, cancelled_start_times = set(), []
    for row in booked:
        if row.pk not in released:
            continue
        cancelled = occurrences[row.pk]
        evidence = cancelled.snapshot
        terms = row.engagement_terms_snapshot
        if not isinstance(terms, dict):
            return None
        accepted_rows = terms.get('occurrences')
        booking_site = terms.get('booking_site')
        if not isinstance(accepted_rows, list) or not isinstance(booking_site, dict):
            return None
        frozen = [item for item in accepted_rows if isinstance(item, dict)
                  and str(item.get('slot_id')) == str(row.slot_id) and item.get('date') == row.slot_date.isoformat()]
        if len(frozen) != 1 or not all(frozen[0].get(key) for key in ('start_time', 'end_time')):
            return None
        try:
            frozen_timezone = ZoneInfo(booking_site.get('timezone')).key
        except (ZoneInfoNotFoundError, TypeError, ValueError):
            return None
        if (cancelled.assignment_id != row.pk or not isinstance(evidence, dict)
                or evidence.get('date') != row.slot_date.isoformat()
                or evidence.get('source_offer_id') != row.source_offer_id or evidence.get('slot_id') != row.slot_id
                or evidence.get('timezone') != frozen_timezone or evidence.get('booking_kind') != 'BOOKING'
                or evidence.get('terms_fingerprint') != _hash(terms)
                or row.cover_released_at != case.cancelled_at):
            return None
        start_at = _aware_instant(evidence.get('start_at'))
        try:
            accepted_start = _aware_instant(occurrence_time_facts(row)['start_at'])
        except (KeyError, TypeError, ValueError):
            return None
        if start_at is None or start_at != accepted_start:
            return None
        cancelled_start_times.append(start_at)
        removed_dates.add(evidence['date'])
    if removed_dates != set(original_dates) - surviving_dates or len(removed_dates) != 1:
        return None
    amount = standard_two_to_one_refund_cents(paid_cents=attempt.expected_amount_cents,
        original_day_count=len(original_dates), surviving_day_count=len(surviving_dates),
        is_subscriber=subscriber['eligible'], prior_day_count=worker.get('prior_day_count'),
        already_refunded_cents=int(payment.refunded_amount_aud * 100),
        initiator=case.initiator, kind=case.kind,
        notice=min(cancelled_start_times) - case.cancelled_at.astimezone(utc.utc))
    if amount is None:
        return None
    return {
        'checkout': attempt,
        'amount_cents': amount,
        'original_dates': original_dates,
        'cancelled_date': next(iter(removed_dates)),
    }


def confirmed_standard_bundle_refund_cents(case):
    quote = confirmed_standard_bundle_refund_quote(case)
    return quote['amount_cents'] if quote is not None else None


def unreversed_remaining_payment(case):
    """Only the existing full-checkout benefit may fund one remaining window."""
    if case.kind != 'cancel' or case.initiator != 'worker' or case.occurrences.count() != 1:
        return None
    mapping = CancellationReplacementOccurrence.objects.filter(case=case).select_related(
        'original_occurrence__assignment').first()
    if mapping:
        from shifts.booking_cancellation import _hash
        assignment = mapping.original_occurrence.assignment
        if assignment is None:
            return None
        terms = assignment.engagement_terms_snapshot or {}
        original = mapping.original_occurrence.snapshot
        if original.get('terms_fingerprint') != _hash(terms):
            return None
        accepted = next((row for row in terms.get('occurrences', [])
            if str(row.get('slot_id')) == str(original['slot_id']) and str(row.get('date')) == original['date']), {})
        changes = terms.get('agreed_booking_changes') or {}
        unpaid = changes.get('break_minutes', changes.get('unpaid_break_minutes', accepted.get('unpaid_break_minutes', 0)))
        if type(unpaid) is not int or mapping.snapshot['unpaid_break_minutes'] > unpaid:
            return None  # Added break deductions change the originally paid basis.
    payment = complete_cancelled_payment(case)
    return payment if payment and payment.status == 'paid' and not payment.refunded_amount_aud \
        and not payment.stripe_refund_id and not payment.reconciliation_required else None


def credit_matches_replacement(credit, offers):
    mapping = CancellationReplacementOccurrence.objects.filter(
        original_occurrence__original_assignment_id=credit.cancelled_assignment_id,
    ).select_related('case', 'slot', 'original_occurrence').first()
    if mapping is None:
        return True  # Existing suspension/full-occurrence credit contract.
    from shifts.cancellation_replacements import replacement_slot_matches
    if not unreversed_remaining_payment(mapping.case) or not replacement_slot_matches(mapping):
        return False
    facts = mapping.snapshot
    matching = [row for offer in offers for row in (offer.engagement_terms_snapshot or {}).get('occurrences', [])
                if str(row.get('slot_id')) == str(mapping.slot_id) and str(row.get('date')) == facts['date']]
    if not matching:
        return False
    try:
        return all(row.get('start_time') == facts['start_time'] and row.get('end_time') == facts['end_time']
            and type(row.get('unpaid_break_minutes')) is int
            and row['unpaid_break_minutes'] == facts['unpaid_break_minutes']
            and Decimal(str(row.get('agreed_rate'))) == Decimal(facts['agreed_rate']) for row in matching)
    except (InvalidOperation, ValueError, TypeError):
        return False


def cancelled_payment_cases(payment):
    offers = {offer_id for attempt in FulfillmentCheckout.objects.filter(payment=payment)
              for offer_id in attempt.offer_ids}
    ids = BookingCancellation.objects.filter(cancelled_at__isnull=False,
        occurrences__snapshot__source_offer_id__in=offers).values_list('pk', flat=True).distinct()
    return BookingCancellation.objects.filter(pk__in=ids).order_by('pk')


def own_booking_payments(actor):
    """ShiftPayment filter: shifts the actor is or was booked on. The payer's refund is not theirs (owner, 2026-12-09)."""
    # isnull: one NULL in a NOT IN subquery would hide every payment.
    return (Q(shift_id__in=ShiftSlotAssignment.objects.filter(user=actor).values('shift_id'))
            | Q(shift_id__in=BookingCancellation.objects.filter(worker=actor, shift_id__isnull=False).values('shift_id')))


def record_cancellation_reversal(payment, *, record_bundle_charge):
    """The caller holds Shift then Payment locks; never release new work here."""
    if not payment.refunded_amount_aud:
        return

    for case in cancelled_payment_cases(payment).select_for_update(of=('self',)):
        if record_bundle_charge(case, payment):
            continue
        from shifts.booking_cancellation import _action, audit_state
        from uuid import NAMESPACE_URL, uuid5
        before = audit_state(case)
        mapping = CancellationReplacementOccurrence.objects.filter(case=case).first()
        replacement_exists = bool(mapping and ShiftSlotAssignment.objects.filter(
            slot_id=mapping.slot_id, cover_released_at__isnull=True).exists())
        # A provider reversal can arrive after the one-use benefit was consumed.
        # Retain the confirmed replacement and surface the money conflict.
        complete = complete_cancelled_payment(case)
        case.platform_remedy = 'repost_review' if replacement_exists else \
            'refund_confirmed' if payment.status == 'refunded' and complete and complete.pk == payment.pk else 'refund_review'
        case.snapshot = {**case.snapshot, 'platform_refund': {
            'payment_id': payment.pk, 'refunded_amount_aud': format(payment.refunded_amount_aud, '.2f'),
            'payment_status': payment.status}}
        if case.platform_remedy.endswith('_review'):
            case.state = 'disputed'
            due = timezone.now() + timedelta(days=5)
            case.support_due_at = min(case.support_due_at, due) if case.support_due_at else due
        case.save(update_fields=['platform_remedy', 'snapshot', 'state', 'support_due_at', 'updated_at'])
        _action(case, None, 'provider_refund_recorded',
            'The provider recorded a platform fee reversal. Confirmed replacement work is retained.',
            key=uuid5(NAMESPACE_URL, f'chemisttasker:cancellation-refund:{case.pk}:{payment.pk}:{payment.refunded_amount_aud}'),
            before=before)
