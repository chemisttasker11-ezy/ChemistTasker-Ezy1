"""Actual submit/readback/recheck contracts for selected independent providers."""
from datetime import timedelta
from unittest.mock import patch

from django.core.cache import caches
from django.db import transaction
from django.test import TestCase, override_settings
from django.utils import timezone

from client_profile.characterization_support import client_for, make_user
from onboarding.models import AhpraCheck, OtherStaffOnboarding, OwnerOnboarding, PharmacistOnboarding
from onboarding.provider_test_support import NUMBER, write_register
from onboarding.serializers import PharmacistOnboardingV2Serializer
from onboarding.tasks import verify_ahpra_task
from onboarding.verification.desktop import apply_ahpra_result
from onboarding.verification.state import ahpra_state
from users.test_lifecycle_support import LifecycleTestBindings


class ServerFixture(LifecycleTestBindings):
    def setUp(self):
        super().setUp()
        self.user = make_user('PHARMACIST', first_name='Synthetic', last_name='Person', is_otp_verified=True)
        self.profile = PharmacistOnboarding.objects.create(user=self.user, ahpra_number=NUMBER)
        self.client = client_for(self.user)
        self.url = '/api/v1/pharmacist/onboarding/me/'
        caches['ahpra'].clear()

    def serializer(self, **data):
        serializer = PharmacistOnboardingV2Serializer(self.profile, data={
            'tab': 'basic', 'submitted_for_verification': True, **data}, partial=True)
        self.assertTrue(serializer.is_valid(), serializer.errors)
        return serializer

    def run_check(self, check):
        return verify_ahpra_task.run(check.model_name, check.object_pk, check.registration_number, '', '', '', check_id=check.pk)


@override_settings(AHPRA_SOURCE='scrapingbee', EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class ServerProviderSubmissionTests(ServerFixture, TestCase):
    def test_actual_serializer_persists_one_intent_and_dispatches_only_after_commit(self):
        with patch('users.task_dispatch.async_task') as unused, patch('onboarding.verification.server.async_task') as queue:
            with self.captureOnCommitCallbacks(execute=True):
                with transaction.atomic():
                    self.serializer().save()
                    self.assertEqual(AhpraCheck.objects.count(), 1)
                    queue.assert_not_called()
            queue.assert_called_once()
            check = AhpraCheck.objects.get()
            self.assertEqual((check.stage, check.registration_number, check.reason), ('scrapingbee', NUMBER, 'onboarding'))
            self.assertEqual(queue.call_args.args, ('client_profile.tasks.verify_ahpra_task',
                'PharmacistOnboarding', self.profile.pk, NUMBER, '', '', ''))
            self.assertEqual(queue.call_args.kwargs, {'check_id': check.pk})
            unused.assert_not_called()

    def test_rolled_back_serializer_submit_has_no_check_or_broker_dispatch(self):
        with patch('onboarding.verification.server.async_task') as queue, self.captureOnCommitCallbacks(execute=True):
            with self.assertRaisesMessage(RuntimeError, 'synthetic rollback'), transaction.atomic():
                self.serializer().save()
                raise RuntimeError('synthetic rollback')
        queue.assert_not_called()
        self.assertFalse(AhpraCheck.objects.exists())

    def test_actual_api_submit_uses_each_explicit_provider_and_canonical_readback(self):
        for source, target in [('scrapingbee', 'onboarding.verification.server.ahpra_lookup'),
                               ('scrapling', 'onboarding.verification.scrapling.scrapling_lookup')]:
            with self.subTest(source=source), override_settings(AHPRA_SOURCE=source):
                AhpraCheck.objects.all().delete()
                PharmacistOnboarding.objects.filter(pk=self.profile.pk).update(ahpra_verified=False, ahpra_verification_note='')
                with patch('onboarding.verification.server.async_task') as queue, self.captureOnCommitCallbacks(execute=True):
                    response = self.client.patch(self.url, {'tab': 'basic', 'submitted_for_verification': True}, format='json')
                self.assertEqual(response.status_code, 200, response.data)
                queue.assert_called_once()
                check = AhpraCheck.objects.get()
                with patch(target, side_effect=write_register) as lookup, \
                        patch('onboarding.verification.desktop.enqueue_check') as office:
                    self.assertTrue(self.run_check(check))
                lookup.assert_called_once(); office.assert_not_called()
                result = self.client.get(self.url)
                self.assertEqual(result.data['ahpra']['state'], 'ok')
                self.assertTrue(result.data['ahpra_verified'])
                self.assertEqual(result.data['ahpra']['registration_type'], 'General')

    def test_owner_pharmacist_and_intern_submit_queue_but_other_roles_do_not(self):
        cases = [('OWNER', OwnerOnboarding, {'role': 'PHARMACIST'}, 'owner', 'basic', True),
                 ('OWNER', OwnerOnboarding, {'role': 'MANAGER'}, 'owner', 'basic', False),
                 ('OTHER_STAFF', OtherStaffOnboarding, {'role_type': 'INTERN'}, 'otherstaff', 'regulatory', True),
                 ('OTHER_STAFF', OtherStaffOnboarding, {'role_type': 'STUDENT'}, 'otherstaff', 'regulatory', False)]
        for role, model, values, route, tab, expected in cases:
            with self.subTest(role=values):
                user = make_user(role, first_name='Synthetic', last_name='Person', is_otp_verified=True)
                profile = model.objects.create(user=user, ahpra_number=NUMBER, **values)
                with patch('onboarding.verification.server.async_task') as queue, self.captureOnCommitCallbacks(execute=True):
                    response = client_for(user).patch(f'/api/v1/{route}/onboarding/me/',
                        {'tab': tab, 'submitted_for_verification': True}, format='json')
                self.assertEqual(response.status_code, 200, response.data)
                self.assertEqual(queue.called, expected)
                self.assertEqual(AhpraCheck.objects.filter(model_name=model.__name__, object_pk=profile.pk).exists(), expected)

    def test_plain_save_and_unrelated_tab_do_not_request_register_access(self):
        with patch('onboarding.verification.server.async_task') as queue, self.captureOnCommitCallbacks(execute=True):
            self.serializer(submitted_for_verification=False).save()
            self.serializer(tab='profile').save()
        queue.assert_not_called()
        self.assertFalse(AhpraCheck.objects.exists())

    def test_actual_api_unchecked_number_correction_resets_old_result_before_queueing(self):
        PharmacistOnboarding.objects.filter(pk=self.profile.pk).update(verified=True, ahpra_verified=False,
            ahpra_verification_note='Needs review: Synthetic previous result', ahpra_registration_status='Registered')
        with patch('onboarding.verification.server.async_task') as queue, self.captureOnCommitCallbacks(execute=True):
            response = self.client.patch(self.url, {'tab': 'basic', 'submitted_for_verification': True,
                'ahpra_number': 'PHA0007654321'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        queue.assert_called_once()
        self.assertEqual(AhpraCheck.objects.get().registration_number, 'PHA0007654321')
        self.profile.refresh_from_db()
        self.assertFalse(self.profile.ahpra_verified)
        self.assertFalse(self.profile.ahpra_verification_note)

    def test_checked_number_remains_immutable_under_existing_owner_policy(self):
        PharmacistOnboarding.objects.filter(pk=self.profile.pk).update(ahpra_verified=True)
        with patch('onboarding.verification.server.async_task') as queue, self.captureOnCommitCallbacks(execute=True):
            response = self.client.patch(self.url, {'tab': 'basic', 'submitted_for_verification': True,
                'ahpra_number': 'PHA0007654321'}, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        queue.assert_not_called()
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.ahpra_number, NUMBER)
        self.assertTrue(self.profile.ahpra_verified)

    def test_resubmission_reuses_the_same_durable_active_check(self):
        with patch('onboarding.verification.server.async_task'), self.captureOnCommitCallbacks(execute=True):
            self.serializer().save()
            self.serializer().save()
        self.assertEqual(AhpraCheck.objects.count(), 1)

    def test_explicit_recheck_uses_selected_provider_and_retains_hourly_cooldown(self):
        with patch('onboarding.verification.server.async_task') as queue, self.captureOnCommitCallbacks(execute=True):
            response = self.client.post('/api/v1/onboarding/ahpra/recheck/')
        self.assertEqual(response.status_code, 202, response.data)
        queue.assert_called_once()
        self.assertEqual(AhpraCheck.objects.get().stage, 'scrapingbee')
        self.assertEqual(self.client.post('/api/v1/onboarding/ahpra/recheck/').status_code, 429)

    def test_dispatch_failure_finishes_an_error_check_and_allows_next_submission(self):
        with patch('onboarding.verification.server.async_task', side_effect=RuntimeError('private broker detail')), \
                self.captureOnCommitCallbacks(execute=True):
            self.serializer().save()
        check = AhpraCheck.objects.get()
        self.assertEqual((check.status, check.outcome), ('done', 'error'))
        self.assertNotIn('private broker', check.note)
        with patch('onboarding.verification.server.async_task') as queue, self.captureOnCommitCallbacks(execute=True):
            self.serializer().save()
        queue.assert_called_once()
        self.assertEqual(AhpraCheck.objects.filter(status='pending').count(), 1)

    @override_settings(AHPRA_SOURCE='scrapling')
    def test_explicit_provider_selection_recovers_a_pending_office_check_after_commit(self):
        old = AhpraCheck.objects.create(model_name='PharmacistOnboarding', object_pk=self.profile.pk,
            registration_number=NUMBER, reason='onboarding', stage='bridge')
        with patch('onboarding.verification.server.async_task') as queue, self.captureOnCommitCallbacks(execute=True):
            self.serializer().save()
            old.refresh_from_db()
            self.assertEqual(old.status, 'pending')
            queue.assert_not_called()
        old.refresh_from_db()
        self.assertEqual((old.status, old.outcome), ('done', 'error'))
        self.assertEqual(AhpraCheck.objects.get(status='pending').stage, 'scrapling')
        queue.assert_called_once()


@override_settings(AHPRA_SOURCE='scrapingbee', EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class ServerProviderResultTests(ServerFixture, TestCase):
    def new_check(self):
        return AhpraCheck.objects.create(model_name='PharmacistOnboarding', object_pk=self.profile.pk,
            registration_number=NUMBER, reason='recheck', stage='scrapingbee')

    def test_provider_failure_never_changes_a_previously_confirmed_registration(self):
        from onboarding.verification.server_html import AhpraLookupBlocked
        first = self.new_check()
        with patch('onboarding.verification.server.ahpra_lookup', side_effect=write_register):
            self.assertTrue(self.run_check(first))
        before = PharmacistOnboarding.objects.filter(pk=self.profile.pk).values().get()
        for error, expected in [(TimeoutError('private timeout'), 'error'), (AhpraLookupBlocked('private denial'), 'blocked')]:
            with self.subTest(outcome=expected):
                check = self.new_check()
                with patch('onboarding.verification.server.ahpra_lookup', side_effect=error):
                    self.assertTrue(self.run_check(check))
                check.refresh_from_db()
                self.assertEqual((check.status, check.outcome, check.register_data), ('done', expected, {}))
                self.assertNotIn('private', check.note)
                self.assertEqual(PharmacistOnboarding.objects.filter(pk=self.profile.pk).values().get(), before)
                self.assertEqual(ahpra_state(self.profile)['state'], 'ok')

    def test_wrong_check_identity_and_duplicate_terminal_job_never_contact_provider(self):
        check = self.new_check()
        with patch('onboarding.verification.server.ahpra_lookup', side_effect=write_register) as lookup:
            self.assertFalse(verify_ahpra_task.run('PharmacistOnboarding', self.profile.pk + 1,
                NUMBER, '', '', '', check_id=check.pk))
            self.assertTrue(self.run_check(check))
            self.assertFalse(self.run_check(check))
        lookup.assert_called_once()

    def test_server_check_cannot_be_completed_through_the_desktop_result_boundary(self):
        check = self.new_check()
        payload = {'type': 'result', 'check_id': check.pk, 'checked_at': timezone.now().isoformat(),
                   'outcome': 'error', 'register': None, 'error': 'Synthetic provider failure'}
        self.assertFalse(apply_ahpra_result(check, payload))
        self.assertFalse(apply_ahpra_result(check, payload, provider='scrapling'))
        with override_settings(AHPRA_SOURCE='desktop'):
            self.assertFalse(apply_ahpra_result(check, payload, provider='scrapingbee'))
        check.refresh_from_db(); self.assertEqual(check.status, 'pending')

    def test_an_earlier_support_rejection_remains_authoritative_after_server_success(self):
        reviewer = make_user('OWNER', is_staff=True, is_superuser=True)
        old = self.new_check()
        old.status, old.outcome = 'done', 'rejected'
        old.reviewed_by, old.reviewed_at, old.completed_at = reviewer, timezone.now(), timezone.now()
        old.save()
        check = self.new_check()
        with patch('onboarding.verification.server.ahpra_lookup', side_effect=write_register):
            self.assertTrue(self.run_check(check))
        self.profile.refresh_from_db()
        self.assertEqual(ahpra_state(self.profile)['state'], 'rejected')
        self.assertFalse(self.profile.ahpra_verified)

    def test_a_lost_old_lease_cannot_apply_over_its_replacement(self):
        check = self.new_check()
        def newer_lease(number, path):
            write_register(number, path)
            AhpraCheck.objects.filter(pk=check.pk).update(sent_at=timezone.now() + timedelta(seconds=1))
        with patch('onboarding.verification.server.ahpra_lookup', side_effect=newer_lease):
            self.assertFalse(self.run_check(check))
        self.profile.refresh_from_db(); self.assertFalse(self.profile.ahpra_verified)
        check.refresh_from_db(); self.assertEqual(check.register_data, {})
