from datetime import timedelta
import re
from unittest.mock import patch

from django.test import TestCase, TransactionTestCase, override_settings, skipUnlessDBFeature
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from onboarding.models import AhpraCheck, OwnerOnboarding, PharmacistOnboarding
from onboarding.verification.desktop import apply_ahpra_result
from organizations.models import Pharmacy, PharmacyProprietor
from organizations.proprietor_test_support import PROPRIETOR_DETAILS, pharmacy_setup_payload
from organizations.proprietors import request_ahpra


@override_settings(AHPRA_SOURCE='desktop')
class ProprietorVerificationTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Proprietor pharmacy')
        self.pharmacy.email, self.pharmacy.marketplace_business_phone = 'pharmacy@example.test', '0291234567'
        self.pharmacy.save(update_fields=['email', 'marketplace_business_phone'])
        self.client = client_for(self.owner)
        self.url = f'/api/v1/pharmacies/{self.pharmacy.pk}/'
        self.action_url = self.url + 'proprietor-confirmation/'
        self.sms = patch('organizations.proprietors.send_sms', return_value=True).start()
        self.addCleanup(patch.stopall)

    def nominate(self, **changes):
        current_id = PharmacyProprietor.objects.filter(pharmacy=self.pharmacy).values_list('pk', flat=True).first()
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.patch(self.url, {'proprietor_details': {**PROPRIETOR_DETAILS, 'expected_nomination_id': current_id, **changes}}, format='json')
        self.assertEqual(response.status_code, 200, response.content)
        return PharmacyProprietor.objects.get(pharmacy=self.pharmacy)

    def code(self):
        return re.search(r'\b\d{6}\b', self.sms.call_args.kwargs['message']).group()

    def action(self, record, operation, **data):
        return self.client.post(self.action_url, {'nomination_id': record.pk, 'operation': operation, **data}, format='json')

    def register_result(self, record, *, status='Registered', name='Ada Example'):
        check = AhpraCheck.objects.filter(model_name='PharmacyProprietor', object_pk=record.pk).last()
        self.assertIsNotNone(check)
        result = {'type': 'result', 'check_id': check.pk, 'outcome': 'found',
                  'checked_at': timezone.now().isoformat(), 'error': '', 'register': {
                      'name': name, 'profession': 'Pharmacy', 'registration_type': 'General',
                      'registration_status': status, 'expiry_date': (timezone.localdate() + timedelta(days=100)).isoformat(),
                      'conditions': False, 'undertakings': False, 'reprimands': False,
                  }}
        self.assertTrue(apply_ahpra_result(check, result))
        return check, result

    def test_optional_nomination_requires_contact_without_creating_partial_pharmacy(self):
        before = Pharmacy.objects.count()
        for payload in ({'name': 'Missing', 'abn': '51824753556', 'proprietor_details': PROPRIETOR_DETAILS},
                        {'name': 'Missing', 'abn': '51824753556', 'email': 'pharmacy@example.test', 'proprietor_details': PROPRIETOR_DETAILS}):
            response = self.client.post('/api/v1/pharmacies/', payload, format='json')
            self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(Pharmacy.objects.count(), before)
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post('/api/v1/pharmacies/', pharmacy_setup_payload(name='New pharmacy', abn='51824753556'), format='json')
        self.assertEqual(response.status_code, 201, response.content)
        record = PharmacyProprietor.objects.get(pharmacy_id=response.data['id'])
        self.assertFalse(record.is_verified)
        self.assertEqual(record.mobile_number, '61412345678')
        self.assertEqual(self.sms.call_count, 1)
        self.assertNotIn('otp_digest', str(response.data))

    def test_legacy_pharmacy_creation_needs_no_nomination_and_dispatches_no_checks(self):
        with self.captureOnCommitCallbacks(execute=False):
            response = self.client.post('/api/v1/pharmacies/', {'name': 'Existing supported setup', 'abn': '51824753556'}, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        self.assertIsNone(response.data['proprietor'])
        self.assertFalse(PharmacyProprietor.objects.filter(pharmacy_id=response.data['id']).exists())
        self.sms.assert_not_called()

    def test_sms_confirmation_and_canonical_desktop_ahpra_are_both_required(self):
        record = self.nominate()
        self.assertEqual(record.sms_status, 'sent')
        code = self.code()
        self.assertNotEqual(record.otp_digest, code)
        self.register_result(record)
        record.refresh_from_db()
        self.assertTrue(record.ahpra_verified)
        self.assertFalse(record.is_verified)
        response = self.action(record, 'confirm_sms', code=code)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(response.data['verified'])
        record.refresh_from_db()
        self.assertFalse(record.otp_digest)
        self.assertEqual(self.action(record, 'confirm_sms', code=code).status_code, 200)
        self.owner.refresh_from_db()
        self.assertEqual(self.owner.role, 'OWNER')

    def test_suspension_name_mismatch_and_expiry_never_become_verified(self):
        record = self.nominate()
        self.action(record, 'confirm_sms', code=self.code())
        self.register_result(record, status='Suspended')
        record.refresh_from_db()
        self.assertFalse(record.is_verified)
        self.assertIn('Rejected', record.ahpra_verification_note)
        self.assertFalse(self.client.get(self.url).data['proprietor']['verified'])
        record.ahpra_requested_at -= timedelta(minutes=6)
        record.save(update_fields=['ahpra_requested_at'])
        request_ahpra(record.pk, self.owner.pk)
        self.register_result(record, name='Someone Else')
        record.refresh_from_db()
        self.assertFalse(record.is_verified)
        self.assertIn('Needs review', record.ahpra_verification_note)
        record.ahpra_verified = True
        record.ahpra_expiry_date = timezone.localdate() - timedelta(days=1)
        record.save(update_fields=['ahpra_verified', 'ahpra_expiry_date'])
        self.assertFalse(record.is_verified)

    def test_registration_badge_rejects_stale_or_inconsistent_verified_flag(self):
        record = self.nominate()
        self.action(record, 'confirm_sms', code=self.code())
        for registration_type, status in [('Limited', 'Registered'), ('General', 'Suspended'), ('', '')]:
            record.ahpra_verified = True
            record.ahpra_registration_type = registration_type
            record.ahpra_registration_status = status
            record.ahpra_expiry_date = timezone.localdate() + timedelta(days=100)
            record.save(update_fields=['ahpra_verified', 'ahpra_registration_type', 'ahpra_registration_status', 'ahpra_expiry_date'])
            result = self.client.get(self.url).data['proprietor']
            self.assertFalse(result['verified'])
            self.assertNotEqual(result['ahpra_status'], 'verified')

    def test_private_read_write_and_denied_responses_cannot_be_cached(self):
        record = self.nominate()
        foreign, _ = make_owner_with_pharmacy('Foreign cache check')
        other = client_for(foreign)
        responses = [self.client.get(self.url), self.action(record, 'send_sms'),
                     other.get(self.url), other.post(self.action_url, {
                         'nomination_id': record.pk, 'operation': 'send_sms'}, format='json'),
                     client_for(None).get(self.url)]
        self.assertEqual([response.status_code for response in responses], [200, 200, 404, 404, 401])
        for response in responses:
            self.assertIn('no-store', response['Cache-Control'])
            self.assertIn('private', response['Cache-Control'])

    def test_failed_delivery_no_code_and_idempotent_retry_with_cooldown(self):
        self.sms.return_value = False
        record = self.nominate()
        self.assertEqual(record.sms_status, 'failed')
        self.assertFalse(record.otp_digest)
        self.assertEqual(self.action(record, 'confirm_sms', code='123456').status_code, 400)
        self.assertEqual(self.action(record, 'send_sms').status_code, 200)
        self.assertEqual(self.sms.call_count, 1)
        record.sms_sent_at -= timedelta(seconds=61)
        record.save(update_fields=['sms_sent_at'])
        self.sms.return_value = True
        response = self.action(record, 'send_sms')
        self.assertEqual(response.data['sms_status'], 'sent')
        self.assertEqual(self.sms.call_count, 2)

    def test_wrong_codes_persist_lockout_and_replacement_does_not_reset_limit(self):
        record = self.nominate()
        bad = '000000' if self.code() != '000000' else '999999'
        for _ in range(5):
            self.assertEqual(self.action(record, 'confirm_sms', code=bad).status_code, 400)
        record.refresh_from_db()
        self.assertEqual(record.otp_failed_attempts, 5)
        self.assertGreater(record.otp_locked_until, timezone.now())
        self.assertEqual(self.action(record, 'confirm_sms', code=self.code()).status_code, 400)
        self.assertEqual(self.action(record, 'send_sms').status_code, 400)
        with self.captureOnCommitCallbacks(execute=False):
            response = self.client.patch(self.url, {'proprietor_details': {**PROPRIETOR_DETAILS, 'first_name': 'Grace', 'expected_nomination_id': record.pk}}, format='json')
        self.assertEqual(response.status_code, 200)
        replacement = PharmacyProprietor.objects.get(pharmacy=self.pharmacy)
        self.assertEqual(replacement.otp_locked_until, record.otp_locked_until)

    def test_replacement_invalidates_old_code_and_old_register_result(self):
        record = self.nominate()
        old_code = self.code()
        old_check = AhpraCheck.objects.get(model_name='PharmacyProprietor', object_pk=record.pk)
        replacement = self.nominate(first_name='Grace')
        self.assertNotEqual(record.pk, replacement.pk)
        self.assertEqual(self.action(record, 'confirm_sms', code=old_code).status_code, 400)
        self.assertEqual(self.action(replacement, 'confirm_sms', code=old_code).status_code, 400)
        result = {'type': 'result', 'check_id': old_check.pk, 'outcome': 'not_found',
                  'checked_at': timezone.now().isoformat(), 'error': '', 'register': None}
        self.assertTrue(apply_ahpra_result(old_check, result))
        replacement.refresh_from_db()
        self.assertFalse(replacement.is_verified)
        self.assertFalse(replacement.ahpra_verification_note)

    def test_foreign_actor_cannot_read_mutate_or_deliver_and_clear_contacts_rejected(self):
        record = self.nominate()
        foreign, _ = make_owner_with_pharmacy('Foreign')
        other = client_for(foreign)
        self.assertEqual(other.get(self.url).status_code, 404)
        self.assertEqual(other.post(self.action_url, {'nomination_id': record.pk, 'operation': 'send_sms'}, format='json').status_code, 404)
        for fields in ({'email': '', 'proprietor_details': {**PROPRIETOR_DETAILS, 'expected_nomination_id': record.pk}},
                       {'phone': '', 'proprietor_details': {**PROPRIETOR_DETAILS, 'expected_nomination_id': record.pk}}, {'phone': 'letters'}):
            self.assertEqual(self.client.patch(self.url, fields, format='json').status_code, 400)
        self.assertEqual(self.sms.call_count, 1)

    def test_existing_verified_account_is_corroborated_without_granting_membership_or_consent(self):
        pharmacist = make_user('PHARMACIST', first_name='Ada', last_name='Example', mobile_number='61412345678', is_mobile_verified=True)
        PharmacistOnboarding.objects.create(user=pharmacist, ahpra_number='PHA0001234567')
        record = self.nominate()
        self.assertEqual(record.matched_user_id, pharmacist.pk)
        self.assertIsNone(record.confirmed_at)
        from memberships.models import Membership
        self.assertFalse(Membership.objects.filter(user=pharmacist, pharmacy=self.pharmacy).exists())
        response = self.client.patch(self.url, {'proprietor_details': {**PROPRIETOR_DETAILS,
            'expected_nomination_id': record.pk, 'first_name': 'Someone'}}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(PharmacyProprietor.objects.get(pharmacy=self.pharmacy).pk, record.pk)

    def test_stale_nomination_edit_cannot_overwrite_current_review(self):
        record = self.nominate()
        replacement = self.nominate(first_name='Grace')
        response = self.client.patch(self.url, {'name': 'Must roll back', 'proprietor_details': {
            **PROPRIETOR_DETAILS, 'expected_nomination_id': record.pk,
        }}, format='json')
        self.assertEqual(response.status_code, 400)
        self.pharmacy.refresh_from_db()
        self.assertEqual(self.pharmacy.name, 'Proprietor pharmacy')
        self.assertEqual(PharmacyProprietor.objects.get(pharmacy=self.pharmacy).pk, replacement.pk)

    def test_self_nomination_uses_locked_account_identity_and_still_requires_ahpra(self):
        denied = self.client.patch(self.url, {'proprietor_details': {'self_nominated': True}}, format='json')
        self.assertEqual(denied.status_code, 400)
        self.owner.first_name, self.owner.last_name = 'Ada', 'Example'
        self.owner.mobile_number, self.owner.is_mobile_verified = '61412345678', True
        self.owner.save(update_fields=['first_name', 'last_name', 'mobile_number', 'is_mobile_verified'])
        OwnerOnboarding.objects.filter(user=self.owner).update(ahpra_number='PHA0001234567')
        self.client = client_for(self.owner)
        record = self.nominate(self_nominated=True, first_name='Ignored', mobile_number='0499999999')
        self.assertEqual(record.first_name, 'Ada')
        self.assertEqual(record.mobile_number, '61412345678')
        self.assertIsNotNone(record.confirmed_at)
        self.assertEqual(self.sms.call_count, 0)
        self.assertFalse(record.is_verified)
        self.register_result(record)
        record.refresh_from_db()
        self.assertTrue(record.is_verified)

    @override_settings(AHPRA_SOURCE='scrapingbee')
    def test_real_scraping_task_reuses_evaluation_and_cannot_apply_to_replacement(self):
        with patch('users.task_dispatch.async_task') as dispatch:
            record = self.nominate()
        self.assertEqual(dispatch.call_args.args[:3], ('client_profile.tasks.verify_ahpra_task', 'PharmacyProprietor', record.pk))
        from onboarding.tasks import verify_ahpra_task
        data = {'practitioner_name': 'Ada Example', 'profession': 'Pharmacy', 'registration_type': 'General',
                'registration_status': 'Registered', 'expiry_date': timezone.localdate() + timedelta(days=100)}
        with patch('onboarding.tasks.ahpra_lookup'), patch('onboarding.tasks.parse_ahpra_html', return_value=data):
            verify_ahpra_task.run('PharmacyProprietor', record.pk, record.ahpra_number, record.first_name, record.last_name, '', role='pharmacist', expected_requested_at=record.ahpra_requested_at.isoformat())
        record.refresh_from_db()
        self.assertTrue(record.ahpra_verified)
        previous_id = record.pk
        record.delete()
        with patch('onboarding.tasks.ahpra_lookup') as lookup:
            verify_ahpra_task.run('PharmacyProprietor', previous_id, record.ahpra_number, 'Ada', 'Example', '', role='pharmacist', expected_requested_at=record.ahpra_requested_at.isoformat())
        lookup.assert_not_called()

    @override_settings(AHPRA_SOURCE='scrapingbee')
    def test_server_job_accepts_equivalent_number_format_with_the_exact_request_timestamp(self):
        with patch('users.task_dispatch.async_task'):
            record = self.nominate()
        from onboarding.tasks import verify_ahpra_task
        data = {'practitioner_name': 'Ada Example', 'profession': 'Pharmacy', 'registration_type': 'General',
                'registration_status': 'Registered', 'expiry_date': timezone.localdate() + timedelta(days=100)}
        for number in ('1234567', 'pha 000-1234567', 'PHA0001234567'):
            with self.subTest(number=number):
                PharmacyProprietor.objects.filter(pk=record.pk).update(ahpra_verified=False, ahpra_verification_note='')
                with patch('onboarding.tasks.ahpra_lookup') as lookup, patch('onboarding.tasks.parse_ahpra_html', return_value=data):
                    verify_ahpra_task.run('PharmacyProprietor', record.pk, number, 'Ada', 'Example', '',
                        role='pharmacist', expected_requested_at=record.ahpra_requested_at.isoformat())
                lookup.assert_called_once()
                record.refresh_from_db()
                self.assertTrue(record.ahpra_verified)

    @override_settings(AHPRA_SOURCE='scrapingbee')
    def test_old_scraping_job_cannot_clear_a_newer_result_before_lookup(self):
        with patch('users.task_dispatch.async_task'):
            record = self.nominate()
        from onboarding.tasks import verify_ahpra_task
        expected = record.ahpra_requested_at.isoformat()
        def newer_result(*args, **kwargs):
            PharmacyProprietor.objects.filter(pk=record.pk).update(
                ahpra_requested_at=timezone.now() + timedelta(seconds=1), ahpra_verified=True,
                ahpra_verification_note='Newer successful result')
            return record
        with patch('onboarding.tasks.fetch_instance_with_retries', side_effect=newer_result), \
                patch('onboarding.tasks.ahpra_lookup') as lookup:
            verify_ahpra_task.run('PharmacyProprietor', record.pk, record.ahpra_number, 'Ada', 'Example', '',
                                 role='pharmacist', expected_requested_at=expected)
        lookup.assert_not_called()
        record.refresh_from_db()
        self.assertTrue(record.ahpra_verified)
        self.assertEqual(record.ahpra_verification_note, 'Newer successful result')

    @override_settings(AHPRA_SOURCE='scrapingbee')
    def test_old_scraping_result_cannot_complete_a_new_recheck(self):
        with patch('users.task_dispatch.async_task'):
            record = self.nominate()
        from onboarding.tasks import verify_ahpra_task
        expected = record.ahpra_requested_at.isoformat()
        data = {'practitioner_name': 'Ada Example', 'profession': 'Pharmacy', 'registration_type': 'General',
                'registration_status': 'Registered', 'expiry_date': timezone.localdate() + timedelta(days=100)}
        def newer_request(*args, **kwargs):
            PharmacyProprietor.objects.filter(pk=record.pk).update(ahpra_requested_at=timezone.now() + timedelta(seconds=1))
        with patch('onboarding.tasks.ahpra_lookup', side_effect=newer_request), patch('onboarding.tasks.parse_ahpra_html', return_value=data):
            verify_ahpra_task.run('PharmacyProprietor', record.pk, record.ahpra_number, 'Ada', 'Example', '',
                                 role='pharmacist', expected_requested_at=expected)
        record.refresh_from_db()
        self.assertFalse(record.ahpra_verified)
        self.assertIsNone(record.ahpra_checked_at)


@skipUnlessDBFeature('has_select_for_update')
class ProprietorConcurrencyTests(TransactionTestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Concurrent proprietor')
        self.record = PharmacyProprietor.objects.create(pharmacy=self.pharmacy, nominated_by=self.owner,
            first_name='Ada', last_name='Example', mobile_number='61412345678', ahpra_number='PHA0001234567')

    def test_simultaneous_resend_delivers_once_and_returns_one_current_code(self):
        from queue import Queue
        from threading import Event, Thread
        from django.db import close_old_connections
        from organizations.proprietors import send_confirmation
        entered, release, second_started = Event(), Event(), Event()
        outcomes = Queue()
        def provider(**kwargs):
            entered.set()
            if not release.wait(10):
                raise AssertionError('Provider release timed out')
            return True
        def submit(second=False):
            close_old_connections()
            try:
                if second:
                    second_started.set()
                outcomes.put(send_confirmation(self.record.pk, self.owner.pk))
            except Exception as exc:
                outcomes.put(exc)
            finally:
                close_old_connections()
        with patch('organizations.proprietors.send_sms', side_effect=provider) as sms:
            first, second = Thread(target=submit), Thread(target=submit, args=(True,))
            first.start()
            try:
                self.assertTrue(entered.wait(5))
                second.start()
                self.assertTrue(second_started.wait(5))
            finally:
                release.set()
                first.join(10)
                if second.ident:
                    second.join(10)
            self.assertFalse(first.is_alive() or second.is_alive())
            results = [outcomes.get(timeout=2), outcomes.get(timeout=2)]
            self.assertTrue(all(isinstance(result, dict) and result['sms_status'] == 'sent' for result in results), results)
            self.assertEqual(sms.call_count, 1)
        self.record.refresh_from_db()
        self.assertEqual(self.record.sms_send_count, 1)

    def test_concurrent_bad_codes_cannot_lose_attempts(self):
        from concurrent.futures import ThreadPoolExecutor
        from django.db import close_old_connections
        from rest_framework.exceptions import ValidationError
        from organizations.proprietors import confirm_code
        from users.otp import hash_otp
        self.record.otp_digest = hash_otp('123456')
        self.record.otp_created_at = timezone.now()
        self.record.save(update_fields=['otp_digest', 'otp_created_at'])
        def submit(_):
            close_old_connections()
            try:
                confirm_code(self.record.pk, self.owner.pk, '000000')
                return 'unexpected success'
            except ValidationError:
                return 'denied'
            finally:
                close_old_connections()
        with ThreadPoolExecutor(max_workers=5) as pool:
            self.assertEqual(list(pool.map(submit, range(5))), ['denied'] * 5)
        self.record.refresh_from_db()
        self.assertEqual(self.record.otp_failed_attempts, 5)
        self.assertGreater(self.record.otp_locked_until, timezone.now())
