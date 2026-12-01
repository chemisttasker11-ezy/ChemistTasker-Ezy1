"""A delayed authenticated contact request cannot recreate erased identity."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from threading import Event
from unittest import skipUnless
from unittest.mock import patch

from django.core.cache import cache
from django.db import close_old_connections, connection, connections, transaction
from django.test import Client, TestCase, TransactionTestCase
from django.urls import reverse
from django.utils import timezone
from django_otp import DEVICE_ID_SESSION_KEY
from django_otp.plugins.otp_totp.models import TOTPDevice

from client_profile.characterization_support import client_for, make_user
from users.lifecycle import finalize_account_deletion
from users.lifecycle_port import account_lifecycle_services
from users.contact_delivery import deliver_contact_message, erase_account_contacts, authorize_contact_email, _context, TEMPLATE
from users.models import AccountLifecycle, ContactMessage, User
from users.test_lifecycle_support import LifecycleTestBindings


class ContactPrivacyFixture(LifecycleTestBindings):
    def setUp(self):
        super().setUp()
        cache.clear()
        self.user = make_user('OTHER_STAFF')
        self.payload = {'name': 'Private contact identity', 'email': self.user.email,
            'subject': 'Private support topic', 'message': 'Private support narrative', 'source': 'web'}
        original = account_lifecycle_services().erase_feature_data
        def erase(user):
            original(user)
            erase_account_contacts(user)
        binding = patch('users.lifecycle_port._services', replace(account_lifecycle_services(), erase_feature_data=erase))
        binding.start()
        self.addCleanup(binding.stop)
        confirmation = patch('users.lifecycle.deliver_email_best_effort')
        confirmation.start()
        self.addCleanup(confirmation.stop)

    def erase(self):
        now = timezone.now()
        AccountLifecycle.objects.create(user=self.user, state='DELETION_PENDING',
            requested_at=now, deletion_due_at=now, intents_closed_at=now)
        with patch('users.lifecycle.deliver_email_best_effort'):
            self.assertTrue(finalize_account_deletion(self.user.pk, now=now))


class ContactDeliveryPrivacyTests(ContactPrivacyFixture, TestCase):
    def create(self):
        with self.captureOnCommitCallbacks(execute=False) as callbacks:
            response = client_for(self.user).post('/api/v1/users/contact/', self.payload, format='json')
        self.assertEqual(response.status_code, 201)
        return ContactMessage.objects.get(user=self.user), callbacks

    def test_actual_request_defers_queueing_and_schedules_only_a_contact_identifier(self):
        with patch('users.api_account.deliver_email_best_effort') as delivered:
            contact, callbacks = self.create()
            delivered.assert_not_called()
            self.assertEqual(len(callbacks), 1)
            callbacks[0]()
        self.assertEqual(delivered.call_args.args[1], 'users.tasks.deliver_contact_message')
        self.assertEqual(delivered.call_args.kwargs['contact_id'], contact.pk)
        self.assertNotIn('context', delivered.call_args.kwargs)
        for private in self.payload.values():
            if private != 'web':
                self.assertNotIn(private, repr(delivered.call_args))

    def test_worker_uses_current_receipt_and_allows_paused_account_to_contact_support(self):
        contact, _ = self.create()
        AccountLifecycle.objects.create(user=self.user, state='PAUSED')
        ContactMessage.objects.filter(pk=contact.pk).update(message='Current private support narrative')
        with patch('users.tasks.prepare_email_message') as prepare:
            self.assertTrue(deliver_contact_message.run(contact.pk))
        self.assertEqual(prepare.call_args.args[3]['message'], 'Current private support narrative')
        self.assertEqual(prepare.call_args.args[3]['contact_reference'], str(contact.pk))
        prepare.return_value.send.assert_called_once_with(fail_silently=False)

    def test_erasure_before_queue_callback_or_worker_cannot_send_cached_private_data(self):
        with patch('users.api_account.deliver_email_best_effort') as queued:
            contact, callbacks = self.create()
            cached = _context(contact)
            self.erase()
            callbacks[0]()
        self.assertEqual(queued.call_args.kwargs['contact_id'], contact.pk)
        self.assertNotIn('context', queued.call_args.kwargs)
        with patch('users.tasks.prepare_email_message') as prepare:
            self.assertFalse(deliver_contact_message.run(contact.pk))
            from users.tasks import send_email_now
            from django.conf import settings
            send_email_now('Legacy cached topic', [getattr(settings, 'SUPPORT_EMAIL', settings.DEFAULT_FROM_EMAIL)], TEMPLATE, cached)
        prepare.assert_not_called()
        self.assertFalse(ContactMessage.objects.filter(pk=contact.pk).exists())

    def test_old_queue_payloads_missing_reference_and_changed_payloads_fail_closed(self):
        contact, _ = self.create()
        from django.conf import settings
        support = [getattr(settings, 'SUPPORT_EMAIL', settings.DEFAULT_FROM_EMAIL)]
        context = _context(contact)
        self.assertTrue(authorize_contact_email(template_name=TEMPLATE, recipient_list=support, context=context))
        for payload in ({key: value for key, value in context.items() if key != 'contact_reference'},
                        {**context, 'message': 'Stale private narrative'},
                        {**context, 'contact_reference': '9' * 100}):
            self.assertFalse(authorize_contact_email(template_name=TEMPLATE, recipient_list=support, context=payload))
        self.assertFalse(authorize_contact_email(template_name=TEMPLATE,
            recipient_list=['unrelated@example.test'], context=context))

    def test_erasure_removes_only_own_contacts(self):
        own, _ = self.create()
        other = ContactMessage.objects.create(user=make_user('OWNER'), **self.payload)
        anonymous = ContactMessage.objects.create(**self.payload)
        self.erase()
        self.assertFalse(ContactMessage.objects.filter(pk=own.pk).exists())
        self.assertEqual(ContactMessage.objects.filter(pk__in=[other.pk, anonymous.pk]).count(), 2)


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL contact/identity contention')
class ContactErasurePostgresTests(ContactPrivacyFixture, TransactionTestCase):
    def invoke(self, attempted):
        close_old_connections()
        def observe(execute, sql, params, many, context):
            if ((f'FROM "{User._meta.db_table}"' in sql and 'FOR NO KEY UPDATE' in sql)
                    or f'INSERT INTO "{ContactMessage._meta.db_table}"' in sql):
                attempted.set()
            return execute(sql, params, many, context)
        try:
            with connection.execute_wrapper(observe):
                return client_for(self.user).post('/api/v1/users/contact/', self.payload, format='json').status_code
        finally:
            connections.close_all()

    def test_contact_waiting_for_account_erasure_cannot_recreate_private_receipt_or_notice(self):
        attempted = Event()
        with patch('users.api_account.deliver_email_best_effort') as delivered, ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=self.user.pk)
                future = pool.submit(self.invoke, attempted)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                self.erase()
            self.assertEqual(future.result(timeout=15), 403)
        self.user.refresh_from_db()
        self.assertIsNotNone(self.user.deleted_at)
        self.assertFalse(ContactMessage.objects.filter(user=self.user).exists())
        delivered.assert_not_called()

    def test_reference_only_worker_rechecks_user_after_erasure_mutex_wait(self):
        contact = ContactMessage.objects.create(user=self.user, **self.payload)
        attempted = Event()
        def worker():
            close_old_connections()
            def observe(execute, sql, params, many, context):
                if f'FROM "{User._meta.db_table}"' in sql and 'FOR NO KEY UPDATE' in sql:
                    attempted.set()
                return execute(sql, params, many, context)
            try:
                with connection.execute_wrapper(observe):
                    return deliver_contact_message.run(contact.pk)
            finally:
                connections.close_all()
        with patch('users.tasks.prepare_email_message') as prepare, ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=self.user.pk)
                future = pool.submit(worker)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                self.erase()
            self.assertFalse(future.result(timeout=15))
        prepare.assert_not_called()
        self.assertFalse(ContactMessage.objects.filter(pk=contact.pk).exists())

    def test_actual_contact_admin_wait_cannot_restore_a_receipt_erased_after_form_validation(self):
        contact = ContactMessage.objects.create(user=self.user, **self.payload)
        staff = make_user('OWNER', is_staff=True, is_superuser=True)
        client = Client(enforce_csrf_checks=True)
        client.force_login(staff, backend='django.contrib.auth.backends.ModelBackend')
        device = TOTPDevice.objects.create(user=staff, name='Administration', confirmed=True)
        session = client.session
        session[DEVICE_ID_SESSION_KEY] = device.persistent_id
        session.save()
        url = reverse('otpadmin:users_contactmessage_change', args=[contact.pk])
        self.assertEqual(client.get(url).status_code, 200)
        data = {**self.payload, 'user': self.user.pk, 'message': 'Stale private administration copy',
                'csrfmiddlewaretoken': client.cookies['csrftoken'].value, '_save': 'Save'}
        attempted = Event()
        def save():
            close_old_connections()
            def observe(execute, sql, params, many, context):
                if f'FROM "{User._meta.db_table}"' in sql and 'FOR NO KEY UPDATE' in sql:
                    attempted.set()
                return execute(sql, params, many, context)
            try:
                with connection.execute_wrapper(observe):
                    return client.post(url, data).status_code
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=self.user.pk)
                future = pool.submit(save)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                self.erase()
            self.assertEqual(future.result(timeout=15), 403)
        self.assertFalse(ContactMessage.objects.filter(pk=contact.pk).exists())
