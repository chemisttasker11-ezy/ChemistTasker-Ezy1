"""Authorized, durable recovery of an unpublished paid recruitment failure.

The recorded command is a full refund to the original PaymentIntent. Provider
I/O happens outside database locks, with one immutable idempotency identity.
Neither an unsuccessful search nor a browser return grants refund authority.
"""
from copy import deepcopy
from datetime import timedelta
from decimal import Decimal
import re
import uuid

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from .models import PostingPublicationRefund, PostingPurchase, ShiftPayment
from .money_alerts import record_refund_notice
from .posting_purchase_errors import PostingPurchaseConflict, PostingPurchaseUncertain
from .posting_purchase_operations import require_one_eligible_payment
from .posting_purchase_policy import policy_fingerprint
from .posting_purchase_validation import require_purchase_scope, uuid_value
from .recruitment_policy import approved_purchase
from .release_guards import assert_can_create_shift_charge, get_stripe_mode
from .stripe_support import stripe, stripe_object_value as value
from .utils import user_can_manage_billing_for_pharmacy


REFUND_PURPOSE = 'posting_publication_failure_refund'


def _object_id(item):
    return item if isinstance(item, str) else value(item or {}, 'id')


def _refund_scope(actor, purchase, *, locked=False):
    actor, pharmacy, account = require_purchase_scope(actor, purchase, locked=locked)
    if not user_can_manage_billing_for_pharmacy(actor, pharmacy):
        raise PermissionDenied('Only the current billing-account authority may request this refund.')
    return actor, pharmacy, account


def prepare_publication_refund(*, actor, purchase_id, data):
    if (not isinstance(data, dict) or set(data) != {'request_key', 'reviewed_policy_hash', 'reason'}
            or not isinstance(data['reason'], str) or not 10 <= len(data['reason'].strip()) <= 1000):
        raise ValidationError({'detail': 'Review this purchase and describe the unresolved system publication failure.'})
    key = uuid_value(data['request_key'], 'request_key')
    reason = data['reason'].strip()
    request_hash = policy_fingerprint({'purchase_id': str(purchase_id), 'actor_id': actor.pk,
                                      'policy_hash': data['reviewed_policy_hash'], 'reason': reason})
    seed = PostingPurchase.objects.get(pk=purchase_id)
    assert_can_create_shift_charge('posting_refund')
    with transaction.atomic(durable=True):
        actor, _, _ = _refund_scope(actor, seed, locked=True)
        purchase = PostingPurchase.objects.select_for_update().get(pk=seed.pk)
        previous_key = PostingPublicationRefund.objects.filter(original_actor_id=actor.pk, request_key=key).first()
        if previous_key and (previous_key.purchase_id != purchase.pk or previous_key.request_hash != request_hash):
            raise PostingPurchaseConflict('This refund request identity already belongs to different instructions.',
                                          'POSTING_REFUND_REQUEST_REUSED')
        existing = PostingPublicationRefund.objects.filter(purchase=purchase).first()
        if existing:
            if existing.request_key != key or existing.request_hash != request_hash:
                raise PostingPurchaseConflict('A refund instruction is already retained. Review that instruction before retrying.',
                                              'POSTING_REFUND_ALREADY_RECORDED')
            return existing
        if (not approved_purchase(purchase) or data['reviewed_policy_hash'] != purchase.policy_hash
                or purchase.original_published_shift_id is not None
                or purchase.publication_state != purchase.Publication.RECONCILIATION
                or purchase.reconciliation_reason != 'PUBLICATION_REVIEW_REQUIRED'):
            raise PostingPurchaseConflict('Only a recorded, unresolved paid system publication failure is eligible. An unsuccessful advertised search is not automatically refundable.',
                                          'POSTING_REFUND_NOT_ELIGIBLE')
        payment = require_one_eligible_payment(purchase, locked=True)
        if not payment.stripe_payment_intent_id or payment.stripe_refund_id:
            raise PostingPurchaseConflict('The payment requires reconciliation before a refund instruction.')
        refund_id = uuid.uuid4()
        parameters = {
            'payment_intent': payment.stripe_payment_intent_id, 'amount': purchase.amount_cents,
            'reason': 'requested_by_customer',
            'metadata': {'type': REFUND_PURPOSE, 'posting_purchase_id': str(purchase.pk),
                         'posting_refund_id': str(refund_id), 'policy_hash': purchase.policy_hash,
                         'provider_mode': get_stripe_mode()},
        }
        instruction = PostingPublicationRefund.objects.create(id=refund_id, purchase=purchase,
            requested_by=actor, original_actor_id=actor.pk, request_key=key, request_hash=request_hash,
            parameters=parameters, parameter_hash=policy_fingerprint(parameters),
            amount_cents=purchase.amount_cents, reason=reason)
        # This commits before provider submission and excludes publication from
        # both automatic and manual recovery while the refund is unresolved.
        purchase.reconciliation_reason = 'PUBLICATION_REFUND_PENDING'
        purchase.save(update_fields=['reconciliation_reason', 'updated_at'])
        return instruction


def _validate_provider_refund(refund, instruction, purchase, payment):
    refund_id = value(refund, 'id')
    metadata = value(refund, 'metadata') or {}
    if (value(refund, 'object') != 'refund'
            or not isinstance(refund_id, str) or not re.fullmatch(r're_[A-Za-z0-9_]+', refund_id)
            or instruction.stripe_refund_id and refund_id != instruction.stripe_refund_id
            or policy_fingerprint(instruction.parameters) != instruction.parameter_hash
            or _object_id(value(refund, 'payment_intent')) != payment.stripe_payment_intent_id
            or type(value(refund, 'amount')) is not int or value(refund, 'amount') != instruction.amount_cents
            or instruction.amount_cents != purchase.amount_cents
            or value(refund, 'currency') != purchase.currency
            or any(str(value(metadata, name, '')) != str(expected)
                   for name, expected in instruction.parameters['metadata'].items())):
        raise ValueError('The provider refund does not match its recorded instruction.')
    return refund_id


def reconcile_publication_refund(refund):
    """Accept only a signed webhook object or a verified server provider result."""
    metadata = value(refund, 'metadata') or {}
    if value(metadata, 'type') != REFUND_PURPOSE:
        return False
    try:
        instruction_id = uuid.UUID(str(value(metadata, 'posting_refund_id')))
    except (ValueError, TypeError, AttributeError) as exc:
        raise ValueError('Refund instruction identity is invalid.') from exc
    seed = PostingPublicationRefund.objects.get(pk=instruction_id)
    with transaction.atomic():
        # Matches callback order: Purchase -> Attempt -> Payment. This extra
        # refund row always follows Purchase and can never race publication.
        purchase = PostingPurchase.objects.select_for_update().get(pk=seed.purchase_id)
        instruction = PostingPublicationRefund.objects.select_for_update().get(pk=seed.pk)
        payment = ShiftPayment.objects.select_for_update().get(pk=purchase.payment_id)
        refund_id = _validate_provider_refund(refund, instruction, purchase, payment)
        if purchase.original_published_shift_id is not None:
            raise ValueError('An unpublished-failure refund cannot be applied to a published advertisement.')
        instruction.stripe_refund_id = refund_id
        provider_state = value(refund, 'status')
        if provider_state == 'succeeded':
            # A late pending/failed delivery cannot undo a verified success.
            instruction.state = instruction.State.SUCCEEDED
            payment.refunded_amount_aud = Decimal(instruction.amount_cents) / 100
            payment.status = 'refunded'
            payment.stripe_refund_id = refund_id
            payment.reconciliation_required = False
            payment.reconciliation_reason = ''
            payment.save(update_fields=['refunded_amount_aud', 'status', 'stripe_refund_id',
                                        'reconciliation_required', 'reconciliation_reason'])
            purchase.reconciliation_reason = 'PUBLICATION_FAILURE_REFUNDED'
            purchase.publication_state = purchase.Publication.RECONCILIATION
            purchase.save(update_fields=['reconciliation_reason', 'publication_state', 'updated_at'])
            record_refund_notice(payment)
        elif instruction.state != instruction.State.SUCCEEDED:
            instruction.state = (instruction.State.SUBMITTED if provider_state in ('pending', 'requires_action')
                                 else instruction.State.REVIEW)
        instruction.save(update_fields=['stripe_refund_id', 'state', 'updated_at'])
    return True


def submit_publication_refund(*, actor, purchase_id, refund_id):
    seed = PostingPurchase.objects.get(pk=purchase_id)
    with transaction.atomic():
        _refund_scope(actor, seed, locked=True)
        purchase = PostingPurchase.objects.select_for_update().get(pk=seed.pk)
        instruction = PostingPublicationRefund.objects.select_for_update().filter(pk=refund_id, purchase=purchase).first()
        if instruction is None:
            raise PostingPurchaseConflict('Review the retained refund instruction for this purchase.',
                                          'POSTING_REFUND_IDENTITY_INVALID')
        if instruction.state == instruction.State.SUCCEEDED:
            return instruction
        if (purchase.original_published_shift_id is not None
                or purchase.reconciliation_reason not in ('PUBLICATION_REFUND_PENDING', 'POSTING_REFUND_POLICY_REVIEW')
                or policy_fingerprint(instruction.parameters) != instruction.parameter_hash):
            raise PostingPurchaseConflict('The retained publication refund requires reconciliation.')
        if not instruction.stripe_refund_id:
            assert_can_create_shift_charge('posting_refund')
            if timezone.now() - instruction.created_at >= timedelta(hours=23):
                # Stripe may prune an idempotency key after 24 hours. Retain
                # uncertainty instead of risking a new instruction after that.
                raise PostingPurchaseUncertain()
        parameters = deepcopy(instruction.parameters)
    try:
        result = (stripe.Refund.retrieve(instruction.stripe_refund_id) if instruction.stripe_refund_id
                  else stripe.Refund.create(**parameters, idempotency_key=f'posting-failure-refund:{instruction.pk}'))
        reconcile_publication_refund(result)
    except Exception as exc:
        PostingPublicationRefund.objects.filter(pk=instruction.pk,
            state=PostingPublicationRefund.State.PREPARED).update(
                state=PostingPublicationRefund.State.UNKNOWN, updated_at=timezone.now())
        raise PostingPurchaseUncertain() from exc
    instruction.refresh_from_db()
    # Keep the financial receipt even if authority changed during provider IO;
    # never release its private details to a now-revoked operator.
    _refund_scope(actor, purchase)
    return instruction


def publication_refund_projection(purchase):
    row = PostingPublicationRefund.objects.filter(purchase=purchase).first()
    if row is None:
        return None
    return {'id': str(row.pk), 'state': row.state, 'amount_cents': row.amount_cents,
            'reason': row.reason, 'created_at': row.created_at.isoformat()}
