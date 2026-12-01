"""One server-selected fee-free route for review, display and alternate tenders."""
from rest_framework.exceptions import APIException
from django.utils import timezone

from .locum_fees import quote_locum_fee
from .posted_trial import posted_confirmation_method
from .posting_purchase_operations import require_posting_operation
from .subscription_grace import subscription_is_active
from .subscriptions import get_subscription_for_account
from .utils import resolve_billing_account


def fulfillment_confirmation_option(shift, offers, *, actor=None, account=None, locked=False):
    decision = require_posting_operation(shift, 'booking_confirmation', actor=actor,
        changes={'offer_ids': sorted(offer.pk for offer in offers)}, locked=locked) or {}
    mode = decision.get('fee_mode')
    method = (decision.get('confirmation_method')
        if mode in ('purchased_vacancy', 'internal_recruitment')
        and decision.get('benefit_mode') == 'no_booking_benefits' else None)
    method = method or posted_confirmation_method(shift, offers)
    quote = None
    if not method and shift.employment_type == 'LOCUM' and offers:
        subscription = get_subscription_for_account(account or resolve_billing_account(shift.pharmacy, acting_user=actor))
        as_of = timezone.now()
        quote = quote_locum_fee(shift, offers, is_subscriber=subscription_is_active(subscription, now=as_of),
                               subscription=subscription, as_of=as_of)
        if quote is not None and quote['gross_cents'] == 0:
            method = 'covered_days'
    return {'method': method, 'quote': quote, 'decision': decision}


def displayed_confirmation_method(shift, offer, *, actor=None):
    try:
        return fulfillment_confirmation_option(shift, [offer], actor=actor)['method']
    except APIException:
        # A GET must still show the booking and its history when money needs
        # review. The mandatory booking preview returns the precise refusal.
        return None
