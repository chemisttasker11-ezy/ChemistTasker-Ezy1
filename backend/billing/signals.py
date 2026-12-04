"""Billing's checkout handlers for shift lifecycle events."""
from django.dispatch import receiver
from shifts.events import before_fulfillment, unpaid_offer_cancelled, pending_intent_closure_allowed
from .checkout_reservations import expire_payment_reservation, guard_fulfillment


@receiver(before_fulfillment)
def protect_reserved_fulfillment(sender, offer, checkout_id=None, payment_completed_at=None, paid_with_pills=False, **kwargs):
    guard_fulfillment(offer=offer, checkout_id=checkout_id, payment_completed_at=payment_completed_at,
                      paid_with_pills=paid_with_pills)


@receiver(unpaid_offer_cancelled)
def release_cancelled_checkout(sender, shift_id, offer_id, **kwargs):
    expire_payment_reservation(shift_id, offer_id)


@receiver(pending_intent_closure_allowed)
def pending_intent_is_unowned_by_payment(sender, shift, offer_ids, whole_post=False, **kwargs):
    from billing.checkout_reservations import pending_intent_payment_is_clear
    return pending_intent_payment_is_clear(shift, offer_ids, whole_post=whole_post)
