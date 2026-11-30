"""Actual OTP/CSRF profile writes cannot restore personal data after erasure."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest import skipUnless

from django.db import close_old_connections, connection, connections, transaction
from django.test import Client, TestCase, TransactionTestCase
from django.urls import reverse
from django.utils import timezone
from django_otp import DEVICE_ID_SESSION_KEY
from django_otp.plugins.otp_totp.models import TOTPDevice

from client_profile.characterization_support import make_user
from onboarding.models import OtherStaffOnboarding
from support.models import DomainAction
from users.lifecycle import finalize_account_deletion
from users.models import AccountLifecycle, User
from users.test_lifecycle_support import LifecycleTestBindings


class ProfileAdministrationFixture(LifecycleTestBindings):
    def setUp(self):
        super().setUp()
        self.staff = make_user('OWNER', is_staff=True, is_superuser=True)
        self.subject = make_user('OTHER_STAFF')
        self.target = make_user('OTHER_STAFF')
        self.profile = OtherStaffOnboarding.objects.create(
            user=self.subject, role_type='ASSISTANT', short_bio='Original private biography')
        self.url = reverse('otpadmin:client_profile_otherstaffonboarding_change', args=[self.profile.pk])
        self.client = Client(enforce_csrf_checks=True)
        self.client.force_login(self.staff, backend='django.contrib.auth.backends.ModelBackend')
        device = TOTPDevice.objects.create(user=self.staff, name='Administration', confirmed=True)
        session = self.client.session
        session[DEVICE_ID_SESSION_KEY] = device.persistent_id
        session.save()
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 200)
        self.data = {
            'user': self.subject.pk, 'role_type': 'ASSISTANT', 'skills': '[]',
            'skill_certificates': '{}', 'short_bio': 'Reviewed private biography',
            'history_reason': 'SUPPORT_CORRECTION',
            'history_version': response.context['adminform'].form.initial['history_version'],
            'csrfmiddlewaretoken': self.client.cookies['csrftoken'].value, '_save': 'Save',
        }

    def erase_target(self):
        now = timezone.now()
        AccountLifecycle.objects.create(user=self.target, state='DELETION_PENDING',
            requested_at=now, deletion_due_at=now, intents_closed_at=now)
        self.assertTrue(finalize_account_deletion(self.target.pk, now=now))


class ProfileAdministrationContractTests(ProfileAdministrationFixture, TestCase):
    def test_live_profile_correction_still_records_minimal_reasoned_history(self):
        response = self.client.post(self.url, self.data)
        self.assertEqual(response.status_code, 302,
            response.context['adminform'].form.errors if response.context else None)
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.short_bio, self.data['short_bio'])
        row = DomainAction.objects.get(category='verification')
        self.assertEqual(row.subject_references, [str(self.subject.pk)])
        self.assertNotIn('biography', str(row.before) + str(row.after))

    def test_already_erased_proposed_holder_cannot_receive_private_profile(self):
        self.erase_target()
        response = self.client.post(self.url, {**self.data, 'user': self.target.pk})
        self.assertEqual(response.status_code, 403)
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.user_id, self.subject.pk)
        self.assertEqual(self.profile.short_bio, 'Original private biography')
        self.assertFalse(DomainAction.objects.filter(category='verification').exists())

    def test_eligible_proposed_holder_keeps_existing_supported_reassignment(self):
        response = self.client.post(self.url, {**self.data, 'user': self.target.pk})
        self.assertEqual(response.status_code, 302)
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.user_id, self.target.pk)
        self.assertEqual(set(DomainAction.objects.get(category='verification').subject_references),
                         {str(self.subject.pk), str(self.target.pk)})


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL profile/identity contention')
class ProfileAdministrationErasurePostgresTests(ProfileAdministrationFixture, TransactionTestCase):
    def invoke(self, data, attempted):
        close_old_connections()
        def observe(execute, sql, params, many, context):
            # The former writer only waited at the profile FK update. A guarded
            # writer waits earlier at the affected User mutex; both are real SQL.
            if ((f'FROM "{User._meta.db_table}"' in sql and 'FOR NO KEY UPDATE' in sql)
                    or f'UPDATE "{OtherStaffOnboarding._meta.db_table}"' in sql):
                attempted.set()
            return execute(sql, params, many, context)
        try:
            with connection.execute_wrapper(observe):
                return self.client.post(self.url, data).status_code
        finally:
            connections.close_all()

    def test_proposed_profile_holder_erased_during_actual_write_wait_is_refused(self):
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=self.target.pk)
                future = pool.submit(self.invoke, {**self.data, 'user': self.target.pk}, attempted)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                self.erase_target()
            self.assertEqual(future.result(timeout=15), 403)
        self.target.refresh_from_db()
        self.profile.refresh_from_db()
        self.assertIsNotNone(self.target.deleted_at)
        self.assertEqual(self.profile.user_id, self.subject.pk)
        self.assertEqual(self.profile.short_bio, 'Original private biography')
        self.assertFalse(DomainAction.objects.filter(category='verification').exists())

    def test_actor_becoming_explorer_during_mutex_wait_cannot_save(self):
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update(no_key=True).get(pk=self.staff.pk)
                future = pool.submit(self.invoke, self.data, attempted)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                User.objects.filter(pk=self.staff.pk).update(role='EXPLORER')
            self.assertEqual(future.result(timeout=15), 403)
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.short_bio, 'Original private biography')
        self.assertFalse(DomainAction.objects.filter(category='verification').exists())
