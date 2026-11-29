"""Paid renewal grace and expiry; one account lock and the existing M14 outbox.

Owner decisions GM16-Q09/Q10 and GM17-Q14 retain the paid period and give seven
days after a missed renewal. Initial purchases, unrelated invoices and an
intentional cancellation never start a new grace window.
"""
from datetime import datetime, timedelta, timezone as dt_timezone
from urllib.parse import urlsplit

from django.db import transaction
from django.utils import timezone

from .models import OwnerSubscription, SubscriptionRenewalGrace
from .stripe_support import _stripe_object_value as value, stripe


def object_id(obj):
    return obj if isinstance(obj, str) else value(obj or {}, 'id')


def invoice_subscription_id(invoice):
    parent = value(invoice, 'parent') or {}
    current = value(value(parent, 'subscription_details') or {}, 'subscription') if value(parent, 'type') == 'subscription_details' else None
    return object_id(current or value(invoice, 'subscription'))


def timestamp(raw):
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        return None
    try:
        return datetime.fromtimestamp(raw, tz=dt_timezone.utc)
    except (ValueError, OverflowError, OSError):
        return None


def invoice_period(invoice):
    """Only subscription service lines; never infer access from a one-off item."""
    sub_id = invoice_subscription_id(invoice)
    rows = value(value(invoice, 'lines') or {}, 'data', [])
    periods = []
    for row in rows:
        parent = value(row, 'parent') or {}
        details = value(parent, 'subscription_item_details') or {}
        source_id = object_id(value(details, 'subscription') or value(row, 'subscription'))
        if (value(details, 'proration') or value(row, 'proration')
                or (source_id and source_id != sub_id)
                or (value(parent, 'type') and value(parent, 'type') != 'subscription_item_details')
                or (value(row, 'type') and value(row, 'type') != 'subscription')):
            continue
        # Older supported webhook fixtures have a single untyped service line.
        if not source_id and len(rows) != 1:
            continue
        period = value(row, 'period') or {}
        start, end = timestamp(value(period, 'start')), timestamp(value(period, 'end'))
        if end:
            periods.append((start, end))
    if not periods:
        return None, None
    return min((start for start, _ in periods if start), default=None), max(end for _, end in periods)


def current_grace(subscription, component):
    if not subscription.pk:
        return None
    provider_id = subscription.stripe_subscription_id if component == 'base' else subscription.stripe_extra_seat_subscription_id
    return subscription.renewal_graces.filter(component=component, provider_subscription_id=provider_id,
        state__in=('pending', 'expired')).order_by('-due_at', '-pk').first()


def subscription_is_active(subscription, now=None):
    if subscription is None:
        return False
    now = now or timezone.now()
    grace = current_grace(subscription, 'base')
    if grace:
        return now < grace.grace_until
    if subscription.base_cancellation_at and now >= subscription.base_cancellation_at:
        return False
    if subscription.status != 'active':
        return bool(subscription.current_period_end and now < subscription.current_period_end)
    return subscription.status == 'active'


def effective_staff_count(subscription, now=None):
    now = now or timezone.now()
    grace = current_grace(subscription, 'extra_seats')
    if grace and now >= grace.grace_until:
        return 5
    if (not grace and subscription.extra_seat_cancellation_at
            and now >= subscription.extra_seat_cancellation_at):
        return 5
    if (not subscription.stripe_extra_seat_subscription_id and subscription.extra_seat_period_end
            and now >= subscription.extra_seat_period_end):
        return 5
    return max(subscription.staff_count or 5, 5)


def _recipients(subscription):
    if subscription.organization_id:
        from users.models import OrganizationMembership
        return list(OrganizationMembership.objects.filter(organization_id=subscription.organization_id,
            role='ORG_ADMIN', user__is_active=True).values_list('user_id', flat=True))
    return [subscription.owner_id] if subscription.owner_id else []


def _billing_path(subscription):
    path = '/dashboard/owner/overview?view=billing'
    if subscription.organization_id:
        from organizations.models import Pharmacy
        pharmacy_id = Pharmacy.objects.filter(organization_id=subscription.organization_id).order_by('pk').values_list('pk', flat=True).first()
        path = '/dashboard/organization/overview?billing=1'
        if pharmacy_id:
            path += f'&pharmacy_id={pharmacy_id}'
    return path


def authorize_renewal_alert(event):
    """A queued warning must still describe this recipient's current unpaid plan."""
    suffix = {'subscription_payment_failed': 'failed', 'subscription_grace_ended': 'ended'}.get(event.kind)
    parts = event.event_key.split(':')
    if (suffix is None or len(parts) != 3 or parts[0] != 'subscription-renewal'
            or not parts[1].isascii() or not parts[1].isdecimal() or parts[2] != suffix):
        return False
    grace = SubscriptionRenewalGrace.objects.select_related('subscription').filter(pk=parts[1]).first()
    if (grace is None or event.event_key != f'subscription-renewal:{grace.pk}:{suffix}'
            or grace.state not in ('pending', 'expired')):
        return False
    subscription = grace.subscription
    provider_id = (subscription.stripe_subscription_id if grace.component == 'base'
                   else subscription.stripe_extra_seat_subscription_id)
    if (provider_id != grace.provider_subscription_id or event.user_id not in _recipients(subscription)
            or event.action_url != _billing_path(subscription) or event.notification_id is None):
        return False
    notification = event.notification
    if (notification.user_id != event.user_id or notification.action_url != event.action_url
            or notification.payload.get('kind') != event.kind):
        return False
    if suffix == 'failed':
        return grace.state == 'pending' and timezone.now() < grace.grace_until
    return timezone.now() >= grace.grace_until


def warn(grace, *, ended=False):
    from notifications.alerts import emit_alert
    subscription = grace.subscription
    emit_alert(event_key=f'subscription-renewal:{grace.pk}:{"ended" if ended else "failed"}',
        kind='subscription_grace_ended' if ended else 'subscription_payment_failed',
        recipient_ids=_recipients(subscription), action_url=_billing_path(subscription), deadline=grace.grace_until)


def register_renewal_grace(subscription, provider, component, invoice=None):
    """Caller holds account lock. Provider/current invoice establish the cause."""
    provider_id = value(provider, 'id')
    expected = subscription.stripe_subscription_id if component == 'base' else subscription.stripe_extra_seat_subscription_id
    if provider_id != expected or object_id(value(provider, 'customer')) != subscription.stripe_customer_id:
        return None
    provider_status = value(provider, 'status')
    failed_cancel = provider_status == 'canceled' and value(value(provider, 'cancellation_details') or {}, 'reason') == 'payment_failed'
    if provider_status not in ('past_due', 'unpaid') and not failed_cancel:
        return None
    existing = current_grace(subscription, component)
    if existing:
        return existing  # Provider retry events never restart the same unpaid window.
    latest = value(provider, 'latest_invoice')
    if invoice is None:
        if not latest:
            return None
        invoice = stripe.Invoice.retrieve(latest) if isinstance(latest, str) else latest
    if (not value(invoice, 'id') or object_id(value(invoice, 'customer')) != subscription.stripe_customer_id
            or invoice_subscription_id(invoice) != expected or value(invoice, 'billing_reason') != 'subscription_cycle'
            or value(invoice, 'status') not in ('open', 'uncollectible')
            or (object_id(latest) and object_id(latest) != value(invoice, 'id'))):
        return None
    period_field = 'current_period_end' if component == 'base' else 'extra_seat_period_end'
    paid_through = getattr(subscription, period_field)
    if not paid_through:
        # Existing addons predate the separate paid-through column, and Stripe
        # can deliver a first invoice before checkout binds the subscription ID.
        # Reconcile from exact paid receipts, never from a provider status or
        # from the unpaid renewal's future service dates.
        paid_invoices = stripe.Invoice.list(customer=subscription.stripe_customer_id,
            subscription=expected, status='paid', limit=100)
        paid_ends = []
        for paid_invoice in value(paid_invoices, 'data', []):
            if (value(paid_invoice, 'status') == 'paid'
                    and object_id(value(paid_invoice, 'customer')) == subscription.stripe_customer_id
                    and invoice_subscription_id(paid_invoice) == expected):
                _paid_start, paid_end = invoice_period(paid_invoice)
                if paid_end:
                    paid_ends.append(paid_end)
        paid_through = max(paid_ends, default=None)
        if not paid_through:
            return None  # An initial unpaid purchase never gains renewal grace.
        setattr(subscription, period_field, paid_through)
        subscription.save(update_fields=[period_field, 'updated_at'])
    start, end = invoice_period(invoice)
    if not start or not end or start > paid_through or end <= paid_through:
        return None  # An old paid cycle or a later unpaid cycle cannot extend grace.
    due_at = max(paid_through, timestamp(value(invoice, 'due_date')) or start)
    invoice_url = value(invoice, 'hosted_invoice_url') or ''
    try:
        parsed = urlsplit(invoice_url)
        valid_url = (isinstance(invoice_url, str) and len(invoice_url) <= 2048
            and not any(char.isspace() or char == '\\' for char in invoice_url)
            and parsed.scheme == 'https' and parsed.hostname in ('invoice.stripe.com', 'pay.stripe.com')
            and not parsed.username and not parsed.password and parsed.port in (None, 443))
    except (ValueError, TypeError, AttributeError):
        valid_url = False
    if not valid_url:
        invoice_url = ''
    grace, created = SubscriptionRenewalGrace.objects.get_or_create(invoice_id=value(invoice, 'id'), defaults={
        'subscription': subscription, 'component': component, 'provider_subscription_id': expected,
        'due_at': due_at, 'grace_until': due_at + timedelta(days=7),
        'invoice_url': invoice_url,
    })
    if grace.subscription_id != subscription.pk or grace.component != component:
        raise ValueError('A renewal invoice belongs to another subscription component')
    if grace.state not in ('pending', 'expired'):
        return None
    if created:
        warn(grace, ended=timezone.now() >= grace.grace_until)
    return grace


def recover_renewal_grace(subscription, component, invoice):
    _start, paid_through = invoice_period(invoice)
    if paid_through:
        subscription.renewal_graces.filter(component=component, provider_subscription_id=invoice_subscription_id(invoice),
            state__in=('pending', 'expired'), due_at__lt=paid_through).update(state='recovered', resolved_at=timezone.now())
    return paid_through


def cancel_renewal_grace(subscription, component):
    subscription.renewal_graces.filter(component=component, state__in=('pending', 'expired')).update(
        state='cancelled', resolved_at=timezone.now())


def expire_due_grace():
    now = timezone.now()
    ids = SubscriptionRenewalGrace.objects.filter(state='pending', grace_until__lte=now).values_list('pk', 'subscription_id')
    count = 0
    for grace_id, subscription_id in ids.iterator(chunk_size=100):
        with transaction.atomic():
            subscription = OwnerSubscription.objects.select_for_update().get(pk=subscription_id)
            grace = SubscriptionRenewalGrace.objects.select_for_update().get(pk=grace_id)
            if grace.state != 'pending' or grace.grace_until > now:
                continue
            current_id = subscription.stripe_subscription_id if grace.component == 'base' else subscription.stripe_extra_seat_subscription_id
            if grace.provider_subscription_id == current_id:
                if grace.component == 'base' and subscription.status != 'canceled':
                    subscription.status = 'inactive'
                    subscription.save(update_fields=['status', 'updated_at'])
                elif grace.component == 'extra_seats':
                    subscription.staff_count = 5
                    subscription.save(update_fields=['staff_count', 'updated_at'])
                warn(grace, ended=True)
            grace.state = 'expired'
            grace.resolved_at = now
            grace.save(update_fields=['state', 'resolved_at'])
            count += 1
    return count
