"""Subscription lifecycle handlers invoked within the webhook delivery transaction."""
import logging

from django.db.models import Q
from django.utils import timezone

from .models import OwnerSubscription
from .money_alerts import record_subscription_payment
from .subscription_purchases import record_purchase_checkout, recover_direct_invoice_purchase
from .subscription_cancellation import sync_provider_cancellation
from .subscription_grace import (
    cancel_renewal_grace, effective_staff_count, invoice_subscription_id, invoice_period,
    object_id, recover_renewal_grace, register_renewal_grace,
)
from .stripe_support import (
    EXTRA_SEAT_PRICE,
    _get_subscription_from_customer,
    _get_subscription_from_metadata,
    _stripe_object_value,
    stripe,
)


logger = logging.getLogger(__name__)


def _current_entitlement(subscription, provider, component, invoice=None):
    grace = register_renewal_grace(subscription, provider, component, invoice)
    if grace:
        return timezone.now() < grace.grace_until
    return _stripe_object_value(provider, 'status') in ('active', 'trialing')


def handle_subscription_checkout(session, metadata, subscription_kind):
    try:
        sub = _get_subscription_from_metadata(metadata)
        if not sub:
            sub = _get_subscription_from_customer(session.customer)
        if not sub:
            logger.warning('Stripe subscription checkout completed but no local subscription matched.')
            raise OwnerSubscription.DoesNotExist
        # Metadata cannot authorize a different Stripe customer.
        sub = OwnerSubscription.objects.select_for_update().get(pk=sub.pk)
        if sub.stripe_customer_id != session.get('customer'):
            logger.warning('Ignoring subscription checkout for mismatched account.')
            return
        canceled_addon_purchase = (sub.status == 'canceled' and subscription_kind == 'extra_seats'
            and bool(metadata.get('subscription_purchase_id')) and session.get('payment_status') == 'paid')
        if sub.status == 'canceled':
            # Only a new, paid base plan can replace a canceled subscription.
            if not canceled_addon_purchase and (subscription_kind == 'extra_seats'
                    or not session.get('subscription')
                    or session.subscription == sub.stripe_subscription_id
                    or session.get('payment_status') != 'paid'):
                return
        # A completed checkout may arrive after the subscription became unpaid.
        current = stripe.Subscription.retrieve(session.subscription)
        if (_stripe_object_value(current, 'id') != session.subscription
                or _stripe_object_value(current, 'customer') != sub.stripe_customer_id):
            return
        component = 'extra_seats' if subscription_kind == 'extra_seats' else 'base'
        if record_purchase_checkout(sub, session, metadata, component, provider=current) is False:
            return
        is_active = _current_entitlement(sub, current, component)
        if canceled_addon_purchase:
            # Provider-side cancellation may race with an already-paid addon.
            # Preserve its verified obligation for review/cancellation without
            # reactivating the base account or silently dropping the receipt.
            is_active = False
            logger.warning('Paid extra-seat purchase arrived after base cancellation for account %s; provider plan retained for reconciliation.', sub.pk)
        if sub.status == 'canceled' and not is_active and not canceled_addon_purchase and not metadata.get('subscription_purchase_id'):
            return
        if subscription_kind == 'extra_seats':
            updated_fields = ['stripe_extra_seat_subscription_id', 'extra_seat_cancellation_at', 'staff_count', 'updated_at']
            if sub.stripe_extra_seat_subscription_id != session.subscription:
                sub.extra_seat_cancellation_at = None
                if sub.extra_seat_period_end is not None:
                    sub.extra_seat_period_end = None
                    updated_fields.append('extra_seat_period_end')
            sub.stripe_extra_seat_subscription_id = session.subscription
            if not is_active:
                sub.staff_count = 5
            elif 'extra_seat_count' in metadata:
                sub.staff_count = 5 + int(metadata['extra_seat_count'])
        else:
            updated_fields = ['stripe_subscription_id', 'base_cancellation_at', 'status', 'staff_count', 'updated_at']
            if sub.stripe_subscription_id != session.subscription:
                sub.base_cancellation_at = None
                # A first invoice may arrive before checkout binds the ID.
                # Clear an old plan's period only for an actual replacement.
                if sub.stripe_subscription_id and sub.current_period_end is not None:
                    sub.current_period_end = None
                    updated_fields.append('current_period_end')
            sub.stripe_subscription_id = session.subscription
            sub.status = 'active' if is_active else 'inactive'
            sub.staff_count = (effective_staff_count(sub)
                if sub.stripe_extra_seat_subscription_id or sub.extra_seat_period_end else 5)
        # The first paid invoice can precede checkout.session.completed. Read
        # its verified payment receipt now, especially for a newly bound addon,
        # so its next renewal has a durable, separate paid-through date.
        latest = _stripe_object_value(current, 'latest_invoice')
        if latest:
            latest = stripe.Invoice.retrieve(latest) if isinstance(latest, str) else latest
            if (_stripe_object_value(latest, 'status') == 'paid'
                    and invoice_subscription_id(latest) == session.subscription
                    and object_id(_stripe_object_value(latest, 'customer')) == sub.stripe_customer_id):
                record_subscription_payment(sub, latest, component, verified_provider_id=session.subscription)
                _start, period_end = invoice_period(latest)
                field = 'extra_seat_period_end' if component == 'extra_seats' else 'current_period_end'
                previous_end = getattr(sub, field)
                if period_end and (previous_end is None or period_end > previous_end):
                    setattr(sub, field, period_end)
                    updated_fields.append(field)
        sub.save(update_fields=updated_fields)
        sync_provider_cancellation(sub, component, current)
    except OwnerSubscription.DoesNotExist:
        logger.warning(
            'Stripe checkout.session.completed subscription event ignored because no matching OwnerSubscription was found.'
        )


def handle_subscription_updated(event):
    provider = event.data.object
    sub_id = provider.get('id')
    customer_id = provider.get('customer')
    # A billing event may only affect the exact local provider subscription.
    base = OwnerSubscription.objects.select_for_update().filter(
        stripe_subscription_id=sub_id, stripe_customer_id=customer_id,
    ).first()
    addon = None if base else OwnerSubscription.objects.select_for_update().filter(
        stripe_extra_seat_subscription_id=sub_id, stripe_customer_id=customer_id,
    ).first()
    sub = base or addon
    if not sub or sub.status == 'canceled':
        return
    # Stripe events can arrive out of order; read current state while holding the row lock.
    provider = stripe.Subscription.retrieve(sub_id)
    if (_stripe_object_value(provider, 'id') != sub_id
            or _stripe_object_value(provider, 'customer') != customer_id):
        return
    sub_status = _stripe_object_value(provider, 'status')
    sync_provider_cancellation(sub, 'base' if base else 'extra_seats', provider)
    if base:
        base.status = 'active' if _current_entitlement(base, provider, 'base') else 'inactive'
        base.save(update_fields=['status', 'updated_at'])
        return
    if addon:
        items = _stripe_object_value(_stripe_object_value(provider, 'items', {}), 'data', [])
        matched = [
            item for item in items
            if _stripe_object_value(_stripe_object_value(item, 'price', {}), 'id') == EXTRA_SEAT_PRICE
        ]
        if len(matched) != 1:
            logger.warning('Stripe extra-seat update contains no unique recognized price.')
            return
        quantity = int(_stripe_object_value(matched[0], 'quantity', 0))
        if _current_entitlement(addon, provider, 'extra_seats'):
            # A failed renewal retains the previously purchased seats; provider
            # quantity changes cannot inflate them while payment is overdue.
            if sub_status in ('active', 'trialing'):
                addon.staff_count = 5 + quantity
        else:
            addon.staff_count = 5
        addon.save(update_fields=['staff_count', 'updated_at'])
        return


def handle_invoice_paid(event):
    invoice = event.data.object
    sub_id = invoice_subscription_id(invoice)
    customer_id = invoice.get('customer')
    if sub_id:
        try:
            sub = recover_direct_invoice_purchase(invoice)
            if not sub:
                sub = OwnerSubscription.objects.select_for_update().filter(
                    stripe_subscription_id=sub_id, stripe_customer_id=customer_id,
                ).first()
            if not sub:
                sub = OwnerSubscription.objects.select_for_update().filter(
                    stripe_extra_seat_subscription_id=sub_id,
                    stripe_customer_id=customer_id,
                ).first()
            # The first invoice can precede checkout; canceled plans retain their old ID.
            details = invoice.get('subscription_details') or (invoice.get('parent') or {}).get('subscription_details') or {}
            purchase_id = (details.get('metadata') or {}).get('subscription_purchase_id')
            if not sub and customer_id and not purchase_id:
                sub = OwnerSubscription.objects.select_for_update().filter(
                    Q(stripe_subscription_id__isnull=True) | Q(stripe_subscription_id=''),
                    stripe_customer_id=customer_id,
                ).first()
            if not sub:
                raise OwnerSubscription.DoesNotExist
            if sub.status == 'canceled':
                logger.info('Ignoring paid invoice for canceled Stripe subscription %s', sub_id)
                return
            # Paid invoices can arrive after Stripe has withdrawn entitlement.
            current = stripe.Subscription.retrieve(sub_id)
            if (_stripe_object_value(current, 'id') != sub_id
                    or _stripe_object_value(current, 'customer') != customer_id):
                return
            addon = sub_id == sub.stripe_extra_seat_subscription_id
            component = 'extra_seats' if addon else 'base'
            active = _current_entitlement(sub, current, component)
            fields = ['updated_at']
            if not addon:
                sub.status = 'active' if active else 'inactive'
                fields.append('status')
            # invoice.paid is the durable paid-through authority. Keep base and
            # addon periods separate; a late invoice never moves them backward.
            _start, period_end = invoice_period(invoice)
            period_field = 'extra_seat_period_end' if addon else 'current_period_end'
            previous_end = getattr(sub, period_field)
            if period_end and (previous_end is None or period_end > previous_end):
                setattr(sub, period_field, period_end)
                fields.append(period_field)
            if _stripe_object_value(current, 'status') in ('active', 'trialing'):
                recover_renewal_grace(sub, component, invoice)
                if addon:
                    items = _stripe_object_value(_stripe_object_value(current, 'items', {}), 'data', [])
                    matching = [item for item in items if _stripe_object_value(_stripe_object_value(item, 'price', {}), 'id') == EXTRA_SEAT_PRICE]
                    if len(matching) == 1:
                        sub.staff_count = 5 + int(_stripe_object_value(matching[0], 'quantity', 0))
                        fields.append('staff_count')
            sub.save(update_fields=fields)
            record_subscription_payment(sub, invoice, component, verified_provider_id=sub_id)
        except OwnerSubscription.DoesNotExist:
            logger.warning(
                'Stripe invoice.paid could not find matching local subscription.',
            )


def handle_subscription_deleted(event):
    sub_id = event.data.object.id
    customer_id = event.data.object.get('customer')
    lookup = {'stripe_subscription_id': sub_id}
    if customer_id:
        lookup['stripe_customer_id'] = customer_id
    try:
        sub = OwnerSubscription.objects.select_for_update().filter(**lookup).first()
        if sub:
            failed_renewal = (event.data.object.get('cancellation_details') or {}).get('reason') == 'payment_failed'
            if failed_renewal:
                register_renewal_grace(sub, event.data.object, 'base')
            else:
                cancel_renewal_grace(sub, 'base')
            sub.status = 'canceled'
            sub.save(update_fields=['status'])
        else:
            addon_lookup = {'stripe_extra_seat_subscription_id': sub_id}
            if customer_id:
                addon_lookup['stripe_customer_id'] = customer_id
            sub = OwnerSubscription.objects.select_for_update().filter(**addon_lookup).first()
            if not sub:
                raise OwnerSubscription.DoesNotExist
            failed_renewal = (event.data.object.get('cancellation_details') or {}).get('reason') == 'payment_failed'
            grace = register_renewal_grace(sub, event.data.object, 'extra_seats') if failed_renewal else None
            if not failed_renewal:
                cancel_renewal_grace(sub, 'extra_seats')
            # A missed renewal keeps its exact provider identity until expiry;
            # an intentional cancellation keeps only already-paid seats.
            if not grace:
                sub.stripe_extra_seat_subscription_id = None
                if not sub.extra_seat_period_end or sub.extra_seat_period_end <= timezone.now():
                    sub.staff_count = 5
                sub.save(update_fields=['stripe_extra_seat_subscription_id', 'staff_count'])
    except OwnerSubscription.DoesNotExist:
        logger.warning(
            'Stripe customer.subscription.deleted could not find matching local subscription.',
        )


def handle_invoice_payment_failed(event):
    invoice = event.data.object
    sub_id = invoice_subscription_id(invoice)
    customer_id = object_id(invoice.get('customer'))
    if not sub_id or not customer_id:
        return
    sub = OwnerSubscription.objects.select_for_update().filter(
        Q(stripe_subscription_id=sub_id) | Q(stripe_extra_seat_subscription_id=sub_id),
        stripe_customer_id=customer_id,
    ).first()
    if sub is None or sub.status == 'canceled':
        return
    provider = stripe.Subscription.retrieve(sub_id)
    if (_stripe_object_value(provider, 'id') != sub_id
            or object_id(_stripe_object_value(provider, 'customer')) != customer_id):
        return
    # A delayed failure cannot undo a payment already reflected at Stripe.
    if _stripe_object_value(provider, 'status') in ('active', 'trialing'):
        return
    component = 'extra_seats' if sub_id == sub.stripe_extra_seat_subscription_id else 'base'
    grace = register_renewal_grace(sub, provider, component, invoice)
    if grace is None:
        grace = register_renewal_grace(sub, provider, component)
    entitled = bool(grace and timezone.now() < grace.grace_until)
    if component == 'base':
        sub.status = 'active' if entitled else 'inactive'
        sub.save(update_fields=['status', 'updated_at'])
    elif not entitled:
        sub.staff_count = 5
        sub.save(update_fields=['staff_count', 'updated_at'])
