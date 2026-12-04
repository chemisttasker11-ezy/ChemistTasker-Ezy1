"""Recoverable provider operations for an already persisted posting attempt."""
from datetime import datetime, timedelta, timezone as datetime_timezone
import re
from urllib.parse import urlsplit

from django.db import transaction
from django.utils import timezone

from .models import PostingPurchase, PostingPurchaseAttempt
from .platform_invoices import verify_saved_invoice_configuration
from .posting_purchase_policy import (authorize_policy_operation, policy_fingerprint,
                                      resolve_posting_purchase_policy)
from .posting_purchase_validation import (publication_actor_scope, require_purchase_scope,
                                          validate_posting_payload)
from .posting_purchase_errors import PostingPurchaseConflict, PostingPurchaseUncertain
from .release_guards import assert_can_create_shift_charge
from .stripe_support import stripe, stripe_object_value as value


def _attempt_for_actor(purchase_id, attempt_id, actor, *, can_open):
    purchase = PostingPurchase.objects.get(pk=purchase_id)
    with transaction.atomic():
        actor, pharmacy, account = require_purchase_scope(actor, purchase, locked=True,
                                                        include_original_actor=can_open)
        purchase = PostingPurchase.objects.select_for_update().get(pk=purchase.pk)
        attempt = PostingPurchaseAttempt.objects.select_for_update().get(pk=attempt_id, purchase=purchase)
        if can_open:
            if purchase.payment_id or attempt.state in (attempt.State.PAID, attempt.State.EXPIRED):
                raise PostingPurchaseConflict('This attempt is paid or expired. Read its current status before continuing.')
            publication_actor, pharmacy, account = publication_actor_scope(purchase)
            validate_posting_payload(publication_actor, pharmacy, purchase.posting_payload)
            policy = resolve_posting_purchase_policy(actor=publication_actor, pharmacy=pharmacy,
                posting_payload=purchase.posting_payload, billing_account=account)
            if policy_fingerprint(policy) != purchase.policy_hash:
                raise PostingPurchaseConflict('The posting terms changed. Reconcile the existing purchase before another payment.',
                                              'POSTING_POLICY_CHANGED')
            authorize_policy_operation(policy, 'publish', actor=publication_actor, pharmacy=pharmacy,
                posting_payload=purchase.posting_payload, purchase=purchase)
            assert_can_create_shift_charge('posting')
        if policy_fingerprint(attempt.parameters) != attempt.parameter_hash:
            raise PostingPurchaseConflict('The saved payment details require reconciliation.')
        return attempt


def _create_session(attempt):
    # Beyond Stripe's minimum retained-key window a replay may be a NEW session.
    # Keep the existing conservative 23-hour bound; never reset the attempt clock.
    if timezone.now() - attempt.created_at >= timedelta(hours=23):
        raise PostingPurchaseUncertain()
    return stripe.checkout.Session.create(**attempt.parameters,
        idempotency_key=f'posting-purchase:{attempt.pk}')


def _session_identity(session, attempt, *, expected_id=None):
    session_id = value(session, 'id')
    metadata = value(session, 'metadata') or {}
    if (not isinstance(session_id, str) or not re.fullmatch(r'cs_[A-Za-z0-9_]+', session_id)
            or expected_id and session_id != expected_id
            or value(session, 'mode') != 'payment'
            or value(session, 'livemode') is not (attempt.parameters['metadata']['provider_mode'] == 'live')
            or any(str(value(metadata, key, '')) != str(expected)
                   for key, expected in attempt.parameters['metadata'].items())
            or value(session, 'client_reference_id') != str(attempt.purchase_id)):
        raise ValueError('Posting checkout response does not match the persisted attempt.')
    return session_id


def _save_session(attempt, session):
    session_id = _session_identity(session, attempt, expected_id=attempt.stripe_session_id or None)
    if (value(session, 'status') != 'open' or value(session, 'payment_status') != 'unpaid'
            or value(session, 'currency') != attempt.purchase.currency
            or type(value(session, 'amount_total')) is not int
            or value(session, 'amount_total') != attempt.purchase.amount_cents):
        raise ValueError('Posting checkout must match the exact reviewed unpaid amount.')
    url = value(session, 'url')
    parts = urlsplit(url) if isinstance(url, str) else None
    if (parts is None or parts.scheme != 'https' or parts.hostname != 'checkout.stripe.com'
            or parts.username or parts.password or parts.port not in (None, 443)):
        raise ValueError('Posting checkout response has no supported hosted URL.')
    expires = value(session, 'expires_at')
    expiry = datetime.fromtimestamp(expires, datetime_timezone.utc) if type(expires) is int else None
    with transaction.atomic():
        purchase = PostingPurchase.objects.select_for_update().get(pk=attempt.purchase_id)
        current = PostingPurchaseAttempt.objects.select_for_update().get(pk=attempt.pk)
        if current.stripe_session_id and current.stripe_session_id != session_id:
            raise ValueError('An attempt cannot own two provider sessions.')
        if current.state in (current.State.PAID, current.State.EXPIRED) or purchase.payment_id:
            return None
        current.stripe_session_id, current.checkout_url = session_id, url
        current.provider_expires_at, current.state = expiry, current.State.OPEN
        current.save(update_fields=['stripe_session_id', 'checkout_url', 'provider_expires_at', 'state', 'updated_at'])
        return url


def _mark_unknown(attempt):
    # Do not erase a callback, a concurrently persisted ID, or confirmed expiry.
    PostingPurchaseAttempt.objects.filter(pk=attempt.pk, state=PostingPurchaseAttempt.State.PREPARED).update(
        state=PostingPurchaseAttempt.State.UNKNOWN, updated_at=timezone.now())


def open_posting_checkout(*, actor, purchase_id, attempt_id):
    attempt = _attempt_for_actor(purchase_id, attempt_id, actor, can_open=True)
    verify_saved_invoice_configuration(attempt.parameters)
    if attempt.checkout_url:
        # The read-only provider preflight may have outlived this actor's
        # authority. Recheck after it finishes before releasing a hosted URL.
        current = _attempt_for_actor(purchase_id, attempt_id, actor, can_open=True)
        return current.checkout_url if current.state == current.State.OPEN else None
    try:
        url = _save_session(attempt, _create_session(attempt))
    except PostingPurchaseUncertain:
        _mark_unknown(attempt)
        raise
    except Exception as exc:
        _mark_unknown(attempt)
        raise PostingPurchaseUncertain() from exc
    if url:
        # Preserve the provider's committed identity even if access was revoked
        # during the call, but do not return its URL to the former actor.
        current = _attempt_for_actor(purchase_id, attempt_id, actor, can_open=True)
        return current.checkout_url if current.state == current.State.OPEN else None
    return None


def expire_posting_checkout(*, actor, purchase_id, attempt_id):
    attempt = _attempt_for_actor(purchase_id, attempt_id, actor, can_open=False)
    if attempt.state == attempt.State.PAID:
        raise PostingPurchaseConflict('This payment was received and cannot be expired.')
    if attempt.state == attempt.State.EXPIRED:
        return attempt
    try:
        session = (stripe.checkout.Session.retrieve(attempt.stripe_session_id)
                   if attempt.stripe_session_id else _create_session(attempt))
        session_id = _session_identity(session, attempt, expected_id=attempt.stripe_session_id or None)
        if value(session, 'status') == 'open' and value(session, 'payment_status') == 'unpaid':
            session = stripe.checkout.Session.expire(session_id)
            _session_identity(session, attempt, expected_id=session_id)
        if value(session, 'status') != 'expired' or value(session, 'payment_status') != 'unpaid':
            raise PostingPurchaseConflict('The provider has not confirmed this attempt expired and unpaid. Check its payment status.')
        with transaction.atomic():
            purchase = PostingPurchase.objects.select_for_update().get(pk=attempt.purchase_id)
            current = PostingPurchaseAttempt.objects.select_for_update().get(pk=attempt.pk)
            if current.state == current.State.PAID or purchase.payment_id:
                raise PostingPurchaseConflict('Payment arrived while expiry was checked. No new payment is allowed.')
            if current.stripe_session_id and current.stripe_session_id != session_id:
                raise PostingPurchaseConflict('The provider identity requires reconciliation.')
            current.stripe_session_id, current.state, current.checkout_url = session_id, current.State.EXPIRED, ''
            current.save(update_fields=['stripe_session_id', 'state', 'checkout_url', 'updated_at'])
            return current
    except (PostingPurchaseConflict, PostingPurchaseUncertain):
        raise
    except Exception as exc:
        _mark_unknown(attempt)
        raise PostingPurchaseUncertain() from exc
