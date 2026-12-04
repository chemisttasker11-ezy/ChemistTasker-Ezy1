"""Resolve one exact create request after uncertainty, without provider mutation.

An absent receipt alone is never final: preparation may already be waiting on
the same actor mutex. Only its signed explicit expiry, checked while holding
the preparation foundation/User locks, proves that this exact body cannot
commit later. This is not a cancellation or tombstone for a key reused with a
different body, and it does not change a draft, attempt, payment or purchase.
"""
from django.core import signing
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import ValidationError

from .models import PostingPurchase, PostingPurchaseAttempt, PostingPurchaseRequest
from .posting_purchase_policy import policy_fingerprint
from .posting_purchase_validation import (current_scope, pharmacy_id_value,
                                          require_purchase_scope, uuid_value)
from .posting_purchases import PostingPurchaseConflict, QUOTE_SALT, purchase_status


CREATE_FIELDS = frozenset({'pharmacy_id', 'draft_id', 'draft_revision', 'posting_payload',
                          'quote_token', 'request_key', 'platform', 'surface'})


def _exact_create_body(data, request_key):
    if (not isinstance(data, dict) or set(data) != CREATE_FIELDS
            or data.get('platform') not in ('web', 'mobile')
            or data.get('surface') not in ('owner', 'organization', 'admin')):
        raise ValidationError({'detail': 'Send the exact saved posting purchase request.'})
    key = uuid_value(data['request_key'], 'request_key')
    if key != request_key:
        raise ValidationError({'request_key': 'The saved request must match the selected request key.'})
    draft_id = uuid_value(data['draft_id'], 'draft_id')
    pharmacy_id_value(data['pharmacy_id'])
    if type(data['draft_revision']) is not int or data['draft_revision'] < 1:
        raise ValidationError({'draft_revision': 'Send the saved draft revision.'})
    payload = data['posting_payload']
    if (not isinstance(payload, dict) or type(payload.get('pharmacy')) is not int
            or payload['pharmacy'] != data['pharmacy_id']
            or payload.get('employment_type') not in ('FULL_TIME', 'PART_TIME')):
        raise ValidationError({'posting_payload': 'Send the saved full-time or part-time posting for this pharmacy.'})
    if not isinstance(data['quote_token'], str) or len(data['quote_token']) > 8192:
        raise ValidationError({'quote_token': 'Send the exact saved quote.'})
    try:
        fingerprint = policy_fingerprint(data)
    except (TypeError, ValueError, OverflowError, RecursionError) as exc:
        raise ValidationError({'detail': 'Send a valid saved posting request.'}) from exc
    return key, draft_id, fingerprint


def _signed_expiry(data, actor, draft_id):
    # Signature validity is independent of age here: an old signature is what
    # allows recovery to establish that this saved request has truly expired.
    try:
        claims = signing.loads(data['quote_token'], salt=QUOTE_SALT)
    except signing.BadSignature as exc:
        raise PostingPurchaseConflict('The saved quote cannot be verified. Keep the request for review.',
                                      'POSTING_REQUEST_UNRESOLVED') from exc
    if (not isinstance(claims, dict)
            or type(claims.get('actor_id')) is not int or claims['actor_id'] != actor.pk
            or type(claims.get('pharmacy_id')) is not int or claims['pharmacy_id'] != data['pharmacy_id']
            or claims.get('draft_id') != str(draft_id)
            or type(claims.get('draft_revision')) is not int
            or claims['draft_revision'] != data['draft_revision']):
        raise PostingPurchaseConflict('The signed quote does not identify this saved request.',
                                      'POSTING_REQUEST_UNRESOLVED')
    expiry = claims.get('expires_at')
    try:
        expires_at = parse_datetime(expiry) if isinstance(expiry, str) else None
    except (TypeError, ValueError, OverflowError):
        expires_at = None
    if expires_at is None or timezone.is_naive(expires_at):
        raise PostingPurchaseConflict('The saved quote has no verifiable expiry. Keep the request for review.',
                                      'POSTING_REQUEST_UNRESOLVED')
    return expires_at


@transaction.atomic
def resolve_create_request(*, actor, request_key, data):
    key, draft_id, fingerprint = _exact_create_body(data, request_key)
    # Same foundation -> User mutex as prepare_purchase. Draft content and
    # current posting validation are intentionally not consulted: the old draft
    # may have been edited/deleted, or its former posting window may have closed.
    actor, _, _ = current_scope(actor, data['pharmacy_id'], locked=True)
    receipt = PostingPurchaseRequest.objects.filter(original_actor_id=actor.pk, request_key=key).first()
    identity = {'request_key': str(key), 'request_fingerprint': fingerprint}
    if receipt is not None:
        if receipt.fingerprint != fingerprint:
            raise PostingPurchaseConflict('This request key already belongs to different posting details.',
                                          'POSTING_REQUEST_REUSED')
        # Callback lock order is Purchase -> Attempt. Read the immutable request
        # first, then take those locks explicitly instead of locking a join.
        purchase = PostingPurchase.objects.select_for_update().get(pk=receipt.purchase_id)
        require_purchase_scope(actor, purchase)
        attempt = PostingPurchaseAttempt.objects.select_for_update().get(pk=receipt.attempt_id, purchase=purchase)
        return {'resolution': 'committed', **identity, 'purchase': purchase_status(purchase, attempt=attempt)}
    expires_at = _signed_expiry(data, actor, draft_id)
    if expires_at > timezone.now():
        raise PostingPurchaseConflict('This saved request may still commit. Check again or retry only that exact request.',
                                      'POSTING_REQUEST_UNRESOLVED')
    # A preceding prepare must have committed before this locked read. Any
    # following prepare rechecks this same explicit expiry under the same mutex
    # and refuses it. No receipt is deleted or fabricated to reach this result.
    return {'resolution': 'not_committed', **identity, 'reason': 'POSTING_QUOTE_EXPIRED',
            'expires_at': expires_at.isoformat()}
