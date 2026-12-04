"""Durable subscription purchases shared by base-plan and extra-seat checkout.

Persist an intent before provider mutation. Every response-lost retry uses the
same customer and checkout idempotency keys and the identical frozen payload.
An unknown outcome older than the provider key retention requires reconciliation.
"""
from copy import deepcopy
from datetime import timedelta
from hashlib import sha256
import json

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import APIException, PermissionDenied

from .models import OwnerSubscription, SubscriptionPurchase
from .platform_invoices import RECURRING_PRICES, object_id, verified_invoice_configuration
from .stripe_support import stripe, stripe_object_value as value
from .subscription_authority import still_authorized as _still_authorized
from .subscription_grace import subscription_is_active

PROVIDER_FIELDS = {'base': 'stripe_subscription_id', 'extra_seats': 'stripe_extra_seat_subscription_id'}


class PurchaseConflict(APIException):
    status_code = 409
    default_detail = 'A subscription checkout is already in progress. Continue it or wait for its confirmed expiry before changing the purchase.'


class PurchaseUncertain(APIException):
    status_code = 503
    default_detail = 'The subscription purchase is not confirmed. Retry the same request or contact support; another charge has not been opened.'

    def __init__(self, detail=None):
        super().__init__({'code': 'SUBSCRIPTION_PURCHASE_UNCERTAIN', 'detail': detail or self.default_detail})


def _metadata(metadata):
    # Stripe serializes metadata values to strings even when the SDK accepted
    # integer account IDs in the request. Preserve every key and compare values.
    return {str(key): str(item) for key, item in dict(metadata or {}).items()}


def _read_open_session(attempt, subscription):
    try:
        session = stripe.checkout.Session.retrieve(attempt.provider_id)
    except Exception as exc:
        raise PurchaseUncertain() from exc
    if (value(session, 'id') != attempt.provider_id
            or object_id(value(session, 'customer')) != subscription.stripe_customer_id
            or attempt.parameters.get('customer') != subscription.stripe_customer_id):
        raise PurchaseUncertain()
    return session


def _assert_purchase_allowed(subscription, component):
    # This check belongs under the same account lock as cancellation. The
    # HTTP adapter's earlier seat review cannot authorize a later purchase.
    if component == 'extra_seats' and (
            not subscription_is_active(subscription) or subscription.status == 'canceled'
            or not subscription.stripe_subscription_id or subscription.base_cancellation_at
            or (subscription.stripe_extra_seat_subscription_id and subscription.extra_seat_cancellation_at)
            or subscription.cancellation_requests.filter(Q(base_state='pending') | Q(extra_state='pending')).exists()):
        raise PurchaseConflict('The subscription changed or its renewal is being cancelled. Refresh billing before buying extra seats.')


def prepare_purchase(*, subscription_id, actor, component, method, parameters, customer_parameters):
    parameters = json.loads(json.dumps(parameters))
    customer_parameters = json.loads(json.dumps(customer_parameters))
    fingerprint = sha256(json.dumps({'parameters': parameters, 'customer': customer_parameters, 'method': method},
        sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    with transaction.atomic(durable=True):
        subscription = OwnerSubscription.objects.select_for_update().get(pk=subscription_id)
        _assert_purchase_allowed(subscription, component)
        active = subscription.purchases.filter(component=component, state__in=['prepared', 'open']).first()
        if active and active.state == 'open':
            session = _read_open_session(active, subscription)
            if value(session, 'status') == 'expired':
                active.state = 'expired'; active.save(update_fields=['state', 'updated_at']); active = None
            elif value(session, 'status') != 'open':
                raise PurchaseConflict('The payment provider has completed this checkout. Refresh billing while its payment is confirmed.')
        if active:
            if active.parameter_hash != fingerprint or active.requested_by_id != actor.pk:
                raise PurchaseConflict()
            return active
        attempt = SubscriptionPurchase(subscription=subscription, requested_by=actor, component=component,
            method=method, previous_provider_id=getattr(subscription, PROVIDER_FIELDS[component]) or '',
            parameters=parameters, customer_parameters=customer_parameters, parameter_hash=fingerprint)
        if not _still_authorized(attempt, subscription):
            raise PermissionDenied('You no longer have permission to manage this billing account.')
        # A competing checkout completion may have arrived after the caller's
        # preliminary read. Never create an extra recurring plan behind it.
        if component == 'extra_seats' and subscription.stripe_extra_seat_subscription_id:
            raise PurchaseConflict('Extra seats were already purchased. Refresh billing before changing their quantity.')
        if component == 'base' and subscription.stripe_subscription_id:
            try:
                provider = stripe.Subscription.retrieve(subscription.stripe_subscription_id)
            except Exception as exc:
                raise PurchaseUncertain() from exc
            if (value(provider, 'id') != subscription.stripe_subscription_id
                    or value(provider, 'customer') != subscription.stripe_customer_id
                    or value(provider, 'status') not in ('canceled', 'incomplete_expired')):
                raise PurchaseConflict('This account already has a subscription. Resolve its renewal before starting another.')
        attempt.parameters.setdefault('metadata', {})['subscription_purchase_id'] = str(attempt.pk)
        if method == 'card':
            attempt.parameters['subscription_data']['metadata']['subscription_purchase_id'] = str(attempt.pk)
        attempt.save()
        return attempt


def open_purchase(attempt_id):
    try:
        initial = SubscriptionPurchase.objects.only('subscription_id').get(pk=attempt_id)
        # Commit the customer binding independently of the external purchase.
        # If Checkout creates a plan but its response is lost, the signed
        # webhook can still identify the account and the exact frozen intent.
        with transaction.atomic(durable=True):
            subscription = OwnerSubscription.objects.select_for_update().get(pk=initial.subscription_id)
            attempt = SubscriptionPurchase.objects.select_for_update().get(pk=attempt_id)
            _assert_purchase_allowed(subscription, attempt.component)
            if not _still_authorized(attempt, subscription):
                raise PermissionDenied('You no longer have permission to manage this billing account.')
            customer_id = attempt.parameters.get('customer')
            if customer_id and customer_id != subscription.stripe_customer_id:
                raise PurchaseConflict('The billing customer changed. Contact support before retrying this purchase.')
            if attempt.state == 'prepared' and not customer_id:
                if (getattr(subscription, PROVIDER_FIELDS[attempt.component]) or '') != attempt.previous_provider_id:
                    raise PurchaseConflict('The subscription changed. Refresh billing before making another purchase.')
                config = verified_invoice_configuration(attempt.parameters.get('line_items', attempt.parameters.get('items', [])),
                    customer_id=subscription.stripe_customer_id, recurring=True)
                if attempt.parameters['metadata'].get('platform_invoice_config_hash') != config['fingerprint']:
                    raise PurchaseConflict('Invoice configuration changed. Contact support to reconcile the existing checkout.')
                if timezone.now() - attempt.created_at >= timedelta(hours=23):
                    raise PurchaseUncertain()
                if not subscription.stripe_customer_id:
                    customer = stripe.Customer.create(**attempt.customer_parameters,
                        idempotency_key=f'subscription-customer:{attempt.pk}')
                    customer_id = object_id(customer)
                    if not isinstance(customer_id, str) or not customer_id.startswith('cus_'):
                        raise PurchaseUncertain()
                    subscription.stripe_customer_id = customer_id
                    subscription.save(update_fields=['stripe_customer_id', 'updated_at'])
                attempt.parameters['customer'] = subscription.stripe_customer_id
                attempt.save(update_fields=['parameters', 'updated_at'])
        with transaction.atomic():
            subscription = OwnerSubscription.objects.select_for_update().get(pk=initial.subscription_id)
            attempt = SubscriptionPurchase.objects.select_for_update().get(pk=attempt_id)
            _assert_purchase_allowed(subscription, attempt.component)
            if not _still_authorized(attempt, subscription):
                raise PermissionDenied('You no longer have permission to manage this billing account.')
            if attempt.state == 'complete':
                if attempt.method == 'invoice':
                    return {'message': 'Invoice sent. Check your email.', 'subscription_id': attempt.provider_id}
                raise PurchaseConflict('This checkout is already paid. Refresh billing to see the confirmed subscription.')
            if attempt.state == 'expired':
                raise PurchaseConflict('This checkout has expired. Review billing before starting a new purchase.')
            if (getattr(subscription, PROVIDER_FIELDS[attempt.component]) or '') != attempt.previous_provider_id:
                raise PurchaseConflict('The subscription changed. Refresh billing before making another purchase.')
            config = verified_invoice_configuration(attempt.parameters.get('line_items', attempt.parameters.get('items', [])),
                customer_id=subscription.stripe_customer_id, recurring=True)
            if attempt.parameters['metadata'].get('platform_invoice_config_hash') != config['fingerprint']:
                raise PurchaseConflict('Invoice configuration changed. Contact support to reconcile the existing checkout.')
            if attempt.state == 'open':
                session = _read_open_session(attempt, subscription)
                if value(session, 'status') != 'open':
                    raise PurchaseConflict('This checkout is no longer open. Refresh billing to reconcile its outcome.')
                return {'url': attempt.provider_url}
            if timezone.now() - attempt.created_at >= timedelta(hours=23):
                raise PurchaseUncertain('The original purchase needs payment-provider reconciliation. Contact support before starting another charge.')
            parameters = deepcopy(attempt.parameters)
            if parameters.get('customer') != subscription.stripe_customer_id:
                raise PurchaseConflict('The billing customer changed. Contact support before retrying this purchase.')
            if attempt.method == 'invoice':
                provider = stripe.Subscription.create(**parameters, idempotency_key=f'subscription-purchase:{attempt.pk}')
                provider_id = value(provider, 'id')
                if (not isinstance(provider_id, str) or not provider_id.startswith('sub_')
                        or object_id(value(provider, 'customer')) != subscription.stripe_customer_id):
                    raise PurchaseUncertain()
                subscription.stripe_subscription_id = provider_id
                subscription.status = 'inactive'
                subscription.base_cancellation_at = None
                subscription.current_period_end = None
                subscription.save(update_fields=['stripe_subscription_id', 'status', 'base_cancellation_at', 'current_period_end', 'updated_at'])
                attempt.provider_id = provider_id; attempt.state = 'complete'
                result = {'message': 'Invoice sent. Check your email.', 'subscription_id': provider_id}
            else:
                session = stripe.checkout.Session.create(**parameters, idempotency_key=f'subscription-purchase:{attempt.pk}')
                provider_id, url = value(session, 'id'), value(session, 'url')
                if (not isinstance(provider_id, str) or not provider_id.startswith('cs_')
                        or not isinstance(url, str) or not url.startswith('https://')):
                    raise PurchaseUncertain()
                attempt.provider_id = provider_id; attempt.provider_url = url; attempt.state = 'open'
                result = {'url': url}
            attempt.save(update_fields=['provider_id', 'provider_url', 'state', 'updated_at'])
            return result
    except (APIException, PermissionDenied):
        raise
    except Exception as exc:
        # The committed prepared row survives this rollback. Never claim a
        # failed provider response proves that no customer or plan was created.
        raise PurchaseUncertain() from exc


def _verify_paid_purchase(attempt, subscription, *, metadata, customer_id):
    if (object_id(customer_id) != subscription.stripe_customer_id
            or attempt.parameters.get('customer') != subscription.stripe_customer_id
            or _metadata(attempt.parameters.get('metadata')) != _metadata(metadata)):
        raise ValueError('Subscription payment does not match its frozen purchase.')


def _expected_amount(attempt):
    lines = attempt.parameters.get('line_items', attempt.parameters.get('items', []))
    return sum(RECURRING_PRICES[row['price']] * row['quantity'] for row in lines)


def _verify_provider_purchase(attempt, subscription, provider, provider_id):
    items = value(value(provider, 'items') or {}, 'data', [])
    lines = attempt.parameters.get('line_items', attempt.parameters.get('items', []))
    if (value(provider, 'id') != provider_id
            or object_id(value(provider, 'customer')) != subscription.stripe_customer_id
            or _metadata(value(provider, 'metadata')) != _metadata(attempt.parameters.get('metadata'))
            or len(items) != 1 or len(lines) != 1
            or object_id(value(items[0], 'price')) != lines[0]['price']
            or value(items[0], 'quantity') != lines[0]['quantity']):
        raise ValueError('Subscription provider plan does not match its frozen purchase.')


def record_purchase_checkout(subscription, session, metadata, component, *, provider):
    purchase_id = metadata.get('subscription_purchase_id')
    if not purchase_id:
        return  # Historical checkout receipts retain their existing recovery.
    try:
        attempt = SubscriptionPurchase.objects.select_for_update().get(pk=purchase_id, subscription=subscription,
            component=component, method='card')
    except (SubscriptionPurchase.DoesNotExist, ValueError, TypeError) as exc:
        raise ValueError('Subscription checkout has no matching purchase intent.') from exc
    _verify_paid_purchase(attempt, subscription, metadata=metadata, customer_id=value(session, 'customer'))
    session_id = value(session, 'id')
    if (not isinstance(session_id, str) or not session_id.startswith('cs_')
            or attempt.provider_id not in ('', session_id)
            or value(session, 'mode') != 'subscription' or value(session, 'payment_status') != 'paid'
            or value(session, 'currency') != 'aud' or value(session, 'amount_total') != _expected_amount(attempt)
            or attempt.state not in ('prepared', 'open', 'complete')):
        raise ValueError('Subscription checkout does not match its frozen purchase.')
    provider_id = object_id(value(session, 'subscription'))
    current_id = getattr(subscription, PROVIDER_FIELDS[component]) or ''
    if attempt.state == 'complete':
        # Distinct event IDs may replay the same checkout after replacement or
        # seat resizing. Its initial receipt is already bound; current renewal
        # and subscription events own later quantities and entitlement.
        return False
    _verify_provider_purchase(attempt, subscription, provider, provider_id)
    if current_id not in ('', attempt.previous_provider_id, provider_id):
        raise ValueError('The paid purchase conflicts with a different current subscription; reconciliation is required.')
    # A response-lost create leaves a prepared row. The signed provider event
    # carries its unguessable receipt and the entire immutable metadata.
    attempt.provider_id = session_id
    attempt.state = 'complete'
    attempt.save(update_fields=['provider_id', 'state', 'updated_at'])
    return True


def recover_direct_invoice_purchase(invoice):
    """Reconcile a paid first invoice after send_invoice's response was lost.

    A signed invoice's subscription metadata carries the durable intent. It
    never authorizes an unrecorded new purchase or changes a different plan.
    """
    details = value(invoice, 'subscription_details') or value(value(invoice, 'parent') or {}, 'subscription_details') or {}
    metadata = value(details, 'metadata') or {}
    purchase_id = value(metadata, 'subscription_purchase_id')
    if not purchase_id:
        return None
    try:
        initial = SubscriptionPurchase.objects.get(pk=purchase_id)
    except (SubscriptionPurchase.DoesNotExist, ValueError, TypeError) as exc:
        raise ValueError('Subscription invoice has no matching purchase intent.') from exc
    if initial.method == 'card':
        # Card purchases are bound by their Checkout receipt. Their first and
        # later invoices carry the same subscription metadata, but are handled
        # by the normal renewal path once Checkout has linked the plan.
        return None
    if initial.component != 'base':
        raise ValueError('Subscription invoice has no matching purchase intent.')
    subscription = OwnerSubscription.objects.select_for_update().get(pk=initial.subscription_id)
    attempt = SubscriptionPurchase.objects.select_for_update().get(pk=initial.pk)
    _verify_paid_purchase(attempt, subscription, metadata=metadata, customer_id=value(invoice, 'customer'))
    provider_id = object_id(value(invoice, 'subscription')) or object_id(value(details, 'subscription'))
    if attempt.state == 'complete' and subscription.stripe_subscription_id != provider_id:
        return None  # A historical direct-purchase invoice cannot replace a later plan.
    if (not isinstance(provider_id, str) or not provider_id.startswith('sub_')
            or attempt.provider_id not in ('', provider_id)
            or subscription.stripe_subscription_id not in (None, '', attempt.previous_provider_id, provider_id)
            or value(invoice, 'status') != 'paid' or value(invoice, 'currency') != 'aud'
            or attempt.state not in ('prepared', 'complete')):
        raise ValueError('Subscription invoice does not match its frozen purchase.')
    if (attempt.state == 'prepared' or value(invoice, 'billing_reason') == 'subscription_create') and (
            value(invoice, 'billing_reason') != 'subscription_create'
            or value(invoice, 'total') != _expected_amount(attempt)):
        raise ValueError('Subscription invoice does not match its frozen purchase.')
    if attempt.state == 'prepared':
        provider = stripe.Subscription.retrieve(provider_id)
        _verify_provider_purchase(attempt, subscription, provider, provider_id)
        attempt.provider_id = provider_id
        attempt.state = 'complete'
        attempt.save(update_fields=['provider_id', 'state', 'updated_at'])
        subscription.stripe_subscription_id = provider_id
        subscription.status = 'inactive'
        subscription.base_cancellation_at = None
        subscription.current_period_end = None
        subscription.save(update_fields=['stripe_subscription_id', 'status', 'base_cancellation_at', 'current_period_end', 'updated_at'])
    return subscription
