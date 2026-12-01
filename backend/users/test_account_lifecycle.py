"""Confirmed decision59: actual account routes, recovery and PostgreSQL races."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from dataclasses import replace
from threading import Barrier, Event
from types import SimpleNamespace
from unittest import mock

from django.contrib.sessions.backends.db import SessionStore
from django.contrib.sessions.models import Session
from django.core.cache import cache
from django.core.signing import TimestampSigner
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import close_old_connections, connection, transaction
from django.db.models.deletion import ProtectedError
from django.test import TestCase, TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from client_profile.characterization_support import client_for, make_assignment, make_owner_with_pharmacy, make_user
from invoicing.models import Invoice
from onboarding.models import GovIdDeletionJob, PharmacistOnboarding, ProfileFileErasureJob
from onboarding.services.account_erasure import process_profile_file_erasure
from onboarding.services.gov_id import process_gov_id_deletion_job
from users.lifecycle import change_account_state, close_pending_account_intents, finalize_account_deletion, process_due_account_deletions
from users.lifecycle_policy import current_account_can_participate
from users.lifecycle_port import AccountLifecycleServices
from users.models import AccountLifecycle, AccountLifecycleAction, User, UserTwoFactor
from users.test_lifecycle_support import LifecycleTestBindings
from users.tokens import RefreshToken

STORAGES = {'default': {'BACKEND': 'django.core.files.storage.InMemoryStorage'},
            'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'}}
REQUEST = {'reason': 'I no longer need the service.', 'pause_offered': True}


@override_settings(STORAGES=STORAGES, AXES_ENABLED=False)
class AccountLifecycleTests(LifecycleTestBindings, TestCase):
    def setUp(self):
        super().setUp()
        cache.clear()
        self.user = make_user('PHARMACIST', is_otp_verified=True)
        self.profile = PharmacistOnboarding.objects.create(user=self.user, short_bio='Private bio', street_address='Private address')

    def request(self, user=None, data=None):
        return client_for(user or self.user).delete('/api/v1/account/', REQUEST if data is None else data, format='json')

    def test_requires_authenticated_own_account_reason_and_pause_acknowledgment(self):
        self.assertEqual(APIClient().get('/api/v1/account/').status_code, 401)
        other = make_user()
        status = client_for(self.user).get(f'/api/v1/account/?user_id={other.pk}')
        self.assertEqual(status.data['state'], 'ACTIVE')
        for data in ({}, {'reason': 'leaving'}, {'reason': ' ', 'pause_offered': True},
                     {'reason': 'x' * 1001, 'pause_offered': True}, {'reason': 'leaving', 'pause_offered': 'true'}):
            with self.subTest(data=data):
                self.assertEqual(self.request(data=data).status_code, 400)
        self.assertFalse(AccountLifecycle.objects.exists())

    def test_pause_revokes_sessions_but_preserves_canonical_login_and_explicit_resume(self):
        token = RefreshToken.for_user(self.user)
        session = Session.objects.create(session_key='a' * 32, expire_date=timezone.now() + timedelta(days=1),
            session_data=SessionStore().encode({'_auth_user_id': str(self.user.pk)}))
        response = client_for(self.user).post('/api/v1/account/', {'action': 'pause'}, format='json')
        self.assertEqual(response.data['state'], 'PAUSED')
        self.user.refresh_from_db()
        self.assertTrue(self.user.is_active)
        self.assertTrue(self.user.check_password('test-pass'))
        self.assertFalse(current_account_can_participate(self.user.pk))
        self.assertFalse(Session.objects.filter(pk=session.pk).exists())
        stale = APIClient().get('/api/v1/users/me/', HTTP_AUTHORIZATION=f'Bearer {token.access_token}')
        self.assertEqual(stale.status_code, 401)
        login = APIClient().post('/api/v1/users/login/', {'email': self.user.email, 'password': 'test-pass'}, format='json')
        self.assertEqual(login.status_code, 200, login.data)
        self.assertEqual(AccountLifecycle.objects.get(user=self.user).state, 'PAUSED')
        resumed = client_for(self.user).post('/api/v1/account/', {'action': 'resume'}, format='json')
        self.assertEqual(resumed.data['state'], 'ACTIVE')
        self.assertTrue(current_account_can_participate(self.user.pk))
        self.lifecycle_services.revoke_calendars.assert_called_once()

    @override_settings(APP_TWO_FACTOR_ENROLLMENT_ENABLED=True)
    def test_pause_does_not_bypass_existing_two_factor_or_allow_anonymous_resume(self):
        owner, _ = make_owner_with_pharmacy()
        owner.is_otp_verified = True
        owner.save(update_fields=['is_otp_verified'])
        UserTwoFactor.objects.create(user=owner, email_confirmed=True)
        change_account_state(owner, 'pause')
        login = APIClient().post('/api/v1/users/login/', {'email': owner.email, 'password': 'test-pass'}, format='json')
        self.assertEqual((login.status_code, login.data['code']), (401, 'two_factor_required'))
        self.assertEqual(APIClient().post('/api/v1/account/', {'action': 'resume'}, format='json').status_code, 401)

    def test_exact_thirty_day_boundary_preserves_financial_record_and_anonymized_subject(self):
        invoice = Invoice.objects.create(user=self.user, issuer_first_name='Legal issuer', issuer_email=self.user.email,
                                         total=100, status='paid', source_snapshot={'required': 'immutable terms'})
        response = self.request()
        self.assertEqual(response.status_code, 202, response.data)
        lifecycle = AccountLifecycle.objects.get(user=self.user)
        self.assertEqual(lifecycle.deletion_due_at - lifecycle.requested_at, timedelta(days=30))
        self.assertFalse(finalize_account_deletion(self.user.pk, now=lifecycle.deletion_due_at - timedelta(microseconds=1)))
        self.assertTrue(User.objects.get(pk=self.user.pk).is_active)
        self.assertTrue(finalize_account_deletion(self.user.pk, now=lifecycle.deletion_due_at))
        self.user.refresh_from_db(); self.profile.refresh_from_db(); invoice.refresh_from_db()
        self.assertFalse(self.user.is_active)
        self.assertFalse(self.user.has_usable_password())
        self.assertEqual(self.user.email, f'deleted+{self.user.pk}@chemisttasker.invalid')
        self.assertIsNone(self.profile.street_address)
        self.assertEqual((invoice.issuer_first_name, invoice.total, invoice.source_snapshot), ('Legal issuer', 100, {'required': 'immutable terms'}))
        self.assertEqual(invoice.user_id, self.user.pk)
        self.lifecycle_services.preserve_financial_records.assert_called_once()
        self.assertFalse(finalize_account_deletion(self.user.pk, now=lifecycle.deletion_due_at))
        self.assertEqual(AccountLifecycle.objects.get(user=self.user).reason, '')
        with self.assertRaises(ProtectedError):
            self.user.delete()

    def test_confirmed_posted_bookings_block_scheduling_with_canonical_cancellation_path(self):
        self.lifecycle_services.booking_obligations.return_value = [{'kind': 'BOOKING', 'assignment_id': 4, 'shift_id': 8, 'pharmacy_id': 3}]
        response = self.request()
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(response.data['code'], 'account_bookings_outstanding')
        self.assertEqual(response.data['cancellation_path'], '/dashboard/booking-cancellations')
        self.assertFalse(AccountLifecycle.objects.exists())
        self.lifecycle_services.close_account_intents.assert_not_called()
        self.lifecycle_services.revoke_calendars.assert_not_called()

    def test_internal_roster_is_informational_and_preserved_after_anonymization(self):
        owner, pharmacy = make_owner_with_pharmacy()
        shift, _, assignment = make_assignment(pharmacy, owner, self.user)
        self.lifecycle_services.booking_obligations.return_value = [{'kind': 'INTERNAL_ROSTER', 'assignment_id': assignment.pk, 'shift_id': shift.pk, 'pharmacy_id': pharmacy.pk}]
        self.assertEqual(self.request().status_code, 202)
        lifecycle = AccountLifecycle.objects.get(user=self.user)
        self.assertTrue(finalize_account_deletion(self.user.pk, now=lifecycle.deletion_due_at))
        assignment.refresh_from_db()
        self.assertEqual(assignment.user_id, self.user.pk)
        self.assertIsNone(assignment.cover_released_at)

    def test_late_obligation_blocks_finalization_without_destroying_history(self):
        self.request()
        lifecycle = AccountLifecycle.objects.get(user=self.user)
        self.lifecycle_services.booking_obligations.return_value = [{'kind': 'BOOKING'}]
        self.assertFalse(finalize_account_deletion(self.user.pk, now=lifecycle.deletion_due_at))
        self.lifecycle_services.preserve_financial_records.assert_not_called()
        self.assertIsNone(User.objects.get(pk=self.user.pk).deleted_at)

    def test_interrupted_intent_cleanup_is_durable_recoverable_and_does_not_reset_wait(self):
        self.lifecycle_services.close_account_intents.side_effect = RuntimeError('synthetic transient failure')
        response = self.request()
        self.assertEqual((response.status_code, response.data['state'], response.data['cleanup_pending']), (202, 'DELETION_PENDING', True))
        lifecycle = AccountLifecycle.objects.get(user=self.user)
        due = lifecycle.deletion_due_at
        self.assertIsNone(lifecycle.intents_closed_at)
        self.assertFalse(current_account_can_participate(self.user.pk))
        self.lifecycle_services.close_account_intents.side_effect = None
        retry = client_for(self.user).post('/api/v1/account/', {'action': 'retry_cleanup'}, format='json')
        self.assertEqual(retry.status_code, 200, retry.data)
        self.assertFalse(retry.data['cleanup_pending'])
        lifecycle.refresh_from_db()
        self.assertEqual(lifecycle.deletion_due_at, due)
        self.assertEqual(AccountLifecycleAction.objects.filter(action='REQUEST_DELETION').count(), 1)

    def test_request_replay_and_cancel_fence_old_cleanup_generation(self):
        self.request(); before = AccountLifecycle.objects.get(user=self.user)
        self.assertEqual(self.request().status_code, 202)
        self.assertEqual(AccountLifecycle.objects.get(user=self.user).deletion_due_at, before.deletion_due_at)
        self.assertEqual(AccountLifecycleAction.objects.count(), 1)
        response = client_for(self.user).post('/api/v1/account/', {'action': 'cancel_deletion'}, format='json')
        self.assertEqual(response.data['state'], 'ACTIVE')
        self.lifecycle_services.close_account_intents.reset_mock()
        self.assertTrue(close_pending_account_intents(self.user.pk, before.request_id))
        self.lifecycle_services.close_account_intents.assert_not_called()
        self.assertFalse(finalize_account_deletion(self.user.pk, now=before.deletion_due_at))

    def test_failed_financial_preservation_rolls_back_all_erasure_and_retries(self):
        self.request(); lifecycle = AccountLifecycle.objects.get(user=self.user)
        self.lifecycle_services.preserve_financial_records.side_effect = RuntimeError('snapshot temporarily unavailable')
        with self.assertRaises(RuntimeError):
            finalize_account_deletion(self.user.pk, now=lifecycle.deletion_due_at)
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.short_bio, 'Private bio')
        self.assertIsNone(User.objects.get(pk=self.user.pk).deleted_at)
        self.lifecycle_services.preserve_financial_records.side_effect = None
        self.assertEqual(process_due_account_deletions(now=lifecycle.deletion_due_at), 1)

    def test_storage_failures_keep_encrypted_intents_and_later_erase_only_own_personal_files(self):
        self.profile.resume.save('private-cv.pdf', ContentFile(b'synthetic cv'), save=True)
        self.profile.government_id.save('private-id.pdf', ContentFile(b'synthetic id'), save=True)
        self.profile.indemnity_certificate.save('required-proof.pdf', ContentFile(b'synthetic required proof'), save=True)
        cv, identity, proof = self.profile.resume.name, self.profile.government_id.name, self.profile.indemnity_certificate.name
        self.request(); lifecycle = AccountLifecycle.objects.get(user=self.user)
        with mock.patch.object(default_storage, 'delete', side_effect=OSError('storage offline')), self.captureOnCommitCallbacks(execute=True):
            self.assertTrue(finalize_account_deletion(self.user.pk, now=lifecycle.deletion_due_at))
        self.assertTrue(ProfileFileErasureJob.objects.exists())
        self.assertTrue(GovIdDeletionJob.objects.exists())
        self.profile.refresh_from_db()
        self.assertFalse(self.profile.resume)
        self.assertFalse(self.profile.government_id)
        self.assertEqual(self.profile.indemnity_certificate.name, proof)
        with connection.cursor() as cursor:
            cursor.execute('SELECT storage_name FROM client_profile_profilefileerasurejob')
            raw = cursor.fetchone()[0]
        self.assertTrue(raw.startswith('enc1$'))
        self.assertNotIn(cv, raw)
        for pk in list(ProfileFileErasureJob.objects.values_list('pk', flat=True)):
            self.assertTrue(process_profile_file_erasure(pk))
        for pk in list(GovIdDeletionJob.objects.values_list('pk', flat=True)):
            self.assertTrue(process_gov_id_deletion_job(pk))
        self.assertFalse(default_storage.exists(cv)); self.assertFalse(default_storage.exists(identity))
        self.assertTrue(default_storage.exists(proof))

    def test_aliased_personal_file_is_not_deleted_while_another_profile_references_it(self):
        self.profile.resume.save('aliased-cv.pdf', ContentFile(b'synthetic shared CV'), save=True)
        name = self.profile.resume.name
        other = PharmacistOnboarding.objects.create(user=make_user('PHARMACIST'), resume=name)
        self.request(); lifecycle = AccountLifecycle.objects.get(user=self.user)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertTrue(finalize_account_deletion(self.user.pk, now=lifecycle.deletion_due_at))
        job = ProfileFileErasureJob.objects.get()
        self.assertTrue(default_storage.exists(name))
        self.assertFalse(process_profile_file_erasure(job.pk))
        other.resume = None; other.save(update_fields=['resume'])
        self.assertTrue(process_profile_file_erasure(job.pk))
        self.assertFalse(default_storage.exists(name))

    def test_failed_feature_erasure_rolls_back_queued_files_and_personal_fields(self):
        from onboarding.services.account_erasure import erase_profile_personal_data
        self.profile.resume.save('rollback-cv.pdf', ContentFile(b'synthetic CV'), save=True)
        name = self.profile.resume.name
        self.request(); lifecycle = AccountLifecycle.objects.get(user=self.user)
        def interrupted(user):
            erase_profile_personal_data(user)
            raise RuntimeError('synthetic interruption')
        with mock.patch('users.lifecycle_port._services', replace(self.lifecycle_services, erase_feature_data=interrupted)):
            with self.captureOnCommitCallbacks(execute=True), self.assertRaises(RuntimeError):
                finalize_account_deletion(self.user.pk, now=lifecycle.deletion_due_at)
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.resume.name, name)
        self.assertEqual(self.profile.short_bio, 'Private bio')
        self.assertFalse(ProfileFileErasureJob.objects.exists())
        self.assertTrue(default_storage.exists(name))

    def test_session_revocation_failure_never_acknowledges_a_pause(self):
        with mock.patch('users.lifecycle._revoke_user_sessions', side_effect=RuntimeError('synthetic database fault')):
            with self.assertRaises(RuntimeError): change_account_state(self.user, 'pause')
        self.assertFalse(AccountLifecycle.objects.exists())
        self.assertTrue(current_account_can_participate(self.user.pk))

    def test_permanent_history_contains_no_reason_text_and_cannot_be_changed(self):
        self.request(data={'reason': 'PRIVATE explanation', 'pause_offered': True})
        action = AccountLifecycleAction.objects.get()
        self.assertEqual((action.actor_reference, action.reason_code), (self.user.pk, 'SELF_REQUEST'))
        self.assertNotIn('PRIVATE', str(action.__dict__))
        for mutation in (lambda: action.delete(), lambda: action.save(),
                         lambda: AccountLifecycleAction.objects.all().delete(),
                         lambda: AccountLifecycleAction.objects.all().update(action='ALTERED')):
            with self.assertRaises(ValueError): mutation()

    def test_unconfigured_or_ambiguous_booking_contract_fails_closed(self):
        with mock.patch('users.lifecycle_port._services', AccountLifecycleServices()):
            self.assertEqual(self.request().status_code, 503)
        self.lifecycle_services.booking_obligations.return_value = [{'kind': 'UNKNOWN'}]
        self.assertEqual(self.request().status_code, 503)
        self.assertFalse(AccountLifecycle.objects.exists())

    def test_stale_authenticated_profile_update_cannot_restore_erased_data(self):
        self.request(); lifecycle = AccountLifecycle.objects.get(user=self.user)
        self.assertTrue(finalize_account_deletion(self.user.pk, now=lifecycle.deletion_due_at))
        response = client_for(self.user).patch('/api/v1/pharmacist/onboarding/me/', {'tab': 'profile', 'short_bio': 'restore secret'}, format='json')
        self.assertEqual(response.status_code, 403)
        self.profile.refresh_from_db()
        self.assertIsNone(self.profile.short_bio)


@override_settings(STORAGES=STORAGES, AXES_ENABLED=False)
class AccountLifecycleParticipationTests(LifecycleTestBindings, TestCase):
    def test_pause_hides_both_modern_and_legacy_talent_and_cannot_be_bypassed_with_mine(self):
        from onboarding.models import ExplorerOnboarding
        from talent.models import ExplorerPost
        user = make_user('EXPLORER')
        profile = ExplorerOnboarding.objects.create(user=user)
        modern = ExplorerPost.objects.create(author_user=user, headline='Modern private account')
        legacy = ExplorerPost.objects.create(explorer_profile=profile, headline='Legacy private account')
        other = make_user('EXPLORER')
        visible = ExplorerPost.objects.create(author_user=other, headline='Current available account')
        for state in ('PAUSED', 'DELETION_PENDING'):
            AccountLifecycle.objects.update_or_create(user=user, defaults={'state': state})
            for actor, path in ((None, 'public-feed/'), (other, 'feed/'), (user, 'public-feed/')):
                response = client_for(actor).get('/api/v1/explorer-posts/' + path, {'mine': 'true'})
                self.assertEqual(response.status_code, 200, response.data)
                self.assertEqual([row['id'] for row in response.data['results']], [visible.pk])
            own = client_for(user).get('/api/v1/explorer-posts/', {'mine': 'true'})
            self.assertEqual({row['id'] for row in own.data['results']}, {modern.pk, legacy.pk})
            self.assertEqual(client_for(user).post('/api/v1/explorer-posts/', {'headline': 'Cannot republish'}, format='json').status_code, 403)
        change_account_state(user, 'cancel_deletion')
        restored = client_for().get('/api/v1/explorer-posts/public-feed/').data['results']
        self.assertEqual({row['id'] for row in restored}, {modern.pk, legacy.pk, visible.pk})

    def test_paused_explorer_cannot_accept_upgrade_and_paused_manager_cannot_read_connected_cv(self):
        from memberships.explorer_upgrade import ExplorerUpgradeConsent
        from memberships.models import Membership
        from memberships.serializers import MembershipSerializer
        from onboarding.models import ExplorerOnboarding, OtherStaffOnboarding
        owner, pharmacy = make_owner_with_pharmacy()
        explorer = make_user('EXPLORER')
        ExplorerOnboarding.objects.create(user=explorer, resume='cv/synthetic.pdf')
        response = client_for(owner).post('/api/v1/memberships/', {'pharmacy': pharmacy.pk, 'email': explorer.email, 'role': 'ASSISTANT', 'employment_type': 'CASUAL'}, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        member = Membership.objects.get(user=explorer, pharmacy=pharmacy)
        receipt = ExplorerUpgradeConsent.objects.get(membership=member)
        payload = {'accept_upgrade': True, 'upgrade_consent_token': str(receipt.token)}
        change_account_state(explorer, 'pause')
        self.assertEqual(client_for(explorer).post(f'/api/v1/my-memberships/{member.pk}/accept/', payload, format='json').status_code, 403)
        self.assertFalse(OtherStaffOnboarding.objects.filter(user=explorer).exists())
        change_account_state(explorer, 'resume')
        change_account_state(owner, 'pause')
        self.assertEqual(client_for(explorer).post(f'/api/v1/my-memberships/{member.pk}/accept/', payload, format='json').status_code, 403)
        change_account_state(owner, 'resume')
        self.assertEqual(client_for(explorer).post(f'/api/v1/my-memberships/{member.pk}/accept/', payload, format='json').status_code, 200)
        member.refresh_from_db()
        request = SimpleNamespace(user=owner, build_absolute_uri=lambda url: f'https://example.test{url}')
        self.assertIsNotNone(MembershipSerializer(member, context={'request': request}).data['explorer_connection'])
        change_account_state(owner, 'pause')
        self.assertIsNone(MembershipSerializer(member, context={'request': request}).data['explorer_connection'])
        another = make_user('EXPLORER')
        denied = client_for(owner).post('/api/v1/memberships/', {'pharmacy': pharmacy.pk, 'email': another.email, 'role': 'ASSISTANT', 'employment_type': 'CASUAL'}, format='json')
        self.assertEqual(denied.status_code, 400, denied.data)
        self.assertFalse(Membership.objects.filter(user=another).exists())

    def test_signed_referee_submission_is_revoked_when_candidate_pauses_or_requests_deletion(self):
        from onboarding.models import RefereeResponse
        user = make_user('PHARMACIST')
        profile = PharmacistOnboarding.objects.create(user=user, referee1_email='synthetic@example.test',
                                                      referee1_last_sent=timezone.now())
        token = TimestampSigner().sign(f'pharmacistonboarding:{profile.pk}:1')
        for state in ('PAUSED', 'DELETION_PENDING'):
            AccountLifecycle.objects.update_or_create(user=user, defaults={'state': state})
            for path, body in ((f'onboarding/submit-reference/{token}/', {'would_rehire': 'Yes'}), (f'onboarding/referee-reject/{token}/', {})):
                response = APIClient().post('/api/v1/' + path, body, format='json')
                self.assertEqual(response.status_code, 403, response.data)
            self.assertFalse(RefereeResponse.objects.exists())
            profile.refresh_from_db(); self.assertFalse(profile.referee1_rejected)
        change_account_state(user, 'cancel_deletion')
        response = APIClient().post(f'/api/v1/onboarding/submit-reference/{token}/', {'would_rehire': 'Yes'}, format='json')
        self.assertEqual(response.status_code, 201, response.data)

    def test_paused_account_cannot_use_current_shared_link_even_with_manager_rights(self):
        from datetime import date, time
        from shifts.models import Shift, ShiftSlot
        owner, pharmacy = make_owner_with_pharmacy()
        from organizations.proprietor_test_support import verified_publication_proprietor
        verified_publication_proprietor(pharmacy, owner)
        shift = Shift.objects.create(pharmacy=pharmacy, created_by=owner, role_needed='PHARMACIST', employment_type='LOCUM', visibility='PLATFORM')
        ShiftSlot.objects.create(shift=shift, date=date.today() + timedelta(days=5), start_time=time(9), end_time=time(17))
        path = f'/api/v1/view-shared-shift/?token={shift.share_token}'
        self.assertEqual(client_for(owner).get(path).status_code, 200)
        change_account_state(owner, 'pause')
        self.assertEqual(client_for(owner).get(path).status_code, 404)
        self.assertEqual(APIClient().get(path).status_code, 200)


@override_settings(STORAGES=STORAGES, AXES_ENABLED=False)
class AccountLifecycleConcurrencyTests(LifecycleTestBindings, TransactionTestCase):
    def setUp(self):
        super().setUp()
        if connection.vendor != 'postgresql': self.skipTest('Requires real PostgreSQL row locks.')
        self.user = make_user('PHARMACIST', is_otp_verified=True)
        self.profile = PharmacistOnboarding.objects.create(user=self.user, short_bio='Original')

    def test_simultaneous_requests_create_one_waiting_period_and_one_history_event(self):
        barrier = Barrier(2)
        def request():
            close_old_connections()
            try:
                actor = User.objects.get(pk=self.user.pk)
                barrier.wait(5)
                return client_for(actor).delete('/api/v1/account/', REQUEST, format='json').status_code
            finally: close_old_connections()
        with ThreadPoolExecutor(max_workers=2) as pool:
            statuses = list(pool.map(lambda _: request(), range(2)))
        self.assertEqual(statuses, [202, 202])
        self.assertEqual(AccountLifecycle.objects.count(), 1)
        self.assertEqual(AccountLifecycleAction.objects.filter(action='REQUEST_DELETION').count(), 1)

    def test_final_erasure_serializes_with_a_previously_authenticated_profile_write(self):
        response = client_for(self.user).delete('/api/v1/account/', REQUEST, format='json')
        self.assertEqual(response.status_code, 202)
        due = AccountLifecycle.objects.get(user=self.user).deletion_due_at
        locked, release = Event(), Event()
        def preserve(_user):
            locked.set()
            if not release.wait(5): raise AssertionError('Erasure lock was not released.')
        self.lifecycle_services.preserve_financial_records.side_effect = preserve
        def erase():
            close_old_connections()
            try: return finalize_account_deletion(self.user.pk, now=due)
            finally: close_old_connections()
        def edit():
            close_old_connections()
            try: return client_for(self.user).patch('/api/v1/pharmacist/onboarding/me/', {'tab': 'profile', 'short_bio': 'stale secret'}, format='json').status_code
            finally: close_old_connections()
        with ThreadPoolExecutor(max_workers=2) as pool:
            deletion = pool.submit(erase)
            self.assertTrue(locked.wait(5))
            update = pool.submit(edit)
            release.set()
            self.assertTrue(deletion.result(8))
            self.assertEqual(update.result(8), 403)
        self.profile.refresh_from_db()
        self.assertIsNone(self.profile.short_bio)
