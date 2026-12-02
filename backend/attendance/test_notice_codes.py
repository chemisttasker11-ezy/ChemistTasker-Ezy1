from datetime import timedelta
from unittest.mock import patch

from django.core.cache import cache
from django.core.cache.backends.locmem import LocMemCache
from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.test import TestCase, override_settings
from django.utils import timezone

from attendance import credentials
from attendance.models import KioskDevice, KioskPairingAuthorization
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from notifications.models import Notification


LOOKUP = '/api/v1/attendance/kiosk/notice-code/'
ISSUE = '/api/v1/attendance/kiosk/pairing/request/'


class NoticeCodeTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Notice Pharmacy')
        self.other = make_user('PHARMACIST')
        self.security = LocMemCache(self.id(), {})
        self.cache_patch = patch.object(credentials, 'security_cache', self.security)
        self.cache_patch.start()
        self.addCleanup(self.cache_patch.stop)
        cache.clear()
        self.addCleanup(cache.clear)

    def assert_safe(self, secret, push, broadcast):
        notice = Notification.objects.latest('pk')
        self.assertTrue(notice.body.startswith('Check your email'))
        self.assertEqual(notice.action_url, '')
        self.assertEqual(notice.payload, {})
        for value in (notice.title, notice.body, notice.action_url, notice.payload,
                      push.call_args, broadcast.call_args_list):
            self.assertNotIn(secret, str(value))
        self.assertTrue(push.called)
        self.assertTrue(broadcast.called)

    @patch('django.core.mail.send_mail', return_value=1)
    @patch('notifications.services._broadcast')
    @patch('notifications.services._send_expo_push')
    def test_pairing_notice_and_recipient_scope(self, push, broadcast, mail):
        code, delivered = credentials.issue_kiosk_pairing_code(self.owner, self.pharmacy)
        self.assertTrue(delivered)
        self.assert_safe(code, push, broadcast)
        mail.assert_called_once()
        self.assertEqual(mail.call_args.kwargs['recipient_list'], [self.owner.email])
        self.assertIn(code, mail.call_args.kwargs['message'])
        auth = KioskPairingAuthorization.objects.get(authorized_by=self.owner)
        query = {'kind': 'pairing', 'authorization_id': auth.pk}
        self.assertEqual(client_for(self.owner).get(LOOKUP, query).data['code'], code)
        self.assertEqual(client_for(self.other).get(LOOKUP, query).status_code, 404)
        auth.consumed_at = timezone.now()
        auth.save(update_fields=['consumed_at'])
        self.assertEqual(client_for(self.owner).get(LOOKUP, query).status_code, 404)
        auth.consumed_at = None
        auth.expires_at = timezone.now() - timedelta(seconds=1)
        auth.save(update_fields=['consumed_at', 'expires_at'])
        self.assertEqual(client_for(self.owner).get(LOOKUP, query).status_code, 404)

    @patch('django.core.mail.send_mail', return_value=True)
    @patch('notifications.services._broadcast')
    @patch('notifications.services._send_expo_push')
    def test_pin_notice_and_recipient_scope(self, push, broadcast, mail):
        worker = make_user('PHARMACIST')
        Membership.objects.create(user=worker, pharmacy=self.pharmacy, role='PHARMACIST',
                                  employment_type='FULL_TIME', status='ACCEPTED', is_active=True)
        device = KioskDevice.objects.create(pharmacy=self.pharmacy, device_name='Counter',
                                            device_token='test-token', activated_by=self.owner)
        credentials.send_worker_pin_setup_code(device, worker.email)
        code = credentials.get_pin_notice_code(worker)['code']
        self.assert_safe(code, push, broadcast)
        self.assertEqual(client_for(worker).get(LOOKUP, {'kind': 'pin'}).data['code'], code)
        self.assertEqual(client_for(self.other).get(LOOKUP, {'kind': 'pin', 'worker_id': worker.pk}).status_code, 404)
        with patch('attendance.credentials.timezone.now', return_value=timezone.now() + timedelta(minutes=11)):
            self.assertEqual(client_for(worker).get(LOOKUP, {'kind': 'pin'}).status_code, 404)
        credentials.consume_worker_pin_otp(worker.pk)
        self.assertEqual(client_for(worker).get(LOOKUP, {'kind': 'pin'}).status_code, 404)

    @patch('notifications.services.notify_users')
    @patch('django.core.mail.send_mail', return_value=1)
    def test_pairing_notice_service_limits_access_to_valid_issuer(self, mail, notify):
        code = credentials.generate_kiosk_pairing_code(self.owner, self.pharmacy)
        mail.assert_not_called()
        notify.assert_not_called()
        authorization = KioskPairingAuthorization.objects.get(authorized_by=self.owner)
        self.assertEqual(credentials.get_pairing_notice_code(self.owner, authorization.pk)['code'], code)
        self.assertIsNone(credentials.get_pairing_notice_code(self.other, authorization.pk))
        self.assertIsNone(credentials.get_pairing_notice_code(self.owner, authorization.pk + 1))
        with patch('attendance.credentials.timezone.now', return_value=authorization.expires_at):
            self.assertIsNone(credentials.get_pairing_notice_code(self.owner, authorization.pk))

    @patch('django.core.mail.send_mail', return_value=1)
    @patch('notifications.services.notify_users')
    def test_pairing_email_uses_current_issuer_address_not_request_or_other_owner(self, notify, mail):
        from organizations.models import PharmacyAdmin

        manager = make_user('OWNER')
        PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, admin_level='MANAGER', is_active=True)
        new_email = 'current-manager@example.invalid'
        type(manager).objects.filter(pk=manager.pk).update(email=new_email)
        response = client_for(manager).post(ISSUE, {
            'pharmacy_id': self.pharmacy.pk, 'device_name': 'Counter',
            'client_kind': 'WEB_ONLINE', 'email': 'ignored@example.invalid',
        }, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['email_delivery'], 'ACCEPTED')
        mail.assert_called_once()
        self.assertEqual(mail.call_args.kwargs['recipient_list'], [new_email])
        self.assertIn(response.data['pairing_code'], mail.call_args.kwargs['message'])
        self.assertIn(
            "If you didn't request this code, report it to ChemistTasker Support. Do not share the code.",
            mail.call_args.kwargs['message'],
        )
        notify.assert_called_once()
        self.assertEqual(notify.call_args.kwargs['user_ids'], [manager.pk])

    @patch('django.core.mail.send_mail', return_value=0)
    @patch('notifications.services.notify_users')
    def test_pairing_email_failure_reports_failure_without_nudge_or_losing_manual_setup(self, notify, mail):
        with self.captureOnCommitCallbacks(execute=True):
            response = client_for(self.owner).post(ISSUE, {
                'pharmacy_id': self.pharmacy.pk, 'device_name': 'Counter', 'client_kind': 'WEB_ONLINE',
            }, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['email_delivery'], 'FAILED')
        self.assertIn('could not be sent', response.data['message'])
        mail.assert_called_once()
        notify.assert_not_called()
        self.assertFalse(Notification.objects.exists())
        with patch('notifications.services.notify_users'):
            device, _ = credentials.redeem_kiosk_pairing_code(response.data['pairing_code'], platform='web')
        self.assertEqual(device.pharmacy_id, self.pharmacy.pk)

    @patch('django.core.mail.send_mail', return_value=1)
    @patch('notifications.services.notify_users')
    def test_non_delivery_email_backends_receive_no_pairing_or_pin_secret(self, notify, mail):
        worker = make_user('PHARMACIST')
        Membership.objects.create(user=worker, pharmacy=self.pharmacy, role='PHARMACIST',
                                  employment_type='FULL_TIME', status='ACCEPTED', is_active=True)
        source = KioskDevice.objects.create(pharmacy=self.pharmacy, device_name='Existing counter',
                                            device_token='source-terminal', activated_by=self.owner)
        attempts = []
        for backend in ('console', 'dummy', 'filebased'):
            with self.subTest(backend=backend), override_settings(
                EMAIL_BACKEND=f'django.core.mail.backends.{backend}.EmailBackend',
            ):
                response = client_for(self.owner).post(ISSUE, {
                    'pharmacy_id': self.pharmacy.pk, 'device_name': 'New counter', 'client_kind': 'WEB_ONLINE',
                }, format='json')
                self.assertEqual(response.status_code, 200, response.data)
                self.assertEqual(response.data['email_delivery'], 'FAILED')
                attempts.append(response.data['pairing_code'])
                with self.assertRaisesMessage(ValidationError, 'Verification email could not be sent'):
                    credentials.send_worker_pin_setup_code(source, worker.email)
                self.assertIsNone(credentials.get_pin_notice_code(worker))
                mail.assert_not_called()
                notify.assert_not_called()
        for code in attempts:
            device, _ = credentials.redeem_kiosk_pairing_code(code, platform='web')
            self.assertEqual(device.pharmacy_id, self.pharmacy.pk)

    @patch('django.core.mail.send_mail', return_value=True)
    @patch('notifications.services.notify_users')
    def test_pin_notice_service_rejects_invalid_claim_and_consumed_code(self, notify, mail):
        worker = make_user('PHARMACIST')
        membership = Membership.objects.create(user=worker, pharmacy=self.pharmacy, role='PHARMACIST',
                                               employment_type='FULL_TIME', status='ACCEPTED', is_active=True)
        device = KioskDevice.objects.create(pharmacy=self.pharmacy, device_name='Counter',
                                            device_token='service-test-token', activated_by=self.owner)
        credentials.send_worker_pin_setup_code(device, worker.email)
        data = credentials.get_pin_notice_code(worker)
        self.assertRegex(data['code'], r'^\d{6}$')
        self.assertIsNone(credentials.get_pin_notice_code(self.other))
        # A malformed cache value must fail closed without exposing cache key formats to callers.
        with patch.object(self.security, 'get', side_effect=[{
            'worker_id': worker.pk, 'membership_id': membership.pk, 'otp': data['code'],
        }, ['invalid claim']]):
            self.assertIsNone(credentials.get_pin_notice_code(worker))
        credentials.consume_worker_pin_otp(worker.pk)
        self.assertIsNone(credentials.get_pin_notice_code(worker))

    def test_mail_exception_cannot_expose_credential_details_or_dispatch_nudge(self):
        worker = make_user('PHARMACIST')
        Membership.objects.create(user=worker, pharmacy=self.pharmacy, role='PHARMACIST',
                                  employment_type='FULL_TIME', status='ACCEPTED', is_active=True)
        source = KioskDevice.objects.create(pharmacy=self.pharmacy, device_name='Existing counter',
                                            device_token='error-test-terminal', activated_by=self.owner)
        marker = 'synthetic-message-body'
        with patch('django.core.mail.send_mail', side_effect=RuntimeError(marker)) as mail, \
             patch('notifications.services.notify_users') as notify, self.assertNoLogs(level='WARNING'):
            response = client_for(self.owner).post(ISSUE, {
                'pharmacy_id': self.pharmacy.pk, 'device_name': 'Counter', 'client_kind': 'WEB_ONLINE',
            }, format='json')
            with self.assertRaisesMessage(ValidationError, 'Verification email could not be sent') as pin:
                credentials.send_worker_pin_setup_code(source, worker.email)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.data['email_delivery'], 'FAILED')
            self.assertNotIn(marker, str(response.data))
            self.assertNotIn(marker, str(pin.exception))
            self.assertIsNone(pin.exception.__cause__)
            self.assertIsNone(credentials.get_pin_notice_code(worker))
            self.assertEqual(mail.call_count, 2)
            notify.assert_not_called()

    def test_pairing_creation_failure_does_not_use_unset_authorization(self):
        for failure in (IntegrityError, None):
            with self.subTest(failure=failure):
                with patch.object(KioskPairingAuthorization.objects, 'create', side_effect=failure, return_value=None):
                    with self.assertRaises(ValidationError):
                        credentials.generate_kiosk_pairing_code(self.owner, self.pharmacy)
