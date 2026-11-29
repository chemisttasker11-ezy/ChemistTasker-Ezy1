"""Cancellation-at-renewal through authorized HTTP, durable intent and provider payloads."""
from copy import deepcopy
from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch
from uuid import uuid4

from django.test import SimpleTestCase, TestCase

from billing.models import OwnerSubscription, SubscriptionCancellationRequest, SubscriptionRenewalGrace
from billing.stripe_support import BASE_SUB_PRICE, EXTRA_SEAT_PRICE, stripe
from billing.subscription_events import handle_subscription_checkout
from billing.subscription_grace import effective_staff_count, subscription_is_active
from billing.tasks import retry_subscription_cancellations
from billing.test_f08_n2 import StripeObject
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from organizations.models import Organization
from users.models import OrganizationMembership


class SubscriptionCancellationSDKContractTests(SimpleTestCase):
    def test_installed_sdk_separates_idempotency_option_from_only_period_end_update(self):
        key = 'subscription-cancel:synthetic-receipt:base'
        with patch('stripe._api_requestor._APIRequestor.request_raw',
                   side_effect=AssertionError('Live Stripe transport is forbidden.')), \
                patch('stripe._api_requestor._APIRequestor.request', return_value={'id': 'sub_synthetic'}) as request:
            stripe.Subscription.modify('sub_synthetic', cancel_at_period_end=True, idempotency_key=key)
        request.assert_called_once_with('post', '/v1/subscriptions/sub_synthetic',
            params={'cancel_at_period_end': True}, options={'idempotency_key': key}, base_address='api')


class SubscriptionCancellationTests(TestCase):
    path = '/api/v1/billing/subscription/cancellation/'

    def setUp(self):
        # All provider fixtures stay offline, even if a higher-level stub is
        # accidentally omitted. This guard is installed before other patches.
        self.enterContext(patch('stripe._api_requestor._APIRequestor.request_raw',
            side_effect=AssertionError('Live Stripe transport is forbidden in cancellation contracts.')))
        self.now = datetime(2026, 12, 1, 3, tzinfo=dt_timezone.utc)
        self.enterContext(patch('django.utils.timezone.now', side_effect=lambda: self.now))
        self.owner, self.pharmacy = make_owner_with_pharmacy('Cancellation account')
        self.client = client_for(self.owner)
        self.sub = OwnerSubscription.objects.create(owner=self.owner, billing_contact=self.owner,
            stripe_customer_id='cus_cancel', stripe_subscription_id='sub_cancel',
            stripe_extra_seat_subscription_id='sub_cancel_extra', status='active', staff_count=8,
            current_period_end=self.now + timedelta(days=10), extra_seat_period_end=self.now + timedelta(days=20))
        self.providers = {name: StripeObject(id=name, customer='cus_cancel', status='active', cancel_at_period_end=False,
            cancel_at=None, items={'data': [{'id': 'si_' + name, 'price': {'id': price}, 'quantity': quantity,
                'current_period_end': int((self.now + timedelta(days=days)).timestamp())}]})
            for name, price, quantity, days in [('sub_cancel', BASE_SUB_PRICE, 1, 10), ('sub_cancel_extra', EXTRA_SEAT_PRICE, 3, 20)]}
        self.retrieve = self.enterContext(patch('billing.stripe_support.stripe.Subscription.retrieve', side_effect=lambda key: deepcopy(self.providers[key])))
        self.modify = self.enterContext(patch('billing.stripe_support.stripe.Subscription.modify', side_effect=self.accept))

    def accept(self, key, **kwargs):
        self.providers[key]['cancel_at_period_end'] = True
        self.providers[key]['cancel_at'] = self.providers[key]['items']['data'][0]['current_period_end']
        return deepcopy(self.providers[key])

    def review(self, client=None, **query):
        response = (client or self.client).get(self.path, query)
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def payload(self, scope='subscription', **extra):
        return {'scope': scope, 'preview_token': self.review()['token'], 'request_key': str(uuid4()), 'confirmed': True, **extra}

    def test_preview_is_read_only_and_shows_independent_provider_dates(self):
        preview = self.review()
        self.assertEqual([row['endsAt'] for row in preview['components']], [self.sub.current_period_end.isoformat(), self.sub.extra_seat_period_end.isoformat()])
        self.assertEqual(len(preview['token']), 64)
        self.assertFalse(SubscriptionCancellationRequest.objects.exists())
        self.modify.assert_not_called()

    def test_confirmation_sets_only_period_end_cancellation_and_preserves_paid_access(self):
        payload = self.payload()
        response = self.client.post(self.path, payload, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['status'], 'confirmed')
        request = SubscriptionCancellationRequest.objects.get()
        for call, component in zip(self.modify.call_args_list, ('base', 'extra_seats')):
            self.assertEqual(call.kwargs, {'cancel_at_period_end': True, 'idempotency_key': f'subscription-cancel:{request.pk}:{component}'})
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.status, 'active')
        self.assertEqual(self.sub.staff_count, 8)
        self.assertEqual(self.sub.base_cancellation_at, self.now + timedelta(days=10))
        self.assertEqual(self.sub.extra_seat_cancellation_at, self.now + timedelta(days=20))
        self.assertTrue(subscription_is_active(self.sub))
        self.now += timedelta(days=10)
        self.assertFalse(subscription_is_active(self.sub))
        self.assertEqual(effective_staff_count(self.sub), 8)
        self.now += timedelta(days=10)
        self.assertEqual(effective_staff_count(self.sub), 5)

    def test_same_request_replay_does_not_repeat_provider_mutations(self):
        payload = self.payload()
        first = self.client.post(self.path, payload, format='json')
        second = self.client.post(self.path, payload, format='json')
        self.assertEqual(first.data, second.data)
        self.assertEqual(self.modify.call_count, 2)
        self.assertEqual(SubscriptionCancellationRequest.objects.count(), 1)

    def test_existing_provider_custom_end_is_not_extended_to_a_later_period_end(self):
        end = self.now + timedelta(days=2)
        self.providers['sub_cancel']['cancel_at'] = int(end.timestamp())
        self.assertTrue(self.review()['components'][0]['scheduled'])
        response = self.client.post(self.path, self.payload(), format='json')
        self.assertEqual(response.data['status'], 'confirmed')
        self.modify.assert_called_once()
        self.assertEqual(self.modify.call_args.args, ('sub_cancel_extra',))
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.base_cancellation_at, end)
        self.assertTrue(subscription_is_active(self.sub))

    def test_extra_seat_only_cancellation_leaves_base_renewal_unchanged(self):
        response = self.client.post(self.path, self.payload('extra_seats'), format='json')
        self.assertEqual(response.data['status'], 'confirmed')
        self.modify.assert_called_once()
        self.assertEqual(self.modify.call_args.args, ('sub_cancel_extra',))
        self.sub.refresh_from_db()
        self.assertIsNone(self.sub.base_cancellation_at)
        self.assertTrue(subscription_is_active(self.sub))

    def test_missing_confirmation_stale_preview_and_invalid_key_cannot_contact_provider_mutation(self):
        valid = self.payload()
        for changes in ({'confirmed': False}, {'request_key': 'not-a-key'}, {'preview_token': '0' * 64}, {'scope': 'foreign'}):
            with self.subTest(changes=changes):
                response = self.client.post(self.path, {**valid, **changes}, format='json')
                self.assertEqual(response.status_code, 400)
        self.modify.assert_not_called()
        self.assertFalse(SubscriptionCancellationRequest.objects.exists())

    def test_provider_rollover_requires_new_review_before_creating_intent(self):
        payload = self.payload()
        self.providers['sub_cancel']['items']['data'][0]['current_period_end'] += 30 * 86400
        response = self.client.post(self.path, payload, format='json')
        self.assertEqual(response.status_code, 400)
        self.modify.assert_not_called()
        self.assertFalse(SubscriptionCancellationRequest.objects.exists())

    def test_lost_ack_keeps_durable_pending_intent_and_reconciles_without_resubmitting(self):
        def lose_ack(key, **kwargs):
            self.assertTrue(SubscriptionCancellationRequest.objects.filter(base_state='pending').exists())
            result = self.accept(key, **kwargs)
            if key == 'sub_cancel': raise TimeoutError('Provider accepted but reply was lost')
            return result
        self.modify.side_effect = lose_ack
        payload = self.payload()
        response = self.client.post(self.path, payload, format='json')
        self.assertEqual(response.status_code, 202)
        request = SubscriptionCancellationRequest.objects.get()
        self.assertEqual((request.base_state, request.extra_state), ('pending', 'confirmed'))
        self.assertEqual(self.review()['pendingRequest']['requestKey'], payload['request_key'])
        self.assertEqual(retry_subscription_cancellations(), 1)
        request.refresh_from_db()
        self.assertEqual((request.base_state, request.extra_state), ('confirmed', 'confirmed'))
        self.assertEqual(self.modify.call_count, 2)

    def test_definite_retry_uses_same_provider_idempotency_and_does_not_repeat_confirmed_component(self):
        def fail_addon(key, **kwargs):
            if key == 'sub_cancel_extra': raise TimeoutError('Unavailable before acceptance')
            return self.accept(key, **kwargs)
        self.modify.side_effect = fail_addon
        payload = self.payload()
        self.assertEqual(self.client.post(self.path, payload, format='json').status_code, 202)
        request = SubscriptionCancellationRequest.objects.get()
        self.assertEqual((request.base_state, request.extra_state), ('confirmed', 'pending'))
        first_key = self.modify.call_args.kwargs['idempotency_key']
        self.modify.side_effect = self.accept
        response = self.client.post(self.path, payload, format='json')
        self.assertEqual(response.data['status'], 'confirmed')
        self.assertEqual(self.modify.call_count, 3)
        self.assertEqual(self.modify.call_args.kwargs['idempotency_key'], first_key)

    def test_pending_cancellation_cannot_apply_to_a_replacement_provider_plan(self):
        self.modify.side_effect = TimeoutError('Unavailable')
        payload = self.payload(); self.client.post(self.path, payload, format='json')
        self.sub.stripe_subscription_id = 'sub_replacement'; self.sub.save(update_fields=['stripe_subscription_id'])
        self.modify.reset_mock(); self.modify.side_effect = self.accept
        retry_subscription_cancellations()
        request = SubscriptionCancellationRequest.objects.get()
        self.assertEqual(request.base_state, 'blocked')
        self.assertEqual(self.modify.call_args.args, ('sub_cancel_extra',))
        self.sub.refresh_from_db(); self.assertIsNone(self.sub.base_cancellation_at)

    def test_pending_cancellation_cannot_silently_move_to_a_new_renewal_period(self):
        self.modify.side_effect = TimeoutError('Unavailable')
        self.client.post(self.path, self.payload(), format='json')
        self.providers['sub_cancel']['items']['data'][0]['current_period_end'] += 30 * 86400
        self.modify.reset_mock(); self.modify.side_effect = self.accept
        retry_subscription_cancellations()
        self.assertEqual(SubscriptionCancellationRequest.objects.get().base_state, 'blocked')
        self.assertEqual(self.modify.call_args.args, ('sub_cancel_extra',))

    def test_cancellation_does_not_forgive_invoice_or_extend_or_shorten_existing_grace(self):
        grace = SubscriptionRenewalGrace.objects.create(subscription=self.sub, component='base',
            provider_subscription_id='sub_cancel', invoice_id='in_debt', due_at=self.now,
            grace_until=self.now + timedelta(days=7), invoice_url='https://invoice.stripe.com/i/debt')
        self.client.post(self.path, self.payload(), format='json')
        grace.refresh_from_db(); self.sub.refresh_from_db()
        self.assertEqual(grace.state, 'pending')
        self.assertEqual(grace.grace_until, self.now + timedelta(days=7))
        self.assertTrue(subscription_is_active(self.sub))
        self.now += timedelta(days=7)
        self.assertFalse(subscription_is_active(self.sub))

    def test_foreign_customer_or_unrecognized_price_fails_closed(self):
        self.providers['sub_cancel']['customer'] = 'cus_foreign'
        self.assertEqual(self.client.get(self.path).status_code, 400)
        self.providers['sub_cancel']['customer'] = 'cus_cancel'
        self.providers['sub_cancel']['items']['data'][0]['price']['id'] = 'price_unrelated'
        self.assertEqual(self.client.get(self.path).status_code, 400)
        self.modify.assert_not_called()

    def organization(self):
        organization = Organization.objects.create(name='Cancellation organization')
        self.pharmacy.organization = organization; self.pharmacy.save(update_fields=['organization'])
        admin = make_user('ORG_STAFF'); chief = make_user('ORG_STAFF')
        OrganizationMembership.objects.create(organization=organization, user=admin, role='ORG_ADMIN')
        OrganizationMembership.objects.create(organization=organization, user=chief, role='CHIEF_ADMIN')
        return organization, admin, chief

    def test_org_admin_can_cancel_primary_account_but_operational_and_foreign_roles_cannot(self):
        organization, admin, chief = self.organization()
        self.sub.owner = None; self.sub.organization = organization; self.sub.save(update_fields=['owner', 'organization'])
        for user in (chief, make_user('OWNER')):
            self.assertEqual(client_for(user).get(self.path, {'pharmacy_id': self.pharmacy.pk}).status_code, 403)
        client = client_for(admin)
        preview = self.review(client, pharmacy_id=self.pharmacy.pk)
        payload = {'scope': 'subscription', 'preview_token': preview['token'], 'request_key': str(uuid4()), 'confirmed': True, 'pharmacy_id': self.pharmacy.pk}
        response = client.post(self.path, payload, format='json')
        self.assertEqual(response.data['status'], 'confirmed')
        self.assertEqual(SubscriptionCancellationRequest.objects.get().requested_by_id, admin.pk)

    def test_org_plan_fallback_never_authorizes_cancellation_of_owner_plan(self):
        _organization, admin, _chief = self.organization()
        self.assertEqual(client_for(admin).get(self.path, {'pharmacy_id': self.pharmacy.pk}).status_code, 400)
        self.retrieve.assert_not_called(); self.modify.assert_not_called()

    def test_worker_retry_rechecks_current_billing_authority(self):
        organization, admin, _chief = self.organization()
        self.sub.owner = None; self.sub.organization = organization; self.sub.save(update_fields=['owner', 'organization'])
        client = client_for(admin); preview = self.review(client, pharmacy_id=self.pharmacy.pk)
        self.modify.side_effect = TimeoutError('Unavailable')
        client.post(self.path, {'scope': 'subscription', 'preview_token': preview['token'], 'request_key': str(uuid4()),
            'confirmed': True, 'pharmacy_id': self.pharmacy.pk}, format='json')
        OrganizationMembership.objects.filter(user=admin).update(role='CHIEF_ADMIN')
        self.modify.reset_mock(); self.modify.side_effect = self.accept
        retry_subscription_cancellations()
        request = SubscriptionCancellationRequest.objects.get()
        self.assertEqual((request.base_state, request.extra_state), ('blocked', 'blocked'))
        self.modify.assert_not_called()

    def test_request_key_cannot_be_reused_with_a_different_confirmation(self):
        payload = self.payload(); self.client.post(self.path, payload, format='json')
        response = self.client.post(self.path, {**payload, 'scope': 'extra_seats'}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.modify.call_count, 2)

    def test_cancelled_provider_does_not_require_another_mutation_or_remove_paid_period(self):
        self.providers['sub_cancel']['status'] = 'canceled'
        self.providers['sub_cancel_extra']['status'] = 'canceled'
        response = self.client.post(self.path, self.payload(), format='json')
        self.assertEqual(response.data['status'], 'confirmed')
        self.modify.assert_not_called()
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.status, 'canceled')
        self.assertTrue(subscription_is_active(self.sub))

    def test_new_paid_base_preserves_only_unexpired_separately_paid_extra_seats(self):
        for extra_days, expected_seats in ((20, 8), (-1, 5)):
            with self.subTest(extra_days=extra_days):
                self.sub.status = 'canceled'
                self.sub.staff_count = 8
                self.sub.stripe_subscription_id = 'sub_cancel'
                self.sub.base_cancellation_at = self.now - timedelta(days=1)
                self.sub.current_period_end = self.now - timedelta(days=1)
                self.sub.extra_seat_cancellation_at = self.now + timedelta(days=extra_days)
                self.sub.extra_seat_period_end = self.sub.extra_seat_cancellation_at
                self.sub.save()
                provider = deepcopy(self.providers['sub_cancel'])
                provider['id'] = 'sub_new_base'
                provider['latest_invoice'] = StripeObject(id='in_new_base', status='paid', customer='cus_cancel',
                    subscription='sub_new_base', lines={'data': [{'type': 'subscription', 'subscription': 'sub_new_base',
                        'period': {'start': int(self.now.timestamp()), 'end': int((self.now + timedelta(days=30)).timestamp())}}]})
                self.providers['sub_new_base'] = provider
                session = StripeObject(customer='cus_cancel', subscription='sub_new_base', payment_status='paid')
                handle_subscription_checkout(session, {'owner_user_id': str(self.owner.pk)}, 'base')
                self.sub.refresh_from_db()
                self.assertEqual(self.sub.status, 'active')
                self.assertIsNone(self.sub.base_cancellation_at)
                self.assertEqual(self.sub.current_period_end, self.now + timedelta(days=30))
                self.assertEqual(self.sub.staff_count, expected_seats)
                self.assertEqual(self.sub.extra_seat_cancellation_at, self.now + timedelta(days=extra_days))

    def test_seat_mutation_is_blocked_while_cancellation_is_scheduled_or_unconfirmed(self):
        self.sub.extra_seat_cancellation_at = self.now + timedelta(days=20)
        self.sub.save(update_fields=['extra_seat_cancellation_at'])
        response = self.client.post('/api/v1/billing/subscription/seats/', {'staff_count': 9}, format='json')
        self.assertEqual(response.status_code, 409, response.data)
        self.retrieve.assert_not_called(); self.modify.assert_not_called()
        self.sub.extra_seat_cancellation_at = None
        self.sub.save(update_fields=['extra_seat_cancellation_at'])
        self.modify.side_effect = TimeoutError('Synthetic response unavailable')
        self.client.post(self.path, self.payload(), format='json')
        self.retrieve.reset_mock(); self.modify.reset_mock()
        response = self.client.post('/api/v1/billing/subscription/seats/', {'staff_count': 9}, format='json')
        self.assertEqual(response.status_code, 409, response.data)
        self.retrieve.assert_not_called(); self.modify.assert_not_called()

    def test_completed_extra_seat_cancellation_does_not_block_a_later_addon_purchase(self):
        from billing.platform_invoice_test_support import configure_platform_invoice_contract
        configure_platform_invoice_contract(self)
        self.sub.stripe_extra_seat_subscription_id = None
        self.sub.extra_seat_cancellation_at = self.now - timedelta(days=1)
        self.sub.extra_seat_period_end = self.now - timedelta(days=1)
        self.sub.staff_count = 5
        self.sub.save()
        with patch('billing.stripe_support.stripe.checkout.Session.create',
                   return_value=StripeObject(id='cs_addon', url='https://checkout.stripe.com/c/synthetic')) as create:
            response = self.client.post('/api/v1/billing/subscription/seats/', {'staff_count': 8}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        create.assert_called_once()
        self.assertEqual(create.call_args.kwargs['line_items'], [{'price': EXTRA_SEAT_PRICE, 'quantity': 3}])
        self.modify.assert_not_called()
