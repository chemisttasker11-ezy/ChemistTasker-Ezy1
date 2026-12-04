"""Real server-provider Check/Profile waits, erased accounts and worker leases."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Event, Lock
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, connections, transaction
from django.test import TransactionTestCase, override_settings
from django.utils import timezone

from client_profile.characterization_support import client_for
from onboarding.models import AhpraCheck, PharmacistOnboarding
from onboarding.provider_test_support import NUMBER, register_page, write_register
from onboarding.test_ahpra_server_providers import ServerFixture
from users.lifecycle import finalize_account_deletion
from users.models import AccountLifecycle, User


@skipUnless(connection.vendor == 'postgresql', 'Actual AHPRA provider contention requires PostgreSQL.')
@override_settings(AHPRA_SOURCE='scrapingbee', EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class ServerProviderConcurrencyTests(ServerFixture, TransactionTestCase):
    def setUp(self):
        super().setUp()
        self.check = AhpraCheck.objects.create(model_name='PharmacistOnboarding', object_pk=self.profile.pk,
            registration_number=NUMBER, reason='onboarding', stage='scrapingbee')

    def invoke(self, attempted=None, model=AhpraCheck, ordinal=1):
        close_old_connections()
        locks = 0
        def observe(execute, sql, params, many, context):
            nonlocal locks
            if f'FROM "{model._meta.db_table}"' in sql and 'FOR UPDATE' in sql:
                locks += 1
                if attempted is not None and locks == ordinal:
                    attempted.set()
            return execute(sql, params, many, context)
        try:
            with connection.execute_wrapper(observe):
                return self.run_check(self.check)
        finally:
            connections.close_all()

    def request_erasure(self):
        response = client_for(self.user).delete('/api/v1/account/',
            {'reason': 'Synthetic departure', 'pause_offered': True}, format='json')
        self.assertEqual(response.status_code, 202, response.data)
        return AccountLifecycle.objects.get(user=self.user).deletion_due_at

    def assert_discarded(self):
        self.profile.refresh_from_db(); self.check.refresh_from_db()
        self.assertFalse(self.profile.ahpra_verified)
        self.assertFalse(self.profile.ahpra_verification_note)

    def test_number_replacement_during_claim_profile_wait_never_accesses_provider(self):
        attempted = Event()
        with patch('onboarding.verification.server.ahpra_lookup') as lookup, ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                PharmacistOnboarding.objects.select_for_update().get(pk=self.profile.pk)
                future = pool.submit(self.invoke, attempted, PharmacistOnboarding)
                self.assertTrue(attempted.wait(5)); self.assertFalse(future.done())
                PharmacistOnboarding.objects.filter(pk=self.profile.pk).update(ahpra_number='PHA0007654321')
            self.assertFalse(future.result(timeout=10))
        lookup.assert_not_called(); self.assert_discarded()
        self.assertEqual(self.check.outcome, 'error')

    def test_erasure_committed_while_claim_waits_for_check_prevents_provider_access(self):
        due, attempted = self.request_erasure(), Event()
        with patch('onboarding.verification.server.ahpra_lookup') as lookup, ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                AhpraCheck.objects.select_for_update().get(pk=self.check.pk)
                future = pool.submit(self.invoke, attempted)
                self.assertTrue(attempted.wait(5)); self.assertFalse(future.done())
                self.assertTrue(finalize_account_deletion(self.user.pk, now=due))
            self.assertFalse(future.result(timeout=10))
        lookup.assert_not_called(); self.assert_discarded()
        self.assertEqual(self.check.register_data, {})

    def result_wait(self, *, erase=False):
        due = self.request_erasure() if erase else None
        requested, release, attempted = Event(), Event(), Event()
        def lookup(number, path):
            write_register(number, path)
            requested.set()
            if not release.wait(8):
                raise AssertionError('Synthetic register response was not released.')
        model = AhpraCheck if erase else PharmacistOnboarding
        pk = self.check.pk if erase else self.profile.pk
        with patch('onboarding.verification.server.ahpra_lookup', side_effect=lookup), ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(self.invoke, attempted, model, 2)
            try:
                self.assertTrue(requested.wait(5))
                with transaction.atomic():
                    model.objects.select_for_update().get(pk=pk)
                    release.set()
                    self.assertTrue(attempted.wait(5)); self.assertFalse(future.done())
                    if erase:
                        self.assertTrue(finalize_account_deletion(self.user.pk, now=due))
                    else:
                        PharmacistOnboarding.objects.filter(pk=self.profile.pk).update(ahpra_number='PHA0007654321')
                future.result(timeout=10)
            finally:
                release.set()
        self.assert_discarded()
        if erase:
            self.assertEqual(self.check.register_data, {})
            self.user.refresh_from_db(); self.assertIsNotNone(self.user.deleted_at)
        else:
            self.assertEqual(self.check.outcome, 'error')

    def test_number_replacement_during_result_profile_wait_cannot_verify_replacement(self):
        self.result_wait()

    def test_erasure_during_result_check_wait_discards_private_provider_payload(self):
        self.result_wait(erase=True)

    def test_duplicate_workers_share_one_active_lease_and_only_one_provider_call(self):
        entered, release = Event(), Event()
        def lookup(number, path):
            write_register(number, path); entered.set()
            if not release.wait(8): raise AssertionError('Synthetic provider not released.')
        with patch('onboarding.verification.server.ahpra_lookup', side_effect=lookup) as provider, ThreadPoolExecutor(max_workers=1) as pool:
            first = pool.submit(self.invoke)
            try:
                self.assertTrue(entered.wait(5))
                self.assertFalse(self.run_check(self.check))
            finally:
                release.set()
            self.assertTrue(first.result(timeout=10))
        provider.assert_called_once()

    def test_expired_lease_recovery_rejects_the_delayed_original_response(self):
        entered, release, lock = Event(), Event(), Lock()
        attempts = 0
        def lookup(number, path):
            nonlocal attempts
            with lock:
                attempts += 1
                attempt = attempts
            with open(path, 'w', encoding='utf-8') as page:
                page.write(register_page().replace('2099', '2098' if attempt == 2 else '2099'))
            if attempt == 1:
                entered.set()
                if not release.wait(8): raise AssertionError('Synthetic provider not released.')
        with patch('onboarding.verification.server.ahpra_lookup', side_effect=lookup), ThreadPoolExecutor(max_workers=1) as pool:
            first = pool.submit(self.invoke)
            try:
                self.assertTrue(entered.wait(5))
                AhpraCheck.objects.filter(pk=self.check.pk).update(sent_at=timezone.now() - timedelta(minutes=6))
                self.assertTrue(self.run_check(self.check))
            finally:
                release.set()
            self.assertFalse(first.result(timeout=10))
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.ahpra_expiry_date.year, 2098)
        self.assertEqual(attempts, 2)

    def test_existing_check_enqueue_does_not_invert_profile_and_worker_check_locks(self):
        attempted = Event()
        with patch('onboarding.verification.server.ahpra_lookup', side_effect=write_register), \
                patch('onboarding.verification.server.async_task') as dispatch, ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=self.user.pk)
                PharmacistOnboarding.objects.select_for_update().get(pk=self.profile.pk)
                future = pool.submit(self.invoke, attempted, PharmacistOnboarding)
                self.assertTrue(attempted.wait(5)); self.assertFalse(future.done())
                self.serializer().save()
                dispatch.assert_not_called()
            self.assertTrue(future.result(timeout=10))
        self.assertEqual(AhpraCheck.objects.count(), 1)
        dispatch.assert_called_once()
