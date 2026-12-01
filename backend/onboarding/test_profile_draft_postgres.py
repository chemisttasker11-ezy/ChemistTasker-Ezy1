"""A refused submission retains its valid draft without weakening current-account writes."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from threading import Event
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, connections, IntegrityError, transaction
from django.test import TransactionTestCase
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from client_profile.characterization_support import client_for, make_user
from onboarding.models import AhpraCheck, PharmacistOnboarding
from onboarding.serializers import PharmacistOnboardingV2Serializer
from users.lifecycle import finalize_account_deletion
from users.models import AccountLifecycle, User
from users.test_lifecycle_support import LifecycleTestBindings


@skipUnless(connection.vendor == 'postgresql', 'Actual draft commit and User waits require PostgreSQL.')
class ProfileDraftPostgresTests(LifecycleTestBindings, TransactionTestCase):
    body = {'tab': 'identity', 'government_id_type': 'OTHER_PASSPORT',
            'identity_meta': {'country': 'IN'}, 'submitted_for_verification': True}
    url = '/api/v1/pharmacist/onboarding/me/'

    def setUp(self):
        super().setUp()
        self.user = make_user('PHARMACIST', is_otp_verified=True)
        self.profile = PharmacistOnboarding.objects.create(user=self.user, short_bio='Original draft', verified=True)
        for target in ('users.lifecycle.deliver_email_best_effort', 'onboarding.verification.server.async_task',
                       'onboarding.services.identity.async_task'):
            patcher = patch(target)
            mocked = patcher.start()
            self.addCleanup(patcher.stop)
            if target == 'onboarding.verification.server.async_task':
                self.provider_dispatch = mocked
            elif target == 'onboarding.services.identity.async_task':
                self.identity_dispatch = mocked

    def submit(self, attempted=None):
        close_old_connections()
        def observe(execute, sql, params, many, context):
            if attempted is not None and f'FROM "{User._meta.db_table}"' in sql and 'FOR UPDATE' in sql:
                attempted.set()
            return execute(sql, params, many, context)
        try:
            with connection.execute_wrapper(observe):
                return client_for(self.user).patch(self.url, self.body, format='json')
        finally:
            connections.close_all()

    def due_deletion(self):
        now = timezone.now()
        AccountLifecycle.objects.create(user=self.user, state='DELETION_PENDING',
            requested_at=now, deletion_due_at=now, intents_closed_at=now)
        return now

    def assert_no_verifier_work(self):
        self.provider_dispatch.assert_not_called()
        self.identity_dispatch.assert_not_called()
        self.assertFalse(AhpraCheck.objects.exists())

    def test_permissible_draft_commits_before_incomplete_submission_response(self):
        response = client_for(self.user).patch(self.url, self.body, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('government_id', response.data)
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.government_id_type, 'OTHER_PASSPORT')
        self.assertEqual(self.profile.identity_meta, {'country': 'IN'})
        self.assertTrue(self.profile.verified)
        self.assert_no_verifier_work()

    def test_field_validation_does_not_reach_draft_writer(self):
        with patch.object(PharmacistOnboardingV2Serializer, 'update') as save:
            response = client_for(self.user).patch(self.url,
                {**self.body, 'government_id_type': 'not-a-document'}, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        save.assert_not_called()
        self.profile.refresh_from_db()
        self.assertIsNone(self.profile.government_id_type)
        self.assert_no_verifier_work()

    def test_permission_failure_after_save_rolls_back_the_draft(self):
        original = PharmacistOnboardingV2Serializer.update
        def refused(serializer, instance, validated_data):
            original(serializer, instance, validated_data)
            raise PermissionDenied('Synthetic authority changed.')
        with patch.object(PharmacistOnboardingV2Serializer, 'update', refused):
            response = client_for(self.user).patch(self.url,
                {'tab': 'profile', 'short_bio': 'Uncommitted private edit'}, format='json')
        self.assertEqual(response.status_code, 403, response.data)
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.short_bio, 'Original draft')
        self.assert_no_verifier_work()

    def test_real_database_failure_after_save_rolls_back_the_draft(self):
        original = PharmacistOnboardingV2Serializer.update
        def duplicate(serializer, instance, validated_data):
            original(serializer, instance, validated_data)
            # The real unique-email constraint aborts the same transaction.
            User.objects.create(email=self.user.email, role='PHARMACIST')
        with patch.object(PharmacistOnboardingV2Serializer, 'update', duplicate), self.assertRaises(IntegrityError):
            client_for(self.user).patch(self.url,
                {'tab': 'profile', 'short_bio': 'Uncommitted private edit'}, format='json')
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.short_bio, 'Original draft')
        self.assert_no_verifier_work()

    def test_erasure_winning_the_user_wait_prevents_all_draft_writes(self):
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=self.user.pk)
                future = pool.submit(self.submit, attempted)
                self.assertTrue(attempted.wait(5), 'The actual request never reached the User mutex.')
                self.assertFalse(future.done())
                self.assertTrue(finalize_account_deletion(self.user.pk, now=self.due_deletion()))
            response = future.result(timeout=15)
        self.assertEqual(response.status_code, 403, response.data)
        self.profile.refresh_from_db(); self.user.refresh_from_db()
        self.assertIsNotNone(self.user.deleted_at)
        self.assertIsNone(self.profile.government_id_type)
        self.assertEqual(self.profile.identity_meta, {})
        self.assertIsNone(self.profile.short_bio)
        self.assert_no_verifier_work()

    def test_erasure_waits_for_the_complete_draft_write_then_removes_it(self):
        due = self.due_deletion()
        saved, release, attempted = Event(), Event(), Event()
        original = PharmacistOnboardingV2Serializer.update
        def hold_refusal(serializer, instance, validated_data):
            try:
                return original(serializer, instance, validated_data)
            except ValidationError:
                saved.set()
                if not release.wait(10):
                    raise AssertionError('The incomplete draft was not released.')
                raise
        def erase():
            close_old_connections()
            def observe(execute, sql, params, many, context):
                if f'FROM "{User._meta.db_table}"' in sql and 'FOR UPDATE' in sql:
                    attempted.set()
                return execute(sql, params, many, context)
            try:
                with connection.execute_wrapper(observe):
                    return finalize_account_deletion(self.user.pk, now=due)
            finally:
                connections.close_all()

        erased_draft = []
        original_erasure = self.lifecycle_services.erase_feature_data
        def inspect_then_erase(user):
            current = PharmacistOnboarding.objects.get(pk=self.profile.pk)
            erased_draft.append((current.government_id_type, current.identity_meta))
            return original_erasure(user)
        with patch('users.lifecycle_port._services', replace(self.lifecycle_services, erase_feature_data=inspect_then_erase)), \
                patch.object(PharmacistOnboardingV2Serializer, 'update', hold_refusal), \
                ThreadPoolExecutor(max_workers=2) as pool:
            writer = pool.submit(self.submit)
            try:
                self.assertTrue(saved.wait(5), 'The actual serializer did not save its incomplete draft.')
                eraser = pool.submit(erase)
                self.assertTrue(attempted.wait(5), 'The eraser did not reach the held User mutex.')
                self.assertFalse(eraser.done())
            finally:
                release.set()
            response = writer.result(timeout=15)
            self.assertTrue(eraser.result(timeout=15))
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(erased_draft, [('OTHER_PASSPORT', {'country': 'IN'})])
        self.profile.refresh_from_db(); self.user.refresh_from_db()
        self.assertIsNotNone(self.user.deleted_at)
        self.assertIsNone(self.profile.government_id_type)
        self.assertEqual(self.profile.identity_meta, {})
        self.assert_no_verifier_work()
