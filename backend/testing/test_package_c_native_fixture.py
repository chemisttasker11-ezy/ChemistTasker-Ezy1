"""Run the real C fixture/APIs/verifier; these are not installed-device proof."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from onboarding.models import PharmacistOnboarding
from onboarding.referee_models import RefereeRequest
from organizations.models import Pharmacy
from shifts.cancellation_models import BookingCancellation
from testing import package_c_native_fixture as fixture
from testing.invoice_acceptance_fixture import seed_invoice_work


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class PackageCNativeFixtureTests(TestCase):
    def setUp(self):
        self.environment = patch.dict(os.environ, {'APP_ENV': 'test', 'DJANGO_SETTINGS_MODULE': 'core.native_smoke_settings'})
        self.environment.start(); self.addCleanup(self.environment.stop)
        self.network = patch('requests.sessions.Session.request', side_effect=AssertionError('Live network access is forbidden.'))
        self.network.start(); self.addCleanup(self.network.stop)
        directory = TemporaryDirectory(); self.addCleanup(directory.cleanup)
        self.baseline = Path(directory.name) / 'baseline.json'
        self.worker = get_user_model().objects.create_user(email=fixture.WORKER_EMAIL, password='NativeSmoke1234',
            first_name='Native', last_name='Smoke', role='PHARMACIST', is_otp_verified=True, is_mobile_verified=True)
        PharmacistOnboarding.objects.create(user=self.worker, verified=True, ahpra_verified=True)
        self.pharmacy = Pharmacy.objects.create(name='Native Pharmacy A', verified=True, timezone='Australia/Brisbane')
        seed_invoice_work(self.worker, self.pharmacy)
        self.pharmacy.refresh_from_db()

    def seed(self):
        fixture.seed_package_c_native(self.worker, self.pharmacy, baseline_path=self.baseline)
        self.referee = get_user_model().objects.get(email=fixture.REFEREE_EMAIL)

    def api(self, user):
        client = APIClient(); client.force_authenticate(user=user)
        return client

    def complete(self, *, message=fixture.DISPUTE_MESSAGE):
        response = self.api(self.worker).post(f'/api/v1/booking-cancellations/{fixture.CASE_ID}/',
            {'action': 'dispute', 'request_key': str(uuid4()), 'message': message,
             'evidence': fixture.PRIVATE_EVIDENCE}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        response = self.api(self.referee).post(f'/api/v1/onboarding/referee-reject/{fixture.REQUEST_ID}/', {}, format='json')
        self.assertEqual(response.status_code, 200, response.data)

    def verify(self):
        fixture.verify_package_c_native(baseline_path=self.baseline)

    def test_seed_and_real_actions_produce_the_exact_verified_terminal_writes(self):
        self.seed()
        login = APIClient().post('/api/v1/users/login/',
            {'email': fixture.REFEREE_EMAIL, 'password': fixture.REFEREE_PASSWORD}, format='json')
        self.assertEqual(login.status_code, 200, login.data)
        self.assertEqual(login.data['user']['id'], self.referee.pk)
        self.assertTrue(login.data['access'] and login.data['refresh'])
        with self.captureOnCommitCallbacks(execute=True):
            self.complete()
        self.verify()

    def test_seed_refuses_production_other_settings_external_email_and_wrong_identity(self):
        for key, value in [('APP_ENV', 'production'), ('DJANGO_SETTINGS_MODULE', 'core.settings')]:
            with self.subTest(key=key), patch.dict(os.environ, {key: value}), self.assertRaises(RuntimeError):
                self.seed()
        with override_settings(EMAIL_BACKEND='django.core.mail.backends.smtp.EmailBackend'), self.assertRaises(RuntimeError):
            self.seed()
        self.worker.email = 'not-the-native-fixture@example.test'
        with self.assertRaises(RuntimeError):
            self.seed()
        self.assertFalse(BookingCancellation.objects.exists())
        self.assertFalse(self.baseline.exists())

    def test_verifier_rejects_a_seed_without_actual_dispute_and_decline(self):
        self.seed()
        with self.assertRaisesRegex(AssertionError, 'dispute was not recorded'):
            self.verify()

    def test_verifier_rejects_incorrect_submitted_dispute_content(self):
        self.seed(); self.complete(message='A different message must not pass')
        with self.assertRaisesRegex(AssertionError, 'exact submitted fields changed'):
            self.verify()

    def test_verifier_rejects_a_missing_decline_terminal_state(self):
        self.seed(); self.complete()
        RefereeRequest.objects.filter(pk=fixture.REQUEST_ID).update(state='OPEN', completed_at=None)
        with self.assertRaisesRegex(AssertionError, 'decline was not recorded'):
            self.verify()

    def test_verifier_rejects_financial_mutation_before_the_separate_invoice_journey(self):
        from invoicing.models import Invoice
        self.seed(); self.complete()
        Invoice.objects.create(user=self.worker, pharmacy=self.pharmacy, total='1.00')
        with self.assertRaisesRegex(AssertionError, 'Financial rows changed'):
            self.verify()

    def test_other_accounts_cannot_read_candidate_context_or_mutate_the_case_or_decline(self):
        self.seed()
        candidate = self.api(self.worker).get(f'/api/v1/onboarding/submit-reference/{fixture.REQUEST_ID}/')
        self.assertEqual(candidate.status_code, 403, candidate.data)
        self.assertNotIn(fixture.CANDIDATE_NAME, str(candidate.data))
        denied = self.api(self.worker).post(f'/api/v1/onboarding/referee-reject/{fixture.REQUEST_ID}/', {}, format='json')
        self.assertEqual(denied.status_code, 403, denied.data)
        denied = self.api(self.referee).post(f'/api/v1/booking-cancellations/{fixture.CASE_ID}/',
            {'action': 'dispute', 'request_key': str(uuid4()), 'message': 'Unauthorized'}, format='json')
        self.assertEqual(denied.status_code, 404, denied.data)
        self.assertNotIn(fixture.CASE_REASON, str(denied.data))
        self.assertEqual(RefereeRequest.objects.get(pk=fixture.REQUEST_ID).state, 'OPEN')
        self.assertFalse(BookingCancellation.objects.get(pk=fixture.CASE_ID).actions.exists())
