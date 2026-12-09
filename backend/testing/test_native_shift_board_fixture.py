"""Contracts for the J04 fixture using real disposable Django API reads/writes."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.conf import settings
from django.test import TestCase, override_settings

from client_profile.characterization_support import client_for
from memberships.test_membership_workflows_contract import captured_work
from onboarding.models import PharmacistOnboarding
from shifts.models import ShiftInterest
from testing import native_shift_board_fixture as fixture
from users.models import User


class NativeShiftBoardFixtureTests(TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.baseline, self.flow, self.http = [Path(directory.name) / name for name in
                                               ('baseline.json', 'flow.yaml', 'http.jsonl')]
        self.enterContext(patch.dict(os.environ, {'APP_ENV': 'test',
                                                  'DJANGO_SETTINGS_MODULE': 'core.native_smoke_settings'}))
        self.enterContext(override_settings(
            NATIVE_ENGINE_ACCEPTANCE=True, NATIVE_SHIFT_BOARD_ACCEPTANCE=True,
            EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
            NATIVE_SHIFT_BOARD_HTTP_PATH=str(self.http),
            MIDDLEWARE=[*settings.MIDDLEWARE, 'testing.native_shift_board_fixture.NativeShiftBoardAcceptanceMiddleware']))
        self.actor = User.objects.create_user(role='PHARMACIST', email=fixture.ACTOR, password=None,
            username='native-smoke', is_otp_verified=True, is_mobile_verified=True, accepted_terms=True)
        PharmacistOnboarding.objects.create(user=self.actor, verified=True, ahpra_verified=True)
        self.api = client_for(self.actor)

    def seed(self):
        fixture.seed_native_shift_board(baseline_path=self.baseline, flow_path=self.flow)
        self.data = json.loads(self.baseline.read_text())
        self.detail = f"/api/v1/shifts/{self.data['target']}/"
        self.assertEqual(self.flow.read_text().count(f"organization={self.data['organization']}"), 2)

    def verified(self):
        fixture.verify_native_shift_board(baseline_path=self.baseline, flow_path=self.flow)

    def board_and_detail(self):
        board = client_for(None).get(fixture.BOARD, {'organization': self.data['organization']})
        self.assertEqual(board.status_code, 200, board.data)
        self.assertEqual([row['id'] for row in board.data['results']], [self.data['target']])
        detail = self.api.get(self.detail)
        self.assertEqual(detail.status_code, 200, detail.data)
        self.assertEqual(detail.data['id'], self.data['target'])
        return self.api.get(fixture.INTERESTS, {'user': self.actor.pk})

    def apply(self, expected=201):
        with captured_work(self):
            result = self.api.post(self.detail + 'express_interest/', {'slot_id': None}, format='json')
        self.assertEqual(result.status_code, expected, result.data)

    def test_one_application_and_exact_board_readback_verify(self):
        self.seed()
        before = self.board_and_detail()
        self.assertEqual(before.data['results'], [])
        self.apply()
        after = self.board_and_detail()
        self.assertEqual(after.status_code, 200, after.data)
        self.assertEqual([(row['shift'], row['user_id'], row['slot']) for row in after.data['results']],
                         [(self.data['target'], self.actor.pk, None)])
        self.verified()

    def test_seed_alone_cannot_certify_an_application(self):
        self.seed()
        self.assertFalse(ShiftInterest.objects.exists())
        with self.assertRaisesRegex(AssertionError, 'whole-shift interest'):
            self.verified()

    def test_idempotent_backend_write_still_fails_verifier_if_app_replays(self):
        self.seed()
        self.board_and_detail()
        self.apply()
        self.apply(expected=200)
        self.assertEqual(ShiftInterest.objects.count(), 1)
        self.board_and_detail()
        with self.assertRaisesRegex(AssertionError, 'without replay'):
            self.verified()

    def test_missing_board_reopen_cannot_certify_readback(self):
        self.seed()
        self.board_and_detail()
        self.apply()
        self.api.get(self.detail)
        self.api.get(fixture.INTERESTS, {'user': self.actor.pk})
        with self.assertRaisesRegex(AssertionError, 'Board did not reload'):
            self.verified()

    def test_disallowed_settings_cannot_seed(self):
        with override_settings(NATIVE_SHIFT_BOARD_ACCEPTANCE=False), self.assertRaises(RuntimeError):
            self.seed()
