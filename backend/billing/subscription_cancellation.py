"""Explicit period-end cancellation; independent durable base and addon outcomes."""
from hashlib import sha256
import json
import logging
from uuid import UUID

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import APIException, ValidationError

from .models import OwnerSubscription, SubscriptionCancellationRequest
from .stripe_support import BASE_SUB_PRICE, EXTRA_SEAT_PRICE, _stripe_object_value as value, stripe
from .subscription_grace import object_id, timestamp
from .subscription_authority import still_authorized as _still_authorized

logger = logging.getLogger(__name__)
COMPONENTS = {'base': ('base_subscription_id', 'base_state', 'base_ends_at', 'stripe_subscription_id', 'base_cancellation_at'),
              'extra_seats': ('extra_subscription_id', 'extra_state', 'extra_ends_at', 'stripe_extra_seat_subscription_id', 'extra_seat_cancellation_at')}
TERMINAL = ('canceled', 'incomplete_expired')


class ProviderUnavailable(APIException):
    status_code = 503
    default_detail = 'Could not verify your subscription with the payment provider. Try again.'


class PurchaseInProgress(APIException):
    status_code = 409
    default_detail = 'A subscription purchase is still in progress. Complete it or wait for its confirmed expiry before cancelling renewal. Contact support if its payment is uncertain.'


def _provider_end(provider, component):
    price = BASE_SUB_PRICE if component == 'base' else EXTRA_SEAT_PRICE
    items = value(value(provider, 'items') or {}, 'data', [])
    matching = [item for item in items if object_id(value(item, 'price')) == price]
    if len(items) != 1 or len(matching) != 1:
        raise ValidationError('Could not verify the single subscription price for cancellation.')
    return (timestamp(value(provider, 'cancel_at')) or timestamp(value(matching[0], 'current_period_end'))
            or timestamp(value(provider, 'current_period_end')) or timestamp(value(provider, 'ended_at')))


def _verify_provider(subscription, provider, expected):
    if (value(provider, 'id') != expected
            or object_id(value(provider, 'customer')) != subscription.stripe_customer_id):
        raise ValidationError('The provider subscription does not match this billing account.')


def _scheduled(provider):
    # Stripe schedules and custom cancellation dates can set cancel_at without
    # cancel_at_period_end. Never extend an already scheduled end date.
    return bool(value(provider, 'cancel_at_period_end') or timestamp(value(provider, 'cancel_at')))


def cancellation_preview(subscription):
    with transaction.atomic():
        subscription = OwnerSubscription.objects.select_for_update().get(pk=subscription.pk)
        # A collectible extra-seat Checkout is a future recurring obligation,
        # even before its provider plan ID is known. Never promise that all
        # renewals are cancelled while that obligation can still be created.
        from .subscription_purchases import _read_open_session

        for purchase in subscription.purchases.filter(state__in=['prepared', 'open']):
            if purchase.state == 'open' and value(_read_open_session(purchase, subscription), 'status') == 'expired':
                purchase.state = 'expired'
                purchase.save(update_fields=['state', 'updated_at'])
            else:
                raise PurchaseInProgress()
        return _settled_cancellation_preview(subscription)


def _settled_cancellation_preview(subscription):
    components = []
    for component, (_target, _state, _end, field, _deadline) in COMPONENTS.items():
        provider_id = getattr(subscription, field)
        if not provider_id:
            continue
        try:
            provider = stripe.Subscription.retrieve(provider_id)
        except Exception as exc:
            raise ProviderUnavailable() from exc
        _verify_provider(subscription, provider, provider_id)
        end = _provider_end(provider, component)
        ended = value(provider, 'status') in TERMINAL
        if end is None and not ended:
            raise ValidationError('The provider renewal date is unavailable. Refresh before cancelling.')
        components.append({'component': component, 'subscriptionId': provider_id,
            'endsAt': end.isoformat() if end else None, 'ended': ended,
            'scheduled': _scheduled(provider)})
    if not components:
        raise ValidationError('This billing account has no subscription to cancel.')
    encoded = json.dumps({'account': subscription.pk, 'customer': subscription.stripe_customer_id,
        'components': components}, sort_keys=True, separators=(',', ':'))
    return {'token': sha256(encoded.encode()).hexdigest(), 'components': components}


def prepare_cancellation(*, lookup, user, data):
    if data.get('confirmed') is not True:
        raise ValidationError('Explicit confirmation is required before cancelling renewal.')
    scope = data.get('scope')
    token = data.get('preview_token')
    if scope not in ('subscription', 'extra_seats') or not isinstance(token, str) or len(token) != 64:
        raise ValidationError('Review the current subscription before confirming cancellation.')
    try:
        request_key = UUID(str(data.get('request_key', '')))
    except (TypeError, ValueError):
        raise ValidationError('A valid cancellation request key is required.')
    with transaction.atomic():
        subscription = OwnerSubscription.objects.select_for_update().filter(**lookup).first()
        if not subscription:
            raise ValidationError('This billing account has no subscription to cancel.')
        previous = subscription.cancellation_requests.filter(request_key=request_key).first()
        if previous:
            if previous.scope != scope or previous.preview_token != token:
                raise ValidationError('This cancellation key was already used for a different confirmation.')
            return previous
        preview = cancellation_preview(subscription)
        if preview['token'] != token:
            raise ValidationError('The subscription changed. Review its current renewal dates before cancelling.')
        targets = {row['component']: row for row in preview['components']}
        required = 'base' if scope == 'subscription' else 'extra_seats'
        if required not in targets:
            raise ValidationError('The selected subscription component is unavailable.')
        fields = {}
        for component, (target, state, _end, _field, _deadline) in COMPONENTS.items():
            if component in targets and (scope == 'subscription' or component == 'extra_seats'):
                fields[target] = targets[component]['subscriptionId']
                fields[state] = 'pending'
        return SubscriptionCancellationRequest.objects.create(subscription=subscription, requested_by=user,
            request_key=request_key, scope=scope, preview_token=token, preview=preview,
            customer_id=subscription.stripe_customer_id, **fields)


def sync_provider_cancellation(subscription, component, provider):
    """Current verified provider state updates dates; no invoices/graces are changed."""
    _target, _state, _end, _provider_field, deadline = COMPONENTS[component]
    status = value(provider, 'status')
    ended = status in TERMINAL
    # Old webhook versions omit the flag. Absence cannot clear a known schedule.
    flag = value(provider, 'cancel_at_period_end')
    if flag is None and not timestamp(value(provider, 'cancel_at')):
        return
    date = _provider_end(provider, component) if _scheduled(provider) or ended else None
    fields = []
    if ended:
        paid_field = 'current_period_end' if component == 'base' else 'extra_seat_period_end'
        date = max(filter(None, (date, getattr(subscription, paid_field), timezone.now())))
        if component == 'base' and subscription.status != 'canceled':
            subscription.status = 'canceled'; fields.append('status')
    if getattr(subscription, deadline) != date:
        setattr(subscription, deadline, date); fields.append(deadline)
    if fields:
        subscription.save(update_fields=[*fields, 'updated_at'])


def _process_component(request_id, component):
    target, state, end_field, provider_field, _deadline = COMPONENTS[component]
    initial = SubscriptionCancellationRequest.objects.only('subscription_id').get(pk=request_id)
    with transaction.atomic():
        subscription = OwnerSubscription.objects.select_for_update().get(pk=initial.subscription_id)
        # The nullable actor must not join this lock query: PostgreSQL cannot
        # lock the nullable side of an outer join. Resolve the actor separately.
        request = SubscriptionCancellationRequest.objects.select_for_update().get(pk=request_id)
        if getattr(request, state) != 'pending':
            return
        provider_id = getattr(request, target)
        if not _still_authorized(request, subscription) or request.customer_id != subscription.stripe_customer_id:
            setattr(request, state, 'blocked'); request.save(update_fields=[state, 'updated_at']); return
        provider = stripe.Subscription.retrieve(provider_id)
        _verify_provider(subscription, provider, provider_id)
        ended = value(provider, 'status') in TERMINAL
        if getattr(subscription, provider_field) != provider_id and not ended:
            setattr(request, state, 'blocked'); request.save(update_fields=[state, 'updated_at']); return
        end = _provider_end(provider, component)
        scheduled = _scheduled(provider)
        expected = next(row['endsAt'] for row in request.preview['components'] if row['component'] == component)
        if not ended and not scheduled:
            if not end or end <= timezone.now() or end.isoformat() != expected:
                setattr(request, state, 'blocked'); request.save(update_fields=[state, 'updated_at']); return
            provider = stripe.Subscription.modify(provider_id, cancel_at_period_end=True,
                idempotency_key=f'subscription-cancel:{request.pk}:{component}')
            _verify_provider(subscription, provider, provider_id)
            end = _provider_end(provider, component)
            if not value(provider, 'cancel_at_period_end') or end is None:
                raise ProviderUnavailable('Cancellation was not confirmed by the provider. Retry to check this request.')
        # Never let a historical request update the entitlement of a replacement.
        if getattr(subscription, provider_field) == provider_id:
            sync_provider_cancellation(subscription, component, provider)
        setattr(request, state, 'confirmed'); setattr(request, end_field, end)
        request.save(update_fields=[state, end_field, 'updated_at'])


def cancellation_result(request):
    rows = []
    for component, (target, state, end, _provider, _deadline) in COMPONENTS.items():
        if getattr(request, target):
            rows.append({'component': component, 'state': getattr(request, state),
                'endsAt': getattr(request, end).isoformat() if getattr(request, end) else None})
    status = 'pending' if any(row['state'] == 'pending' for row in rows) else 'blocked' if any(row['state'] == 'blocked' for row in rows) else 'confirmed'
    return {'requestKey': str(request.request_key), 'status': status, 'components': rows,
        'message': {'pending': 'Cancellation is not fully confirmed yet. Retry to check the same request.',
            'blocked': 'Your account or renewal dates changed. Review billing before making a new cancellation request.',
            'confirmed': 'Renewal cancellation is confirmed for the dates shown. Outstanding invoices remain payable.'}[status]}


def process_cancellation(request_id):
    for component in COMPONENTS:
        try:
            _process_component(request_id, component)
        except ValidationError:
            state = COMPONENTS[component][1]
            SubscriptionCancellationRequest.objects.filter(pk=request_id, **{state: 'pending'}).update(**{state: 'blocked'})
        except Exception:
            # A response can be lost after Stripe accepted the update. Keep the
            # committed intent and reconcile it; never claim success or roll back
            # a separately confirmed component.
            logger.exception('Subscription cancellation response is unconfirmed: %s %s', request_id, component)
    return cancellation_result(SubscriptionCancellationRequest.objects.get(pk=request_id))


def retry_pending_cancellations():
    ids = list(SubscriptionCancellationRequest.objects.filter(Q(base_state='pending') | Q(extra_state='pending'))
        .order_by('created_at').values_list('pk', flat=True)[:100])
    for request_id in ids:
        process_cancellation(request_id)
    return len(ids)


def cancellation_status(subscription):
    if not subscription:
        return None
    result = {}
    for component, (target, state, end, provider_field, deadline) in COMPONENTS.items():
        provider_id = getattr(subscription, provider_field)
        if not provider_id:
            continue
        date = getattr(subscription, deadline)
        result[component] = {'subscriptionId': provider_id, 'scheduled': bool(date),
            'endsAt': date.isoformat() if date else None}
        if subscription.pk:
            request = subscription.cancellation_requests.filter(**{target: provider_id, state: 'pending'}).order_by('created_at').first()
            if request:
                result[component]['pendingRequestKey'] = str(request.request_key)
    return result or None
