"""Actual HTTP proof for resolving an exact uncertain create, not cancelling a key."""
from copy import deepcopy
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.core import signing
from django.test import TestCase, override_settings
from django.utils import timezone

from billing.models import PostingPurchase, PostingPurchaseAttempt, PostingPurchaseRequest, ShiftPayment
from billing.posting_purchase_policy import policy_fingerprint
from billing.posting_purchases import QUOTE_SALT
from billing.test_posting_purchases import PostingPurchaseFixtures
from client_profile.characterization_support import client_for, make_user
from organizations.models import PharmacyAdmin
from shifts.models import Shift, ShiftPostingDraft


class PostingRequestResolutionTests(PostingPurchaseFixtures, TestCase):
    def resolve(self, body, *, key=None, client=None):
        return (client or self.client).post(self.path + 'requests/' + str(key or body['request_key']) + '/resolve/',
                                          body, format='json')

    def expired_body(self):
        now = timezone.now()
        with patch('billing.posting_purchases.timezone.now', return_value=now - timedelta(minutes=11)):
            body = self.request_data()
        return body

    def assert_no_new_work(self, *, no_invoice_reads=True):
        for model in (PostingPurchase, PostingPurchaseAttempt, PostingPurchaseRequest, ShiftPayment, Shift):
            self.assertEqual(model.objects.count(), 0, model.__name__)
        self.provider_create.assert_not_called()
        self.provider_get.assert_not_called()
        self.provider_expire.assert_not_called()
        if no_invoice_reads:
            self.invoice_account_read.assert_not_called()

    def test_absent_unexpired_request_is_unresolved_and_may_still_commit(self):
        body = self.request_data()
        response = self.resolve(body)
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(response.data['code'], 'POSTING_REQUEST_UNRESOLVED')
        self.assert_no_new_work()
        self.assertEqual(self.prepare(body).status_code, 201)

    def test_expired_exact_body_resolves_absent_and_later_prepare_cannot_commit(self):
        body = self.expired_body()
        response = self.resolve(body)
        self.assertEqual(response.status_code, 200, response.data)
        claims = signing.loads(body['quote_token'], salt=QUOTE_SALT)
        self.assertEqual(response.data, {'resolution': 'not_committed', 'request_key': body['request_key'],
            'request_fingerprint': policy_fingerprint(body), 'reason': 'POSTING_QUOTE_EXPIRED',
            'expires_at': claims['expires_at']})
        self.assertIn('no-store', response['Cache-Control'])
        self.assert_no_new_work()
        late = self.client.post(self.path, body, format='json')
        self.assertEqual(late.status_code, 409, late.data)
        # Preparation may complete its existing read-only invoice preflight
        # before rejecting the explicit expiry under its actor mutex.
        self.assert_no_new_work(no_invoice_reads=False)

    def test_signature_timestamp_age_is_not_a_negative_receipt_by_itself(self):
        body = self.request_data()
        claims = signing.loads(body['quote_token'], salt=QUOTE_SALT)
        # A signed future explicit expiry remains unresolved even if the signing
        # timestamp is older than prepare's maximum age.
        with patch('django.core.signing.time.time', return_value=0):
            body['quote_token'] = signing.dumps(claims, salt=QUOTE_SALT, compress=True)
        result = self.resolve(body)
        self.assertEqual(result.status_code, 409)
        self.assertEqual(result.data['code'], 'POSTING_REQUEST_UNRESOLVED')
        self.assert_no_new_work()

    def test_old_signed_quote_and_deleted_or_changed_draft_remain_resolvable(self):
        body = self.expired_body()
        claims = signing.loads(body['quote_token'], salt=QUOTE_SALT)
        with patch('django.core.signing.time.time', return_value=0):
            body['quote_token'] = signing.dumps(claims, salt=QUOTE_SALT, compress=True)
        ShiftPostingDraft.objects.filter(pk=self.draft.pk).update(payload={}, revision=9, deleted_at=timezone.now())
        with override_settings(BILLING_POSTING_PURCHASE_ENABLED=False,
                               BILLING_POSTING_PURCHASE_POLICY_RESOLVER='',
                               BILLING_POSTING_PURCHASE_OPERATION_RESOLVER=''):
            response = self.resolve(body)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['resolution'], 'not_committed')
        self.assert_no_new_work()

    def test_exact_expiry_is_terminal_using_server_time(self):
        body = self.request_data()
        claims = signing.loads(body['quote_token'], salt=QUOTE_SALT)
        from django.utils.dateparse import parse_datetime
        with patch('billing.posting_purchase_recovery.timezone.now', return_value=parse_datetime(claims['expires_at'])):
            response = self.resolve(body)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['resolution'], 'not_committed')
        self.assert_no_new_work()

    def test_committed_exact_receipt_wins_over_expiry_and_changed_draft(self):
        body = self.request_data()
        prepared = self.prepare(body)
        self.invoice_account_read.reset_mock()
        ShiftPostingDraft.objects.filter(pk=self.draft.pk).update(payload={}, revision=9, deleted_at=timezone.now())
        with patch('billing.posting_purchase_recovery.timezone.now', return_value=timezone.now() + timedelta(days=2)):
            response = self.resolve(body)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['resolution'], 'committed')
        self.assertEqual(response.data['request_fingerprint'], policy_fingerprint(body))
        self.assertEqual(response.data['purchase']['id'], prepared.data['id'])
        self.assertEqual(response.data['purchase']['attempt']['id'], prepared.data['attempt']['id'])
        self.assertNotIn('checkout_url', response.data['purchase']['attempt'])
        self.assertEqual(PostingPurchaseRequest.objects.count(), 1)
        self.assertEqual(PostingPurchaseAttempt.objects.count(), 1)
        self.provider_create.assert_not_called()
        self.invoice_account_read.assert_not_called()

    def test_same_key_committed_different_body_is_never_declared_absent(self):
        body = self.request_data()
        self.prepare(body)
        changed = deepcopy(body)
        changed['posting_payload']['description'] = 'A changed request.'
        with patch('billing.posting_purchase_recovery.timezone.now', return_value=timezone.now() + timedelta(days=2)):
            response = self.resolve(changed)
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(response.data['code'], 'POSTING_REQUEST_REUSED')
        self.assertEqual(PostingPurchaseRequest.objects.count(), 1)

    def test_malformed_body_and_wrong_url_key_do_not_resolve(self):
        body = self.expired_body()
        variants = [None, {}, {**body, 'extra': True}, {**body, 'draft_revision': True},
            {**body, 'draft_id': 'not-a-uuid'}, {**body, 'pharmacy_id': str(self.pharmacy.pk)},
            {**body, 'posting_payload': {**body['posting_payload'], 'pharmacy': self.pharmacy.pk + 1}},
            {**body, 'platform': 'unknown'}, {**body, 'surface': 'unknown'}]
        for value in variants:
            with self.subTest(value=value):
                response = self.resolve(value, key=body['request_key'])
                self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(self.resolve(body, key=uuid4()).status_code, 400)
        self.assert_no_new_work()

    def test_malformed_or_mismatched_signed_claims_never_resolve(self):
        body = self.expired_body()
        claims = signing.loads(body['quote_token'], salt=QUOTE_SALT)
        bad_claims = [None, [], {}, {**claims, 'actor_id': self.owner.pk + 1},
            {**claims, 'pharmacy_id': self.pharmacy.pk + 1}, {**claims, 'draft_id': str(uuid4())},
            {**claims, 'draft_revision': claims['draft_revision'] + 1}, {**claims, 'draft_revision': True},
            {**claims, 'expires_at': None}, {**claims, 'expires_at': '2000-01-01T00:00:00'},
            {**claims, 'expires_at': '2000-13-99T00:00:00Z'}, {**claims, 'expires_at': []}]
        tokens = ['invalid', body['quote_token'] + 'changed'] + [signing.dumps(row, salt=QUOTE_SALT, compress=True) for row in bad_claims]
        for token in tokens:
            with self.subTest(token=token):
                response = self.resolve({**body, 'quote_token': token})
                self.assertEqual(response.status_code, 409, response.data)
                self.assertEqual(response.data['code'], 'POSTING_REQUEST_UNRESOLVED')
        self.assert_no_new_work()

    def test_current_authority_and_signed_original_actor_are_both_required(self):
        body = self.expired_body()
        self.assertEqual(self.resolve(body, client=client_for()).status_code, 401)
        self.assertEqual(self.resolve(body, client=client_for(make_user('OWNER'))).status_code, 403)
        manager = make_user('PHARMACY_MANAGER')
        PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
                                    admin_level=PharmacyAdmin.AdminLevel.MANAGER)
        wrong_actor = self.resolve(body, client=client_for(manager))
        self.assertEqual(wrong_actor.status_code, 409, wrong_actor.data)
        self.owner.is_active = False
        self.owner.save(update_fields=['is_active'])
        self.assertEqual(self.resolve(body).status_code, 403)
        self.assert_no_new_work()

    def test_committed_receipt_does_not_transfer_with_pharmacy_ownership(self):
        body = self.request_data()
        self.prepare(body)
        from client_profile.characterization_support import make_owner_with_pharmacy
        new_owner, other = make_owner_with_pharmacy('Synthetic new account')
        self.pharmacy.owner = other.owner
        self.pharmacy.save(update_fields=['owner'])
        self.assertEqual(self.resolve(body, client=client_for(new_owner)).status_code, 409)
        self.assertEqual(self.resolve(body).status_code, 403)
        self.assertEqual(PostingPurchase.objects.count(), 1)

    def test_negative_resolution_is_exact_body_not_a_global_key_tombstone(self):
        old = self.expired_body()
        self.assertEqual(self.resolve(old).data['resolution'], 'not_committed')
        new = self.request_data()
        new['request_key'] = old['request_key']
        self.assertNotEqual(policy_fingerprint(old), policy_fingerprint(new))
        self.assertEqual(self.prepare(new).status_code, 201)
        # A separate valid body may use the key; the expired body itself still
        # cannot be mistaken for that committed receipt or released again.
        refused = self.resolve(old)
        self.assertEqual(refused.status_code, 409)
        self.assertEqual(refused.data['code'], 'POSTING_REQUEST_REUSED')
