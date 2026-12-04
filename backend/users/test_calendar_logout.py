"""Actual logout route joins M2 token authority to M16 private device consent."""
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from threading import Barrier
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection
from django.test import TestCase, TransactionTestCase
from rest_framework.test import APIClient

from talent.personal_calendar_models import PersonalCalendarConnection, PersonalCalendarBusyInterval
from talent.test_personal_calendar import CalendarFixture
from users.lifecycle import change_account_state
from users.lifecycle_port import account_lifecycle_services
from users.tokens import RefreshToken


class CalendarLogoutFixture(CalendarFixture):
    def setup_logout(self):
        self.setup_calendar()
        self.connect(); self.sync()
        self.refresh = RefreshToken.for_user(self.worker)
        self.other_device = PersonalCalendarConnection.objects.create(user=self.worker,
            device_id=uuid.uuid4(), consent_id=uuid.uuid4(), export_enabled=True, import_enabled=True)
        self.other_account = PersonalCalendarConnection.objects.create(user=self.peer,
            device_id=self.device, consent_id=uuid.uuid4(), export_enabled=True, import_enabled=True)
        for row in (self.other_device, self.other_account):
            PersonalCalendarBusyInterval.objects.create(connection=row, start_at=self.start, end_at=self.end)

    def logout(self, token=None, **data):
        return APIClient().post('/api/v1/users/logout/', {
            'refresh': str(self.refresh) if token is None else token,
            'calendar_device_id': self.device, **data,
        }, format='json', HTTP_X_CLIENT_PLATFORM='mobile')

    def own_busy(self):
        return PersonalCalendarBusyInterval.objects.filter(connection__user=self.worker,
                                                            connection__device_id=self.device).exists()


class CalendarLogoutTests(CalendarLogoutFixture, TestCase):
    def setUp(self):
        self.setup_logout()

    def test_actual_logout_removes_only_token_owners_exact_calendar_and_rejects_late_sync(self):
        access = str(self.refresh.access_token)
        self.assertEqual(self.logout(account_id=self.peer.pk).status_code, 200)
        self.assertFalse(self.own_busy())
        self.assertEqual(PersonalCalendarBusyInterval.objects.count(), 2)
        self.assertEqual(APIClient().get('/api/v1/users/me/', HTTP_AUTHORIZATION=f'Bearer {access}').status_code, 401)
        self.assertEqual(self.sync(sequence=2).status_code, 409)
        self.assertEqual(self.logout().status_code, 200)
        self.assertEqual(PersonalCalendarBusyInterval.objects.count(), 2)

    def test_missing_invalid_or_access_token_never_selects_an_account_from_the_request(self):
        for token in ('', 'invalid', str(self.refresh.access_token)):
            with self.subTest(token_type=token[:8]):
                self.assertEqual(self.logout(token=token, account_id=self.worker.pk).status_code, 200)
                self.assertTrue(self.own_busy())
        peer = RefreshToken.for_user(self.peer)
        self.assertEqual(self.logout(token=str(peer), account_id=self.worker.pk).status_code, 200)
        self.assertTrue(self.own_busy())
        self.assertFalse(PersonalCalendarBusyInterval.objects.filter(connection=self.other_account).exists())

    def test_rotated_refresh_still_revokes_its_original_account_device(self):
        self.refresh.blacklist()
        self.assertEqual(self.logout().status_code, 200)
        self.assertFalse(self.own_busy())
        self.assertTrue(PersonalCalendarBusyInterval.objects.filter(connection=self.other_account).exists())

    def test_invalid_device_and_failed_revocation_do_not_acknowledge_a_partial_logout(self):
        self.assertEqual(self.logout(calendar_device_id='not-a-device').status_code, 400)
        self.assertTrue(self.own_busy())
        def failure(user, device_id):
            from talent.personal_calendar import revoke_personal_calendar_device
            revoke_personal_calendar_device(user, device_id)
            raise RuntimeError('Synthetic calendar persistence failure')
        with patch('users.lifecycle_port._services', replace(account_lifecycle_services(), revoke_calendar_device=failure)):
            with self.assertRaisesMessage(RuntimeError, 'Synthetic calendar persistence failure'):
                self.logout()
        self.assertTrue(self.own_busy())
        self.assertEqual(APIClient().get('/api/v1/users/me/',
            HTTP_AUTHORIZATION=f'Bearer {self.refresh.access_token}').status_code, 200)
        self.assertEqual(self.logout().status_code, 200)
        self.assertFalse(self.own_busy())

    def test_actual_pause_revokes_every_own_device_and_preserves_other_account(self):
        result = change_account_state(self.worker, 'pause')
        self.assertEqual(result['state'], 'PAUSED')
        self.assertFalse(PersonalCalendarBusyInterval.objects.filter(connection__user=self.worker).exists())
        self.assertTrue(PersonalCalendarBusyInterval.objects.filter(connection=self.other_account).exists())


@skipUnless(connection.vendor == 'postgresql', 'Requires PostgreSQL row locks')
class CalendarLogoutConcurrencyTests(CalendarLogoutFixture, TransactionTestCase):
    def setUp(self):
        self.setup_logout()

    def test_logout_and_inflight_upload_serialize_to_revoked_empty_device(self):
        barrier = Barrier(2)
        def run(sync):
            close_old_connections()
            try:
                barrier.wait(timeout=10)
                return self.sync(sequence=2).status_code if sync else self.logout().status_code
            finally:
                close_old_connections()
        with ThreadPoolExecutor(max_workers=2) as executor:
            a, b = executor.submit(run, True), executor.submit(run, False)
            self.assertIn(a.result(timeout=20), (200, 409))
            self.assertEqual(b.result(timeout=20), 200)
        self.assertFalse(self.own_busy())
        self.assertTrue(PersonalCalendarConnection.objects.get(user=self.worker, device_id=self.device).revoked_at)
