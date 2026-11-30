"""Decision59: delayed synthetic providers cannot restore erased personal data."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest import mock

from django.db import close_old_connections, connection, OperationalError, transaction
from django.test import TestCase, TransactionTestCase, override_settings
from django.utils import timezone

from client_profile.characterization_support import client_for, make_user
from onboarding.models import AhpraCheck, OtherStaffOnboarding
from onboarding.tasks import verify_abn_task, verify_filefield_task, verify_skill_certificate_task, verify_ahpra_task, run_all_verifications
from onboarding.verification.ahpra import _update_ahpra_fields
from onboarding.verification.desktop import claim_checks, enqueue_check, handle_verifier_result, store_repair_report
from onboarding.services.gov_id import record_gov_id_result
from onboarding.models import GovIdCheckMethod
from users.lifecycle import finalize_account_deletion, process_due_account_deletions
from users.models import AccountLifecycle
from users.test_lifecycle_support import LifecycleTestBindings

STORAGES = {'default': {'BACKEND': 'django.core.files.storage.InMemoryStorage'},
            'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'}}


class ErasureFixture(LifecycleTestBindings):
    def setUp(self):
        super().setUp()
        self.user = make_user('OTHER_STAFF')
        self.profile = OtherStaffOnboarding.objects.create(user=self.user, role_type='ASSISTANT',
            short_bio='PRIVATE bio', abn='51824753556', abn_entity_name='PRIVATE legal name',
            certificate='required/synthetic-proof.pdf', ahpra_number='PHA0000000001',
            skill_certificates={'VACCINATION': {'path': 'required/synthetic-skill.pdf', 'note': 'PRIVATE note', 'verified': False}})
        response = client_for(self.user).delete('/api/v1/account/', {'reason': 'Leaving', 'pause_offered': True}, format='json')
        self.assertEqual(response.status_code, 202, response.data)
        self.due = AccountLifecycle.objects.get(user=self.user).deletion_due_at

    def erase(self):
        self.assertTrue(finalize_account_deletion(self.user.pk, now=self.due))

    def assert_erased(self):
        self.profile.refresh_from_db(); self.user.refresh_from_db()
        self.assertIsNotNone(self.user.deleted_at)
        self.assertIsNone(self.profile.short_bio)
        self.assertIsNone(self.profile.abn_entity_name)
        self.assertFalse(self.profile.certificate_verification_note)
        self.assertEqual(self.profile.skill_certificates['VACCINATION']['note'], '')
        self.assertEqual(self.profile.certificate.name, 'required/synthetic-proof.pdf')

    def check(self, **fields):
        return AhpraCheck.objects.create(model_name='OtherStaffOnboarding', object_pk=self.profile.pk,
            registration_number='PHA0000000001', reason='onboarding', stage='bridge', **fields)

    def provider_result(self, check):
        return {'type': 'result', 'check_id': check.pk, 'outcome': 'found', 'checked_at': timezone.now().isoformat(),
            'register': {'name': 'PRIVATE late provider name', 'profession': 'Pharmacist', 'registration_status': 'Registered',
                         'registration_type': 'General', 'expiry_date': '2099-11-30', 'conditions': False, 'undertakings': False, 'reprimands': False},
            'error': ''}


@override_settings(STORAGES=STORAGES, AHPRA_SOURCE='desktop')
class AccountErasureProviderTests(ErasureFixture, TestCase):
    def test_in_flight_abn_result_cannot_restore_contact_identity(self):
        def lookup(_number):
            self.erase()
            return 'PRIVATE restored legal name', 'synthetic html'
        with mock.patch('onboarding.tasks.abn_lookup', side_effect=lookup), \
                mock.patch('onboarding.tasks._parse_abn_html_fields') as parse:
            verify_abn_task.run('OtherStaffOnboarding', self.profile.pk, '51824753556', 'Private', 'Name', 'private@example.test', note_field='abn_verification_note')
        parse.assert_not_called()
        self.assert_erased()

    def test_in_flight_document_ocr_and_skill_results_cannot_restore_private_notes(self):
        def ocr(*_args):
            self.erase()
            return False, 'PRIVATE restored note'
        with mock.patch('onboarding.tasks._document_name_check', side_effect=ocr):
            verify_filefield_task.run('OtherStaffOnboarding', self.profile.pk, 'certificate',
                verification_field='certificate_verified', note_field='certificate_verification_note')
        self.assert_erased()
        with mock.patch('onboarding.tasks._document_name_check') as late_ocr:
            verify_skill_certificate_task.run('OtherStaffOnboarding', self.profile.pk, 'VACCINATION', 'required/synthetic-skill.pdf')
        late_ocr.assert_not_called()
        self.assert_erased()

    def test_late_legacy_ahpra_write_and_new_tasks_stop_at_erased_account(self):
        self.erase()
        _update_ahpra_fields('OtherStaffOnboarding', self.profile.pk, True, 'PRIVATE restored name')
        with mock.patch('onboarding.tasks.ahpra_lookup') as lookup, \
                mock.patch('onboarding.tasks.async_task') as dispatched, \
                mock.patch('onboarding.emails.notify_superuser_on_onboarding') as notified:
            verify_ahpra_task.run('OtherStaffOnboarding', self.profile.pk, 'PHA0000000001', 'Private', 'Name', 'private@example.test')
            run_all_verifications.run('OtherStaffOnboarding', self.profile.pk)
        lookup.assert_not_called(); dispatched.assert_not_called(); notified.assert_not_called()
        self.profile.refresh_from_db()
        self.assertFalse(self.profile.ahpra_verification_note)
        self.assertIsNone(enqueue_check(self.profile, 'PHA0000000001', 'onboarding'))
        record_gov_id_result(self.profile, True, GovIdCheckMethod.AUTOMATIC_OCR, note='PRIVATE late ID result')
        self.profile.refresh_from_db()
        self.assertFalse(self.profile.gov_id_verification_note)
        self.assertIsNone(self.profile.gov_id_checked_at)
        self.assert_erased()

    def test_in_flight_skill_result_does_not_restore_the_erased_note(self):
        def ocr(*_args):
            self.erase()
            return False, 'PRIVATE late skill note'
        with mock.patch('onboarding.tasks._document_name_check', side_effect=ocr):
            verify_skill_certificate_task.run('OtherStaffOnboarding', self.profile.pk, 'VACCINATION', 'required/synthetic-skill.pdf')
        self.assert_erased()

    def test_completed_check_keeps_outcome_but_erases_unneeded_payload_and_blocks_late_repair(self):
        check = self.check(status='done', outcome='verified', completed_at=timezone.now(), needs_attention=True,
            register_data={'name': 'PRIVATE register name'}, repair_summary='PRIVATE repair', note='PRIVATE note')
        self.erase()
        check.refresh_from_db()
        self.assertEqual(check.outcome, 'verified')
        self.assertEqual(check.register_data, {})
        self.assertFalse(check.needs_attention)
        self.assertFalse(store_repair_report({'check_id': check.pk, 'summary': 'PRIVATE returned repair', 'branch': 'synthetic'}))
        check.refresh_from_db(); self.assertEqual(check.repair_summary, '')

    def test_late_extension_error_cannot_restore_error_detail_or_start_fallback(self):
        self.erase()
        late = self.check(status='sent')
        late.stage = 'extension'; late.save(update_fields=['stage'])
        payload = {**self.provider_result(late), 'outcome': 'error', 'register': None, 'error': 'PRIVATE provider error'}
        with mock.patch('onboarding.verification.desktop.get_channel_layer') as dispatch:
            self.assertFalse(handle_verifier_result(payload, 'extension'))
        dispatch.assert_not_called()
        late.refresh_from_db()
        self.assertEqual((late.status, late.extension_error, late.register_data), ('done', '', {}))
        self.assert_erased()

    def test_queued_claim_and_in_flight_desktop_result_recheck_account_and_discard_payload(self):
        self.erase()
        # Represents a queue job created before erasure whose insertion/worker
        # handoff completed later. Its row identity alone does not authorize I/O.
        queued = self.check(status='pending')
        self.assertEqual(claim_checks(check_id=queued.pk, stage='bridge'), [])
        queued.refresh_from_db(); self.assertEqual(queued.status, 'done')
        late = self.check(status='sent', needs_attention=True, register_data={'name': 'PRIVATE'})
        self.assertFalse(handle_verifier_result(self.provider_result(late), 'bridge'))
        late.refresh_from_db()
        self.assertEqual((late.status, late.register_data, late.note, late.needs_attention), ('done', {}, '', False))
        self.assertFalse(store_repair_report({'check_id': late.pk, 'summary': 'PRIVATE repair', 'branch': 'synthetic'}))
        self.assert_erased()


@override_settings(STORAGES=STORAGES)
class AccountErasureProviderConcurrencyTests(ErasureFixture, TransactionTestCase):
    def test_contended_provider_row_defers_erasure_without_a_lock_order_deadlock(self):
        if connection.vendor != 'postgresql': self.skipTest('Real PostgreSQL NOWAIT locks required.')
        held, release = Event(), Event()
        def provider():
            close_old_connections()
            try:
                with transaction.atomic():
                    row = OtherStaffOnboarding.objects.select_for_update().get(pk=self.profile.pk)
                    held.set()
                    if not release.wait(8): raise AssertionError('Provider lock not released.')
                    row.short_bio = 'PRIVATE finishing result'
                    row.save(update_fields=['short_bio'])
            finally: close_old_connections()
        with ThreadPoolExecutor(max_workers=1) as pool:
            job = pool.submit(provider)
            self.assertTrue(held.wait(5))
            try:
                with self.assertRaises(OperationalError): finalize_account_deletion(self.user.pk, now=self.due)
                self.assertIsNone(type(self.user).objects.get(pk=self.user.pk).deleted_at)
            finally: release.set()
            job.result(timeout=10)
        self.assertEqual(process_due_account_deletions(now=self.due), 1)
        self.assert_erased()
