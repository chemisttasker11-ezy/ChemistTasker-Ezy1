"""Canonical captured-mail and strict-context controls, not browser execution."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.parse import urlsplit
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core import mail
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from onboarding.models import PharmacistOnboarding, RefereeResponse
from onboarding.referee_models import RefereeRequest
from testing import referee_acceptance_fixture as fixture


@override_settings(
    E2E_REFEREE_ACCEPTANCE=True, EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
    CELERY_BROKER_URL='memory://', CELERY_TASK_ALWAYS_EAGER=True,
    CSRF_TRUSTED_ORIGINS=['http://127.0.0.1:43123'], FRONTEND_BASE_URL='http://localhost:5173',
)
class RefereeAcceptanceFixtureTests(TestCase):
    def setUp(self):
        temporary = self.enterContext(TemporaryDirectory())
        self.run_id = str(uuid4())
        self.root = Path(temporary) / '.e2e' / 'authenticated' / f'run-{self.run_id}'
        self.root.mkdir(parents=True, mode=0o700)
        self.enterContext(patch.dict(os.environ, {
            'APP_ENV': 'test', 'DJANGO_SETTINGS_MODULE': 'core.e2e_acceptance_settings',
            'E2E_AUTH_RUN_ID': self.run_id, 'E2E_REFEREE_ORIGIN': 'http://127.0.0.1:43123',
            'E2E_TEST_ROOT': str(self.root),
        }))
        self.api = APIClient()

    def seed(self):
        self.data = fixture.seed_referee_work()
        self.profile = PharmacistOnboarding.objects.get(user__email=fixture.CANDIDATE_EMAIL)

    def endpoint(self, action='submit', reject=False):
        token = urlsplit(self.data['requests'][action]['questionnaire_url']).path.rsplit('/', 1)[1]
        return '/api/v1/onboarding/' + ('referee-reject/' if reject else 'submit-reference/') + token + '/'

    def test_environment_origin_and_private_run_guards_refuse_before_writes(self):
        for environment in ({'APP_ENV': 'production'}, {'DJANGO_SETTINGS_MODULE': 'core.settings'},
                            {'E2E_AUTH_RUN_ID': str(uuid4())}, {'E2E_TEST_ROOT': str(self.root.parent)},
                            {'E2E_REFEREE_ORIGIN': 'https://provider.example.test'},
                            {'E2E_REFEREE_ORIGIN': 'http://127.0.0.1:43124'},
                            {'E2E_REFEREE_ORIGIN': 'http://127.0.0.1:43123/'}):
            with patch.dict(os.environ, environment), self.assertRaises(RuntimeError):
                fixture.seed_referee_work()
        for changed in ({'E2E_REFEREE_ACCEPTANCE': False}, {'EMAIL_BACKEND': 'django.core.mail.backends.smtp.EmailBackend'},
                        {'CELERY_BROKER_URL': 'redis://localhost/0'}, {'CELERY_TASK_ALWAYS_EAGER': False}):
            with override_settings(**changed), self.assertRaises(RuntimeError):
                fixture.seed_referee_work()
        self.assertFalse(get_user_model().objects.exists())
        self.assertFalse((self.root / fixture.MANIFEST_NAME).exists())

    def test_manifest_contains_actual_rendered_links_and_only_open_requests(self):
        from django.conf import settings
        self.seed()
        stored = self.root / fixture.MANIFEST_NAME
        self.assertEqual(json.loads(stored.read_text()), self.data)
        self.assertEqual(stored.stat().st_mode & 0o777, 0o600)
        self.assertEqual((stored.stat().st_uid, stored.stat().st_gid), (self.root.stat().st_uid, self.root.stat().st_gid))
        self.assertEqual(self.data['run_id'], self.run_id)
        self.assertEqual(self.data['next_origin'], 'http://127.0.0.1:43123')
        self.assertEqual(settings.FRONTEND_BASE_URL, 'http://localhost:5173')
        self.assertEqual(len(mail.outbox), 2)
        self.assertEqual(RefereeRequest.objects.filter(state='OPEN', referee=None).count(), 2)
        self.assertFalse(RefereeResponse.objects.exists())
        for action, (email, name) in fixture.RECIPIENTS.items():
            original = next(message for message in mail.outbox if message.to == [email])
            links = self.data['requests'][action]
            self.assertIn(links['questionnaire_url'], original.body.splitlines())
            self.assertIn(links['decline_url'], original.body.splitlines())
            html = str(original.alternatives[0].content)
            self.assertIn(links['questionnaire_url'], html)
            context = self.api.get(self.endpoint(action))
            self.assertEqual(context.status_code, 200)
            self.assertEqual(context['Cache-Control'], 'no-store')
            self.assertEqual(context.data, {'state': 'OPEN', 'candidate_name': 'Referee Browser Candidate',
                'position_applied_for': 'Pharmacist', 'referee_name': name})

    def test_existing_manifest_and_identity_are_not_overwritten(self):
        self.seed()
        path = self.root / fixture.MANIFEST_NAME
        original = path.read_bytes()
        with self.assertRaises(RuntimeError):
            fixture.seed_referee_work()
        self.assertEqual(path.read_bytes(), original)
        path.unlink()  # Only this test's temporary capability file.
        with self.assertRaises(RuntimeError):
            fixture.seed_referee_work()
        self.assertEqual(get_user_model().objects.count(), 1)
        self.assertEqual(RefereeRequest.objects.count(), 2)

    def test_unsigned_wrong_account_and_tampered_links_cannot_read_private_context(self):
        self.seed()
        entry = self.data['requests']['submit']
        unsigned = '/api/v1/onboarding/submit-reference/' + entry['request_id'] + '/'
        self.assertEqual(self.api.get(unsigned).status_code, 401)
        self.api.force_authenticate(user=self.profile.user)
        denied = self.api.get(unsigned)
        self.assertEqual(denied.status_code, 403)
        self.assertEqual(str(denied.data['detail']), 'This request belongs to a different account.')
        self.assertNotIn('candidate_name', denied.data)
        tampered = self.endpoint()[:-2] + ('x' if self.endpoint()[-2] != 'x' else 'y') + '/'
        self.assertEqual(self.api.get(tampered).status_code, 403)
        context = self.api.get(self.endpoint() + '?candidate_name=Forged&position_applied_for=Forged')
        self.assertEqual(context.status_code, 200)
        self.assertEqual(context.data['candidate_name'], 'Referee Browser Candidate')
        self.assertEqual(context.data['position_applied_for'], 'Pharmacist')
        self.assertEqual(set(context.data), {'state', 'candidate_name', 'position_applied_for', 'referee_name'})

    def test_current_contact_change_revokes_captured_links_and_further_delivery(self):
        from onboarding.tasks import deliver_referee_message
        self.seed()
        self.profile.referee1_email = 'replacement@browser-acceptance.example.test'
        self.profile.save(update_fields=['referee1_email'])
        self.assertEqual(self.api.get(self.endpoint()).status_code, 403)
        before = len(mail.outbox)
        deliver_referee_message.delay(self.data['requests']['submit']['request_id']).get(propagate=True)
        self.assertEqual(len(mail.outbox), before)
        self.assertFalse(RefereeResponse.objects.exists())

    def test_submission_requires_valid_answer_and_identical_replay_cannot_overwrite(self):
        self.seed()
        invalid = self.api.post(self.endpoint(), {'would_rehire': 'maybe'}, format='json')
        self.assertEqual(invalid.status_code, 400)
        self.assertFalse(RefereeResponse.objects.exists())
        payload = {'would_rehire': 'with reservations', 'referee_name': 'Browser Submission Referee'}
        first = self.api.post(self.endpoint(), payload, format='json')
        replay = self.api.post(self.endpoint(), payload, format='json')
        changed = self.api.post(self.endpoint(), {**payload, 'would_rehire': 'no'}, format='json')
        decline = self.api.post(self.endpoint(reject=True), {}, format='json')
        self.assertEqual((first.status_code, replay.status_code, changed.status_code, decline.status_code), (201, 200, 400, 200))
        self.assertEqual(first.data['state'], 'SUBMITTED')
        self.assertEqual(replay.data, first.data)
        self.assertEqual(decline.data['state'], 'SUBMITTED')
        self.assertEqual(RefereeResponse.objects.count(), 1)
        self.profile.refresh_from_db()
        self.assertTrue(self.profile.referee1_confirmed)
        self.assertFalse(self.profile.referee1_rejected)

    def test_decline_is_terminal_without_creating_a_response(self):
        self.seed()
        first = self.api.post(self.endpoint('decline', reject=True), {}, format='json')
        replay = self.api.post(self.endpoint('decline', reject=True), {}, format='json')
        late = self.api.post(self.endpoint('decline'), {'would_rehire': 'yes'}, format='json')
        self.assertEqual((first.status_code, replay.status_code, late.status_code), (200, 200, 400))
        self.assertEqual(first.data['state'], 'DECLINED')
        self.assertEqual(self.api.get(self.endpoint('decline')).data['state'], 'DECLINED')
        self.assertFalse(RefereeResponse.objects.exists())
        self.profile.refresh_from_db()
        self.assertTrue(self.profile.referee2_rejected)
        self.assertFalse(self.profile.referee2_confirmed)
