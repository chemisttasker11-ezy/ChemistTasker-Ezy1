"""Actual HTTP, provider-boundary and recovery contracts with synthetic terms.

The fixture is deliberately not a launch policy or an approved commercial price.
No real provider HTTP, tax issuer, opening fee, credit or refund decision is used.
"""
from copy import deepcopy
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

from django.core import signing
from django.db import IntegrityError, transaction
from django.test import TestCase, override_settings
from django.utils import timezone

from billing.models import (FulfillmentCheckout, FulfillmentReservation, PostedTrialUsage,
    PostingPurchase, PostingPurchaseAttempt, PostingPurchaseRequest, ShiftPayment, StripeWebhookEvent)
from billing.platform_invoice_test_support import configure_platform_invoice_contract
from billing.posting_purchase_policy import policy_fingerprint
from billing.posting_purchase_publication import publish_paid_purchase, recover_paid_postings
from billing.posting_purchases import QUOTE_SALT
from billing.tests import _StripeObject as ProviderObject
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from shifts.models import Shift, ShiftPostingDraft, ShiftSlotAssignment


def synthetic_policy(**kwargs):
    return {'version': 'synthetic-contract-v1', 'amount_cents': 12345, 'currency': 'aud',
        'charging_unit': 'Synthetic test entitlement only; not a commercial offer.',
        'entitlement': {'fixture_only': True, 'publication_count': 1},
        'later_fee_terms': 'Synthetic fixture only; later commercial fees require an owner decision.',
        'publication_terms': 'Synthetic fixture publishes one validated snapshot after verified payment.',
        'refund_resolution_terms': 'Synthetic fixture records refunds; it grants no refund authority.',
        'lifecycle_terms': 'Synthetic fixture grants no replacement or reopening entitlement.',
        'subscriber_trial_terms': 'Synthetic fixture never consumes a trial or awards a subscriber waiver.'}


def changed_synthetic_policy(**kwargs):
    return {**synthetic_policy(**kwargs), 'amount_cents': 23456, 'version': 'synthetic-contract-v2'}


def synthetic_operation_policy(*, policy, operation, **kwargs):
    # Explicit fixture behavior. Future edits, audiences, reopening and booking
    # economics are deliberately unapproved, so every such action is refused.
    return {'operation': operation, 'policy_hash': policy_fingerprint(policy),
            'allowed': operation in ('prepare', 'publish')}


# Reuse the established nonfunctional contract-test credentials; provider IO is intercepted.
PURCHASE_SETTINGS = dict(BILLING_POSTING_PURCHASE_ENABLED=True,
    BILLING_POSTING_PURCHASE_POLICY_RESOLVER='billing.test_posting_purchases.synthetic_policy',
    BILLING_POSTING_PURCHASE_OPERATION_RESOLVER='billing.test_posting_purchases.synthetic_operation_policy',
    EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend', SECURE_SSL_REDIRECT=False)


class PostingPurchaseFixtures:
    path = '/api/v1/billing/posting-purchases/'

    def setUp(self):
        self.enterContext(override_settings(**PURCHASE_SETTINGS))
        configure_platform_invoice_contract(self)
        self.owner, self.pharmacy = make_owner_with_pharmacy('Synthetic Posting Pharmacy')
        self.pharmacy.state = 'QLD'
        self.pharmacy.save(update_fields=['state'])
        self.client = client_for(self.owner)
        self.draft = ShiftPostingDraft.objects.create(user=self.owner, pharmacy=self.pharmacy,
            payload={'employmentType': 'FULL_TIME', 'roleNeeded': 'ASSISTANT'})
        self.posting = {'pharmacy': self.pharmacy.pk, 'employment_type': 'FULL_TIME',
            'role_needed': 'ASSISTANT', 'visibility': 'LOCUM_CASUAL', 'slots': [],
            'min_hourly_rate': '31.00', 'max_hourly_rate': '37.00', 'description': 'Synthetic posting contract.'}
        self.provider_sessions = {}
        self.provider_create = self.enterContext(patch('billing.stripe_support.stripe.checkout.Session.create',
                                                      side_effect=self.create_session))
        self.provider_get = self.enterContext(patch('billing.stripe_support.stripe.checkout.Session.retrieve',
                                                   side_effect=lambda key: deepcopy(self.provider_sessions[key])))
        self.provider_expire = self.enterContext(patch('billing.stripe_support.stripe.checkout.Session.expire',
                                                      side_effect=self.expire_session))
        self.announce = self.enterContext(patch('shifts.posting.announce_posted_shift'))
        self.availability = self.enterContext(patch('shifts.posting.announce_availability_matches'))

    def create_session(self, **parameters):
        attempt_id = parameters['metadata']['posting_attempt_id']
        session_id = 'cs_test_' + attempt_id.replace('-', '')
        session = self.provider_sessions.setdefault(session_id, {
            'id': session_id, 'url': 'https://checkout.stripe.com/c/pay/' + session_id,
            'mode': 'payment', 'status': 'open', 'payment_status': 'unpaid', 'livemode': False,
            'client_reference_id': parameters['client_reference_id'],
            'metadata': deepcopy(parameters['metadata']), 'currency': 'aud',
            'amount_total': parameters['line_items'][0]['price_data']['unit_amount'],
            'expires_at': int((timezone.now() + timedelta(hours=1)).timestamp()),
            'customer': 'cus_postingbuyer', 'payment_intent': None, 'invoice': None})
        return deepcopy(session)

    def expire_session(self, session_id):
        row = self.provider_sessions[session_id]
        if row['payment_status'] != 'unpaid' or row['status'] != 'open':
            raise ValueError('Synthetic provider refused expiry.')
        row['status'], row['url'] = 'expired', None
        return deepcopy(row)

    def quote_data(self):
        return {'pharmacy_id': self.pharmacy.pk, 'draft_id': str(self.draft.pk),
            'draft_revision': self.draft.revision, 'posting_payload': deepcopy(self.posting)}

    def review(self):
        response = self.client.post(self.path + 'quote/', self.quote_data(), format='json')
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def request_data(self):
        return {**self.quote_data(), 'quote_token': self.review()['quote_token'],
                'request_key': str(uuid4()), 'platform': 'web', 'surface': 'owner'}

    def prepare(self, data=None):
        response = self.client.post(self.path, data or self.request_data(), format='json')
        self.assertEqual(response.status_code, 201, response.data)
        return response

    def resume(self, purchase=None, attempt=None):
        purchase = purchase or PostingPurchase.objects.get()
        attempt = attempt or purchase.attempts.latest('created_at')
        return self.client.post(self.path + str(purchase.pk) + '/resume/', {'attempt_id': str(attempt.pk)}, format='json')

    def paid_session(self, attempt=None, **changes):
        attempt = attempt or PostingPurchaseAttempt.objects.get()
        session = deepcopy(self.provider_sessions[attempt.stripe_session_id])
        session.update(status='complete', payment_status='paid', payment_intent='pi_' + attempt.pk.hex,
                       invoice='in_' + attempt.pk.hex)
        session.update(changes)
        self.provider_sessions[attempt.stripe_session_id] = deepcopy(session)
        return ProviderObject(session)

    def send(self, event_type, obj, event_id=None):
        event = ProviderObject(id=event_id or 'evt_' + uuid4().hex, type=event_type,
            data=ProviderObject(object=ProviderObject(obj)))
        with patch('billing.stripe_support.stripe.Webhook.construct_event', return_value=event):
            return client_for().post('/api/v1/billing/webhook/', b'{}', content_type='application/json')


class PostingPurchaseHTTPTests(PostingPurchaseFixtures, TestCase):
    def test_quote_and_prepared_receipt_neither_charge_nor_publish(self):
        review = self.review()
        self.assertEqual(review['policy']['amount_cents'], 12345)
        self.assertEqual(policy_fingerprint(review['posting_payload']), review['payload_hash'])
        self.assertFalse(PostingPurchase.objects.exists())
        self.invoice_account_read.assert_not_called()
        result = self.prepare()
        self.assertEqual(result.data['posting_payload'], review['posting_payload'])
        self.assertIn('no-store', result['Cache-Control'])
        self.assertEqual(result.data['payment_state'], 'unpaid')
        self.assertEqual(result.data['publication_state'], 'pending')
        self.assertNotIn('checkout_url', result.data['attempt'])
        self.provider_create.assert_not_called()
        self.assertFalse(Shift.objects.exists())
        self.assertFalse(ShiftPayment.objects.exists())
        self.assertFalse(FulfillmentCheckout.objects.exists())
        self.assertFalse(FulfillmentReservation.objects.exists())
        self.assertFalse(PostedTrialUsage.objects.exists())
        self.announce.assert_not_called()

    def test_capability_default_disabled_and_missing_policy_cannot_prepare_charge(self):
        for values in ({'BILLING_POSTING_PURCHASE_ENABLED': False},
                {'BILLING_POSTING_PURCHASE_POLICY_RESOLVER': ''},
                {'BILLING_POSTING_PURCHASE_OPERATION_RESOLVER': ''}):
            with self.subTest(values=values), override_settings(**values):
                result = self.client.post(self.path + 'quote/', self.quote_data(), format='json')
                self.assertEqual(result.status_code, 503, result.data)
        self.assertFalse(PostingPurchase.objects.exists())
        self.provider_create.assert_not_called()
        with override_settings(BILLING_POSTING_PURCHASE_ENABLED=False):
            self.assertEqual(self.client.get(self.path + 'capability/').data, {'enabled': False})

    def test_authentication_current_scope_and_no_cross_account_status(self):
        data = self.prepare().data
        outsider = client_for(make_user('OWNER'))
        result = outsider.get(self.path + data['id'] + '/')
        self.assertEqual(result.status_code, 403)
        self.assertEqual(client_for().get(self.path + data['id'] + '/').status_code, 401)
        self.owner.is_active = False
        self.owner.save(update_fields=['is_active'])
        self.assertEqual(self.resume().status_code, 403)
        self.provider_create.assert_not_called()

    def test_same_key_exact_replay_and_different_key_same_draft_never_duplicate_purchase(self):
        body = self.request_data()
        first = self.prepare(body)
        self.assertEqual(self.prepare(body).data['attempt'], first.data['attempt'])
        other_key = {**body, 'request_key': str(uuid4())}
        self.assertEqual(self.prepare(other_key).data['id'], first.data['id'])
        self.assertEqual(PostingPurchase.objects.count(), 1)
        self.assertEqual(PostingPurchaseAttempt.objects.count(), 1)
        self.assertEqual(PostingPurchaseRequest.objects.count(), 2)
        request_read = self.client.get(self.path + 'requests/' + body['request_key'] + '/')
        self.assertEqual(request_read.data['id'], first.data['id'])
        changed = deepcopy(body)
        changed['posting_payload']['description'] = 'Changed body.'
        result = self.client.post(self.path, changed, format='json')
        self.assertEqual(result.status_code, 409)
        self.assertEqual(result.data['code'], 'POSTING_REQUEST_REUSED')

    def test_stale_draft_policy_and_expired_quote_create_nothing(self):
        body = self.request_data()
        ShiftPostingDraft.objects.filter(pk=self.draft.pk).update(revision=2)
        self.assertEqual(self.client.post(self.path, body, format='json').status_code, 409)
        ShiftPostingDraft.objects.filter(pk=self.draft.pk).update(revision=1)
        with override_settings(BILLING_POSTING_PURCHASE_POLICY_RESOLVER='billing.test_posting_purchases.changed_synthetic_policy'):
            self.assertEqual(self.client.post(self.path, body, format='json').status_code, 409)
        claims = signing.loads(body['quote_token'], salt=QUOTE_SALT)
        claims['expires_at'] = (timezone.now() - timedelta(seconds=1)).isoformat()
        body['quote_token'] = signing.dumps(claims, salt=QUOTE_SALT, compress=True)
        self.assertEqual(self.client.post(self.path, body, format='json').status_code, 409)
        self.assertFalse(PostingPurchase.objects.exists())
        self.provider_create.assert_not_called()

    def test_changed_or_deleted_draft_does_not_destroy_exact_unknown_outcome_recovery(self):
        body = self.request_data()
        first = self.prepare(body)
        ShiftPostingDraft.objects.filter(pk=self.draft.pk).update(payload={}, revision=2, deleted_at=timezone.now())
        self.assertEqual(self.prepare(body).data['id'], first.data['id'])
        self.assertEqual(self.resume().status_code, 200)
        purchase = PostingPurchase.objects.get()
        self.assertEqual(purchase.posting_payload['description'], self.posting['description'])
        self.assertEqual(purchase.draft_revision, 1)

    def test_unknown_provider_outcome_retries_only_original_parameters_and_key(self):
        self.prepare()
        def lost_response(**parameters):
            self.create_session(**parameters)
            raise TimeoutError('Synthetic response lost after provider persistence.')
        self.provider_create.side_effect = lost_response
        failed = self.resume()
        self.assertEqual(failed.status_code, 503, failed.data)
        attempt = PostingPurchaseAttempt.objects.get()
        self.assertEqual(attempt.state, 'unknown')
        first_parameters = deepcopy(self.provider_create.call_args.kwargs)
        self.provider_create.side_effect = self.create_session
        recovered = self.resume()
        self.assertEqual(recovered.status_code, 200, recovered.data)
        self.assertEqual(self.provider_create.call_args.kwargs, first_parameters)
        self.assertEqual(len(self.provider_sessions), 1)
        self.assertEqual(PostingPurchaseAttempt.objects.count(), 1)
        self.assertEqual(self.client.get(self.path + recovered.data['id'] + '/').data['payment_state'], 'unpaid')
        self.assertNotIn('checkout_url', self.client.get(self.path + recovered.data['id'] + '/').data['attempt'])

    def test_revocation_during_provider_call_retains_attempt_without_returning_url(self):
        self.prepare()
        def revoked_after_creation(**parameters):
            session = self.create_session(**parameters)
            type(self.owner).objects.filter(pk=self.owner.pk).update(is_active=False)
            return session
        self.provider_create.side_effect = revoked_after_creation
        result = self.resume()
        self.assertEqual(result.status_code, 403)
        self.assertNotIn('checkout_url', str(result.data))
        row = PostingPurchaseAttempt.objects.get()
        self.assertEqual(row.state, 'open')
        self.assertTrue(row.stripe_session_id)
        self.assertEqual(len(self.provider_sessions), 1)

    def test_revocation_during_preflight_does_not_release_an_existing_url(self):
        self.prepare()
        self.assertEqual(self.resume().status_code, 200)
        def revoke(_parameters):
            type(self.owner).objects.filter(pk=self.owner.pk).update(is_active=False)
        with patch('billing.posting_purchase_provider.verify_saved_invoice_configuration', side_effect=revoke):
            result = self.resume()
        self.assertEqual(result.status_code, 403)
        self.assertNotIn('checkout_url', str(result.data))
        self.assertEqual(PostingPurchaseAttempt.objects.get().state, 'open')
        self.provider_create.assert_called_once()

    def test_unknown_attempt_outside_retained_provider_window_never_creates_a_new_session(self):
        self.prepare()
        PostingPurchaseAttempt.objects.update(created_at=timezone.now() - timedelta(hours=24), state='unknown')
        self.assertEqual(self.resume().status_code, 503)
        self.provider_create.assert_not_called()

    def test_unverified_paid_or_unknown_outcome_cannot_release_for_replacement(self):
        self.prepare()
        self.resume()
        purchase, attempt = PostingPurchase.objects.get(), PostingPurchaseAttempt.objects.get()
        replace = {'expired_attempt_id': str(attempt.pk), 'request_key': str(uuid4()),
                   'reviewed_policy_hash': purchase.policy_hash}
        url = self.path + str(purchase.pk)
        self.assertEqual(self.client.post(url + '/attempts/', replace, format='json').status_code, 409)
        self.paid_session()
        self.assertEqual(self.client.post(url + '/expire/', {'attempt_id': str(attempt.pk)}, format='json').status_code, 409)
        attempt.refresh_from_db()
        self.assertEqual(attempt.state, 'open')
        self.assertEqual(PostingPurchaseAttempt.objects.count(), 1)

    def test_explicit_confirmed_unpaid_expiry_and_exact_replacement_keep_old_identity(self):
        initial_body = self.request_data()
        self.prepare(initial_body)
        self.resume()
        purchase, old = PostingPurchase.objects.get(), PostingPurchaseAttempt.objects.get()
        url = self.path + str(purchase.pk)
        expired = self.client.post(url + '/expire/', {'attempt_id': str(old.pk)}, format='json')
        self.assertEqual(expired.status_code, 200, expired.data)
        self.assertEqual(expired.data['attempt']['state'], 'expired')
        self.assertEqual(self.prepare(initial_body).data['attempt']['id'], str(old.pk))
        body = {'expired_attempt_id': str(old.pk), 'request_key': str(uuid4()), 'reviewed_policy_hash': purchase.policy_hash}
        replacement = self.client.post(url + '/attempts/', body, format='json')
        self.assertEqual(replacement.status_code, 201, replacement.data)
        self.assertNotEqual(replacement.data['attempt']['id'], str(old.pk))
        self.assertEqual(self.client.post(url + '/attempts/', body, format='json').data, replacement.data)
        self.assertEqual(self.client.post(url + '/attempts/', {**body, 'request_key': str(uuid4())}, format='json').data,
                         replacement.data)
        self.assertEqual(PostingPurchaseAttempt.objects.count(), 2)
        old.refresh_from_db()
        self.assertEqual(old.state, 'expired')
        self.assertTrue(old.stripe_session_id)

    def test_browser_success_flag_never_publishes_or_records_money(self):
        data = self.prepare().data
        response = self.client.get(self.path + data['id'] + '/?payment=success&posting_checkout=returned')
        self.assertEqual(response.data['payment_state'], 'unpaid')
        self.assertFalse(ShiftPayment.objects.exists())
        self.assertFalse(Shift.objects.exists())

    def test_new_owner_cannot_read_or_resume_the_previous_payer_purchase(self):
        data = self.prepare().data
        new_owner, other_pharmacy = make_owner_with_pharmacy('Other account')
        self.pharmacy.owner = other_pharmacy.owner
        self.pharmacy.save(update_fields=['owner'])
        self.assertEqual(client_for(new_owner).get(self.path + data['id'] + '/').status_code, 404)
        self.assertEqual(self.client.get(self.path + data['id'] + '/').status_code, 403)
        self.provider_create.assert_not_called()

    def test_server_discovery_survives_lost_device_locators_and_deleted_draft(self):
        prepared = self.prepare().data
        self.assertEqual(self.resume().status_code, 200)
        ShiftPostingDraft.objects.filter(pk=self.draft.pk).update(payload={}, deleted_at=timezone.now())
        fresh_client = client_for(type(self.owner).objects.get(pk=self.owner.pk))
        result = fresh_client.get(self.path, {'pharmacy_id': self.pharmacy.pk})
        self.assertEqual(result.status_code, 200, result.data)
        self.assertIn('no-store', result['Cache-Control'])
        self.assertEqual([row['id'] for row in result.data['results']], [prepared['id']])
        self.assertIsNone(result.data['next_before'])
        self.assertNotIn('checkout_url', result.data['results'][0]['attempt'])
        self.assertNotIn('posting_payload', result.data['results'][0])
        detail = fresh_client.get(self.path + prepared['id'] + '/')
        self.assertEqual(detail.data['posting_payload'], prepared['posting_payload'])
        self.assertEqual(detail.data['posting_payload']['description'], self.posting['description'])
        self.assertEqual(PostingPurchase.objects.count(), 1)
        self.provider_create.assert_called_once()

    def test_discovery_is_actor_and_frozen_account_scoped_with_bounded_cursor(self):
        first = self.prepare().data
        for _ in range(25):
            self.draft = ShiftPostingDraft.objects.create(user=self.owner, pharmacy=self.pharmacy, payload={})
            self.prepare()
        result = self.client.get(self.path, {'pharmacy_id': self.pharmacy.pk})
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(len(result.data['results']), 25)
        cursor = result.data['next_before']
        self.assertEqual(cursor, result.data['results'][-1]['id'])
        last = self.client.get(self.path, {'pharmacy_id': self.pharmacy.pk, 'before': cursor})
        self.assertEqual([row['id'] for row in last.data['results']], [first['id']])
        self.assertIsNone(last.data['next_before'])
        self.assertEqual(self.client.get(self.path, {'pharmacy_id': self.pharmacy.pk, 'before': str(uuid4())}).status_code, 404)
        self.assertEqual(client_for(make_user('OWNER')).get(self.path, {'pharmacy_id': self.pharmacy.pk}).status_code, 403)
        new_owner, other_pharmacy = make_owner_with_pharmacy('Synthetic new account')
        self.pharmacy.owner = other_pharmacy.owner
        self.pharmacy.save(update_fields=['owner'])
        new = client_for(new_owner).get(self.path, {'pharmacy_id': self.pharmacy.pk})
        self.assertEqual(new.data, {'results': [], 'next_before': None})
        self.assertEqual(self.client.get(self.path, {'pharmacy_id': self.pharmacy.pk}).status_code, 403)
        self.provider_create.assert_not_called()

    def test_unpaid_ftpt_cannot_bypass_the_canonical_creation_gate(self):
        response = self.client.post('/api/v1/shifts/', self.posting, format='json')
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(response.data['code'], 'POSTING_PURCHASE_REQUIRED')
        self.assertFalse(Shift.objects.exists())
        self.announce.assert_not_called()


class PostingPurchaseEventTests(PostingPurchaseFixtures, TestCase):
    def open(self):
        self.prepare()
        response = self.resume()
        self.assertEqual(response.status_code, 200, response.data)
        return PostingPurchaseAttempt.objects.get()

    def test_signed_paid_callback_publishes_one_shift_and_no_worker_booking(self):
        attempt = self.open()
        session = self.paid_session()
        with self.captureOnCommitCallbacks(execute=True):
            paid = self.send('checkout.session.completed', session, 'evt_postingfirst')
        self.assertEqual(paid.status_code, 200)
        purchase = PostingPurchase.objects.get()
        self.assertEqual(purchase.publication_state, 'published', purchase.reconciliation_reason)
        self.assertEqual(Shift.objects.count(), 1)
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.assertEqual(purchase.payment.payment_type, 'posting')
        self.assertEqual(purchase.payment.amount_aud, Decimal('123.45'))
        self.assertEqual(purchase.payment.stripe_invoice_id, session.invoice)
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        self.assertFalse(FulfillmentCheckout.objects.exists())
        self.assertFalse(FulfillmentReservation.objects.exists())
        self.assertFalse(PostedTrialUsage.objects.exists())
        self.announce.assert_called_once()
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.send('checkout.session.completed', session, 'evt_postingfirst').status_code, 200)
            self.assertEqual(self.send('checkout.session.completed', session, 'evt_postingdifferent').status_code, 200)
        self.assertEqual(Shift.objects.count(), 1)
        self.assertEqual(ShiftPayment.objects.count(), 1)
        self.announce.assert_called_once()

    def test_publication_failure_keeps_money_and_disabled_collection_allows_recovery(self):
        self.open()
        self.owner.is_active = False
        self.owner.save(update_fields=['is_active'])
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.send('checkout.session.completed', self.paid_session()).status_code, 200)
        purchase = PostingPurchase.objects.get()
        self.assertEqual(purchase.publication_state, 'reconciliation')
        self.assertEqual(purchase.payment.status, 'paid')
        self.assertFalse(Shift.objects.exists())
        self.owner.is_active = True
        self.owner.save(update_fields=['is_active'])
        with override_settings(BILLING_POSTING_PURCHASE_ENABLED=False, BILLING_POSTING_PURCHASE_POLICY_RESOLVER=''), \
                self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(recover_paid_postings(), 1)
        purchase.refresh_from_db()
        self.assertEqual(purchase.publication_state, 'published')
        self.assertEqual(Shift.objects.count(), 1)
        self.provider_create.assert_called_once()

    def test_wrong_amount_currency_session_scope_policy_or_mode_never_records_money(self):
        self.open()
        base = self.paid_session()
        cases = [dict(amount_total=1), dict(amount_total=True), dict(currency='usd'),
                 dict(id='cs_test_foreign'), dict(livemode=True), dict(client_reference_id=str(uuid4()))]
        for key in ('posting_payload_hash', 'posting_policy_hash', 'owner_user_id', 'billing_scope', 'pharmacy_id'):
            cases.append({'metadata': {**base.metadata, key: 'foreign'}})
        for changes in cases:
            with self.subTest(changes=list(changes)), self.captureOnCommitCallbacks(execute=True):
                result = self.send('checkout.session.completed', ProviderObject({**base, **changes}))
                self.assertEqual(result.status_code, 500)
        self.assertFalse(ShiftPayment.objects.exists())
        self.assertFalse(Shift.objects.exists())
        self.announce.assert_not_called()

    def test_invoice_before_paid_checkout_retries_against_the_same_frozen_binding(self):
        attempt = self.open()
        session = self.paid_session()
        invoice = ProviderObject(id=session.invoice, status='paid', currency='aud', total=12345,
            customer='cus_postingbuyer', account_tax_ids=['txi_invoicecontract'],
            metadata=deepcopy(attempt.parameters['invoice_creation']['invoice_data']['metadata']))
        self.assertEqual(self.send('invoice.paid', invoice, 'evt_earlypostinginvoice').status_code, 500)
        self.assertEqual(StripeWebhookEvent.objects.get(event_id='evt_earlypostinginvoice').status, 'failed')
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.send('checkout.session.completed', session).status_code, 200)
        self.assertEqual(self.send('invoice.paid', invoice, 'evt_earlypostinginvoice').status_code, 200)
        self.assertEqual(ShiftPayment.objects.get().stripe_invoice_id, session.invoice)
        self.assertEqual(StripeWebhookEvent.objects.get(event_id='evt_earlypostinginvoice').status, 'processed')

    def test_paid_receipt_survives_crash_before_publication_and_recovery_is_once(self):
        self.open()
        self.assertEqual(self.send('checkout.session.completed', self.paid_session()).status_code, 200)
        purchase = PostingPurchase.objects.get()
        self.assertTrue(purchase.payment_id)
        self.assertFalse(Shift.objects.exists())  # callback intentionally not executed
        with self.captureOnCommitCallbacks(execute=True):
            publish_paid_purchase(purchase.pk)
            publish_paid_purchase(purchase.pk)
        self.assertEqual(Shift.objects.count(), 1)
        self.announce.assert_called_once()
        Shift.objects.get().delete()
        self.assertIsNone(PostingPurchase.objects.get().published_shift_id)
        self.assertIsNotNone(PostingPurchase.objects.get().original_published_shift_id)
        publish_paid_purchase(purchase.pk)
        self.assertFalse(Shift.objects.exists())

    def test_signed_refund_records_only_money_and_does_not_invent_refund_or_republication_policy(self):
        self.open()
        session = self.paid_session()
        self.assertEqual(self.send('checkout.session.completed', session).status_code, 200)
        charge = ProviderObject(payment_intent=session.payment_intent, currency='aud', amount=12345, amount_refunded=1000)
        self.assertEqual(self.send('charge.refunded', charge).status_code, 200)
        payment = ShiftPayment.objects.get()
        self.assertEqual(str(payment.refunded_amount_aud), '10.00')
        self.assertEqual(payment.status, 'partially_refunded')
        self.assertTrue(payment.reconciliation_required)
        publish_paid_purchase(PostingPurchase.objects.get().pk)
        self.assertFalse(Shift.objects.exists())
        self.assertEqual(self.send('charge.refunded', charge).status_code, 200)
        self.assertEqual(ShiftPayment.objects.count(), 1)
