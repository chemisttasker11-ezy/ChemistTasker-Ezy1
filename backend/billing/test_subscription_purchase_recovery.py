"""Subscription purchase retries cannot create a second recurring obligation."""
from copy import deepcopy
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, override_settings
from django.utils import timezone

from billing.models import OwnerSubscription, SubscriptionPurchase
from billing.platform_invoice_test_support import configure_platform_invoice_contract
from billing.subscription_purchases import open_purchase
from billing.tests import _StripeObject as ProviderObject
from client_profile.characterization_support import client_for, make_owner_with_pharmacy


@override_settings(STRIPE_WEBHOOK_SECRET='whsec-subscription-purchase-contract')
class SubscriptionPurchaseRecoveryTests(TestCase):
    def setUp(self):
        configure_platform_invoice_contract(self)
        self.owner, self.pharmacy = make_owner_with_pharmacy('Subscription purchase recovery')
        self.client = client_for(self.owner)
        self.sub = OwnerSubscription.objects.create(owner=self.owner, stripe_customer_id='cus_recovery')
        self.create = self.enterContext(patch('billing.stripe_support.stripe.checkout.Session.create',
            return_value=ProviderObject(id='cs_recovery', url='https://checkout.stripe.com/recovery',
                status='open', customer='cus_recovery')))
        self.read = self.enterContext(patch('billing.stripe_support.stripe.checkout.Session.retrieve',
            return_value=ProviderObject(id='cs_recovery', url='https://checkout.stripe.com/recovery',
                status='open', customer='cus_recovery')))

    def purchase(self, *, method='card', **changes):
        return self.client.post('/api/v1/billing/subscribe/', {'payment_method': method, **changes}, format='json')

    def attempt(self):
        return SubscriptionPurchase.objects.get()

    def provider(self, *, provider_id='sub_recovered', status='active', **changes):
        attempt = self.attempt()
        line = attempt.parameters.get('line_items', attempt.parameters.get('items'))[0]
        return ProviderObject(id=provider_id, customer='cus_recovery', status=status,
            metadata={key: str(item) for key, item in attempt.parameters['metadata'].items()},
            items={'data': [{'id': 'si_recovered', 'price': {'id': line['price']}, 'quantity': line['quantity']}]},
            **changes)

    def session(self, **changes):
        fields = dict(id='cs_recovery', mode='subscription', payment_status='paid', currency='aud',
            amount_total=3000, customer='cus_recovery', subscription='sub_recovered',
            metadata={key: str(item) for key, item in self.attempt().parameters['metadata'].items()})
        return ProviderObject({**fields, **changes})

    def invoice(self, **changes):
        metadata = {key: str(item) for key, item in self.attempt().parameters['metadata'].items()}
        fields = dict(id='in_recovered', status='paid', currency='aud', total=3000, customer='cus_recovery',
            parent={'type': 'subscription_details', 'subscription_details': {'subscription': 'sub_recovered', 'metadata': metadata}},
            billing_reason='subscription_create', lines={'data': []})
        return ProviderObject({**fields, **changes})

    def send(self, event_type, obj, *, current=None):
        event = ProviderObject(id=f'evt_purchase_{uuid4().hex}', type=event_type, data=ProviderObject(object=obj))
        with patch('billing.stripe_support.stripe.Webhook.construct_event', return_value=event), \
                patch('billing.stripe_support.stripe.Subscription.retrieve', return_value=current or self.provider()):
            return client_for().post('/api/v1/billing/webhook/', b'{}', content_type='application/json')

    def test_retry_reuses_the_existing_base_checkout_before_any_webhook(self):
        first = self.purchase()
        second = self.purchase()
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(second.status_code, 200, second.data)
        self.assertEqual(first.data['url'], second.data['url'])
        self.create.assert_called_once()
        self.assertEqual(SubscriptionPurchase.objects.count(), 1)

    def test_retry_reuses_the_existing_extra_seat_checkout_before_any_webhook(self):
        self.sub.status = 'active'
        self.sub.stripe_subscription_id = 'sub_active_base'
        self.sub.save()
        first = self.client.post('/api/v1/billing/subscription/seats/', {'staff_count': 8}, format='json')
        second = self.client.post('/api/v1/billing/subscription/seats/', {'staff_count': 8}, format='json')
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(second.status_code, 200, second.data)
        self.assertEqual(first.data['url'], second.data['url'])
        self.create.assert_called_once()

    def test_unknown_checkout_outcome_retries_identical_committed_parameters_and_key(self):
        self.create.side_effect = TimeoutError('Synthetic lost response')
        first = self.purchase()
        self.assertEqual(first.status_code, 503)
        attempt = self.attempt()
        self.assertEqual(attempt.state, 'prepared')
        first_parameters = deepcopy(self.create.call_args.kwargs)
        self.create.side_effect = None
        second = self.purchase()
        self.assertEqual(second.status_code, 200, second.data)
        self.assertEqual(self.create.call_args.kwargs, first_parameters)
        self.assertEqual(self.attempt().pk, attempt.pk)

    def test_customer_binding_survives_unknown_checkout_outcome(self):
        self.sub.stripe_customer_id = None
        self.sub.save()
        self.create.side_effect = TimeoutError('Synthetic lost response')
        with patch('billing.stripe_support.stripe.Customer.create', return_value=ProviderObject(id='cus_recovery')) as customer:
            self.assertEqual(self.purchase().status_code, 503)
            self.sub.refresh_from_db()
            self.assertEqual(self.sub.stripe_customer_id, 'cus_recovery')
            self.assertEqual(self.attempt().parameters['customer'], 'cus_recovery')
            self.create.side_effect = None
            self.assertEqual(self.purchase().status_code, 200)
            customer.assert_called_once()

    def test_conflicting_purchase_cannot_open_a_second_recurring_plan(self):
        self.assertEqual(self.purchase().status_code, 200)
        with patch('billing.stripe_support.stripe.Subscription.create') as direct:
            response = self.purchase(method='invoice')
        self.assertEqual(response.status_code, 409, response.data)
        self.create.assert_called_once(); direct.assert_not_called()

    def test_changing_extra_seat_count_during_checkout_requires_reconciliation(self):
        self.sub.status = 'active'; self.sub.stripe_subscription_id = 'sub_active_base'; self.sub.save()
        url = '/api/v1/billing/subscription/seats/'
        self.assertEqual(self.client.post(url, {'staff_count': 8}, format='json').status_code, 200)
        self.assertEqual(self.client.post(url, {'staff_count': 9}, format='json').status_code, 409)
        self.create.assert_called_once()

    def test_only_verified_expiry_permits_a_fresh_checkout(self):
        self.assertEqual(self.purchase().status_code, 200)
        first = self.attempt()
        self.read.return_value['status'] = 'expired'
        self.create.return_value['id'] = 'cs_replacement'
        self.assertEqual(self.purchase().status_code, 200)
        first.refresh_from_db(); self.assertEqual(first.state, 'expired')
        self.assertEqual(SubscriptionPurchase.objects.filter(state='open').count(), 1)
        keys = [call.kwargs['idempotency_key'] for call in self.create.call_args_list]
        self.assertEqual(len(set(keys)), 2)

    def test_foreign_or_unreadable_session_never_permits_replacement(self):
        self.assertEqual(self.purchase().status_code, 200)
        self.read.return_value['customer'] = 'cus_foreign'
        self.assertEqual(self.purchase().status_code, 503)
        self.read.side_effect = TimeoutError('Synthetic unavailable')
        self.assertEqual(self.purchase().status_code, 503)
        self.create.assert_called_once()

    def test_unknown_outcome_past_provider_retention_never_reissues_the_charge(self):
        self.create.side_effect = TimeoutError('Synthetic lost response')
        self.assertEqual(self.purchase().status_code, 503)
        SubscriptionPurchase.objects.update(created_at=timezone.now() - timedelta(hours=23))
        self.create.reset_mock()
        self.assertEqual(self.purchase().status_code, 503)
        self.create.assert_not_called()

    def test_current_actor_permission_is_rechecked_before_recovery(self):
        self.assertEqual(self.purchase().status_code, 200)
        self.owner.is_active = False; self.owner.save(update_fields=['is_active'])
        from rest_framework.exceptions import PermissionDenied
        with self.assertRaises(PermissionDenied):
            open_purchase(self.attempt().pk)
        self.create.assert_called_once()

    def test_changed_customer_cannot_change_idempotent_request_parameters(self):
        self.create.side_effect = TimeoutError('Synthetic lost response')
        self.assertEqual(self.purchase().status_code, 503)
        self.sub.stripe_customer_id = 'cus_changed'; self.sub.save()
        self.create.reset_mock()
        self.assertEqual(self.purchase().status_code, 409)
        self.create.assert_not_called()

    def test_paid_webhook_accepts_stripe_string_metadata_and_replays_once(self):
        self.assertEqual(self.purchase().status_code, 200)
        session = self.session()
        for _ in range(2):
            self.assertEqual(self.send('checkout.session.completed', session).status_code, 200)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.stripe_subscription_id, 'sub_recovered')
        self.assertEqual(self.sub.status, 'active')
        self.assertEqual(self.attempt().state, 'complete')

    def test_paid_webhook_recovers_a_checkout_whose_create_response_was_lost(self):
        self.create.side_effect = TimeoutError('Synthetic lost response')
        self.assertEqual(self.purchase().status_code, 503)
        self.assertEqual(self.attempt().provider_id, '')
        self.assertEqual(self.send('checkout.session.completed', self.session()).status_code, 200)
        self.assertEqual(self.attempt().provider_id, 'cs_recovery')
        self.assertEqual(self.attempt().state, 'complete')

    def test_paid_webhook_refuses_changed_amount_currency_session_and_metadata(self):
        self.assertEqual(self.purchase().status_code, 200)
        for changes in ({'amount_total': 2999}, {'currency': 'usd'}, {'id': 'cs_foreign'},
                {'metadata': {**self.session()['metadata'], 'staff_count': '100'}}):
            with self.subTest(changes=changes):
                self.assertEqual(self.send('checkout.session.completed', self.session(**changes)).status_code, 500)
                self.assertEqual(self.attempt().state, 'open')
                self.sub.refresh_from_db(); self.assertIsNone(self.sub.stripe_subscription_id)

    def test_invoice_purchase_retries_stable_provider_key_then_payment_activates_it(self):
        with patch('billing.stripe_support.stripe.Subscription.create', side_effect=TimeoutError('Synthetic lost response')) as create:
            self.assertEqual(self.purchase(method='invoice').status_code, 503)
            first = deepcopy(create.call_args.kwargs)
            create.side_effect = None; create.return_value = self.provider()
            response = self.purchase(method='invoice')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(create.call_args.kwargs, first)
        self.sub.refresh_from_db(); self.assertEqual(self.sub.status, 'inactive')
        self.assertEqual(self.send('invoice.paid', self.invoice()).status_code, 200)
        self.sub.refresh_from_db(); self.assertEqual(self.sub.status, 'active')

    def test_paid_invoice_recovers_a_direct_purchase_with_lost_response(self):
        with patch('billing.stripe_support.stripe.Subscription.create', side_effect=TimeoutError('Synthetic lost response')):
            self.assertEqual(self.purchase(method='invoice').status_code, 503)
        self.assertEqual(self.send('invoice.paid', self.invoice()).status_code, 200)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.stripe_subscription_id, 'sub_recovered')
        self.assertEqual(self.sub.status, 'active')
        self.assertEqual(self.attempt().state, 'complete')

    def test_platform_invoice_settings_cover_both_recurring_payment_methods(self):
        self.assertEqual(self.purchase().status_code, 200)
        parameters = self.create.call_args.kwargs
        self.assertEqual(parameters['subscription_data']['default_tax_rates'], ['txr_invoicecontract'])
        self.assertEqual(parameters['subscription_data']['invoice_settings'], {'issuer': {'type': 'self'}})
        self.assertEqual(parameters['line_items'][0]['quantity'], 1)
        self.assertNotIn('customer_update', parameters)

    def test_card_invoice_waits_for_checkout_binding_and_then_handles_renewal(self):
        self.assertEqual(self.purchase().status_code, 200)
        self.assertEqual(self.send('invoice.paid', self.invoice()).status_code, 200)
        self.sub.refresh_from_db()
        self.assertNotEqual(self.sub.status, 'active')
        self.assertEqual(self.attempt().state, 'open')
        self.assertEqual(self.send('checkout.session.completed', self.session()).status_code, 200)
        self.assertEqual(self.send('invoice.paid', self.invoice(billing_reason='subscription_cycle')).status_code, 200)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.status, 'active')

    def test_direct_renewal_does_not_reapply_initial_invoice_amount(self):
        with patch('billing.stripe_support.stripe.Subscription.create', side_effect=TimeoutError('Synthetic lost response')):
            self.assertEqual(self.purchase(method='invoice').status_code, 503)
        self.assertEqual(self.send('invoice.paid', self.invoice()).status_code, 200)
        self.assertEqual(self.send('invoice.paid', self.invoice(billing_reason='subscription_cycle', total=2500)).status_code, 200)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.status, 'active')

    def test_unconfigured_or_foreign_recurring_invoice_defaults_never_create_purchase(self):
        self.invoice_account['settings']['invoices']['default_account_tax_ids'] = ['txi_foreign']
        self.assertEqual(self.purchase().status_code, 503)
        self.assertFalse(SubscriptionPurchase.objects.exists())
        self.create.assert_not_called()

    def active_base(self):
        self.sub.status = 'active'; self.sub.stripe_subscription_id = 'sub_active_base'; self.sub.save()
        from billing.stripe_support import BASE_SUB_PRICE
        return ProviderObject(id='sub_active_base', customer='cus_recovery', status='active',
            cancel_at_period_end=False, current_period_end=int((timezone.now() + timedelta(days=25)).timestamp()),
            items={'data': [{'id': 'si_base', 'price': {'id': BASE_SUB_PRICE}, 'quantity': 1}]})

    def test_pending_purchase_blocks_cancellation_until_verified_expiry(self):
        provider = self.active_base()
        path = '/api/v1/billing/subscription/cancellation/'
        with patch('billing.stripe_support.stripe.Subscription.retrieve', return_value=provider), \
                patch('billing.stripe_support.stripe.Subscription.modify') as modify:
            preview = self.client.get(path)
            self.assertEqual(preview.status_code, 200, preview.data)
            payload = {'scope': 'subscription', 'request_key': str(uuid4()), 'preview_token': preview.data['token'], 'confirmed': True}
            self.assertEqual(self.client.post('/api/v1/billing/subscription/seats/', {'staff_count': 8}, format='json').status_code, 200)
            self.assertEqual(self.client.get(path).status_code, 409)
            self.assertEqual(self.client.post(path, payload, format='json').status_code, 409)
            self.assertFalse(self.sub.cancellation_requests.exists()); modify.assert_not_called()
            self.read.return_value['status'] = 'expired'
            self.assertEqual(self.client.get(path).status_code, 200)
            self.assertEqual(self.attempt().state, 'expired')

    def test_open_purchase_rechecks_cancellation_under_its_account_lock(self):
        self.active_base()
        self.create.side_effect = TimeoutError('Synthetic lost response')
        self.assertEqual(self.client.post('/api/v1/billing/subscription/seats/', {'staff_count': 8}, format='json').status_code, 503)
        self.sub.base_cancellation_at = timezone.now() + timedelta(days=25); self.sub.save()
        self.create.reset_mock()
        from billing.subscription_purchases import PurchaseConflict
        with self.assertRaises(PurchaseConflict):
            open_purchase(self.attempt().pk)
        self.create.assert_not_called()

    def test_paid_addon_after_external_base_cancellation_retains_obligation_without_reactivation(self):
        self.active_base()
        self.assertEqual(self.client.post('/api/v1/billing/subscription/seats/', {'staff_count': 8}, format='json').status_code, 200)
        self.sub.status = 'canceled'; self.sub.save()
        response = self.send('checkout.session.completed', self.session(amount_total=1500))
        self.assertEqual(response.status_code, 200, response.content)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.status, 'canceled')
        self.assertEqual(self.sub.staff_count, 5)
        self.assertEqual(self.sub.stripe_extra_seat_subscription_id, 'sub_recovered')
        self.assertEqual(self.attempt().state, 'complete')

    def test_completed_old_checkout_cannot_replace_a_later_provider_plan(self):
        self.assertEqual(self.purchase().status_code, 200)
        self.assertEqual(self.send('checkout.session.completed', self.session()).status_code, 200)
        self.sub.refresh_from_db()
        self.sub.stripe_subscription_id = 'sub_replacement'; self.sub.status = 'active'; self.sub.save()
        self.assertEqual(self.send('checkout.session.completed', self.session()).status_code, 200)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.stripe_subscription_id, 'sub_replacement')
        self.assertEqual(self.sub.status, 'active')

    def test_unbound_paid_purchase_conflicting_with_current_plan_requires_reconciliation(self):
        self.assertEqual(self.purchase().status_code, 200)
        self.sub.stripe_subscription_id = 'sub_external'; self.sub.status = 'active'; self.sub.save()
        self.assertEqual(self.send('checkout.session.completed', self.session()).status_code, 500)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.stripe_subscription_id, 'sub_external')
        self.assertEqual(self.attempt().state, 'open')

    def test_completed_addon_checkout_replay_preserves_later_provider_quantity(self):
        self.active_base()
        self.assertEqual(self.client.post('/api/v1/billing/subscription/seats/', {'staff_count': 8}, format='json').status_code, 200)
        session = self.session(amount_total=1500)
        self.assertEqual(self.send('checkout.session.completed', session).status_code, 200)
        self.sub.refresh_from_db(); self.sub.staff_count = 10; self.sub.save()
        current = self.provider()
        current['items']['data'][0]['quantity'] = 5
        current['metadata']['extra_seat_count'] = '5'
        self.assertEqual(self.send('checkout.session.completed', session, current=current).status_code, 200)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.staff_count, 10)
        self.assertEqual(self.sub.stripe_extra_seat_subscription_id, 'sub_recovered')
