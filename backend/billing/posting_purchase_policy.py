"""Required server-side commercial inputs for the approved FT/PT direction.

There is deliberately no production resolver or fallback to accepted-offer fees.
The prepared engine can be exercised with an explicit synthetic resolver. A real
resolver and its versioned terms must be reviewed after the outstanding owner
inputs are supplied, before collection can be enabled.
"""
from copy import deepcopy
import hashlib
import json
import re

from django.conf import settings
from django.utils.module_loading import import_string
from rest_framework.exceptions import APIException


class PostingPurchaseUnavailable(APIException):
    status_code = 503
    default_code = 'posting_purchase_configuration_required'

    def __init__(self):
        super().__init__({'code': 'POSTING_PURCHASE_CONFIGURATION_REQUIRED',
                         'detail': 'Upfront posting payment is not configured. Contact support before paying.'})


POLICY_FIELDS = {
    'version', 'amount_cents', 'currency', 'charging_unit', 'entitlement',
    'later_fee_terms', 'publication_terms', 'refund_resolution_terms',
    'lifecycle_terms', 'subscriber_trial_terms',
}
TEXT_FIELDS = POLICY_FIELDS - {'version', 'amount_cents', 'currency', 'entitlement'}


def policy_fingerprint(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':'),
                                     ensure_ascii=False, allow_nan=False).encode()).hexdigest()


def validate_policy(value):
    """Validate a complete explicit disclosure, without choosing its business rules."""
    if not isinstance(value, dict) or set(value) != POLICY_FIELDS:
        raise PostingPurchaseUnavailable()
    if (not isinstance(value['version'], str)
            or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}', value['version'])
            or type(value['amount_cents']) is not int or not 1 <= value['amount_cents'] <= 9999999999
            or value['currency'] != 'aud'):
        raise PostingPurchaseUnavailable()
    for field in TEXT_FIELDS:
        text = value[field]
        if (not isinstance(text, str) or not text.strip() or text != text.strip()
                or len(text) > 2000 or any(ord(char) < 32 for char in text)):
            raise PostingPurchaseUnavailable()
    # The entitlement is immutable commercial data, not a client-authored price
    # or an executable generic policy language.
    entitlement = value['entitlement']
    if not isinstance(entitlement, dict) or not entitlement:
        raise PostingPurchaseUnavailable()
    try:
        encoded = json.dumps(value, sort_keys=True, allow_nan=False, ensure_ascii=False)
    except (TypeError, ValueError, OverflowError, RecursionError) as exc:
        raise PostingPurchaseUnavailable() from exc
    if len(encoded.encode()) > 16384:
        raise PostingPurchaseUnavailable()
    return deepcopy(value)


def resolve_posting_purchase_policy(*, actor, pharmacy, posting_payload, billing_account):
    if getattr(settings, 'BILLING_POSTING_PURCHASE_ENABLED', False) is not True:
        raise PostingPurchaseUnavailable()
    configured = getattr(settings, 'BILLING_POSTING_PURCHASE_POLICY_RESOLVER', None)
    if not isinstance(configured, str) or not configured:
        raise PostingPurchaseUnavailable()
    try:
        resolver = import_string(configured)
        value = resolver(actor=actor, pharmacy=pharmacy, posting_payload=deepcopy(posting_payload),
                         billing_account=billing_account)
    except PostingPurchaseUnavailable:
        raise
    except Exception as exc:
        raise PostingPurchaseUnavailable() from exc
    policy = validate_policy(value)
    authorize_policy_operation(policy, 'prepare', actor=actor, pharmacy=pharmacy,
                               posting_payload=posting_payload)
    return policy


def authorize_policy_operation(policy, operation, *, actor=None, pharmacy=None,
                               posting_payload=None, purchase=None, shift=None, changes=None):
    """Require an explicit executable decision bound to the frozen policy.

    A disclosure/price resolver alone cannot enable commercial behavior. The
    separately configured server adapter must decide each operation using the
    frozen version, purchase and actual proposed change. There is no production
    adapter or permissive fallback in this prepared engine.
    """
    configured = getattr(settings, 'BILLING_POSTING_PURCHASE_OPERATION_RESOLVER', '')
    if not isinstance(configured, str) or not configured:
        raise PostingPurchaseUnavailable()
    try:
        resolver = import_string(configured)
        decision = resolver(policy=deepcopy(policy), operation=operation, actor=actor, pharmacy=pharmacy,
            posting_payload=deepcopy(posting_payload), purchase=purchase, shift=shift, changes=deepcopy(changes))
    except Exception as exc:
        raise PostingPurchaseUnavailable() from exc
    if (not isinstance(decision, dict) or decision.get('operation') != operation
            or decision.get('policy_hash') != policy_fingerprint(policy)):
        raise PostingPurchaseUnavailable()
    if decision.get('allowed') is not True:
        from .posting_purchases import PostingPurchaseConflict
        raise PostingPurchaseConflict('The posting terms need review before this action.',
                                      'POSTING_POLICY_ACTION_REQUIRED')
    if operation == 'booking_confirmation':
        # These are explicit choices, never inferred from a price or prose.
        # Credit/replacement modes need their approved allocation implementation;
        # an unknown mode must never fall through to the old additive charge.
        if (decision.get('fee_mode') != 'existing_accepted_offer_fees'
                or decision.get('benefit_mode') != 'existing_booking_benefits'):
            raise PostingPurchaseUnavailable()
    return decision
