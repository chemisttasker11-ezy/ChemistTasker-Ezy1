"""Actual server contracts and negative controls; not installed-client proof."""
from copy import deepcopy
import json
import os
from pathlib import Path
import socket
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail.utils import DNS_NAME
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from billing.models import PostingPurchase, PostingPurchaseAttempt
from billing.platform_invoice_test_support import SYNTHETIC_INVOICE_CONFIG
from memberships.models import Membership
from onboarding.models import PharmacistOnboarding
from organizations.models import Pharmacy, PharmacyAdmin
from testing import native_engine_fixture as fixture
from testing.invoice_acceptance_fixture import seed_invoice_work
from workforce.models import WorkforceLeaveRequest

PAYLOAD_CONTRACTS = {
    row['name']: row for row in json.loads(
        (Path(__file__).parent / 'fixtures' / 'posting_purchase_payload_contract.json').read_text()
    )['cases']
}


class NativeEngineFixtureContracts(TestCase):
    def setUp(self):
        directory = TemporaryDirectory(); self.addCleanup(directory.cleanup)
        self.directory = Path(directory.name)
        self.baseline, self.flow = self.directory / 'baseline.json', self.directory / 'flow.yaml'
        self.network, self.preflight, self.http = [self.directory / name for name in ('network.jsonl', 'preflight.jsonl', 'http.jsonl')]
        self.markers = self.directory / 'markers.jsonl'
        self.enterContext(patch.dict(os.environ, {'APP_ENV': 'test', 'DJANGO_SETTINGS_MODULE': 'core.native_smoke_settings'}))
        self.enterContext(override_settings(
            NATIVE_ENGINE_ACCEPTANCE=True, EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
            NATIVE_ENGINE_NETWORK_PATH=str(self.network), NATIVE_ENGINE_PREFLIGHT_PATH=str(self.preflight),
            NATIVE_ENGINE_HTTP_PATH=str(self.http), SECURE_SSL_REDIRECT=False,
            NATIVE_ENGINE_MARKERS_PATH=str(self.markers),
            BILLING_POSTING_PURCHASE_ENABLED=True, BILLING_PLATFORM_INVOICE_CONFIG=deepcopy(fixture.INVOICE_CONFIG),
            BILLING_POSTING_PURCHASE_POLICY_RESOLVER='testing.native_engine_fixture.synthetic_policy',
            BILLING_POSTING_PURCHASE_OPERATION_RESOLVER='testing.native_engine_fixture.synthetic_operation',
            LEAVE_BALANCE_AUTHORITY_ADAPTER='testing.native_engine_fixture.synthetic_authority',
            LEAVE_BALANCE_WORK_EVIDENCE_ADAPTER='testing.native_engine_fixture.synthetic_work',
            MIDDLEWARE=[*settings.MIDDLEWARE, 'testing.native_engine_fixture.NativeEngineAcceptanceMiddleware']))
        self.enterContext(patch.object(DNS_NAME, '_fqdn', 'native-smoke.localhost', create=True))
        fixture.install_network_fence()
        self.addCleanup(fixture._restore_network_fence_for_contract_tests)
        self.manager = get_user_model().objects.create_user(email=fixture.MANAGER_EMAIL, password='NativeSmoke1234',
            role='PHARMACIST', first_name='Native', last_name='Smoke', is_otp_verified=True,
            is_mobile_verified=True, accepted_terms=True)
        PharmacistOnboarding.objects.create(user=self.manager, verified=True, ahpra_verified=True)
        self.pharmacies = []
        for name in ('Native Pharmacy A', 'Native Pharmacy B'):
            pharmacy = Pharmacy.objects.create(name=name, verified=True, timezone='Australia/Brisbane')
            membership = Membership.objects.create(user=self.manager, pharmacy=pharmacy, role='PHARMACIST',
                employment_type='FULL_TIME', status='ACCEPTED', is_active=True)
            PharmacyAdmin.objects.create(user=self.manager, pharmacy=pharmacy, membership=membership,
                admin_level='MANAGER', staff_role='PHARMACIST', is_active=True)
            self.pharmacies.append(pharmacy)
        seed_invoice_work(self.manager, self.pharmacies[0])
        self.api = APIClient(); self.api.force_authenticate(user=self.manager)

    def seed(self):
        fixture.seed_native_engine(baseline_path=self.baseline, flow_path=self.flow)
        self.data = json.loads(self.baseline.read_text())

    def prepare(self, contract='full-time-hourly'):
        from shifts.models import ShiftPostingDraft
        from shifts.posting_drafts import FIELDS
        case = PAYLOAD_CONTRACTS[contract]
        draft = ShiftPostingDraft.objects.get(pk=fixture.DRAFT_ID)
        saved = self.api.post('/api/v1/shift-posting-drafts/', {'id': str(draft.pk),
            'pharmacy_id': draft.pharmacy_id, 'expected_revision': draft.revision,
            'payload': {key: value for key, value in case['draft'].items() if key in FIELDS}}, format='json')
        self.assertEqual(saved.status_code, 200, saved.data)
        # This exact emitted payload is independently bound to the shipping
        # TypeScript builder by shared-core's postingDraft.test.ts. Only the
        # authorized fixture pharmacy identifier changes here.
        quote_data = {'pharmacy_id': draft.pharmacy_id, 'draft_id': str(draft.pk), 'draft_revision': saved.data['revision'],
            'posting_payload': {**case['purchase_payload'], 'pharmacy': draft.pharmacy_id}}
        quote = self.api.post('/api/v1/billing/posting-purchases/quote/', quote_data, format='json')
        self.assertEqual(quote.status_code, 200, quote.data)
        self.request_body = {**quote_data, 'quote_token': quote.data['quote_token'],
                             'request_key': str(uuid4()), 'platform': 'mobile', 'surface': 'admin'}
        response = self.api.post('/api/v1/billing/posting-purchases/', self.request_body, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.purchase = PostingPurchase.objects.get()
        self.assertEqual(response.data['posting_payload'], quote.data['posting_payload'])
        self.assertEqual(self.purchase.posting_payload, quote.data['posting_payload'])
        self.assertEqual(response.data['payment_state'], 'unpaid')
        self.assertEqual(response.data['publication_state'], 'pending')
        self.assertIsNone(self.purchase.payment_id)
        self.assertIsNone(self.purchase.published_shift_id)
        attempt = self.purchase.attempts.get()
        self.assertEqual(attempt.state, 'prepared')
        self.assertFalse(attempt.stripe_session_id)
        self.assertFalse(attempt.checkout_url)
        self.assertIsNone(attempt.payment_id)
        self.assertEqual(fixture._unchanged_snapshot(), self.data['unchanged'])
        self.assertEqual(fixture._records(self.network), [])
        return response

    def recover(self):
        listed = self.api.get('/api/v1/billing/posting-purchases/', {'pharmacy_id': self.pharmacies[0].pk})
        self.assertEqual(listed.status_code, 200, listed.data)
        detail = self.api.get(f'/api/v1/billing/posting-purchases/{self.purchase.pk}/')
        self.assertEqual(detail.status_code, 200, detail.data)
        self.assertEqual(detail.data['posting_payload'], self.purchase.posting_payload)
        self.assertNotIn('checkout_url', detail.data['attempt'])

    def approve(self, token=None):
        rows = self.api.get('/api/v1/workforce/leave/', {'pharmacy_id': self.pharmacies[0].pk})
        self.assertEqual(rows.status_code, 200, rows.data)
        row = next(row for row in rows.data if row['id'] == self.data['ready_leave'])
        token = row['leave_balance']['approval_token'] if token is None else token
        return self.api.post(f'/api/v1/workforce/leave/{row["id"]}/decision/',
            {'decision': 'APPROVED', 'staffing_decisions': [], 'balance_token': token}, format='json')

    def complete(self):
        self.prepare(); self.recover()
        response = self.approve()
        self.assertEqual(response.status_code, 200, response.data)

    def verify(self):
        fixture.verify_native_engine(baseline_path=self.baseline, flow_path=self.flow)

    def test_actual_prepare_recovery_signed_approval_and_verifier_pass(self):
        self.seed()
        for pharmacy, expected in zip(self.pharmacies, ('10.000000', '0.000000')):
            response = self.api.get('/api/v1/workforce/leave-balances/', {'pharmacy_id': pharmacy.pk})
            self.assertEqual(response.status_code, 200, response.data)
            annual = next(row for row in response.data if row['account_code'] == fixture.ANNUAL)
            self.assertEqual(annual['available'], expected)
            if pharmacy == self.pharmacies[0]:
                unknown = next(row for row in response.data if row['account_code'] == fixture.UNKNOWN)
                self.assertEqual(unknown['status'], 'UNINITIALIZED')
                self.assertIsNone(unknown['available']); self.assertIsNone(unknown['account_id'])
        self.complete(); self.verify()
        self.assertEqual(fixture.INVOICE_CONFIG, SYNTHETIC_INVOICE_CONFIG)
        self.assertNotIn('__NATIVE_ENGINE_', self.flow.read_text())

    def test_seed_only_cannot_pass_as_installed_business_actions(self):
        self.seed()
        with self.assertRaises(AssertionError):
            self.verify()

    def test_actual_shared_annual_payload_quotes_and_prepares_the_canonical_snapshot_without_money(self):
        self.seed()
        self.prepare('part-time-annual')
        self.assertEqual(self.purchase.posting_payload['employment_type'], 'PART_TIME')
        self.assertEqual(self.purchase.posting_payload['min_annual_salary'], '80000.00')
        self.assertEqual(self.purchase.posting_payload['max_annual_salary'], '100000.00')
        self.assertEqual(self.purchase.posting_payload['super_percent'], '12.00')
        # ShiftSerializer's existing DecimalField representation uses an empty
        # string for these absent alternative pay amounts in the snapshot.
        self.assertEqual(self.purchase.posting_payload['min_hourly_rate'], '')
        self.assertEqual(self.purchase.posting_payload['max_hourly_rate'], '')

    def test_strict_purchase_quote_rejects_raw_pharmacy_rate_envelope_and_arbitrary_fields(self):
        from shifts.models import ShiftPostingDraft
        self.seed()
        draft = ShiftPostingDraft.objects.get(pk=fixture.DRAFT_ID)
        base = {'pharmacy_id': draft.pharmacy_id, 'draft_id': str(draft.pk), 'draft_revision': draft.revision}
        case = PAYLOAD_CONTRACTS['full-time-hourly']
        payloads = [case['legacy_payload'], {**case['purchase_payload'], 'unsupported_posting_field': None}]
        payloads.extend({**case['purchase_payload'], key: None} for key in case['legacy_payload'] if key not in case['purchase_payload'])
        for payload in payloads:
            with self.subTest(keys=sorted(set(payload) - set(case['purchase_payload']))):
                response = self.api.post('/api/v1/billing/posting-purchases/quote/',
                    {**base, 'posting_payload': {**payload, 'pharmacy': draft.pharmacy_id}}, format='json')
                self.assertEqual(response.status_code, 400, response.data)
                self.assertEqual(str(response.data['posting_payload']), 'Use supported posting fields only.')
        self.assertFalse(PostingPurchase.objects.exists())
        self.assertFalse(PostingPurchaseAttempt.objects.exists())
        self.assertEqual(fixture._unchanged_snapshot(), self.data['unchanged'])
        self.assertEqual(fixture._records(self.network), [])

    def test_original_c_verifier_passes_before_additive_seed_under_native_fences(self):
        from testing import package_c_native_fixture as original
        from onboarding.verification import reminders
        c_baseline = self.directory / 'original-c.json'
        original.seed_package_c_native(self.manager, self.pharmacies[0], baseline_path=c_baseline)
        response = self.api.post(f'/api/v1/booking-cancellations/{original.CASE_ID}/',
            {'action': 'dispute', 'request_key': str(uuid4()), 'message': original.DISPUTE_MESSAGE,
             'evidence': original.PRIVATE_EVIDENCE}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        referee = APIClient()
        referee.force_authenticate(user=get_user_model().objects.get(email=original.REFEREE_EMAIL))
        candidate = PharmacistOnboarding.objects.get(user__email=original.CANDIDATE_EMAIL)
        marker = reminders._referee_reminder_key(candidate._meta.model_name, candidate.pk, 1)
        self.assertTrue(reminders._marker_set(marker, timeout=3600, nx=True))
        self.assertTrue(reminders._marker_get(marker))
        response = referee.post(f'/api/v1/onboarding/referee-reject/{original.REQUEST_ID}/', {}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(reminders._marker_get(marker))
        deleted = [row for row in fixture._records(self.markers) if row['operation'] == 'delete']
        self.assertEqual([row['removed'] for row in deleted], [1])
        self.assertTrue(all(row['transport'] == 'captured_locmem' for row in fixture._records(self.markers)))
        original.verify_package_c_native(baseline_path=c_baseline)
        self.seed(); self.complete(); self.verify()

    def test_captured_reminder_store_preserves_nx_ttl_delete_and_rejects_other_operations(self):
        from onboarding.verification import reminders
        store = reminders._reminder_redis()
        key = reminders._referee_reminder_key('pharmacistonboarding', 123, 1)
        with patch('time.time', return_value=1000):
            self.assertTrue(store.set(key, '1', ex=5, nx=True))
            self.assertFalse(store.set(key, '1', ex=5, nx=True))
            self.assertEqual(store.get(key), '1')
        with patch('time.time', return_value=1006):
            self.assertIsNone(store.get(key))
            self.assertTrue(store.set(key, '1', ex=5, nx=True))
            self.assertEqual(store.delete(key), 1)
            self.assertEqual(store.delete(key), 0)
        for action in (lambda: store.get('unrelated-secret'), lambda: store.set(key, '1', ex=0), lambda: store.flushall()):
            with self.assertRaises(RuntimeError):
                action()
        with override_settings(NATIVE_ENGINE_ACCEPTANCE=False), self.assertRaises(RuntimeError):
            store.get(key)

    def test_fixture_refuses_non_test_settings_missing_opt_in_external_email_and_nonlocal_database(self):
        for key, value in [('APP_ENV', 'production'), ('DJANGO_SETTINGS_MODULE', 'core.settings')]:
            with self.subTest(key=key), patch.dict(os.environ, {key: value}), self.assertRaises(RuntimeError):
                self.seed()
        for change in ({'NATIVE_ENGINE_ACCEPTANCE': False}, {'EMAIL_BACKEND': 'django.core.mail.backends.smtp.EmailBackend'}):
            with self.subTest(change=change), override_settings(**change), self.assertRaises(RuntimeError):
                self.seed()
        from django.db import connection
        for database in ({'ENGINE': 'django.db.backends.sqlite3', 'NAME': '/var/lib/production.sqlite3'},
                         {'ENGINE': 'django.db.backends.postgresql', 'NAME': 'test_external', 'HOST': 'database.example.test'}):
            with self.subTest(database=database), patch.object(connection, 'settings_dict', database), self.assertRaises(RuntimeError):
                self.seed()
        self.assertFalse(PostingPurchase.objects.exists()); self.assertFalse(self.baseline.exists())

    def test_provider_session_raw_http_and_external_network_attempts_are_denied_and_recorded(self):
        import stripe
        operations = [lambda: stripe.checkout.Session.create(mode='payment'),
            lambda: stripe.checkout.Session.retrieve('cs_test_forbidden'),
            lambda: stripe.checkout.Session.expire('cs_test_forbidden'),
            lambda: stripe._api_requestor._APIRequestor.request_raw('get', '/v1/account'),
            lambda: socket.create_connection(('203.0.113.1', 443)),
            lambda: socket.getaddrinfo('outside.example.test', 443),
            lambda: stripe.TaxId.retrieve('txi_unreviewed')]
        for operation in operations:
            with self.assertRaises(RuntimeError):
                operation()
        self.assertEqual(len(fixture._records(self.network)), len(operations))

    def test_socket_fence_preserves_exact_local_backend_connection(self):
        fixture._restore_network_fence_for_contract_tests()
        forwarded = []
        with patch.object(socket.socket, 'connect', new=lambda _socket, address: forwarded.append(address)):
            fixture.install_network_fence()
            try:
                with socket.socket() as value:
                    value.connect(('127.0.0.1', 8000))
                self.assertEqual(forwarded, [('127.0.0.1', 8000)])
                with socket.socket() as value, self.assertRaises(RuntimeError):
                    value.connect(('127.0.0.1', 443))
            finally:
                fixture._restore_network_fence_for_contract_tests()

    def test_unsigned_approval_and_zero_balance_are_refused_atomically(self):
        from workforce.leave_balance_models import LeaveBalanceEntry
        self.seed()
        rejected = self.approve(token='')
        self.assertEqual(rejected.status_code, 409, rejected.data)
        rows = self.api.get('/api/v1/workforce/leave/', {'pharmacy_id': self.pharmacies[1].pk})
        self.assertEqual(rows.data[0]['leave_balance']['status'], 'INSUFFICIENT')
        response = self.api.post(f'/api/v1/workforce/leave/{self.data["zero_leave"]}/decision/',
            {'decision': 'APPROVED', 'staffing_decisions': [], 'balance_token': rows.data[0]['leave_balance']['approval_token']}, format='json')
        self.assertEqual(response.status_code, 409, response.data)
        self.assertFalse(LeaveBalanceEntry.objects.filter(kind='COMMITMENT').exists())
        self.assertEqual(set(WorkforceLeaveRequest.objects.values_list('status', flat=True)), {'PENDING'})

    def test_verifier_rejects_financial_or_provider_mutation(self):
        from invoicing.models import Invoice
        self.seed(); self.complete(); self.verify()
        invoice = Invoice.objects.create(user=self.manager, pharmacy=self.pharmacies[0], total='1.00')
        with self.assertRaisesRegex(AssertionError, 'Money, existing invoice'):
            self.verify()
        invoice.delete()
        PostingPurchaseAttempt.objects.filter(pk=self.purchase.attempts.get().pk).update(stripe_session_id='cs_test_forbidden')
        with self.assertRaisesRegex(AssertionError, 'Provider/session state'):
            self.verify()

    def test_verifier_rejects_missing_recovery_or_unsigned_http_receipt(self):
        self.seed(); self.complete(); self.verify()
        records = fixture._records(self.http)
        self.http.write_text('\n'.join(json.dumps(row) for row in records if row['path'] != f'/api/v1/billing/posting-purchases/{self.purchase.pk}/') + '\n')
        with self.assertRaisesRegex(AssertionError, 'reread the retained purchase'):
            self.verify()
        for row in records:
            if 'balance_token_present' in row:
                row['balance_token_present'] = False
        self.http.write_text('\n'.join(json.dumps(row) for row in records) + '\n')
        with self.assertRaisesRegex(AssertionError, 'ready signed approval'):
            self.verify()

    def test_verifier_rejects_changed_flow_and_forbidden_network_receipt(self):
        self.seed(); self.complete(); self.verify()
        original = self.flow.read_text()
        self.flow.write_text(original + '\n- tapOn: "Open secure payment"\n')
        with self.assertRaisesRegex(AssertionError, 'flow changed'):
            self.verify()
        self.flow.write_text(original)
        fixture._append(self.network, {'kind': 'stripe_session_create'})
        with self.assertRaisesRegex(AssertionError, 'forbidden provider'):
            self.verify()

    def test_verifier_rejects_changed_snapshot_or_insufficient_request_approval(self):
        self.seed(); self.complete(); self.verify()
        payload = deepcopy(self.purchase.posting_payload)
        PostingPurchase.objects.filter(pk=self.purchase.pk).update(posting_payload={**payload, 'description': 'Changed'})
        with self.assertRaises(AssertionError):
            self.verify()
        PostingPurchase.objects.filter(pk=self.purchase.pk).update(posting_payload=payload)
        WorkforceLeaveRequest.objects.filter(pk=self.data['zero_leave']).update(status='APPROVED')
        with self.assertRaisesRegex(AssertionError, 'insufficient request must stay pending'):
            self.verify()
