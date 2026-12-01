"""Configured Stripe tax invoices for the existing exact-amount booking checkout.

No issuer identity or tax treatment is inferred. The deployment must explicitly
approve inclusive quoted fees, the issuer and automatic invoice emails. Provider
objects are verified before a new checkout is prepared or resumed. Settlement
uses the frozen checkout configuration and is independent of current settings.
"""
from copy import deepcopy
from decimal import Decimal
from hashlib import sha256
import json
import re

from django.conf import settings
from rest_framework.exceptions import APIException

from .checkout_prices import FULFILLMENT_PRICES
from .models import FulfillmentCheckout, ShiftPayment
from .release_guards import get_stripe_mode
from .stripe_support import BASE_SUB_PRICE, EXTRA_SEAT_PRICE, stripe, stripe_object_value as value

PURPOSE = 'platform_booking_fee'
CONFIG_FIELDS = {
    'verified', 'issuer_name', 'issuer_abn', 'stripe_account_id',
    'stripe_account_tax_id', 'stripe_gst_tax_rate_id', 'fee_tax_behavior',
    'automatic_invoice_emails_verified',
}
RECURRING_PRICES = {BASE_SUB_PRICE: 3000, EXTRA_SEAT_PRICE: 500}


class PlatformInvoiceUnavailable(APIException):
    status_code = 503
    default_detail = 'Platform tax invoicing is not configured. Contact support before making this payment.'
    default_code = 'platform_invoice_configuration_required'

    def __init__(self, detail=None):
        # Shared transport exposes only the fixed public message for this known
        # 503 code; unexpected server error bodies remain hidden from clients.
        super().__init__({'code': 'PLATFORM_INVOICE_UNAVAILABLE', 'detail': detail or self.default_detail})


def object_id(obj):
    return obj if isinstance(obj, str) else value(obj or {}, 'id')


def configured_invoice():
    config = getattr(settings, 'BILLING_PLATFORM_INVOICE_CONFIG', {})
    if (not isinstance(config, dict) or set(config) != CONFIG_FIELDS
            or config.get('verified') is not True
            or config.get('automatic_invoice_emails_verified') is not True):
        raise PlatformInvoiceUnavailable()
    if config.get('fee_tax_behavior') != 'inclusive':
        raise PlatformInvoiceUnavailable('The approved fees must explicitly include GST before this checkout can open. Contact support to confirm the quoted prices.')
    for key, pattern in {
        'issuer_abn': r'[0-9]{11}', 'stripe_account_id': r'acct_[A-Za-z0-9]+',
        'stripe_account_tax_id': r'txi_[A-Za-z0-9]+', 'stripe_gst_tax_rate_id': r'txr_[A-Za-z0-9]+',
    }.items():
        if not isinstance(config.get(key), str) or not re.fullmatch(pattern, config[key]):
            raise PlatformInvoiceUnavailable()
    name = config.get('issuer_name')
    if not isinstance(name, str) or not name.strip() or name != name.strip() or len(name) > 140 or any(ord(c) < 32 for c in name):
        raise PlatformInvoiceUnavailable()
    config = deepcopy(config)
    config['fingerprint'] = sha256(json.dumps(config, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    return config


def verified_invoice_configuration(line_items, *, customer_id=None, recurring=False):
    config = configured_invoice()
    mode = get_stripe_mode()
    if mode not in ('test', 'live'):
        raise PlatformInvoiceUnavailable()
    live = mode == 'live'
    try:
        account = stripe.Account.retrieve()
        company_name = value(value(account, 'company') or {}, 'name')
        individual = value(account, 'individual') or {}
        individual_name = ' '.join(filter(None, (value(individual, 'first_name'), value(individual, 'last_name'))))
        names = [name for name in (company_name, individual_name) if name]
        if (value(account, 'id') != config['stripe_account_id'] or value(account, 'country') != 'AU'
                or not any(name.strip().casefold() == config['issuer_name'].casefold() for name in names)):
            raise PlatformInvoiceUnavailable('The payment provider issuer does not match the approved platform invoice issuer. Contact support.')
        if recurring:
            # Pinned Stripe Checkout supports the issuer, but not account_tax_ids
            # inside subscription_data.invoice_settings. Verify its documented
            # account default instead; do not send an unsupported API parameter.
            invoices = value(value(account, 'settings') or {}, 'invoices') or {}
            defaults = [object_id(item) for item in value(invoices, 'default_account_tax_ids', []) or []]
            if defaults != [config['stripe_account_tax_id']]:
                raise PlatformInvoiceUnavailable('The subscription invoice issuer tax ID is not configured at the payment provider. Contact support.')
        tax_id = stripe.TaxId.retrieve(config['stripe_account_tax_id'])
        owner = value(tax_id, 'owner') or {}
        owner_matches = value(owner, 'type') == 'self' or (
            value(owner, 'type') == 'account' and object_id(value(owner, 'account')) == config['stripe_account_id'])
        if (value(tax_id, 'id') != config['stripe_account_tax_id'] or value(tax_id, 'type') != 'au_abn'
                or value(tax_id, 'country') != 'AU' or value(tax_id, 'livemode') is not live
                or value(tax_id, 'customer') or not owner_matches
                or re.sub(r'\s+', '', str(value(tax_id, 'value', ''))) != config['issuer_abn']):
            raise PlatformInvoiceUnavailable('The payment provider tax ID does not match the approved platform ABN. Contact support.')
        rate = stripe.TaxRate.retrieve(config['stripe_gst_tax_rate_id'])
        if (value(rate, 'id') != config['stripe_gst_tax_rate_id'] or value(rate, 'active') is not True
                or value(rate, 'country') != 'AU' or value(rate, 'tax_type') != 'gst'
                or value(rate, 'inclusive') is not True or value(rate, 'livemode') is not live
                or Decimal(str(value(rate, 'percentage'))) != Decimal('10')):
            raise PlatformInvoiceUnavailable('The payment provider GST rate must match the approved inclusive Australian GST configuration. Contact support.')
        if customer_id:
            customer = stripe.Customer.retrieve(customer_id)
            if (value(customer, 'id') != customer_id or value(customer, 'deleted')
                    or value(customer, 'livemode') is not live or value(customer, 'tax_exempt') != 'none'):
                raise PlatformInvoiceUnavailable('This billing customer needs tax review before the quoted booking fee can be invoiced. Contact support.')
        prices = RECURRING_PRICES if recurring else FULFILLMENT_PRICES
        for price_id in {row['price'] for row in line_items if row.get('price')}:
            if price_id not in prices:
                raise PlatformInvoiceUnavailable('The booking price is not part of the approved quote configuration. Contact support.')
            price = stripe.Price.retrieve(price_id)
            recurrence = value(price, 'recurring')
            recurrence_valid = (value(recurrence or {}, 'interval') == 'month'
                and value(recurrence or {}, 'interval_count') == 1
                and value(recurrence or {}, 'usage_type') == 'licensed') if recurring else not recurrence
            if (value(price, 'id') != price_id
                    or value(price, 'active') is not True or value(price, 'livemode') is not live
                    or value(price, 'currency') != 'aud' or not recurrence_valid
                    or value(price, 'unit_amount') != prices[price_id]
                    or value(price, 'tax_behavior') != 'inclusive'):
                raise PlatformInvoiceUnavailable('The payment provider price does not match the approved GST-inclusive booking quote. Contact support.')
    except PlatformInvoiceUnavailable:
        raise
    except Exception as exc:
        raise PlatformInvoiceUnavailable('The payment provider could not verify platform invoicing. Retry later or contact support.') from exc
    return config


def subscription_invoice_parameters(config, *, metadata, direct=False):
    """Use only invoice options supported by the pinned Stripe SDK/API."""
    invoice_settings = {'issuer': {'type': 'self'}}
    if direct:
        invoice_settings['account_tax_ids'] = [config['stripe_account_tax_id']]
    return {'default_tax_rates': [config['stripe_gst_tax_rate_id']],
        'invoice_settings': invoice_settings,
        'metadata': {**metadata, 'platform_invoice_config_hash': config['fingerprint']}}


def add_invoice_parameters(parameters, config, *, customer_name, customer_abn='', purpose=PURPOSE, description=None):
    """Called for the final server-priced selection; monetary values are unchanged."""
    for row in parameters['line_items']:
        row['tax_rates'] = [config['stripe_gst_tax_rate_id']]
        if 'price_data' in row:
            row['price_data']['tax_behavior'] = 'inclusive'
    custom_fields = [{'name': 'Customer', 'value': str(customer_name)[:140]}]
    if customer_abn:
        custom_fields.append({'name': 'Customer ABN', 'value': str(customer_abn)[:140]})
    parameters['invoice_creation'] = {'enabled': True, 'invoice_data': {
        'account_tax_ids': [config['stripe_account_tax_id']],
        'issuer': {'type': 'self'},
        'description': f'Tax invoice for {description or "ChemistTasker platform booking fees"} — {customer_name}',
        'footer': f"{config['issuer_name']} | ABN {config['issuer_abn']} | Total price includes GST",
        'custom_fields': custom_fields,
        'rendering_options': {'amount_tax_display': 'include_inclusive_tax'},
        'metadata': {'platform_invoice_purpose': purpose, 'platform_invoice_config_hash': config['fingerprint']},
    }}
    # Checkout collects the address for this transaction without allowing a
    # delegated payer to overwrite the subscription customer's saved identity.
    parameters['billing_address_collection'] = 'required'
    if not parameters.get('customer'):
        parameters['customer_creation'] = 'always'


def verify_saved_invoice_configuration(parameters):
    config = verified_invoice_configuration(parameters.get('line_items', []), customer_id=parameters.get('customer'))
    creation = parameters.get('invoice_creation') or {}
    invoice = creation.get('invoice_data') or {}
    if (creation.get('enabled') is not True
            or (invoice.get('metadata') or {}).get('platform_invoice_config_hash') != config['fingerprint']):
        raise PlatformInvoiceUnavailable('This checkout uses different or missing invoice configuration. Contact support to reconcile it before creating another payment.')


def record_checkout_invoice(payment, session):
    """Only the signed, exactly bound checkout can attach its invoice to payment."""
    attempt = FulfillmentCheckout.objects.filter(payment=payment).first()
    if not attempt or not (attempt.parameters.get('invoice_creation') or {}).get('enabled'):
        return
    invoice_id = object_id(value(session, 'invoice'))
    if not invoice_id:
        return  # invoice.paid can arrive after checkout.session.completed.
    if (not isinstance(invoice_id, str) or not re.fullmatch(r'in_[A-Za-z0-9]+', invoice_id)
            or value(session, 'id') != attempt.stripe_session_id
            or value(session, 'payment_intent') != payment.stripe_payment_intent_id
            or value(session, 'payment_status') != 'paid'
            or value(session, 'amount_total') != attempt.expected_amount_cents
            or value(session, 'currency') != 'aud'):
        raise ValueError('Platform invoice does not match its paid checkout.')
    if payment.stripe_invoice_id not in (None, '', invoice_id):
        raise ValueError('A different platform invoice is already bound to this payment.')
    if payment.stripe_invoice_id != invoice_id:
        payment.stripe_invoice_id = invoice_id
        payment.save(update_fields=['stripe_invoice_id'])


def handle_platform_invoice_paid(event):
    invoice = event.data.object
    metadata = value(invoice, 'metadata') or {}
    if value(metadata, 'platform_invoice_purpose') != PURPOSE:
        return False
    try:
        attempt = FulfillmentCheckout.objects.get(pk=value(metadata, 'fulfillment_checkout_id'))
    except (FulfillmentCheckout.DoesNotExist, ValueError, TypeError) as exc:
        raise ValueError('Platform invoice has no matching checkout.') from exc
    expected = (attempt.parameters.get('invoice_creation') or {}).get('invoice_data') or {}
    if (not attempt.payment_id or not attempt.stripe_session_id):
        # The existing signed webhook receipt remains failed/retryable. Do not
        # acknowledge and lose an invoice that arrived before payment binding.
        raise ValueError('Platform invoice is awaiting its paid checkout binding.')
    payment = ShiftPayment.objects.select_for_update().get(pk=attempt.payment_id)
    invoice_id = value(invoice, 'id')
    if (not isinstance(invoice_id, str) or not re.fullmatch(r'in_[A-Za-z0-9]+', invoice_id)
            or not object_id(value(invoice, 'customer'))
            or value(invoice, 'status') != 'paid' or value(invoice, 'currency') != 'aud'
            or value(invoice, 'total') != attempt.expected_amount_cents
            or any(str(value(metadata, key, '')) != str(item) for key, item in (expected.get('metadata') or {}).items())
            or [object_id(item) for item in value(invoice, 'account_tax_ids', [])] != expected.get('account_tax_ids')):
        raise ValueError('Platform invoice contents do not match the frozen checkout invoice.')
    session = stripe.checkout.Session.retrieve(attempt.stripe_session_id)
    if (object_id(value(session, 'invoice')) != value(invoice, 'id')
            or object_id(value(session, 'customer')) != object_id(value(invoice, 'customer'))
            or value(session, 'payment_status') != 'paid'):
        raise ValueError('Platform invoice is not the invoice of this paid checkout.')
    record_checkout_invoice(payment, session)
    return True
