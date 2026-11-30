"""Local subscription account selection, persistence and response projection.

Read selection may use an active owner subscription for an organization whose
own plan is inactive. Creating a subscription always targets the primary
account. HTTP authorization, provider operations and transaction ownership stay
with the caller.
"""

from .models import OwnerSubscription
from .subscription_grace import current_grace, effective_staff_count, subscription_is_active


def subscription_lookup_from_account(account):
    if account['scope'] == 'organization' and account.get('organization') is not None:
        return {'organization': account['organization']}
    owner_user = account.get('owner_user')
    if owner_user is None:
        raise ValueError('No billing owner found for this pharmacy.')
    return {'owner': owner_user}


def get_subscription_for_account(account):
    lookup = subscription_lookup_from_account(account)
    primary = OwnerSubscription.objects.filter(**lookup).first()
    if account['scope'] != 'organization':
        return primary

    if subscription_is_active(primary):
        return primary

    owner_user = account.get('owner_user')
    if owner_user is not None:
        owner_subscription = OwnerSubscription.objects.filter(owner=owner_user).first()
        if subscription_is_active(owner_subscription):
            return owner_subscription

    return primary


def get_or_create_subscription_for_account(account):
    lookup = subscription_lookup_from_account(account)
    defaults = {
        'billing_contact': account.get('billing_contact') or account.get('owner_user'),
    }
    subscription, _created = OwnerSubscription.objects.get_or_create(
        defaults=defaults,
        **lookup,
    )
    updated_fields = []
    if account.get('billing_contact') and subscription.billing_contact_id != account['billing_contact'].id:
        subscription.billing_contact = account['billing_contact']
        updated_fields.append('billing_contact')
    if updated_fields:
        subscription.save(update_fields=updated_fields)
    return subscription


def serialize_subscription(subscription):
    if not subscription:
        return {
            'exists': False,
            'active': False,
            'status': 'inactive',
            'staffCount': 5,
            'extraSeatCount': 0,
            'stripeCustomerId': None,
            'stripeSubscriptionId': None,
            'currentPeriodEnd': None,
        }

    staff_count = effective_staff_count(subscription)
    result = {
        'exists': True,
        'active': subscription_is_active(subscription),
        'status': subscription.status,
        'staffCount': staff_count,
        'extraSeatCount': max(0, staff_count - 5),
        'stripeCustomerId': subscription.stripe_customer_id,
        'stripeSubscriptionId': subscription.stripe_subscription_id,
        'stripeExtraSeatSubscriptionId': subscription.stripe_extra_seat_subscription_id,
        'currentPeriodEnd': subscription.current_period_end.isoformat() if subscription.current_period_end else None,
    }
    # Preserve the existing response for unaffected accounts. Clients receive
    # authoritative deadlines only when there is a renewal to resolve.
    grace = current_grace(subscription, 'base')
    seats = current_grace(subscription, 'extra_seats')
    if grace or seats:
        result.update({
            'graceUntil': grace.grace_until.isoformat() if grace else None,
            'extraSeatGraceUntil': seats.grace_until.isoformat() if seats else None,
            'paymentOverdue': True,
            'renewalPayments': [
                {'component': row.component, 'graceUntil': row.grace_until.isoformat(), 'paymentUrl': row.invoice_url or None}
                for row in (grace, seats) if row
            ],
        })
    return result
