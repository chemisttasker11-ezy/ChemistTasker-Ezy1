"""Rendered-device plan and server-side fixture guards, not installed acceptance."""

import json
import os
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail.utils import DNS_NAME
from django.test import TestCase, override_settings
from yaml import safe_load_all

from memberships.models import Membership
from notifications.models import AlertEvent, Notification
from onboarding.models import PharmacistOnboarding
from organizations.models import Pharmacy, PharmacyAdmin
from shifts.models import ShiftPostingDraft, ShiftPostingTemplate, ShiftSlot, ShiftSubmissionReceipt
from testing import native_engine_fixture as native
from testing import native_named_pattern_fixture as fixture


def _target_patterns(value):
    if isinstance(value, dict):
        if 'point' in value:
            raise AssertionError('Coordinate taps cannot prove Post Shift is not selected.')
        for key, nested in value.items():
            if key in {'text', 'id'} and isinstance(nested, str):
                yield nested
            elif isinstance(nested, (dict, list)):
                yield from _target_patterns(nested)
    elif isinstance(value, list):
        for nested in value:
            yield from _target_patterns(nested)
    elif isinstance(value, str):
        yield value


def _assert_no_post_shift_submission(commands):
    if isinstance(commands, list):
        for item in commands:
            _assert_no_post_shift_submission(item)
    elif isinstance(commands, dict):
        for key, value in commands.items():
            if key == 'runFlow' and (not isinstance(value, dict) or not isinstance(value.get('commands'), list) or 'file' in value):
                raise AssertionError('All nested commands must be present for the no-submission check.')
            if key in {'tapOn', 'doubleTapOn', 'longPressOn'}:
                patterns = tuple(_target_patterns(value))
                if not patterns or any(re.search(pattern, 'Post Shift', re.I) for pattern in patterns):
                    raise AssertionError('Possible Post Shift submission in a device action.')
            elif isinstance(value, (dict, list)):
                _assert_no_post_shift_submission(value)


class NativeNamedPatternFixtureTests(TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.flow, self.baseline, self.network = [Path(directory.name) / item for item in ('flow.yaml', 'baseline.json', 'net.jsonl')]
        self.enterContext(patch.dict(os.environ, {'APP_ENV': 'test', 'DJANGO_SETTINGS_MODULE': 'core.native_smoke_settings'}))
        self.enterContext(override_settings(
            NATIVE_ENGINE_ACCEPTANCE=True, EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
            NATIVE_ENGINE_NETWORK_PATH=str(self.network), SECURE_SSL_REDIRECT=False,
            MIDDLEWARE=[*settings.MIDDLEWARE, fixture.FENCE],
        ))
        self.enterContext(patch.object(DNS_NAME, '_fqdn', 'native-smoke.localhost', create=True))
        self.addCleanup(native._restore_network_fence_for_contract_tests)
        self.actor = get_user_model().objects.create_user(email=native.MANAGER_EMAIL, password=None, role='PHARMACIST',
            is_otp_verified=True, is_mobile_verified=True, accepted_terms=True)
        PharmacistOnboarding.objects.create(user=self.actor, verified=True, ahpra_verified=True)
        self.pharmacy = Pharmacy.objects.create(name='Native Pharmacy A', verified=True, timezone='Australia/Brisbane')
        self.membership = Membership.objects.create(user=self.actor, pharmacy=self.pharmacy, role='PHARMACIST',
            employment_type='FULL_TIME', status=Membership.Status.ACCEPTED, is_active=True)
        self.assignment = PharmacyAdmin.objects.create(user=self.actor, pharmacy=self.pharmacy, membership=self.membership,
            admin_level='MANAGER', staff_role='PHARMACIST', is_active=True)

    def seed(self):
        return fixture.seed_native_named_pattern(flow_path=self.flow, baseline_path=self.baseline)

    def verify(self):
        return fixture.verify_native_named_pattern(flow_path=self.flow, baseline_path=self.baseline)

    def test_materialized_flow_uses_existing_eligible_route_and_requires_real_review_without_dispatch(self):
        self.seed()
        self.verify()
        metadata, commands = list(safe_load_all(self.flow.read_text()))
        self.assertEqual(metadata, {'appId': 'com.chemisttasker.app'})
        self.assertIn({'openLink': f'frontendmobile://admin/{self.pharmacy.pk}/post-shift'}, commands)
        self.assertIn({'assertVisible': '^Add at least one date before you continue[.]$'}, commands)
        self.assertIn({'tapOn': '^Next month$'}, commands)
        self.assertIn({'tapOn': '^Add all$'}, commands)
        self.assertIn({'assertVisible': '^87[.]65$'}, commands)
        self.assertIn({'assertVisible': '^Starts with: Your pharmacy team$'}, commands)
        off = commands.index({'assertVisible': {'text': '^Post Shift$', 'enabled': False}})
        confirm = commands.index({'tapOn': '^Confirm widening times$'})
        on = commands.index({'assertVisible': {'text': '^Post Shift$', 'enabled': True}})
        self.assertLess(off, confirm)
        self.assertLess(confirm, on)
        _assert_no_post_shift_submission(commands)
        self.assertEqual(sum(1 for step in commands if list(step)[0] == 'takeScreenshot'), 5)
        draft = ShiftPostingDraft.objects.get(pk=fixture.PRIVATE_DRAFT_ID)
        self.assertEqual(draft.payload['description'], fixture.PRIVATE_DESCRIPTION)
        pattern = ShiftPostingTemplate.objects.get(user=self.actor, pharmacy=self.pharmacy)
        self.assertEqual(pattern.clock_windows, [{'start_time': '07:05', 'end_time': '15:25'}])
        self.assertEqual(pattern.settings['automaticEscalation'], {'everyHours': 12})
        self.assertTrue(pattern.settings['audience']['notifyPharmacyStaff'])
        self.assertEqual(pattern.settings['pay']['rateWeekday'], '87.65')
        self.assertNotIn('slots', pattern.draft)
        self.assertNotIn('escalationDates', pattern.draft)
        baseline = json.loads(self.baseline.read_text())
        self.assertEqual(baseline['pattern'], str(pattern.pk))
        self.assertIn('billing.postingpurchase', baseline['unchanged'])
        self.assertIn(ShiftSlot._meta.label_lower, baseline['unchanged'])
        self.assertIn('notifications.notification', baseline['unchanged'])
        for model in (AlertEvent, ShiftSubmissionReceipt):
            self.assertEqual(baseline['unchanged'][model._meta.label_lower]['rows'], 0)
        self.assertEqual(commands[-1]['extendedWaitUntil']['visible'], 'Switch workspace[.] Current: Pharmacist')
        fixture.cleanup_native_named_pattern(flow_path=self.flow, baseline_path=self.baseline)
        self.assertFalse(ShiftPostingDraft.objects.filter(pk=fixture.PRIVATE_DRAFT_ID).exists())
        self.assertFalse(ShiftPostingTemplate.objects.filter(pk=pattern.pk).exists())
        self.assertTrue(self.baseline.exists(), 'Seed cleanup retains the evidence file.')

    def test_verifier_rejects_notification_provider_attempt_and_fixture_mutation(self):
        self.seed()
        self.verify()
        notification = Notification.objects.create(user=self.actor, title='Synthetic failed control')
        with self.assertRaisesRegex(AssertionError, 'notifications.notification'):
            self.verify()
        notification.delete()
        alert = AlertEvent.objects.create(user=self.actor, event_key='synthetic:unexpected', kind='new_work')
        with self.assertRaisesRegex(AssertionError, re.escape(AlertEvent._meta.label_lower)):
            self.verify()
        alert.delete()
        receipt = ShiftSubmissionReceipt.objects.create(user=self.actor, operation='shift.create', key='synthetic-unexpected')
        with self.assertRaisesRegex(AssertionError, re.escape(ShiftSubmissionReceipt._meta.label_lower)):
            self.verify()
        receipt.delete()
        self.network.write_text('{"kind":"test observation only"}\n')
        with self.assertRaisesRegex(AssertionError, 'native_provider_denial_log'):
            self.verify()
        self.network.unlink()
        self.flow.write_text('tampered flow')
        with self.assertRaisesRegex(AssertionError, 'journey changed'):
            self.verify()

    def test_recursive_submission_check_rejects_nested_selectors_and_indirect_flows(self):
        def nested(action):
            return [{'runFlow': {'when': {'platform': 'iOS'}, 'commands': [
                {'runFlow': {'commands': [action]}},
            ]}}]

        _assert_no_post_shift_submission(nested({'assertVisible': {'text': '^Post Shift$', 'enabled': True}}))
        _assert_no_post_shift_submission(nested({'tapOn': {'text': '^Confirm widening times$', 'enabled': True}}))
        for selector in ('^Post Shift$', {'text': '(?i)^post.*', 'enabled': True},
                         {'below': {'text': 'Post Shift'}}, {'point': '50%,90%'}):
            with self.subTest(selector=selector), self.assertRaisesRegex(AssertionError, 'Post Shift'):
                _assert_no_post_shift_submission(nested({'tapOn': selector}))
        with self.assertRaisesRegex(AssertionError, 'nested commands'):
            _assert_no_post_shift_submission([{'runFlow': 'outside-this-control.yaml'}])

    def test_refuses_wrong_scope_provider_fence_and_duplicate_seed(self):
        with patch.dict(os.environ, {'APP_ENV': 'production'}):
            with self.assertRaisesRegex(RuntimeError, 'explicit native test mode'):
                self.seed()
        with override_settings(MIDDLEWARE=[]):
            with self.assertRaisesRegex(RuntimeError, 'existing provider fence'):
                self.seed()
        self.assignment.is_active = False
        self.assignment.save(update_fields=['is_active'])
        with self.assertRaisesRegex(RuntimeError, 'original synthetic manager'):
            self.seed()
        self.assertFalse(self.baseline.exists())
        self.assertFalse(self.flow.exists())
        self.assertFalse(ShiftPostingTemplate.objects.exists())
        self.assignment.is_active = True
        self.assignment.save(update_fields=['is_active'])
        self.seed()
        with self.assertRaisesRegex(RuntimeError, 'seeded once'):
            self.seed()
        self.verify()
