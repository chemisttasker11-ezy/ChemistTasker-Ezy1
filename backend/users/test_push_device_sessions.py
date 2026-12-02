"""Synthetic contracts for push registration and session-scoped logout."""

from concurrent.futures import ThreadPoolExecutor
from queue import Queue
from time import monotonic, sleep
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, transaction
from django.test import TestCase, TransactionTestCase
from django.urls import reverse
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken as LegacyRefreshToken

from users.device_sessions import logout_device_session
from users.models import DeviceToken, RevokedSession, User
from users.tokens import RefreshToken


class PushDeviceFixture:
    url = '/api/v1/device-tokens/'
    token = 'ExpoPushToken[session-test]'
    second = 'ExpoPushToken[other-device]'
    legacy = 'ExpoPushToken[legacy]'

    def setUp(self):
        self.user = User.objects.create_user(email='session@example.test', role='PHARMACIST')
        self.other = User.objects.create_user(email='other@example.test', role='PHARMACIST')
        self.old = RefreshToken.for_user(self.user)
        self.new = RefreshToken.for_user(self.user)
        self.foreign = RefreshToken.for_user(self.other)
        sockets = patch('users.device_sessions.notify_auth_changed')
        sockets.start()
        self.addCleanup(sockets.stop)

    def register(self, refresh, token=None, **extra):
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f'Bearer {refresh.access_token}')
        return client.post(self.url, {'token': token or self.token, 'platform': 'ios', **extra}, format='json')

    def logout(self, refresh, token=None):
        body = {'refresh': str(refresh)}
        if token is not None:
            body['device_token'] = token
        return APIClient().post(reverse('api_v1:logout'), body, format='json')

    def assert_bound(self, physical_token, user, refresh):
        row = DeviceToken.objects.get(token=physical_token)
        self.assertEqual((row.user_id, row.session_id, row.active), (user.pk, refresh['sid'], True))


class PushDeviceSessionTests(PushDeviceFixture, TestCase):
    def test_offline_retry_with_rotated_refresh_only_removes_its_session(self):
        registered = self.register(self.old, session_id=self.new['sid'])
        self.assertEqual(registered.status_code, 201, registered.data)
        self.assertNotIn('session_id', registered.data)
        self.assert_bound(self.token, self.user, self.old)
        self.assertEqual(self.register(self.new, self.second).status_code, 201)
        self.assertEqual(self.register(self.foreign, 'ExpoPushToken[foreign]').status_code, 201)
        DeviceToken.objects.create(user=self.user, platform='ios', token=self.legacy)
        self.old.blacklist()
        self.assertEqual(self.logout(self.old).status_code, 200)
        self.assertFalse(DeviceToken.objects.filter(token=self.token).exists())
        self.assertTrue(RevokedSession.objects.filter(session_id=self.old['sid']).exists())
        self.assert_bound(self.second, self.user, self.new)
        self.assert_bound('ExpoPushToken[foreign]', self.other, self.foreign)
        self.assertTrue(DeviceToken.objects.filter(token=self.legacy, session_id__isnull=True).exists())

    def test_old_exact_token_signout_preserves_new_same_user_registration(self):
        self.assertEqual(self.register(self.old).status_code, 201)
        newer = self.register(self.new)
        self.assertEqual(newer.status_code, 201, newer.data)
        self.assertEqual(newer.data['id'], DeviceToken.objects.get(token=self.token).pk)
        self.assertEqual(self.logout(self.old, self.token).status_code, 200)
        self.assert_bound(self.token, self.user, self.new)
        self.assertEqual(self.logout(self.old).status_code, 200)
        self.assert_bound(self.token, self.user, self.new)
        self.assertEqual(self.logout(self.new).status_code, 200)
        self.assertFalse(DeviceToken.objects.filter(token=self.token).exists())

    def test_old_signout_preserves_device_transferred_to_different_account(self):
        self.assertEqual(self.register(self.old).status_code, 201)
        self.assertEqual(self.register(self.foreign).status_code, 201)
        self.assertEqual(self.logout(self.old, self.token).status_code, 200)
        self.assert_bound(self.token, self.other, self.foreign)

    def test_sessionless_access_preserves_bound_current_registration(self):
        legacy = LegacyRefreshToken.for_user(self.user)
        self.assertNotIn('sid', legacy.access_token)
        self.assertEqual(self.register(legacy).status_code, 201)
        self.assertIsNone(DeviceToken.objects.get(token=self.token).session_id)
        self.assertEqual(self.register(self.new).status_code, 201)
        self.assertIn(self.register(legacy).status_code, (401, 403))
        self.assert_bound(self.token, self.user, self.new)

    def test_explicit_legacy_compatibility_does_not_delete_later_unbound_rows(self):
        legacy = LegacyRefreshToken.for_user(self.user)
        self.assertEqual(self.register(legacy).status_code, 201)
        self.assertEqual(self.logout(legacy, self.token).status_code, 200)
        self.assertFalse(DeviceToken.objects.filter(token=self.token).exists())
        recreated = DeviceToken.objects.create(user=self.user, platform='ios', token=self.token)
        self.assertEqual(self.logout(legacy, self.token).status_code, 200)
        self.assertTrue(DeviceToken.objects.filter(pk=recreated.pk, session_id__isnull=True).exists())


class PushDeviceSessionDeliveryTests(PushDeviceFixture, TransactionTestCase):
    def test_committed_logout_no_longer_targets_its_old_registration(self):
        from notifications.services import notify_users

        foreign_token = 'ExpoPushToken[foreign-delivery]'
        self.assertEqual(self.register(self.old).status_code, 201)
        self.assertEqual(self.register(self.new, self.second).status_code, 201)
        self.assertEqual(self.register(self.foreign, foreign_token).status_code, 201)
        self.assertEqual(self.logout(self.old).status_code, 200)
        self.assertFalse(connection.in_atomic_block)

        with patch('notifications.services._send_expo_push') as push, patch('notifications.services._broadcast'):
            notify_users([self.user.pk], title='Synthetic same-account notification')
            notify_users([self.other.pk], title='Synthetic other-account notification')
        self.assertEqual([call.args[0] for call in push.call_args_list], [[self.second], [foreign_token]])


@skipUnless(connection.vendor == 'postgresql', 'requires PostgreSQL row-lock evidence')
class PushDeviceSessionConcurrencyTests(PushDeviceFixture, TransactionTestCase):
    def run_worker(self, ready, work):
        close_old_connections()
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT pg_backend_pid()")
                ready.put(cursor.fetchone()[0])
            return work()
        finally:
            close_old_connections()

    def assert_waits_on_main_transaction(self, ready):
        pid = ready.get(timeout=10)
        deadline = monotonic() + 10
        with connection.cursor() as cursor:
            while monotonic() < deadline:
                cursor.execute("SELECT pg_backend_pid() = ANY(pg_blocking_pids(%s))", [pid])
                if cursor.fetchone()[0]:
                    return
                sleep(0.02)
        self.fail('The other transaction did not wait on the current transaction')

    def test_registration_authenticated_before_logout_rechecks_revoked_sid(self):
        ready = Queue()
        with ThreadPoolExecutor(max_workers=1) as executor:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=self.user.pk)
                future = executor.submit(self.run_worker, ready, lambda: self.register(self.old))
                self.assert_waits_on_main_transaction(ready)
                logout_device_session(str(self.old), None)
            self.assertIn(future.result(timeout=10).status_code, (401, 403))
        self.assertFalse(DeviceToken.objects.filter(token=self.token).exists())

    def test_old_same_user_signout_after_wait_preserves_new_session(self):
        self.assertEqual(self.register(self.old).status_code, 201)
        ready = Queue()
        with ThreadPoolExecutor(max_workers=1) as executor:
            with transaction.atomic():
                self.assertEqual(self.register(self.new).status_code, 201)
                future = executor.submit(self.run_worker, ready, lambda: self.logout(self.old, self.token))
                self.assert_waits_on_main_transaction(ready)
            self.assertEqual(future.result(timeout=10).status_code, 200)
        self.assert_bound(self.token, self.user, self.new)

    def test_old_logout_waiting_on_cross_account_transfer_cannot_remove_it(self):
        self.assertEqual(self.register(self.old).status_code, 201)
        ready = Queue()
        with ThreadPoolExecutor(max_workers=1) as executor:
            with transaction.atomic():
                self.assertEqual(self.register(self.foreign).status_code, 201)
                future = executor.submit(self.run_worker, ready, lambda: self.logout(self.old, self.token))
                self.assert_waits_on_main_transaction(ready)
            self.assertEqual(future.result(timeout=10).status_code, 200)
        self.assert_bound(self.token, self.other, self.foreign)
