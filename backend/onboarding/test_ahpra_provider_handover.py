"""Explicit source changes transfer existing work only after request commit."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from threading import Barrier, Event
from types import SimpleNamespace
from unittest import skipUnless
from unittest.mock import AsyncMock, patch

from django.db import close_old_connections, connection, connections, transaction
from django.test import TestCase, TransactionTestCase, override_settings

from onboarding.models import AhpraCheck, PharmacistOnboarding
from onboarding.provider_test_support import NUMBER, write_register
from onboarding.test_ahpra_server_providers import ServerFixture
from onboarding.verification.desktop import enqueue_check
from users.models import User


class HandoverFixture(ServerFixture):
    def setUp(self):
        super().setUp()
        self.layer = SimpleNamespace(group_send=AsyncMock())
        for target, value in [('onboarding.verification.desktop.get_channel_layer', self.layer),
                              ('onboarding.verification.desktop.extension_verifier_present', False)]:
            patched = patch(target, return_value=value)
            patched.start()
            self.addCleanup(patched.stop)
        self.check = AhpraCheck.objects.create(model_name='PharmacistOnboarding', object_pk=self.profile.pk,
            registration_number=NUMBER, reason='onboarding', stage='scrapingbee')

    def assert_transferred(self):
        self.check.refresh_from_db()
        self.assertEqual((self.check.status, self.check.outcome), ('done', 'error'))
        new = AhpraCheck.objects.get(status='pending')
        self.assertEqual((new.stage, new.registration_number, new.object_pk), ('bridge', NUMBER, self.profile.pk))
        self.assertNotEqual(new.pk, self.check.pk)
        self.layer.group_send.assert_awaited_once_with('ahpra_verifiers_bridge',
            {'type': 'ahpra.check', 'check_id': new.pk})
        return new


@override_settings(AHPRA_SOURCE='desktop', EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class ExplicitProviderHandoverTests(HandoverFixture, TestCase):
    def test_actual_desktop_submit_transfers_both_server_sources_only_after_commit(self):
        for source in ('scrapingbee', 'scrapling'):
            with self.subTest(source=source):
                AhpraCheck.objects.exclude(pk=self.check.pk).delete()
                AhpraCheck.objects.filter(pk=self.check.pk).update(stage=source, status='pending', outcome='')
                self.layer.group_send.reset_mock()
                before = PharmacistOnboarding.objects.filter(pk=self.profile.pk).values().get()
                with patch('onboarding.verification.server.async_task') as server_dispatch, \
                        self.captureOnCommitCallbacks(execute=True):
                    response = self.client.patch(self.url,
                        {'tab': 'basic', 'submitted_for_verification': True}, format='json')
                    self.assertEqual(response.status_code, 200, response.data)
                    self.check.refresh_from_db()
                    self.assertEqual(self.check.status, 'pending')
                    self.assertEqual(AhpraCheck.objects.count(), 1)
                    self.layer.group_send.assert_not_awaited()
                self.assert_transferred()
                server_dispatch.assert_not_called()
                self.profile.refresh_from_db()
                for key in ('ahpra_verified', 'ahpra_verification_note', 'ahpra_registration_status', 'ahpra_number'):
                    self.assertEqual(getattr(self.profile, key), before[key])

    def test_repeated_explicit_requests_create_one_desktop_check_and_notification(self):
        with self.captureOnCommitCallbacks(execute=True):
            enqueue_check(self.profile, NUMBER, 'recheck')
            enqueue_check(self.profile, NUMBER, 'recheck')
            self.layer.group_send.assert_not_awaited()
        self.assertEqual(self.assert_transferred().reason, 'recheck')
        self.assertEqual(AhpraCheck.objects.count(), 2)

    def test_outer_rollback_preserves_original_check_without_dispatch(self):
        with self.captureOnCommitCallbacks(execute=True):
            with self.assertRaisesMessage(RuntimeError, 'synthetic rollback'), transaction.atomic():
                enqueue_check(self.profile, NUMBER, 'recheck')
                raise RuntimeError('synthetic rollback')
        self.check.refresh_from_db()
        self.assertEqual((self.check.stage, self.check.status), ('scrapingbee', 'pending'))
        self.assertEqual(AhpraCheck.objects.count(), 1)
        self.layer.group_send.assert_not_awaited()

    def test_changed_deployment_selection_cancels_obsolete_handover_callback(self):
        with override_settings(AHPRA_SOURCE='scrapingbee'), self.captureOnCommitCallbacks(execute=True):
            with override_settings(AHPRA_SOURCE='desktop'):
                enqueue_check(self.profile, NUMBER, 'recheck')
        self.check.refresh_from_db()
        self.assertEqual((self.check.stage, self.check.status), ('scrapingbee', 'pending'))
        self.assertEqual(AhpraCheck.objects.count(), 1)
        self.layer.group_send.assert_not_awaited()

    def test_number_replacement_before_commit_does_not_transfer_the_old_identity(self):
        with self.captureOnCommitCallbacks(execute=True):
            enqueue_check(self.profile, NUMBER, 'recheck')
            PharmacistOnboarding.objects.filter(pk=self.profile.pk).update(ahpra_number='PHA0007654321')
        self.assertEqual(AhpraCheck.objects.count(), 1)
        self.layer.group_send.assert_not_awaited()
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.ahpra_number, 'PHA0007654321')
        self.assertFalse(self.profile.ahpra_verified)


@skipUnless(connection.vendor == 'postgresql', 'Provider handover requires actual PostgreSQL locks.')
@override_settings(AHPRA_SOURCE='desktop', EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class ExplicitProviderHandoverConcurrencyTests(HandoverFixture, TransactionTestCase):
    def test_duplicate_handover_callbacks_serialize_to_one_current_desktop_check(self):
        ready = Barrier(2)
        def request():
            close_old_connections()
            try:
                with transaction.atomic():
                    enqueue_check(self.profile, NUMBER, 'recheck')
                    ready.wait(timeout=8)
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=2) as pool:
            jobs = [pool.submit(request) for _ in range(2)]
            for job in jobs:
                job.result(timeout=15)
        self.assert_transferred()
        self.assertEqual(AhpraCheck.objects.count(), 2)

    def test_submit_holding_user_and_profile_does_not_wait_for_server_worker_check(self):
        attempted = Event()
        def worker():
            close_old_connections()
            def observe(execute, sql, params, many, context):
                if f'FROM "{PharmacistOnboarding._meta.db_table}"' in sql and 'FOR UPDATE' in sql:
                    attempted.set()
                return execute(sql, params, many, context)
            try:
                with connection.execute_wrapper(observe):
                    return self.run_check(self.check)
            finally:
                connections.close_all()
        with patch('onboarding.verification.server.ahpra_lookup', side_effect=write_register), \
                ThreadPoolExecutor(max_workers=1) as pool:
            with override_settings(AHPRA_SOURCE='scrapingbee'), ExitStack() as deployment:
                with transaction.atomic():
                    User.objects.select_for_update().get(pk=self.user.pk)
                    PharmacistOnboarding.objects.select_for_update().get(pk=self.profile.pk)
                    future = pool.submit(worker)
                    self.assertTrue(attempted.wait(5))
                    self.assertFalse(future.done())
                    deployment.enter_context(override_settings(AHPRA_SOURCE='desktop'))
                    self.serializer().save()
                    self.layer.group_send.assert_not_awaited()
                self.assertFalse(future.result(timeout=10))
                self.assert_transferred()
