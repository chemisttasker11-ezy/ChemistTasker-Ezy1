"""Exact charged quotes, configured issuer and order-independent invoice receipts."""
from copy import deepcopy
from unittest.mock import patch
from uuid import uuid4

from django.test import SimpleTestCase, TestCase, override_settings

from billing import test_checkout_reservations as fixtures
from billing import platform_invoice_test_support as support
from billing.models import FulfillmentCheckout, FulfillmentReservation, OwnerSubscription, ShiftPayment, StripeWebhookEvent
from billing.platform_invoices import (
    PlatformInvoiceUnavailable, add_invoice_parameters, configured_invoice,
    verified_invoice_configuration, verify_saved_invoice_configuration,
)
from billing.stripe_support import stripe
from billing.tests import _StripeObject as ProviderObject
from client_profile.characterization_support import client_for, make_user
from organizations.models import Organization
from users.models import OrganizationMembership


class PlatformInvoiceConfigurationTests(SimpleTestCase):
    def setUp(self):
        support.configure_platform_invoice_contract(self)
        self.lines = [{'price': next(iter(support.FULFILLMENT_PRICES)), 'quantity': 2}]

    def test_configuration_is_explicit_and_exclusive_or_missing_values_never_call_provider(self):
        for config in ({}, None, 'not-an-object', {**self.invoice_config, 'verified': False},
                {**self.invoice_config, 'automatic_invoice_emails_verified': False},
                {**self.invoice_config, 'fee_tax_behavior': 'exclusive'},
                {**self.invoice_config, 'issuer_abn': ''}, {**self.invoice_config, 'unknown': True}):
            with self.subTest(config=config), override_settings(BILLING_PLATFORM_INVOICE_CONFIG=config):
                with self.assertRaises(PlatformInvoiceUnavailable):
                    verified_invoice_configuration(self.lines)
        self.invoice_account_read.assert_not_called()

    def test_provider_account_must_match_the_explicit_legal_issuer(self):
        original = deepcopy(self.invoice_account)
        for changes in ({'id': 'acct_foreign'}, {'country': 'NZ'}, {'company': {'name': 'Different issuer'}}):
            self.invoice_account = {**original, **changes}
            with self.subTest(changes=changes), self.assertRaises(PlatformInvoiceUnavailable):
                verified_invoice_configuration(self.lines)
        self.invoice_rate_read.assert_not_called()

    def test_tax_id_must_belong_to_issuer_and_match_approved_abn(self):
        original = deepcopy(self.invoice_tax_id)
        for changes in ({'owner': {'type': 'customer', 'customer': 'cus_other'}},
                {'owner': {'type': 'account', 'account': 'acct_other'}}, {'value': '11111111111'},
                {'type': 'au_arn'}, {'country': 'NZ'}, {'id': 'txi_other'}):
            self.invoice_tax_id = {**original, **changes}
            with self.subTest(changes=changes), self.assertRaises(PlatformInvoiceUnavailable):
                verified_invoice_configuration(self.lines)
        self.invoice_rate_read.assert_not_called()

    def test_only_active_inclusive_australian_gst_rate_is_accepted(self):
        original = deepcopy(self.invoice_tax_rate)
        for changes in ({'active': False}, {'inclusive': False}, {'percentage': 15},
                {'country': 'NZ'}, {'tax_type': 'vat'}, {'id': 'txr_other'}):
            self.invoice_tax_rate = {**original, **changes}
            with self.subTest(changes=changes), self.assertRaises(PlatformInvoiceUnavailable):
                verified_invoice_configuration(self.lines)
        self.invoice_price_read.assert_not_called()

    def test_provider_amount_and_mode_must_match_the_unchanged_price_contract(self):
        price_id = self.lines[0]['price']
        original = self.invoice_price_read.side_effect(price_id)
        self.invoice_price_read.side_effect = None
        for changes in ({'unit_amount': 3300}, {'currency': 'usd'}, {'tax_behavior': 'exclusive'},
                {'recurring': {'interval': 'month'}}, {'active': False}, {'livemode': True}):
            self.invoice_price_read.return_value = {**original, **changes}
            with self.subTest(changes=changes), self.assertRaises(PlatformInvoiceUnavailable):
                verified_invoice_configuration(self.lines)

    def test_provider_lookup_failure_is_an_actionable_refusal(self):
        self.invoice_account_read.side_effect = TimeoutError('Synthetic provider unavailable')
        with self.assertRaises(PlatformInvoiceUnavailable) as failed:
            verified_invoice_configuration(self.lines)
        self.assertIn('Retry later or contact support', str(failed.exception.detail))

    def test_foreign_or_tax_exempt_customer_cannot_silently_remove_gst_from_invoice(self):
        self.invoice_customer_read.side_effect = None
        original = {'id': 'cus_saved', 'livemode': False, 'tax_exempt': 'none'}
        for changes in ({'id': 'cus_foreign'}, {'tax_exempt': 'exempt'}, {'tax_exempt': 'reverse'}, {'deleted': True}):
            self.invoice_customer_read.return_value = {**original, **changes}
            with self.subTest(changes=changes), self.assertRaises(PlatformInvoiceUnavailable):
                verified_invoice_configuration(self.lines, customer_id='cus_saved')

    def test_invoice_parameters_preserve_fixed_and_server_priced_gross_amounts(self):
        config = verified_invoice_configuration(self.lines)
        parameters = {'line_items': [*deepcopy(self.lines), {'price_data': {'currency': 'aud', 'unit_amount': 9000,
            'product_data': {'name': 'Locum booking'}}, 'quantity': 1}], 'customer_email': 'billing@example.test'}
        add_invoice_parameters(parameters, config, customer_name='Synthetic pharmacy', customer_abn='00000000000')
        self.assertEqual(parameters['line_items'][0]['quantity'], 2)
        self.assertEqual(parameters['line_items'][1]['price_data']['unit_amount'], 9000)
        self.assertEqual(parameters['line_items'][1]['price_data']['tax_behavior'], 'inclusive')
        self.assertTrue(all(line['tax_rates'] == ['txr_invoicecontract'] for line in parameters['line_items']))
        self.assertEqual(parameters['customer_creation'], 'always')
        self.assertEqual(parameters['billing_address_collection'], 'required')
        invoice = parameters['invoice_creation']
        self.assertTrue(invoice['enabled'])
        self.assertEqual(invoice['invoice_data']['account_tax_ids'], ['txi_invoicecontract'])
        self.assertIn('Total price includes GST', invoice['invoice_data']['footer'])
        self.assertNotIn('customer_update', parameters)
        verify_saved_invoice_configuration(parameters)

    def test_saved_intent_cannot_change_invoice_configuration_on_retry(self):
        parameters = {'line_items': deepcopy(self.lines), 'customer': 'cus_saved'}
        add_invoice_parameters(parameters, configured_invoice(), customer_name='Synthetic pharmacy')
        with override_settings(BILLING_PLATFORM_INVOICE_CONFIG={**self.invoice_config, 'issuer_name': 'Changed issuer'}):
            self.invoice_account['company']['name'] = 'Changed issuer'
            with self.assertRaises(PlatformInvoiceUnavailable):
                verify_saved_invoice_configuration(parameters)

    def test_installed_stripe_sdk_preserves_invoice_payload_and_idempotency_as_request_option(self):
        parameters = {'mode': 'payment', 'line_items': deepcopy(self.lines)}
        add_invoice_parameters(parameters, configured_invoice(), customer_name='Synthetic pharmacy')
        with patch('stripe._api_requestor._APIRequestor.request', return_value={'id': 'cs_offline'}) as request:
            stripe.checkout.Session.create(**parameters, idempotency_key='invoice-contract-only')
        request.assert_called_once_with('post', '/v1/checkout/sessions', params=parameters,
            options={'idempotency_key': 'invoice-contract-only'}, base_address='api')


@override_settings(STRIPE_WEBHOOK_SECRET='whsec-platform-invoice-contract')
class PlatformInvoiceCheckoutTests(TestCase):
    setUp = fixtures.CheckoutReservationTests.setUp
    charge = fixtures.CheckoutReservationTests.charge
    attempt = fixtures.CheckoutReservationTests.attempt

    def send(self, event_type, obj, event_id=None):
        event = ProviderObject(id=event_id or 'evt_invoice_' + uuid4().hex, type=event_type,
            data=ProviderObject(object=ProviderObject(obj)))
        with patch('billing.stripe_support.stripe.Webhook.construct_event', return_value=event), \
                patch('shifts.emails.send_shift_payment_finalized_notifications'), patch('notifications.services.notify_users'):
            return client_for().post('/api/v1/billing/webhook/', b'{}', content_type='application/json')

    def session(self, invoice=None):
        return ProviderObject(id='cs_test', mode='payment', payment_status='paid', currency='aud',
            amount_total=self.attempt().expected_amount_cents, customer='cus_invoicebuyer', payment_intent='pi_invoicecontract',
            invoice=invoice, metadata=self.attempt().parameters['metadata'])

    def invoice(self, **changes):
        attempt = self.attempt()
        return ProviderObject(id='in_invoicecontract', status='paid', currency='aud', total=attempt.expected_amount_cents,
            customer='cus_invoicebuyer', account_tax_ids=['txi_invoicecontract'],
            metadata=deepcopy(attempt.parameters['invoice_creation']['invoice_data']['metadata']), **changes)

    def test_missing_or_exclusive_config_refuses_new_charge_without_attempt_or_reservation(self):
        for config in ({}, {**self.invoice_config, 'fee_tax_behavior': 'exclusive'}):
            with override_settings(BILLING_PLATFORM_INVOICE_CONFIG=config):
                response = self.charge()
            self.assertEqual(response.status_code, 503, response.data)
            self.assertEqual(response.data['code'], 'PLATFORM_INVOICE_UNAVAILABLE')
            self.assertIn('Contact support', response.data['detail'])
        self.checkout.assert_not_called(); self.invoice_account_read.assert_not_called()
        self.assertFalse(FulfillmentCheckout.objects.exists()); self.assertFalse(FulfillmentReservation.objects.exists())
        self.assertFalse(self.shift.slot_assignments.exists())

    def test_checkout_freezes_invoice_request_without_increasing_charged_total(self):
        response = self.charge()
        self.assertEqual(response.status_code, 200, response.data)
        attempt = self.attempt()
        self.assertEqual(attempt.expected_amount_cents, 3000)
        payload = self.checkout.call_args.kwargs
        self.assertEqual(payload['invoice_creation']['invoice_data']['metadata']['fulfillment_checkout_id'], str(attempt.pk))
        self.assertEqual(payload['payment_intent_data']['receipt_email'], self.owner.email)
        self.assertEqual(payload['line_items'][0]['tax_rates'], ['txr_invoicecontract'])
        self.assertEqual(self.charge().status_code, 200)
        self.assertEqual(self.checkout.call_count, 1)

    def organization_with_owner_discount(self):
        organization = Organization.objects.create(name='Synthetic invoice organization')
        admin = make_user('ORG_STAFF')
        OrganizationMembership.objects.create(organization=organization, user=admin, role='ORG_ADMIN')
        self.shift.pharmacy.organization = organization
        self.shift.pharmacy.save(update_fields=['organization'])
        OwnerSubscription.objects.create(owner=self.owner, status='active', stripe_customer_id='cus_privateowner')
        self.client = client_for(admin)
        return organization, admin

    def test_owner_discount_fallback_never_uses_private_customer_for_organization_invoice(self):
        organization, admin = self.organization_with_owner_discount()
        self.assertEqual(self.charge().status_code, 200)
        payload = self.checkout.call_args.kwargs
        self.assertNotIn('customer', payload)
        self.assertEqual(payload['customer_email'], admin.email)
        self.assertEqual(payload['payment_intent_data']['receipt_email'], admin.email)
        self.assertEqual(payload['customer_creation'], 'always')
        self.assertEqual(self.attempt().expected_amount_cents, 1500)
        self.assertIn(organization.name, payload['invoice_creation']['invoice_data']['description'])
        self.invoice_customer_read.assert_not_called()

    def test_primary_organization_customer_is_used_even_when_discount_comes_from_owner(self):
        organization, admin = self.organization_with_owner_discount()
        OwnerSubscription.objects.create(organization=organization, billing_contact=admin,
            status='inactive', stripe_customer_id='cus_organization')
        self.assertEqual(self.charge().status_code, 200)
        payload = self.checkout.call_args.kwargs
        self.assertEqual(payload['customer'], 'cus_organization')
        self.assertNotIn('customer_email', payload)
        self.assertEqual(payload['payment_intent_data']['receipt_email'], admin.email)
        self.assertEqual(self.attempt().expected_amount_cents, 1500)
        self.assertTrue(self.invoice_customer_read.call_args_list)
        self.assertTrue(all(call.args == ('cus_organization',) for call in self.invoice_customer_read.call_args_list))

    def test_removing_config_prevents_resume_but_does_not_block_paid_settlement(self):
        self.assertEqual(self.charge().status_code, 200)
        attempt = self.attempt()
        self.invoice_account_read.reset_mock()
        with override_settings(BILLING_PLATFORM_INVOICE_CONFIG={}):
            resumed = self.client.post(f'/api/v1/billing/charge-fulfillment/{self.shift.pk}/checkouts/{attempt.pk}/resume/', {}, format='json')
            self.assertEqual(resumed.status_code, 503)
            paid = self.send('checkout.session.completed', self.session('in_invoicecontract'))
        self.assertEqual(paid.status_code, 200, paid.content)
        payment = ShiftPayment.objects.get()
        self.assertEqual(payment.stripe_invoice_id, 'in_invoicecontract')
        self.assertEqual(payment.status, 'paid')
        self.assertTrue(self.shift.slot_assignments.exists())
        self.invoice_account_read.assert_not_called()

    def test_invoice_before_checkout_is_retryable_and_binds_once_after_payment(self):
        self.assertEqual(self.charge().status_code, 200)
        event_id = 'evt_invoice_before_checkout'
        first = self.send('invoice.paid', self.invoice(), event_id)
        self.assertEqual(first.status_code, 500)
        self.assertEqual(StripeWebhookEvent.objects.get(event_id=event_id).status, 'failed')
        self.assertFalse(ShiftPayment.objects.exists())
        self.assertEqual(self.send('checkout.session.completed', self.session()).status_code, 200)
        with override_settings(BILLING_PLATFORM_INVOICE_CONFIG={}), \
                patch('billing.stripe_support.stripe.checkout.Session.retrieve', return_value=self.session('in_invoicecontract')) as read:
            self.assertEqual(self.send('invoice.paid', self.invoice(), event_id).status_code, 200)
            self.assertEqual(self.send('invoice.paid', self.invoice(), event_id).status_code, 200)
        read.assert_called_once_with('cs_test')
        self.assertEqual(ShiftPayment.objects.get().stripe_invoice_id, 'in_invoicecontract')
        self.assertEqual(StripeWebhookEvent.objects.get(event_id=event_id).status, 'processed')
        self.checkout.assert_called_once()

    def test_foreign_invoice_amount_customer_tax_id_or_checkout_cannot_bind(self):
        self.assertEqual(self.charge().status_code, 200)
        self.assertEqual(self.send('checkout.session.completed', self.session()).status_code, 200)
        for changes in ({'id': 'in_other'}, {'total': 3300}, {'customer': 'cus_other'},
                {'account_tax_ids': ['txi_foreign']}, {'currency': 'usd'}, {'status': 'open'}, {'id': None}):
            invoice = self.invoice(); invoice.update(changes)
            with self.subTest(changes=changes), \
                    patch('billing.stripe_support.stripe.checkout.Session.retrieve', return_value=self.session('in_invoicecontract')):
                self.assertEqual(self.send('invoice.paid', invoice).status_code, 500)
            self.assertFalse(ShiftPayment.objects.get().stripe_invoice_id)

    def test_checkout_replay_can_attach_later_invoice_without_duplicating_payment(self):
        self.assertEqual(self.charge().status_code, 200)
        self.assertEqual(self.send('checkout.session.completed', self.session()).status_code, 200)
        self.assertEqual(self.send('checkout.session.completed', self.session('in_invoicecontract')).status_code, 200)
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.assertEqual(ShiftPayment.objects.get().stripe_invoice_id, 'in_invoicecontract')
        self.assertEqual(self.send('checkout.session.completed', self.session('in_different')).status_code, 500)
        self.assertEqual(ShiftPayment.objects.get().stripe_invoice_id, 'in_invoicecontract')
