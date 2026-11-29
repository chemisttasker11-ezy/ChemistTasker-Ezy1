"""Authorized subscription checkout, reads and seat adjustment workflows."""
import logging

from django.db import transaction
from rest_framework import status
from rest_framework.response import Response
from rest_framework.exceptions import APIException

from .checkout_urls import (
    extra_seat_return_urls as _extra_seat_return_urls,
    subscription_return_urls as _subscription_return_urls,
)
from .models import OwnerSubscription
from .platform_invoices import verified_invoice_configuration, subscription_invoice_parameters
from .subscription_purchases import prepare_purchase, open_purchase
from .subscription_cancellation import cancellation_preview, cancellation_status, prepare_cancellation, process_cancellation
from .subscription_grace import effective_staff_count, subscription_is_active
from .stripe_support import (
    BASE_SUB_PRICE,
    EXTRA_SEAT_PRICE,
    _build_extra_seat_metadata,
    _build_subscription_metadata,
    _stripe_object_value,
    stripe,
)
from .subscriptions import (
    get_or_create_subscription_for_account as _get_or_create_subscription_for_account,
    get_subscription_for_account as _get_subscription_for_account,
    serialize_subscription as _serialize_subscription,
    subscription_lookup_from_account,
)
from .utils import billing_account_display_name


logger = logging.getLogger(__name__)


def create_subscription_checkout(user, account, pharmacy, staff_count, payment_method_input, platform):
    try:
        subscription = _get_or_create_subscription_for_account(account)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    if subscription.status == 'active' and subscription.stripe_subscription_id:
        return Response({'error': 'An active subscription already exists for this billing account.'}, status=status.HTTP_400_BAD_REQUEST)

    if subscription.stripe_subscription_id:
        # Local grace expiry withdraws benefits, not the provider's recurring
        # charge. Reconcile that exact plan before permitting any replacement.
        try:
            existing = stripe.Subscription.retrieve(subscription.stripe_subscription_id)
        except Exception:
            logger.exception('Existing subscription could not be reconciled before checkout')
            return Response({'error': 'Could not verify the existing subscription. Refresh billing and try again.'}, status=503)
        if (_stripe_object_value(existing, 'id') != subscription.stripe_subscription_id
                or _stripe_object_value(existing, 'customer') != subscription.stripe_customer_id):
            return Response({'error': 'The existing provider subscription could not be verified for this account.'}, status=409)
        if _stripe_object_value(existing, 'status') not in ('canceled', 'incomplete_expired'):
            return Response({'error': 'This account still has a subscription at the payment provider. Resolve its renewal invoice or cancel it before starting a replacement.'}, status=409)

    success_url, cancel_url = _subscription_return_urls(account, platform=platform)

    if payment_method_input not in ('card', 'invoice'):
        return Response({'error': 'Choose card or invoice payment.'}, status=400)
    billing_contact = account.get('billing_contact') or user
    customer_parameters = {'email': getattr(billing_contact, 'email', None) or user.email,
                           'name': billing_account_display_name(account)}
    line_items = [{'price': BASE_SUB_PRICE, 'quantity': 1}]
    config = verified_invoice_configuration(line_items, customer_id=subscription.stripe_customer_id, recurring=True)
    metadata = _build_subscription_metadata(account, actor_user=user, staff_count=staff_count, pharmacy=pharmacy)
    metadata['platform_invoice_config_hash'] = config['fingerprint']
    if payment_method_input == 'invoice':
        parameters = {'items': line_items, 'collection_method': 'send_invoice', 'days_until_due': 7,
            **subscription_invoice_parameters(config, metadata=metadata, direct=True)}
    else:
        parameters = {'payment_method_types': ['card'], 'line_items': line_items, 'mode': 'subscription',
            'success_url': success_url, 'cancel_url': cancel_url, 'metadata': metadata,
            'billing_address_collection': 'required',
            'subscription_data': subscription_invoice_parameters(config, metadata=metadata)}
    attempt = prepare_purchase(subscription_id=subscription.pk, actor=user, component='base',
        method=payment_method_input, parameters=parameters, customer_parameters=customer_parameters)
    return Response(open_purchase(attempt.pk))


def current_subscription(account):
    subscription = _get_subscription_for_account(account)
    payload = _serialize_subscription(subscription)
    primary = subscription
    if account['scope'] == 'organization' and account.get('organization'):
        # The established entitlement read may fall back to an owner's plan.
        # Its private renewal invoice must never be exposed to an organization
        # administrator. Recovery actions always belong to the primary account.
        primary = OwnerSubscription.objects.filter(organization=account['organization']).first()
        primary_payload = _serialize_subscription(primary)
        for key in ('paymentOverdue', 'graceUntil', 'extraSeatGraceUntil', 'renewalPayments'):
            payload.pop(key, None)
            if key in primary_payload:
                payload[key] = primary_payload[key]
    cancellation = cancellation_status(primary)
    if cancellation:
        payload['cancellation'] = cancellation
    payload.update({
        'billingScope': account['scope'],
        'accountName': billing_account_display_name(account),
    })
    return Response(payload)


def review_subscription_cancellation(account):
    subscription = OwnerSubscription.objects.filter(**subscription_lookup_from_account(account)).first()
    if not subscription:
        return Response({'detail': 'This billing account has no subscription to cancel.'}, status=400)
    result = cancellation_preview(subscription)
    from django.db.models import Q
    pending = subscription.cancellation_requests.filter(Q(base_state='pending') | Q(extra_state='pending')).order_by('created_at').first()
    if pending:
        result['pendingRequest'] = {'requestKey': str(pending.request_key), 'scope': pending.scope, 'previewToken': pending.preview_token}
    return Response(result)


def cancel_subscription_renewal(*, account, user, data):
    request = prepare_cancellation(lookup=subscription_lookup_from_account(account), user=user, data=data)
    result = process_cancellation(request.pk)
    return Response(result, status=202 if result['status'] == 'pending' else 200)


def update_subscription_seats(user, account, desired_staff_count, platform):
    scope = {'owner': account['owner_user']} if account['scope'] == 'owner' else {
        'organization': account['organization'],
    }
    try:
        with transaction.atomic():
            subscription = OwnerSubscription.objects.select_for_update().filter(**scope).first()
            if not subscription or not subscription_is_active(subscription) or subscription.status == 'canceled' or not subscription.stripe_subscription_id:
                return Response({'error': 'No active subscription found for this billing account.'}, status=400)
            from django.db.models import Q
            if (subscription.base_cancellation_at
                    or (subscription.stripe_extra_seat_subscription_id and subscription.extra_seat_cancellation_at)
                    or subscription.cancellation_requests.filter(Q(base_state='pending') | Q(extra_state='pending')).exists()):
                return Response({'error': 'A renewal cancellation is scheduled or awaiting confirmation. Resolve it before changing seats.'}, status=409)
            desired_extra = desired_staff_count - 5
            current_extra = effective_staff_count(subscription) - 5

            if subscription.stripe_extra_seat_subscription_id:
                # Verify the existing subscription and its item at Stripe:
                # never mutate a different customer's or unrelated price item.
                provider = stripe.Subscription.retrieve(subscription.stripe_extra_seat_subscription_id)
                if (_stripe_object_value(provider, 'id') != subscription.stripe_extra_seat_subscription_id
                        or _stripe_object_value(provider, 'customer') != subscription.stripe_customer_id):
                    return Response({'error': 'Stripe subscription customer does not match this billing account.'}, status=409)
                if _stripe_object_value(provider, 'status') not in ('active', 'trialing'):
                    return Response({'error': 'Extra-seat subscription is not active at Stripe.'}, status=409)
                items = _stripe_object_value(_stripe_object_value(provider, 'items', {}), 'data', [])
                matching = [
                    item for item in items
                    if _stripe_object_value(_stripe_object_value(item, 'price', {}), 'id') == EXTRA_SEAT_PRICE
                ]
                if len(matching) != 1 or len(items) != 1:
                    return Response({'error': 'Cannot safely identify the single extra-seat price item.'}, status=409)

                config = verified_invoice_configuration([{'price': EXTRA_SEAT_PRICE, 'quantity': max(desired_extra, 1)}],
                    customer_id=subscription.stripe_customer_id, recurring=True)
                # A lost response may already have changed the provider quantity.
                # Reconcile it without emitting another proration request.
                if int(_stripe_object_value(matching[0], 'quantity', -1)) == desired_extra:
                    subscription.staff_count = desired_staff_count
                    subscription.save(update_fields=['staff_count', 'updated_at'])
                    return Response({**_serialize_subscription(subscription), 'message': 'Seat quantity confirmed.',
                        'billingScope': account['scope'], 'accountName': billing_account_display_name(account)})
                # New proration uses the same inclusive gross price and verified
                # issuer; previously finalized invoices are never modified.
                updated = stripe.Subscription.modify(
                    subscription.stripe_extra_seat_subscription_id,
                    items=[{'id': _stripe_object_value(matching[0], 'id'),
                            'quantity': desired_extra}],
                    proration_behavior='create_prorations',
                    payment_behavior='error_if_incomplete',
                    **subscription_invoice_parameters(config, metadata=_build_extra_seat_metadata(
                        account, actor_user=user, extra_seat_count=desired_extra), direct=True),
                )
                updated_items = _stripe_object_value(_stripe_object_value(updated, 'items', {}), 'data', [])
                matching_updated = [
                    item for item in updated_items
                    if _stripe_object_value(_stripe_object_value(item, 'price', {}), 'id') == EXTRA_SEAT_PRICE
                ]
                if (_stripe_object_value(updated, 'status') not in ('active', 'trialing')
                        or len(matching_updated) != 1
                        or int(_stripe_object_value(matching_updated[0], 'quantity', -1)) != desired_extra):
                    raise ValueError('Stripe did not confirm the requested seat quantity.')
                subscription.staff_count = desired_staff_count
                subscription.save(update_fields=['staff_count', 'updated_at'])
                payload = _serialize_subscription(subscription)
                payload.update({
                    'message': 'Existing extra-seat subscription quantity updated at Stripe.',
                    'billingScope': account['scope'],
                    'accountName': billing_account_display_name(account),
                })
                return Response(payload)

            if desired_extra == current_extra:
                return Response({
                    **_serialize_subscription(subscription),
                    'message': 'No seat change detected.',
                    'billingScope': account['scope'],
                    'accountName': billing_account_display_name(account),
                })
            if desired_extra < 1:
                return Response({'error': 'No purchased extra-seat subscription exists to resize.'}, status=409)
            # Finish the read/validation transaction before persisting the
            # intent and making a provider mutation. It must survive a timeout.
            subscription_id = subscription.pk
        success_url, cancel_url = _extra_seat_return_urls(account, platform=platform)
        line_items = [{'price': EXTRA_SEAT_PRICE, 'quantity': desired_extra}]
        config = verified_invoice_configuration(line_items, customer_id=subscription.stripe_customer_id, recurring=True)
        metadata = _build_extra_seat_metadata(account, actor_user=user, extra_seat_count=desired_extra)
        metadata['platform_invoice_config_hash'] = config['fingerprint']
        parameters = {'payment_method_types': ['card'], 'line_items': line_items, 'mode': 'subscription',
            'success_url': success_url, 'cancel_url': cancel_url, 'metadata': metadata,
            'billing_address_collection': 'required',
            'subscription_data': subscription_invoice_parameters(config, metadata=metadata)}
        contact = account.get('billing_contact') or user
        attempt = prepare_purchase(subscription_id=subscription_id, actor=user, component='extra_seats',
            method='card', parameters=parameters, customer_parameters={
                'email': getattr(contact, 'email', None) or user.email, 'name': billing_account_display_name(account)})
        return Response({**open_purchase(attempt.pk), 'message': 'Redirecting to Stripe to purchase extra seats.'})
    except APIException:
        raise
    except stripe.error.StripeError:
        logger.exception('Stripe extra-seat quantity adjustment failed')
        return Response({'error': 'Stripe could not update the extra-seat subscription.'}, status=400)
    except Exception:
        logger.exception('Unexpected extra-seat billing reconciliation error')
        return Response({'error': 'Unable to confirm the seat adjustment.'}, status=409)
