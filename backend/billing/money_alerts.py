"""Private financial facts from existing payment ledgers, without booking claims.

Provider callbacks persist these receipts in their existing transaction. The
catalogue owns channels and retry claims; billing owns facts and current access.
"""
from decimal import Decimal
import re

from django.contrib.auth import get_user_model
from django.dispatch import Signal

from .cancellation_eligibility import cancelled_payment_cases
from .models import FulfillmentCheckout, ShiftPayment, SubscriptionPaymentReceipt
from .stripe_support import _stripe_object_value as value
from .subscription_grace import invoice_subscription_id, object_id, _recipients
from .utils import user_can_manage_billing_for_pharmacy

money_alert = Signal()
PATH = '/dashboard/alerts'
KINDS = ('platform_payment_recorded', 'platform_refund_recorded', 'subscription_payment_recorded',
         'duplicate_payment_refund')


def _active_user(user_id):
    return get_user_model().objects.filter(pk=user_id, is_active=True, deleted_at__isnull=True).first()


def _payment_recipients(payment, *, refund=False):
    """Never turn a former organization contact into continuing billing access.

The attempt's frozen account takes precedence over a later pharmacy transfer.
Legacy payment rows retain their actual payer's private receipt when no work
survives; they never expose another account or manufacture a booking.
"""
    from users.models import OrganizationMembership
    if payment.payment_type == 'posting':
        from .models import PostingPurchaseAttempt
        posting = PostingPurchaseAttempt.objects.select_related('purchase').filter(payment=payment).first()
        if posting is None:
            return []
        purchase = posting.purchase
        if purchase.billing_scope == 'organization':
            return list(OrganizationMembership.objects.filter(organization_id=purchase.billing_organization_id_snapshot,
                role='ORG_ADMIN', user__is_active=True, user__deleted_at__isnull=True).values_list('user_id', flat=True))
        owner = _active_user(purchase.billing_owner_id_snapshot)
        return [owner.pk] if owner else []
    attempt = FulfillmentCheckout.objects.filter(payment=payment).first()
    metadata = (attempt.parameters.get('metadata') or {}) if attempt else {}
    booked_workers = set(cancelled_payment_cases(payment).values_list('worker_id', flat=True)) if refund and attempt else set()
    if metadata.get('billing_scope') == 'organization':
        raw = str(metadata.get('organization_id') or '')
        if not re.fullmatch(r'[1-9][0-9]*', raw):
            return []
        return list(OrganizationMembership.objects.filter(organization_id=int(raw), role='ORG_ADMIN',
            user__is_active=True, user__deleted_at__isnull=True).exclude(user_id__in=booked_workers).values_list('user_id', flat=True))
    owner = _active_user(payment.owner_id)
    if owner is None or owner.pk in booked_workers:
        return []
    if payment.shift_id and not user_can_manage_billing_for_pharmacy(owner, payment.shift.pharmacy):
        return []
    return [owner.pk]


def _emit(kind, event_key, recipients):
    money_alert.send(sender=ShiftPayment, kind=kind, event_key=event_key,
                     recipient_ids=[pk for pk in recipients if _active_user(pk)], action_url=PATH)


def record_payment_notice(payment):
    if payment.payment_method == 'card' and payment.status in ('paid', 'partially_refunded', 'refunded'):
        _emit('platform_payment_recorded', f'billing-payment:{payment.pk}:paid', _payment_recipients(payment))


def record_refund_notice(payment):
    cents = int(payment.refunded_amount_aud * 100)
    if cents > 0:
        _emit('platform_refund_recorded', f'billing-payment:{payment.pk}:refund:{cents}',
              _payment_recipients(payment, refund=True))


def record_subscription_payment(subscription, invoice, component, *, verified_provider_id=None):
    """Only a verified paid AUD invoice can produce a successful-payment notice.

Both checkout and invoice.paid call here after customer/provider validation.
Invoice ID deduplicates either arrival order. No paid-through date, price, fee,
tax invoice, credit or subscription entitlement is inferred or changed here.
"""
    invoice_id = value(invoice, 'id')
    provider_id = invoice_subscription_id(invoice)
    amount = value(invoice, 'amount_paid')
    if (component not in ('base', 'extra_seats') or not isinstance(invoice_id, str)
            or not re.fullmatch(r'in_[A-Za-z0-9_]+', invoice_id) or not provider_id
            or object_id(value(invoice, 'customer')) != subscription.stripe_customer_id
            or value(invoice, 'status') != 'paid' or value(invoice, 'currency') != 'aud'
            or type(amount) is not int or not 0 <= amount <= 9999999999):
        return None
    expected = subscription.stripe_subscription_id if component == 'base' else subscription.stripe_extra_seat_subscription_id
    if provider_id != expected and provider_id != verified_provider_id:
        return None
    facts = dict(subscription_id=subscription.pk, provider_subscription_id=provider_id,
                 provider_customer_id=subscription.stripe_customer_id, component=component,
                 amount_paid_cents=amount, currency='aud')
    receipt, _ = SubscriptionPaymentReceipt.objects.get_or_create(provider_invoice_id=invoice_id, defaults=facts)
    if any(getattr(receipt, key) != val for key, val in facts.items()):
        raise ValueError('A paid subscription invoice cannot be rebound to different financial facts.')
    _emit('subscription_payment_recorded', f'subscription-payment:{receipt.pk}', _recipients(subscription))
    return receipt


def _facts(kind, event_key, user_id):
    if kind not in KINDS or _active_user(user_id) is None:
        return None
    if kind == 'subscription_payment_recorded':
        match = re.fullmatch(r'subscription-payment:([1-9][0-9]*)', event_key or '')
        receipt = SubscriptionPaymentReceipt.objects.select_related('subscription').filter(pk=match[1]).first() if match else None
        if receipt is None or user_id not in _recipients(receipt.subscription):
            return None
        label = 'extra seats' if receipt.component == 'extra_seats' else 'base plan'
        return PATH, (f'Subscription invoice {receipt.provider_invoice_id} for {label} was recorded paid. '
                      f'Amount paid: AUD {Decimal(receipt.amount_paid_cents) / 100:.2f}. '
                      'Check your billing account for current access and the provider invoice.')
    legacy = kind == 'duplicate_payment_refund'
    pattern = r'payment:([1-9][0-9]*):refunded' if legacy else (
        r'billing-payment:([1-9][0-9]*):paid' if kind == 'platform_payment_recorded'
        else r'billing-payment:([1-9][0-9]*):refund:([1-9][0-9]*)')
    match = re.fullmatch(pattern, event_key or '')
    payment = ShiftPayment.objects.select_related('shift__pharmacy__owner__user', 'owner').filter(pk=match[1]).first() if match else None
    if (payment is None or payment.payment_method != 'card' or payment.status not in ('paid', 'partially_refunded', 'refunded')
            or user_id not in _payment_recipients(payment, refund=kind != 'platform_payment_recorded')):
        return None
    if kind == 'platform_payment_recorded':
        text = (f'Platform payment #{payment.pk}: AUD {payment.amount_aud:.2f} was recorded paid. '
                'This payment receipt does not confirm that a worker is booked. Check the booking status separately.')
        if payment.reconciliation_required:
            text += ' This payment needs reconciliation; check it before making another payment.'
        return PATH, text
    cumulative = payment.amount_aud if legacy else Decimal(int(match[2])) / 100
    if cumulative <= 0 or cumulative > payment.amount_aud or cumulative > payment.refunded_amount_aud:
        return None
    path = PATH
    if legacy:
        from shifts.emails import active_shift_url_for_user
        from shifts.events import local_path
        path = local_path(active_shift_url_for_user(payment.owner, payment.shift)) if payment.shift else '/'
    return path, (f'Platform payment #{payment.pk}: cumulative refund confirmed by the provider '
                  f'is AUD {cumulative:.2f} of AUD {payment.amount_aud:.2f}.')


def authorize_money_alert(event):
    facts = _facts(event.kind, event.event_key, event.user_id)
    return bool(facts and event.action_url == facts[0])


def money_alert_content(*, kind, event_key, user_id):
    facts = _facts(kind, event_key, user_id)
    return facts[1] if facts else None
