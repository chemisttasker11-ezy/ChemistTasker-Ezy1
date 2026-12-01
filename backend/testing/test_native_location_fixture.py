"""Fixture and server controls only; these tests are not installed-device proof."""
from datetime import datetime, timedelta
import hashlib
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4
from zoneinfo import ZoneInfo

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from attendance.models import AttendanceEvent, AttendanceSession, LocationClockReceipt
from onboarding.models import PharmacistOnboarding
from organizations.models import Pharmacy
from shifts.models import Shift, ShiftSlotAssignment
from testing import native_engine_fixture as native
from testing import native_location_fixture as fixture
from testing.invoice_acceptance_fixture import seed_invoice_work


class NativeLocationFixtureContracts(TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.directory = Path(directory.name)
        self.baseline, self.flow, self.http, self.network = [self.directory / name for name in (
            'baseline.json', 'flow.yaml', 'http.jsonl', 'network.jsonl')]
        self.enterContext(patch.dict(os.environ, {'APP_ENV': 'test', 'DJANGO_SETTINGS_MODULE': 'core.native_smoke_settings'}))
        self.enterContext(override_settings(NATIVE_ENGINE_ACCEPTANCE=True, NATIVE_LOCATION_ACCEPTANCE=True,
            ATTENDANCE_LOCATION_POLICY=dict(fixture.SYNTHETIC_LOCATION_POLICY),
            EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend', SECURE_SSL_REDIRECT=False,
            NATIVE_ENGINE_NETWORK_PATH=str(self.network), NATIVE_LOCATION_HTTP_PATH=str(self.http),
            MIDDLEWARE=[*settings.MIDDLEWARE, 'testing.native_location_fixture.NativeLocationAcceptanceMiddleware']))
        self.addCleanup(native._restore_network_fence_for_contract_tests)
        self.worker = get_user_model().objects.create_user(email=fixture.WORKER_EMAIL, password=None,
            role='PHARMACIST', first_name='Native', last_name='Location', is_otp_verified=True,
            is_mobile_verified=True, accepted_terms=True)
        PharmacistOnboarding.objects.create(user=self.worker, verified=True, ahpra_verified=True)
        self.pharmacy = Pharmacy.objects.create(name='Native Pharmacy A', verified=True, timezone='Australia/Brisbane')
        seed_invoice_work(self.worker, self.pharmacy)
        self.api = APIClient()
        self.api.force_authenticate(user=self.worker)

    def seed(self, **kwargs):
        fixture.seed_native_location(baseline_path=self.baseline, flow_path=self.flow, **kwargs)
        self.data = json.loads(self.baseline.read_text())

    def status(self):
        response = self.api.get(fixture.STATUS, {'assignment_id': self.data['assignment_id']})
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def clock(self, action='CLOCK_IN', **extra):
        response = self.api.post(fixture.CHALLENGE,
            {'assignment_id': self.data['assignment_id'], 'action': action}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        payload = {'assignment_id': self.data['assignment_id'], 'action': action,
            'request_id': str(uuid4()), 'challenge': response.data['challenge'],
            'latitude': -27.4698, 'longitude': 153.0251, 'accuracy_m': 10,
            'observed_at': (timezone.now()-timedelta(seconds=1)).isoformat(), **extra}
        if response.data['observed_session_id'] is not None:
            payload['observed_session_id'] = response.data['observed_session_id']
        result = self.api.post(fixture.CLOCK, payload, format='json')
        if result.data.get('code') == 'CONFIRM_OPPOSITE_ACTION':
            result = self.api.post(fixture.CLOCK, {**payload, 'confirm_opposite': True}, format='json')
        return result

    def verify(self):
        return fixture.verify_native_location(baseline_path=self.baseline, flow_path=self.flow)

    def test_full_guard_refuses_non_test_environment_policy_mail_and_database_before_seeding(self):
        for change in ({'APP_ENV': 'production'}, {'DJANGO_SETTINGS_MODULE': 'core.settings'}):
            with self.subTest(change=change), patch.dict(os.environ, change), self.assertRaises(RuntimeError):
                self.seed()
        for change in ({'NATIVE_LOCATION_ACCEPTANCE': False}, {'NATIVE_ENGINE_ACCEPTANCE': False},
                       {'ATTENDANCE_LOCATION_POLICY': {'enabled': False}},
                       {'ATTENDANCE_LOCATION_POLICY': {**fixture.SYNTHETIC_LOCATION_POLICY, 'radius_m': 1000}},
                       {'EMAIL_BACKEND': 'django.core.mail.backends.smtp.EmailBackend'}):
            with self.subTest(change=change), override_settings(**change), self.assertRaises(RuntimeError):
                self.seed()
        for database in ({**connection.settings_dict, 'NAME': 'production'},
                         {**connection.settings_dict, 'NAME': 'test_fake', 'HOST': 'external.example.test'}):
            with self.subTest(database=database['NAME']), patch.object(connection, 'settings_dict', database), self.assertRaises(RuntimeError):
                fixture.guard()
        self.assertFalse(Pharmacy.objects.filter(name=fixture.PHARMACY_NAME).exists())
        self.assertFalse(AttendanceSession.objects.exists())

    def test_synthetic_midnight_booking_and_non_gps_history_are_current_private_and_explicit(self):
        now = datetime(2026, 12, 1, 0, 15, tzinfo=ZoneInfo('Australia/Brisbane'))
        with patch('testing.native_location_fixture.timezone.now', return_value=now):
            self.seed()
            status = self.status()
        self.assertTrue(status['enabled'])
        self.assertEqual(len(status['assignments']), 1)
        assignment = status['assignments'][0]
        self.assertTrue(assignment['available'], assignment)
        self.assertEqual(assignment['work_date'], '2026-11-30')
        self.assertEqual(assignment['timezone'], 'Australia/Brisbane')
        self.assertEqual(status['history'][0]['session_id'], self.data['history_session_id'])
        self.assertEqual([row['source'] for row in status['history'][0]['timeline']], ['MANAGER', 'MANAGER'])
        self.assertFalse(LocationClockReceipt.objects.exists())
        booking = ShiftSlotAssignment.objects.get(pk=self.data['assignment_id'])
        self.assertEqual((booking.user_id, booking.source_offer.status), (self.worker.pk, 'ACCEPTED'))
        self.assertNotIn('__NATIVE_LOCATION_', self.flow.read_text())
        self.assertIn('      location: allow\n', self.flow.read_text())
        self.assertEqual(hashlib.sha256(self.flow.read_bytes()).hexdigest(), self.data['flow_sha256'])
        self.assertNotIn('latitude', self.http.read_text())
        self.assertNotIn('longitude', self.http.read_text())
        with self.assertRaises(RuntimeError):
            self.seed()

    def test_ios_permission_only_changes_permission_command_and_is_hashed(self):
        self.seed(platform='ios')
        ios_flow = self.flow.read_text()
        self.assertIn('      location: inuse\n', ios_flow)
        self.assertNotIn('__NATIVE_LOCATION_', ios_flow)
        self.assertEqual(hashlib.sha256(self.flow.read_bytes()).hexdigest(), self.data['flow_sha256'])
        android_flow = self.directory / 'android-comparison.yaml'
        fixture._materialize_flow(self.data, android_flow, 'allow')
        self.assertEqual(ios_flow.replace('      location: inuse\n', '      location: allow\n'), android_flow.read_text())

    def test_unrecognized_platform_does_not_create_a_location_fixture(self):
        with self.assertRaisesRegex(ValueError, 'Unsupported native location fixture platform'):
            self.seed(platform='unsupported')
        self.assertFalse(Pharmacy.objects.filter(name=fixture.PHARMACY_NAME).exists())
        self.assertFalse(self.flow.exists())
        self.assertFalse(self.baseline.exists())

    def test_server_contract_pair_creates_real_canonical_events_and_keeps_response_audit_private(self):
        self.seed()
        self.status()
        for action in ('CLOCK_IN', 'CLOCK_OUT'):
            result = self.clock(action)
            self.assertEqual(result.status_code, 200, result.data)
        self.status()
        self.assertEqual(self.verify(), 'simulator_canonical_clock_in_out')
        self.assertEqual(LocationClockReceipt.objects.count(), 2)
        audit = self.http.read_text()
        for private in ('latitude', 'longitude', 'observed_at', 'accuracy_m', 'challenge"', 'Authorization', '153.0251'):
            self.assertNotIn(private, audit)
        self.assertEqual(list(AttendanceEvent.objects.values_list('source', flat=True)),
            ['MANAGER', 'MANAGER', 'MOBILE_GPS', 'MOBILE_GPS'])

    def test_read_only_server_evidence_is_never_reported_as_successful_gps_clocking(self):
        self.seed()
        with self.assertRaisesRegex(AssertionError, 'original native worker'):
            self.verify()
        self.status()
        self.assertEqual(self.verify(), 'mocked_refusal_negative_evidence')
        self.assertEqual(AttendanceSession.objects.count(), 1)
        self.assertFalse(LocationClockReceipt.objects.exists())

    def test_mocked_fix_stays_refused_and_api_only_error_does_not_forge_installed_negative_evidence(self):
        self.seed()
        self.status()
        refused = self.clock(mocked=True)
        self.assertEqual((refused.status_code, refused.data['code']), (409, 'LOCATION_MOCKED'))
        self.assertFalse(LocationClockReceipt.objects.exists())
        with self.assertRaisesRegex(AssertionError, 'mocked fix must never request'):
            self.verify()

    def test_open_partial_session_cannot_count_as_completed_native_acceptance(self):
        self.seed()
        self.status()
        self.assertEqual(self.clock().status_code, 200)
        self.status()
        with self.assertRaises(AssertionError):
            self.verify()

    def test_changed_flow_or_accepted_booking_cannot_satisfy_native_verification(self):
        self.seed()
        self.status()
        original = self.flow.read_text()
        self.flow.write_text(original + '\n# changed\n')
        with self.assertRaisesRegex(AssertionError, 'flow changed'):
            self.verify()
        self.flow.write_text(original)
        Shift.objects.filter(pk=ShiftSlotAssignment.objects.get(pk=self.data['assignment_id']).shift_id).update(description='changed')
        with self.assertRaisesRegex(AssertionError, 'accepted bookings'):
            self.verify()
