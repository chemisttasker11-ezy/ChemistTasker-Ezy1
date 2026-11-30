"""Independent referee capability and recipient-lock regression controls.

HTTP tests exercise the registered anonymous and account routes. Contention
tests use separate PostgreSQL connections, actual identity locks and actual
domain cleanup; only external delivery/reminder boundaries are replaced.
"""
from concurrent.futures import ThreadPoolExecutor
from queue import Queue
from threading import Barrier, Event
from time import monotonic, sleep
from unittest import skipUnless
from unittest.mock import patch

from django.core.signing import TimestampSigner
from django.db import close_old_connections, connection, transaction, OperationalError
from django.test import TestCase, TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from client_profile.characterization_support import BASE, client_for, make_user
from onboarding.models import OtherStaffOnboarding, PharmacistOnboarding, RefereeResponse
from onboarding.referee_delivery import deliver_current_referee_message
from onboarding.referee_models import RefereeRequest
from onboarding.referee_requests import issue_request, request_token
from onboarding.services.referees import erase_account_reference_requests
from users.models import AccountLifecycle


class RecipientFixture:
    def setUp(self):
        super().setUp()
        for target in (
            'notifications.alerts.queue_alert_email',
            'notifications.alerts.deliver_created_notification',
            'onboarding.referee_requests.cancel_referee_reminder',
            'onboarding.tasks.deliver_referee_message.delay',
        ):
            mocker = patch(target)
            mocker.start()
            self.addCleanup(mocker.stop)
        self.candidate = make_user('PHARMACIST', is_otp_verified=True)
        self.referee = make_user('OTHER_STAFF', is_otp_verified=True)
        self.profile = PharmacistOnboarding.objects.create(user=self.candidate,
            referee1_name='Synthetic referee', referee1_email=self.referee.email,
            referee1_relation='Former manager', referee1_workplace='Synthetic pharmacy',
            referee1_last_sent=timezone.now())
        self.invitation = issue_request(self.profile, 1)
        self.token = request_token(self.invitation)

    def url(self, *, token=None, reject=False):
        action = 'referee-reject' if reject else 'submit-reference'
        return f'{BASE}onboarding/{action}/{token or self.token}/'

    def blocked(self, token=None):
        endpoint = self.url(token=token)
        self.assertEqual(client_for().get(endpoint).status_code, 403)
        self.assertEqual(client_for().post(endpoint, {'would_rehire': 'yes'}, format='json').status_code, 403)
        self.assertEqual(client_for().post(self.url(token=token, reject=True), {}, format='json').status_code, 403)
        self.assertFalse(RefereeResponse.objects.exists())

    def lifecycle(self, state):
        return AccountLifecycle.objects.update_or_create(user=self.referee, defaults={'state': state})[0]

    def legacy_token(self):
        self.invitation.delete()
        return TimestampSigner().sign(f'pharmacistonboarding:{self.profile.pk}:1')

    def unbound_external_request(self):
        self.invitation.delete()
        self.profile.referee1_email = 'external-recipient@example.test'
        self.profile.save(update_fields=['referee1_email'])
        self.invitation = issue_request(self.profile, 1)
        self.token = request_token(self.invitation)
        self.assertIsNone(self.invitation.referee_id)


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class RefereeRecipientCapabilityTests(RecipientFixture, TestCase):
    def test_delivered_signed_capability_is_revoked_by_bound_recipient_email_change(self):
        self.referee.email = 'changed-recipient@example.test'
        self.referee.save(update_fields=['email'])
        self.blocked()
        self.assertEqual(client_for(self.referee).get(self.url(token=self.invitation.pk)).status_code, 403)

    def test_a_new_owner_of_the_old_email_does_not_inherit_a_bound_capability(self):
        original_email = self.referee.email
        self.referee.email = 'moved-recipient@example.test'
        self.referee.save(update_fields=['email'])
        new_holder = type(self.referee).objects.create_user(email=original_email,
            password='test-pass', role='OTHER_STAFF', is_otp_verified=True)
        self.blocked()
        self.assertEqual(client_for(new_holder).get(self.url(token=self.invitation.pk)).status_code, 403)

    def test_signed_capability_honors_every_nonparticipating_recipient_state(self):
        for state in ('PAUSED', 'DELETION_PENDING', 'DELETED'):
            with self.subTest(state=state):
                self.lifecycle(state)
                self.blocked()
        self.lifecycle('ACTIVE')
        self.referee.is_active = False
        self.referee.save(update_fields=['is_active'])
        self.blocked()

    def test_new_invitation_cannot_treat_inactive_account_as_an_external_email(self):
        self.invitation.delete()
        self.referee.is_active = False
        self.referee.save(update_fields=['is_active'])
        with self.assertRaises(ValidationError):
            issue_request(self.profile, 1)
        self.assertFalse(RefereeRequest.objects.exists())

    def test_resending_existing_invitation_requires_current_recipient_admission(self):
        self.lifecycle('PAUSED')
        with self.assertRaises(ValidationError):
            issue_request(self.profile, 1)
        self.lifecycle('ACTIVE')
        self.assertEqual(issue_request(self.profile, 1).pk, self.invitation.pk)
        self.assertEqual(RefereeRequest.objects.count(), 1)

    def test_explicit_resend_rotates_the_invitation_after_recipient_identity_changes(self):
        email = self.referee.email
        self.referee.email = 'former-referee-address@example.test'
        self.referee.save(update_fields=['email'])
        replacement_holder = type(self.referee).objects.create_user(email=email, password='test-pass',
            role='OTHER_STAFF', is_otp_verified=True)
        fresh = issue_request(self.profile, 1)
        self.assertNotEqual(fresh.pk, self.invitation.pk)
        self.assertEqual(fresh.referee_id, replacement_holder.pk)
        self.invitation.refresh_from_db()
        self.assertEqual(self.invitation.state, 'REVOKED')
        self.blocked()
        self.assertEqual(client_for(replacement_holder).get(self.url(token=fresh.pk)).status_code, 200)

    def test_pre_signup_invitation_resolves_current_account_lifecycle(self):
        RefereeRequest.objects.filter(pk=self.invitation.pk).update(referee=None)
        for state in ('PAUSED', 'DELETION_PENDING'):
            with self.subTest(state=state):
                self.lifecycle(state)
                self.blocked()

    def test_legacy_signed_invitation_honors_current_recipient_lifecycle(self):
        token = self.legacy_token()
        self.assertEqual(client_for().get(self.url(token=token)).status_code, 200)
        for state in ('PAUSED', 'DELETION_PENDING'):
            with self.subTest(state=state):
                self.lifecycle(state)
                self.blocked(token)

    def test_current_unbound_recipient_and_external_email_capabilities_remain_usable(self):
        RefereeRequest.objects.filter(pk=self.invitation.pk).update(referee=None)
        self.assertEqual(client_for().get(self.url()).status_code, 200)
        self.unbound_external_request()
        self.assertEqual(client_for().get(self.url()).status_code, 200)
        response = client_for().post(self.url(), {'would_rehire': 'yes'}, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(RefereeResponse.objects.count(), 1)


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
@skipUnless(connection.vendor == 'postgresql', 'Requires PostgreSQL row-lock contention')
class RefereeRecipientConcurrencyTests(RecipientFixture, TransactionTestCase):
    def locked_request(self, entered, operation):
        close_old_connections()
        def observe(execute, sql, params, many, context):
            if f'FROM "{type(self.referee)._meta.db_table}"' in sql and 'FOR UPDATE' in sql:
                entered.set()
            return execute(sql, params, many, context)
        try:
            with connection.execute_wrapper(observe):
                return operation()
        finally:
            close_old_connections()

    def submit(self):
        response = client_for().post(self.url(), {'would_rehire': 'yes'}, format='json')
        return response.status_code

    def test_recipient_pause_committed_while_submission_waits_is_rechecked(self):
        entered = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                type(self.referee).objects.select_for_update().get(pk=self.referee.pk)
                future = pool.submit(self.locked_request, entered, self.submit)
                self.assertTrue(entered.wait(10))
                self.assertFalse(future.done())
                self.lifecycle('PAUSED')
            self.assertEqual(future.result(timeout=15), 403)
        self.assertFalse(RefereeResponse.objects.exists())

    def test_an_unbound_email_holder_changed_during_identity_lock_is_not_followed(self):
        RefereeRequest.objects.filter(pk=self.invitation.pk).update(referee=None)
        email, entered = self.referee.email, Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                type(self.candidate).objects.select_for_update().get(pk=self.candidate.pk)
                future = pool.submit(self.locked_request, entered, self.submit)
                self.assertTrue(entered.wait(10))
                self.assertFalse(future.done())
                self.referee.email = 'moved-during-request@example.test'
                self.referee.save(update_fields=['email'])
                type(self.referee).objects.create_user(email=email, password='test-pass',
                    role='OTHER_STAFF', is_otp_verified=True)
            self.assertEqual(future.result(timeout=15), 403)
        self.assertFalse(RefereeResponse.objects.exists())

    def test_account_created_and_paused_while_unbound_submission_waits_is_not_missed(self):
        self.unbound_external_request()
        entered = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                type(self.candidate).objects.select_for_update().get(pk=self.candidate.pk)
                future = pool.submit(self.locked_request, entered, self.submit)
                self.assertTrue(entered.wait(10))
                self.assertFalse(future.done())
                registered = type(self.referee).objects.create_user(email=self.profile.referee1_email,
                    password='test-pass', role='OTHER_STAFF', is_otp_verified=True)
                AccountLifecycle.objects.create(user=registered, state='PAUSED')
            self.assertEqual(future.result(timeout=15), 403)
        self.assertFalse(RefereeResponse.objects.exists())

    def test_deletion_committed_while_private_email_waits_prevents_delivery_and_allows_cleanup(self):
        entered = Event()
        with patch('onboarding.referee_delivery.send_email_now') as smtp, ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                referee = type(self.referee).objects.select_for_update().get(pk=self.referee.pk)
                future = pool.submit(self.locked_request, entered,
                    lambda: deliver_current_referee_message(str(self.invitation.pk)))
                self.assertTrue(entered.wait(10))
                self.assertFalse(future.done())
                self.lifecycle('DELETION_PENDING')
                try:
                    with transaction.atomic():
                        erase_account_reference_requests(referee)
                except OperationalError as error:
                    if getattr(error.__cause__, 'sqlstate', None) != '55P03':
                        raise
            future.result(timeout=15)
            smtp.assert_not_called()
        with transaction.atomic():
            referee = type(self.referee).objects.select_for_update().get(pk=self.referee.pk)
            erase_account_reference_requests(referee)
        self.invitation.refresh_from_db()
        self.assertEqual((self.invitation.state, self.invitation.recipient_email), ('REVOKED', ''))

    def test_issue_never_waits_for_recipient_while_holding_outer_candidate_mutex(self):
        self.invitation.delete()
        def issue():
            close_old_connections()
            try:
                try:
                    issue_request(self.profile, 1)
                    return 'issued'
                except ValidationError:
                    return 'retryable'
            finally:
                close_old_connections()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                type(self.referee).objects.select_for_update().get(pk=self.referee.pk)
                self.assertEqual(pool.submit(issue).result(timeout=10), 'retryable')
        self.assertFalse(RefereeRequest.objects.exists())

    def test_reciprocal_account_erasures_serialize_request_rows_without_deadlock(self):
        other_profile = OtherStaffOnboarding.objects.create(user=self.referee,
            referee1_name='Other synthetic referee', referee1_email=self.candidate.email,
            referee1_relation='Former colleague', referee1_workplace='Synthetic pharmacy')
        issue_request(other_profile, 1)
        first_request = RefereeRequest.objects.order_by('pk').first()
        pids, identities_held = Queue(), Barrier(2)

        def erase(user_id):
            close_old_connections()
            try:
                with transaction.atomic():
                    user = type(self.candidate).objects.select_for_update().get(pk=user_id)
                    with connection.cursor() as cursor:
                        cursor.execute('SELECT pg_backend_pid()')
                        pids.put(cursor.fetchone()[0])
                    identities_held.wait(timeout=10)
                    erase_account_reference_requests(user)
                return 'erased'
            except OperationalError as error:
                # Cleanup that needs another candidate's identity must defer
                # rather than wait in reverse User order. A deadlock is not a
                # safe deferral: only lock-not-available is an accepted retry.
                if getattr(error.__cause__, 'sqlstate', None) != '55P03':
                    raise
                return 'deferred'
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as pool:
            with transaction.atomic():
                RefereeRequest.objects.select_for_update().get(pk=first_request.pk)
                futures = [pool.submit(erase, user_id) for user_id in (self.candidate.pk, self.referee.pk)]
                workers = [pids.get(timeout=10), pids.get(timeout=10)]
                # Holding the first Request forces both erasers to contend.
                # Inspect real backend waits instead of relying on timing.
                deadline, waiting_or_deferred = monotonic() + 10, 0
                while waiting_or_deferred != 2 and monotonic() < deadline:
                    with connection.cursor() as cursor:
                        cursor.execute('SELECT pg_stat_clear_snapshot()')
                        cursor.execute("SELECT count(*) FROM pg_stat_activity WHERE pid IN (%s, %s) AND wait_event_type='Lock'", workers)
                        waiting = cursor.fetchone()[0]
                    deferred = sum(future.done() for future in futures)
                    waiting_or_deferred = waiting + deferred
                    if waiting_or_deferred != 2:
                        sleep(.01)
                self.assertEqual(waiting_or_deferred, 2)
            outcomes = [future.result(timeout=15) for future in futures]
            self.assertTrue(all(result in ('erased', 'deferred') for result in outcomes), outcomes)
        # Any contended cleanup must be retryable after its transaction rolls
        # back; no half-erased reference state is treated as completion.
        for user_id in (self.candidate.pk, self.referee.pk):
            with transaction.atomic():
                user = type(self.candidate).objects.select_for_update().get(pk=user_id)
                erase_account_reference_requests(user)
        self.assertFalse(RefereeRequest.objects.exists())
        self.assertFalse(RefereeResponse.objects.exists())
