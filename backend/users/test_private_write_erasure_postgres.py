"""Actual authenticated writes cannot repopulate data after final erasure."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.db import close_old_connections, connection, connections, transaction
from django.test import TransactionTestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_user
from invoicing.models import Invoice
from notifications.models import AlertPreference, ChatNotificationMute, NotificationPushPreference
from users.lifecycle import finalize_account_deletion
from users.models import AccountLifecycle, DeviceToken, User
from worker_finance.models import CatalogueItem, Customer, Expense


@skipUnless(connection.vendor == 'postgresql', 'Requires real User/FK waits')
class PrivateWriteErasurePostgresTests(TransactionTestCase):
    def setUp(self):
        self.user = make_user('OTHER_STAFF', is_otp_verified=True)
        for target in ('users.lifecycle.deliver_email_best_effort', 'users.device_sessions.notify_auth_changed',
                       'notifications.services._broadcast', 'notifications.services._send_expo_push'):
            patcher = patch(target)
            patcher.start()
            self.addCleanup(patcher.stop)

    def assert_erasure_wins(self, method, path, data, model, owner_field='user'):
        attempted = Event()

        def invoke():
            close_old_connections()
            def observe(execute, sql, params, many, context):
                if ((f'FROM "{User._meta.db_table}"' in sql and 'FOR ' in sql)
                        or f'INSERT INTO "{model._meta.db_table}"' in sql):
                    attempted.set()
                return execute(sql, params, many, context)
            try:
                with connection.execute_wrapper(observe):
                    return getattr(client_for(self.user), method)('/api/v1/' + path, data, format='json')
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=self.user.pk)
                future = pool.submit(invoke)
                self.assertTrue(attempted.wait(5), 'The actual write did not reach its identity/FK guard.')
                self.assertFalse(future.done())
                now = timezone.now()
                AccountLifecycle.objects.create(user=self.user, state='DELETION_PENDING',
                    requested_at=now, deletion_due_at=now, intents_closed_at=now)
                self.assertTrue(finalize_account_deletion(self.user.pk, now=now))
            response = future.result(timeout=15)
        self.assertEqual(response.status_code, 403, response.data)
        self.assertFalse(model.objects.filter(**{owner_field: self.user}).exists())
        self.user.refresh_from_db()
        self.assertIsNotNone(self.user.deleted_at)

    def test_push_preferences_cannot_return_after_erasure(self):
        self.assert_erasure_wins('patch', 'notification-push-preferences/',
            {'quiet_hours_enabled': True, 'time_zone': 'Australia/Darwin'}, NotificationPushPreference)

    def test_alert_preferences_cannot_return_after_erasure(self):
        self.assert_erasure_wins('patch', 'alert-preferences/',
            {'category': 'offers', 'email_enabled': False}, AlertPreference)

    def test_chat_mute_cannot_return_after_erasure(self):
        self.assert_erasure_wins('put', 'rooms/notification-preference/',
            {'duration': 'indefinite'}, ChatNotificationMute)

    def test_device_token_cannot_return_after_erasure(self):
        self.assert_erasure_wins('post', 'device-tokens/',
            {'platform': 'android', 'token': 'ExponentPushToken[synthetic-erasure-race]'}, DeviceToken)

    def test_private_financial_customer_cannot_return_after_erasure(self):
        self.assert_erasure_wins('post', 'finance/customers/',
            {'name': 'Private customer', 'notes': 'Private notes'}, Customer, 'owner')

    def test_private_financial_template_cannot_return_after_erasure(self):
        self.assert_erasure_wins('post', 'finance/items/',
            {'name': 'Private template', 'category': 'ProfessionalServices', 'unit': 'hour',
             'unit_price': '12.00', 'tax_code': 'GST'}, CatalogueItem, 'owner')

    def test_expense_cannot_be_created_after_financial_identity_preservation(self):
        self.assert_erasure_wins('post', 'finance/expenses/',
            {'request_key': str(uuid4()), 'supplier': 'Private supplier', 'description': 'Private expense',
             'incurred_on': timezone.localdate().isoformat(), 'amount': '12.00', 'gst_amount': '0.00',
             'tax_code': 'GST_FREE', 'business_use_percent': '100.00', 'gst_registered': False,
             'evidence_confirmed': False}, Expense, 'owner')

    def test_paused_account_keeps_preferences_and_historical_finance_access(self):
        AccountLifecycle.objects.create(user=self.user, state='PAUSED')
        client = client_for(self.user)
        self.assertEqual(client.patch('/api/v1/alert-preferences/',
            {'category': 'offers', 'email_enabled': False}, format='json').status_code, 200)
        self.assertEqual(client.post('/api/v1/finance/customers/',
            {'name': 'Historical finance contact'}, format='json').status_code, 201)

    def test_late_abn_provider_result_cannot_restore_a_retained_customers_private_cache(self):
        customer = Customer.objects.create(owner=self.user, name='Financial customer', abn='51824753556')
        Invoice.objects.create(user=self.user, customer=customer, issuer_first_name='Historic',
                               issuer_email='historic@example.test')
        started, finish = Event(), Event()

        def provider(_abn):
            started.set()
            if not finish.wait(10):
                raise TimeoutError('Synthetic provider wait expired')
            return 'Private trading result', '<html>synthetic</html>'

        def invoke():
            close_old_connections()
            try:
                return client_for(self.user).post(f'/api/v1/finance/customers/{customer.pk}/lookup_abn/',
                                                  {}, format='json')
            finally:
                connections.close_all()

        with patch('infrastructure.integrations.abr.abn_lookup', side_effect=provider), \
                patch('infrastructure.integrations.abr._parse_abn_html_fields',
                      return_value={'entity_name': 'Private trading result'}), ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(invoke)
            try:
                self.assertTrue(started.wait(5))
                now = timezone.now()
                AccountLifecycle.objects.create(user=self.user, state='DELETION_PENDING',
                    requested_at=now, deletion_due_at=now, intents_closed_at=now)
                self.assertTrue(finalize_account_deletion(self.user.pk, now=now))
            finally:
                finish.set()
            response = future.result(timeout=15)
        self.assertEqual(response.status_code, 403, response.data)
        customer.refresh_from_db()
        self.assertEqual(customer.abn, '51824753556')
        self.assertEqual(customer.abn_result, {})
        self.assertIsNone(customer.abn_checked_at)
