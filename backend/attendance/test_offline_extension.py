"""Synthetic opt-in and eligibility checks; no hardware or HTTP network."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import Mock, patch

from django.test import SimpleTestCase, override_settings
from rest_framework.test import APIRequestFactory

from attendance.kiosk_api import KioskConfigView, KioskOfflineSyncView, KioskWorkerEnrolView
from attendance.offline_extension import (
    MAX_EXTENDED_OFFLINE_HOURS, optional_extension_policy, optional_worker_extension,
)


class NativeOfflineExtensionTests(SimpleTestCase):
    def setUp(self):
        self.verified = datetime(2026, 12, 3, 5, 0, tzinfo=timezone.utc)
        self.native = SimpleNamespace(
            pharmacy_id=23, client_kind='NATIVE_OFFLINE', revoked_at=None, is_active=True,
            installation_id='synthetic-native', pharmacy=SimpleNamespace(
                timezone='Australia/Brisbane', postcode='4214', state='QLD',
            ), save=Mock(),
        )
        self.factory = APIRequestFactory()

    def test_unspecified_configuration_issues_nothing_additional(self):
        self.assertEqual(optional_extension_policy(self.native, 24), {})
        self.assertEqual(optional_worker_extension(self.native, self.verified, 24), {})

    def test_maximum_extension_is_total_elapsed_hours_from_online_verification(self):
        for hours, expected in ((72, {'extended_offline_valid_until': (
            self.verified + timedelta(hours=72)
        ).isoformat()}), (73, {})):
            with self.subTest(hours=hours), override_settings(
                KIOSK_EXTENDED_OFFLINE_HOURS=hours, KIOSK_EXTENDED_OFFLINE_PHARMACY_IDS=[23],
            ):
                self.assertEqual(optional_worker_extension(self.native, self.verified, 24), expected)

    def test_bad_bounds_allowlist_web_inactive_and_revoked_grant_nothing(self):
        for hours, sites in (
            (None, [23]), (True, [23]), ('48', [23]), (24, [23]),
            (MAX_EXTENDED_OFFLINE_HOURS + 1, [23]), (48, ['23']),
            (48, [23, True]), (48, 23), (48, [24]),
        ):
            with self.subTest(hours=hours, sites=sites), override_settings(
                KIOSK_EXTENDED_OFFLINE_HOURS=hours, KIOSK_EXTENDED_OFFLINE_PHARMACY_IDS=sites,
            ):
                self.assertEqual(optional_worker_extension(self.native, self.verified, 24), {})
        with override_settings(KIOSK_EXTENDED_OFFLINE_HOURS=48, KIOSK_EXTENDED_OFFLINE_PHARMACY_IDS=[23]):
            for changes in (
                {'client_kind': 'WEB_ONLINE'}, {'is_active': False}, {'revoked_at': self.verified},
            ):
                device = SimpleNamespace(**(vars(self.native) | changes))
                with self.subTest(changes=changes):
                    self.assertEqual(optional_extension_policy(device, 24), {})

    @override_settings(KIOSK_EXTENDED_OFFLINE_HOURS=48, KIOSK_EXTENDED_OFFLINE_PHARMACY_IDS=[23])
    def test_enrollment_issues_fixed_extra_expiry_only_after_existing_worker_verification(self):
        worker = SimpleNamespace(id=15, username='synthetic-worker', get_full_name=lambda: '')
        membership = SimpleNamespace(user=worker, worker_pin=SimpleNamespace(
            pk=22, is_enabled=True, pin_hash='synthetic-fixture-hash',
        ))
        request = self.factory.post('/api/v1/attendance/kiosk/workers/enrol/', {
            'identifier': 'synthetic-worker', 'pin': 'synthetic-not-a-pin',
        }, format='json')
        with patch('attendance.kiosk_api._get_kiosk_device_from_request', return_value=self.native),              patch('attendance.kiosk_api.verify_kiosk_worker_pin', return_value=(True, membership, '')),              patch('attendance.kiosk_api.get_active_session_status', return_value=None),              patch('attendance.kiosk_api.timezone.now', return_value=self.verified):
            response = KioskWorkerEnrolView.as_view()(request)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['max_offline_hours'], 24)
        self.assertEqual(response.data['offline_valid_until'], (self.verified + timedelta(hours=24)).isoformat())
        self.assertEqual(
            response.data['extended_offline_valid_until'], (self.verified + timedelta(hours=48)).isoformat(),
        )

        with patch('attendance.kiosk_api._get_kiosk_device_from_request', return_value=self.native),              patch('attendance.kiosk_api.verify_kiosk_worker_pin', return_value=(False, None, '')):
            denied = KioskWorkerEnrolView.as_view()(self.factory.post(
                '/api/v1/attendance/kiosk/workers/enrol/',
                {'identifier': 'synthetic-worker', 'pin': 'synthetic-not-a-pin'}, format='json',
            ))
        self.assertEqual(denied.status_code, 400)
        self.assertNotIn('extended_offline_valid_until', denied.data)

    def test_worker_denial_headers_classify_only_explicit_outcomes_without_worker_identity(self):
        for reason, expected in (
            ('INVALID_PIN', True), ('PIN_LOCKED', True), ('WORKER_NOT_FOUND_OR_NO_PIN', True),
            ('WORKER_PIN_NOT_FOUND', True), ('PIN_DISABLED', True), ('unclassified', False),
        ):
            with self.subTest(reason=reason), \
                    patch('attendance.kiosk_api._get_kiosk_device_from_request', return_value=self.native), \
                    patch('attendance.kiosk_api.verify_kiosk_worker_pin', return_value=(False, None, reason)), \
                    patch('attendance.kiosk_api.timezone.now', return_value=self.verified):
                request = self.factory.post('/api/v1/attendance/kiosk/workers/enrol/', {
                    'identifier': 'synthetic-worker', 'pin': 'synthetic-not-a-pin',
                }, format='json')
                response = KioskWorkerEnrolView.as_view()(request)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response['X-Kiosk-Offline-Denial-Version'], '1')
                self.assertEqual(response.has_header('X-Kiosk-Offline-Worker-Denied-At'), expected)
                self.assertNotIn('worker_id', response.data)
                if expected:
                    self.assertEqual(response['X-Kiosk-Offline-Denial-Device'], str(self.native.installation_id))
                    self.assertEqual(response['X-Kiosk-Offline-Denial-Pharmacy'], str(self.native.pharmacy_id))

    def test_other_site_worker_denial_is_scoped_to_the_requesting_terminal(self):
        worker = SimpleNamespace(id=15)
        membership = SimpleNamespace(user=worker)
        request = self.factory.post('/api/v1/attendance/kiosk/workers/enrol/', {
            'identifier': 'synthetic-worker', 'pin': 'synthetic-not-a-pin',
        }, format='json')
        with patch('attendance.kiosk_api._get_kiosk_device_from_request', return_value=self.native), \
             patch('attendance.kiosk_api.verify_kiosk_worker_pin', return_value=(True, membership, '')), \
             patch('attendance.kiosk_api.get_active_session_status', return_value={'pharmacy_id': 100}):
            response = KioskWorkerEnrolView.as_view()(request)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response['X-Kiosk-Offline-Denial-Pharmacy'], str(self.native.pharmacy_id))
        self.assertNotIn('pharmacy_id', response.data)

    @override_settings(KIOSK_EXTENDED_OFFLINE_HOURS=48, KIOSK_EXTENDED_OFFLINE_PHARMACY_IDS=[23])
    def test_positive_sync_policy_includes_exact_site_without_issuing_worker_lease(self):
        with patch('attendance.kiosk_api._get_kiosk_device_from_request', return_value=self.native), \
             patch('attendance.kiosk_api.sync_offline_batch', return_value={
                 'device_id': self.native.installation_id, 'server_time': self.verified.isoformat(),
                 'acknowledged_through': 0, 'results': [],
             }):
            response = KioskOfflineSyncView.as_view()(self.factory.post(
                '/api/v1/attendance/kiosk/sync/batch/', {'events': []}, format='json',
            ))
        self.assertEqual(response.status_code, 200)
        self.assertIs(response.data['offline_extension_enabled'], True)
        self.assertEqual(response.data['pharmacy_id'], self.native.pharmacy_id)
        self.assertNotIn('extended_offline_valid_until', response.data)

    @override_settings(KIOSK_EXTENDED_OFFLINE_HOURS=48, KIOSK_EXTENDED_OFFLINE_PHARMACY_IDS=[23])
    def test_config_announces_capability_without_issuing_worker_grant_or_replacing_normal_hours(self):
        request = self.factory.get('/api/v1/attendance/kiosk/config/')
        with patch('attendance.kiosk_api._get_kiosk_device_from_request', return_value=self.native):
            response = KioskConfigView.as_view()(request)
        self.assertIs(response.data['offline_extension_enabled'], True)
        self.assertEqual(response.data['max_offline_hours'], 24)
        self.assertNotIn('extended_offline_valid_until', response.data)
