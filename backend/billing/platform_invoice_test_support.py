"""Explicit synthetic issuer/provider fixtures; never a runtime configuration."""
from copy import deepcopy
from unittest.mock import patch

from django.test import override_settings

from .checkout_prices import FULFILLMENT_PRICES
from .release_guards import get_stripe_mode
from .platform_invoices import RECURRING_PRICES

SYNTHETIC_INVOICE_CONFIG = {
    'verified': True, 'issuer_name': 'Synthetic Invoice Issuer', 'issuer_abn': '00000000000',
    'stripe_account_id': 'acct_invoicecontract', 'stripe_account_tax_id': 'txi_invoicecontract',
    'stripe_gst_tax_rate_id': 'txr_invoicecontract', 'fee_tax_behavior': 'inclusive',
    'automatic_invoice_emails_verified': True,
}


def configure_platform_invoice_contract(case):
    case.invoice_config = deepcopy(SYNTHETIC_INVOICE_CONFIG)
    case.enterContext(override_settings(BILLING_PLATFORM_INVOICE_CONFIG=case.invoice_config))
    case.enterContext(patch('stripe._api_requestor._APIRequestor.request_raw',
        side_effect=AssertionError('Live Stripe HTTP is forbidden in synthetic billing contracts.')))
    case.invoice_account = {'id': 'acct_invoicecontract', 'country': 'AU', 'company': {'name': 'Synthetic Invoice Issuer'},
        'settings': {'invoices': {'default_account_tax_ids': ['txi_invoicecontract']}}}
    case.invoice_tax_id = {'id': 'txi_invoicecontract', 'country': 'AU', 'type': 'au_abn', 'value': '00000000000', 'owner': {'type': 'self'}}
    case.invoice_tax_rate = {'id': 'txr_invoicecontract', 'country': 'AU', 'tax_type': 'gst', 'active': True, 'inclusive': True, 'percentage': 10}
    case.invoice_account_read = case.enterContext(patch('billing.stripe_support.stripe.Account.retrieve',
        side_effect=lambda: deepcopy(case.invoice_account)))
    case.invoice_tax_id_read = case.enterContext(patch('billing.stripe_support.stripe.TaxId.retrieve',
        side_effect=lambda key: {**deepcopy(case.invoice_tax_id), 'livemode': get_stripe_mode() == 'live'}))
    case.invoice_rate_read = case.enterContext(patch('billing.stripe_support.stripe.TaxRate.retrieve',
        side_effect=lambda key: {**deepcopy(case.invoice_tax_rate), 'livemode': get_stripe_mode() == 'live'}))
    case.invoice_customer_read = case.enterContext(patch('billing.stripe_support.stripe.Customer.retrieve',
        side_effect=lambda key: {'id': key, 'livemode': get_stripe_mode() == 'live', 'tax_exempt': 'none'}))
    case.invoice_price_read = case.enterContext(patch('billing.stripe_support.stripe.Price.retrieve',
        side_effect=lambda key: {'id': key, 'active': True, 'currency': 'aud',
            'recurring': {'interval': 'month', 'interval_count': 1, 'usage_type': 'licensed'} if key in RECURRING_PRICES else None,
            'unit_amount': (RECURRING_PRICES if key in RECURRING_PRICES else FULFILLMENT_PRICES)[key],
            'tax_behavior': 'inclusive', 'livemode': get_stripe_mode() == 'live'}))
