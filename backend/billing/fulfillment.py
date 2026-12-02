"""Selected-offer normalization and booking finalization after billing authority is established."""
from django.db import transaction
from django.utils import timezone
from shifts.booking import lock_booking_offers, lock_booking_participants, require_booking_accounts_active
from shifts.finalize import BookingRosterBusy, expire_competing_offers
from shifts.occurrences import uses_posted_booking_policy


def _normalize_slot_ids(raw_slot_ids=None, raw_slot_id=None):
    values = raw_slot_ids if raw_slot_ids is not None else raw_slot_id
    if values in (None, '', []):
        return []
    if isinstance(values, str):
        values = [part.strip() for part in values.split(',') if part.strip()]
    elif not isinstance(values, (list, tuple, set)):
        values = [values]

    slot_ids = []
    for value in values:
        try:
            slot_ids.append(int(value))
        except (TypeError, ValueError):
            continue
    return sorted(set(slot_ids))


def _normalize_offer_ids(raw_offer_ids=None, raw_offer_id=None):
    values = raw_offer_ids if raw_offer_ids is not None else raw_offer_id
    if values in (None, '', []):
        return []
    if isinstance(values, str):
        values = [part.strip() for part in values.split(',') if part.strip()]
    elif not isinstance(values, (list, tuple, set)):
        values = [values]

    offer_ids = []
    for value in values:
        try:
            offer_ids.append(int(value))
        except (TypeError, ValueError):
            continue
    return sorted(set(offer_ids))


def _finalize_pending_offers_for_shift(shift, *, candidate_id=None, slot_id=None, slot_ids=None, offer_ids=None,
                                      return_offers=False, unbookable=None, checkout_id=None, payment_completed_at=None,
                                      confirming_actor=None, cancellation_policy_versions=None,
                                      manager_cancellation_acknowledgements=None):
    """Finalize the entire selected set or roll back every assignment."""
    from rest_framework.exceptions import ValidationError
    from shifts.models import Shift, ShiftOffer
    from shifts.finalize import finalize_shift_offer

    target_offer_ids = _normalize_offer_ids(offer_ids)
    shift = Shift.objects.select_for_update().get(pk=shift.pk)
    lock_booking_offers(shift, offer_ids=target_offer_ids)
    offers = shift.offers.order_by("created_at", "pk")
    if not target_offer_ids:
        offers = offers.filter(status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
    if candidate_id:
        offers = offers.filter(user_id=candidate_id)
    if target_offer_ids:
        offers = offers.filter(id__in=target_offer_ids)
    target_slot_ids = _normalize_slot_ids(slot_ids, slot_id)
    if target_slot_ids:
        offers = offers.filter(slot_id__in=target_slot_ids)

    offers = list(offers)
    actor_id = getattr(confirming_actor, 'pk', None)
    lock_booking_participants(shift, {offer.user_id for offer in offers} | ({actor_id} if actor_id else set()))
    if actor_id is not None:
        from django.contrib.auth import get_user_model
        from billing.utils import user_can_pay_shift_charge_for_pharmacy
        # Explicit fee-free confirmations admit new work, including legacy
        # reservations. Delayed paid provider settlement has no acting delegate
        # and retains its existing historical reconciliation contract.
        actor = get_user_model().objects.get(pk=actor_id)
        require_booking_accounts_active(shift, actor)
        if not user_can_pay_shift_charge_for_pharmacy(actor, shift.pharmacy):
            raise ValidationError({'detail': 'You no longer have permission to confirm this booking.'})
    if not offers or (target_offer_ids and len(offers) != len(target_offer_ids)):
        if unbookable is not None:
            unbookable.extend(offers)
            return (0, []) if return_offers else 0
        raise ValidationError({'detail': 'One or more selected offers are unavailable.'})
    acknowledgements = manager_cancellation_acknowledgements or {}
    if actor_id is not None:
        from shifts.agreements import acknowledge_booking_cancellation

        acknowledgements = acknowledge_booking_cancellation(
            offers, cancellation_policy_versions, actor=actor, method='fee_free')

    try:
        with transaction.atomic():
            for offer in offers:
                if offer.status != ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT:
                    raise ValidationError({
                        'code': 'booking_selection_unavailable',
                        'detail': 'One or more selected offers are unavailable.',
                    })
                if offer.pay_by_at and offer.pay_by_at <= (payment_completed_at or timezone.now()):
                    raise ValidationError({
                        'code': 'payment_deadline_passed',
                        'detail': 'The payment deadline has passed.',
                    })
                acknowledgement = acknowledgements.get(str(offer.pk))
                if acknowledgement:
                    finalize_shift_offer(offer, checkout_id=checkout_id, payment_completed_at=payment_completed_at,
                                         manager_cancellation_acknowledgement=acknowledgement)
                elif payment_completed_at is not None:
                    finalize_shift_offer(offer, checkout_id=checkout_id, payment_completed_at=payment_completed_at)
                elif checkout_id is None:
                    finalize_shift_offer(offer)
                else:
                    finalize_shift_offer(offer, checkout_id=checkout_id)
            expire_competing_offers(shift, offers)
    except BookingRosterBusy:
        raise
    except ValidationError as exc:
        if unbookable is None:
            raise
        # The selection savepoint rolled back. Refresh the refused row rather
        # than relying on the in-memory state of a partially attempted booking.
        offer.refresh_from_db()
        if isinstance(exc.detail, dict):
            offer._fulfillment_refusal_code = str(exc.detail.get('code', ''))
        refusal = getattr(offer, '_fulfillment_refusal_code', '')
        if not uses_posted_booking_policy(offer) and offer.status == ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT:
            # Preserve the pre-M1 release contract for historical exclusive
            # holds. An unbound legacy payment cannot replay after correction;
            # a bound locked-period attempt can. Modern selections stay open
            # until a successful booking or their own expiry.
            if refusal == 'payment_deadline_passed':
                from .checkout_reservations import release_expired_offer

                release_expired_offer(shift, offer)
            elif refusal not in (
                {'checkout_reserved', 'checkout_selection_changed'}
                | ({'locked_payroll_period'} if checkout_id is not None else set())
            ):
                offer.status = ShiftOffer.Status.EXPIRED
                offer.save(update_fields=['status', 'updated_at'])
        unbookable.append(offer)
        return (0, []) if return_offers else 0

    return (len(offers), offers) if return_offers else len(offers)
