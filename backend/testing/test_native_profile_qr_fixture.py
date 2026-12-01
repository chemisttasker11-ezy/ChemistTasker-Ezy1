"""Fixture positive/negative controls, never a claim of installed native evidence."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

from django.conf import settings
from django.test import TestCase, override_settings

from client_profile.characterization_support import client_for, make_owner_with_pharmacy
from memberships.models import Membership
from memberships.profile_qr_models import ProfileQRCode
from memberships.test_membership_workflows_contract import captured_work
from onboarding.models import PharmacistOnboarding
from organizations.models import PharmacyAdmin
from testing import native_profile_qr_fixture as fixture
from users.models import User


class NativeProfileQrFixtureTests(TestCase):
    def setUp(self):
        directory = TemporaryDirectory(); self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        self.baseline, self.flow, self.http = [root / name for name in ('baseline.json', 'flow.yaml', 'http.jsonl')]
        self.enterContext(patch.dict(os.environ, {'APP_ENV': 'test', 'DJANGO_SETTINGS_MODULE': 'core.native_smoke_settings'}))
        self.enterContext(override_settings(NATIVE_ENGINE_ACCEPTANCE=True, NATIVE_PROFILE_QR_ACCEPTANCE=True,
            EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend', SECURE_SSL_REDIRECT=False,
            NATIVE_PROFILE_QR_HTTP_PATH=str(self.http),
            MIDDLEWARE=[*settings.MIDDLEWARE, 'testing.native_profile_qr_fixture.NativeProfileQrMiddleware']))
        self.owner, self.pharmacy = make_owner_with_pharmacy('Native Pharmacy A')
        self.actor = User.objects.create_user(role='PHARMACIST', email=fixture.ACTOR, password=None,
            username='native-smoke', first_name='Native', last_name='Smoke',
            is_otp_verified=True, is_mobile_verified=True, accepted_terms=True)
        PharmacistOnboarding.objects.create(user=self.actor, verified=True, ahpra_verified=True)
        member = Membership.objects.create(user=self.actor, pharmacy=self.pharmacy, role='PHARMACIST',
            employment_type='FULL_TIME', status='ACCEPTED', is_active=True)
        PharmacyAdmin.objects.create(user=self.actor, pharmacy=self.pharmacy, membership=member,
                                    admin_level='MANAGER', staff_role='PHARMACIST', is_active=True)
        self.api = client_for(self.actor)

    def seed(self):
        fixture.seed_native_profile_qr(baseline_path=self.baseline, flow_path=self.flow)
        self.data = json.loads(self.baseline.read_text())

    def post(self, route, data):
        with captured_work(self):
            result = self.api.post('/api/v1/profile-qr/' + route, data, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        return result.data

    def submit(self, *, application=True):
        self.post('', {'kind': 'worker'})
        worker_code = ProfileQRCode.objects.get(user_id=self.data['worker'])
        self.post('resolve/', {'token': str(worker_code.token)})
        self.invitation = self.post('invite/', {'token': str(worker_code.token),
            'pharmacy_id': self.data['invite_pharmacy'], 'request_id': str(uuid4())})
        if application:
            owner_code = ProfileQRCode.objects.get(user_id=self.data['owner'])
            self.post('resolve/', {'token': str(owner_code.token)})
            result = self.post('apply/', {'token': str(owner_code.token), 'pharmacy_id': self.data['application_pharmacy'],
                                'request_id': str(uuid4()), 'application': {}})
            # The test captures queue transport; execute the real queued handler
            # to verify its canonical notification without a remote worker.
            from memberships.tasks import email_membership_application_submitted
            with captured_work(self): email_membership_application_submitted.run(result['id'])

    def verify(self):
        fixture.verify_native_profile_qr(baseline_path=self.baseline, flow_path=self.flow)

    def test_seed_only_supplies_synthetic_discovery_and_requires_actual_actions(self):
        self.seed()
        self.assertNotIn('__NATIVE_PROFILE_QR_', self.flow.read_text())
        self.assertNotIn(fixture.WORKER, self.flow.read_text())
        self.assertFalse(ProfileQRCode.objects.filter(user=self.actor).exists())
        self.assertFalse(Membership.objects.filter(user_id=self.data['worker']).exists())
        with self.assertRaises(ProfileQRCode.DoesNotExist): self.verify()

    def test_both_canonical_directions_remain_pending_consent_and_verifier_passes(self):
        self.seed(); self.submit(); self.verify()
        member = Membership.objects.get(pk=self.invitation['id'])
        member.is_active = True; member.status = 'ACCEPTED'; member.save(update_fields=['is_active', 'status'])
        with self.assertRaises(AssertionError): self.verify()

    def test_one_direction_cannot_certify_two_way_networking(self):
        self.seed(); self.submit(application=False)
        with self.assertRaisesRegex(AssertionError, 'Both native directions'): self.verify()

    def test_missing_owner_notification_cannot_certify_application_delivery(self):
        from notifications.models import Notification
        self.seed(); self.submit()
        Notification.objects.filter(user_id=self.data['owner']).delete()
        with self.assertRaisesRegex(AssertionError, 'canonical application notification'): self.verify()

    def test_fixture_refuses_non_native_policy_and_does_not_write(self):
        with override_settings(NATIVE_PROFILE_QR_ACCEPTANCE=False), self.assertRaises(RuntimeError): self.seed()
        self.assertFalse(ProfileQRCode.objects.exists())
