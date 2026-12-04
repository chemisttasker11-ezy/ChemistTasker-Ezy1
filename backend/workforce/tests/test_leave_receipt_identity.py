"""HTTP receipts identify persisted commands for exact client recovery, without payroll."""
from django.test import TestCase

from client_profile.characterization_support import client_for
from workforce.leave_administration_models import LeaveAdministratorGrant
from workforce.leave_balance_models import LeaveBalanceImport
from workforce.leave_balance_policy import fingerprint
from workforce.tests.test_leave_administration import LeaveAdministrationFixture, ROOT
from workforce.tests.test_standalone_leave import StandaloneLeaveFixture


class ReceiptRequests:
    def post_receipt(self, kind, body):
        client = client_for(self.owner)
        first = client.post(ROOT + kind + '/', body, format='json')
        self.assertEqual(first.status_code, 200, first.data)
        replay = client.post(ROOT + kind + '/', body, format='json')
        self.assertEqual(replay.status_code, 200, replay.data)
        self.assertEqual(replay.data, first.data)
        self.assertEqual(first.data['pharmacy_id'], self.pharmacy.pk)
        return first.data


class LeaveAdministrationReceiptIdentity(ReceiptRequests, LeaveAdministrationFixture, TestCase):
    def test_opening_adjustment_and_reversal_identify_the_saved_batch_and_original_fact(self):
        body = self.import_payload(amount='10')
        opening = self.post_receipt('opening-import', body)
        batch = LeaveBalanceImport.objects.get(pk=opening['import_id'])
        self.assertEqual(opening['preview_hash'], body['preview_hash'])
        self.assertEqual(opening['preview_hash'], fingerprint(batch.evidence))
        self.assertEqual(opening['batch_key'], batch.batch_key)
        account_id = opening['receipts'][0]['account_id']
        adjustment = self.post_receipt('adjustments', {
            'pharmacy_id': self.pharmacy.pk, 'account_id': account_id, 'expected_revision': 1,
            'source_key': 'receipt-correction', 'source_version': '1', 'amount': '-2.5',
            'effective_at': self.now.isoformat(), 'reason': 'Synthetic certified correction',
            'source_reference': 'Retained corrected statement'})
        self.assertEqual((adjustment['account_id'], adjustment['kind'], adjustment['quantity']),
                         (account_id, 'ADJUSTMENT', '-2.500000'))
        self.assertEqual(adjustment['source_key'], 'receipt-correction')
        self.assertIsNone(adjustment['leave_id'])
        reversed_receipt = self.post_receipt('reversals', {
            'pharmacy_id': self.pharmacy.pk, 'entry_id': adjustment['entry_id'],
            'source_key': 'receipt-reversal', 'source_version': '1',
            'reason': 'Correction withdrawn', 'source_reference': 'Retained reversal statement'})
        self.assertEqual(reversed_receipt['reverses_id'], adjustment['entry_id'])
        self.assertEqual(reversed_receipt['account_id'], account_id)
        self.assertIsNone(reversed_receipt['leave_id'])

    def test_grant_replay_identifies_original_command_after_a_later_revocation(self):
        body = {'pharmacy_id': self.pharmacy.pk, 'user_id': self.admin_user.pk, 'expected_version': 0,
            'enabled': True, 'operations': ['READ_BALANCES'], 'request_key': 'receipt-grant',
            'reason': 'Explicit owner designation'}
        first = self.post_receipt('grants', body)
        self.assertEqual(first['request_key'], 'receipt-grant')
        revoked = self.post_receipt('grants', {**body, 'expected_version': 1, 'enabled': False,
            'operations': [], 'request_key': 'receipt-revocation', 'reason': 'Explicit revocation'})
        self.assertEqual(revoked['supersedes_id'], first['id'])
        replay = client_for(self.owner).post(ROOT + 'grants/', body, format='json')
        self.assertEqual(replay.status_code, 200, replay.data)
        self.assertEqual(replay.data, first)
        self.assertEqual(LeaveAdministratorGrant.objects.count(), 2)


class StandaloneLeaveReceiptIdentity(ReceiptRequests, StandaloneLeaveFixture, TestCase):
    def test_policy_and_employment_receipts_retain_their_actual_scope_and_request_identity(self):
        policies = self.post_receipt('policies', {'pharmacy_id': self.pharmacy.pk,
            'effective_from': '2026-01-01', 'expected_versions': {'ANNUAL': 0, 'PERSONAL': 0}})
        self.assertEqual({row['scope_id'] for row in policies['policies']}, {row.scope_id for row in self.policies})
        self.assertEqual({row['effective_from'] for row in policies['policies']}, {'2026-01-01'})
        certification = self.post_receipt('certifications', {
            'pharmacy_id': self.pharmacy.pk, 'membership_id': self.member.pk,
            'engagement_id': self.terms.pk, 'expected_version': 0,
            'effective_from': '2026-01-01', 'effective_to': None, 'coverage': self.coverage,
            'ordinary_schedule': self.schedule, 'use_engagement_pattern': False,
            'source_reference': 'Synthetic signed complete ordinary-hours record', 'request_key': 'initial-certification'})
        self.assertEqual(certification['id'], self.certification.pk)
        self.assertEqual(certification['request_key'], self.certification.request_key)
        self.assertEqual(certification['membership_id'], self.member.pk)

    def test_source_accrual_and_service_receipts_keep_account_and_source_revision(self):
        account = self.open_account()
        source = self.post_receipt('sources', {'pharmacy_id': self.pharmacy.pk, 'account_id': account.pk,
            'expected_revision': 1, 'expected_source_version': 0, 'mode': 'STANDALONE',
            'cutover_at': self.opening_at.isoformat(), 'target_posted': None,
            'source_reference': 'Explicit synthetic source selection', 'request_key': 'source-ANNUAL'})
        self.assertEqual((source['account_id'], source['request_key'], source['version']), (account.pk, 'source-ANNUAL', 1))
        accrual = self.post_receipt('accruals', {'pharmacy_id': self.pharmacy.pk, 'account_id': account.pk,
            'through': self.now.isoformat(), 'request_key': 'receipt-accrual'})
        self.assertEqual((accrual['account_id'], accrual['source_key'], accrual['source_type']),
                         (account.pk, 'receipt-accrual', 'STANDALONE_ACCRUAL'))
        self.assertIsNone(accrual['leave_id'])
        service = self.post_receipt('service-evidence', {'pharmacy_id': self.pharmacy.pk,
            'membership_id': self.member.pk, 'source_key': 'receipt-service', 'expected_version': 0,
            'start_at': self.start.isoformat(), 'end_at': self.end.isoformat(),
            'treatment': 'PAID_LEAVE', 'source_reference': 'Synthetic paid-service certification'})
        self.assertEqual((service['membership_id'], service['source_key'], service['version']), (self.member.pk, 'receipt-service', 1))

    def test_advance_and_taken_receipts_bind_the_specific_leave_without_repeating_credit(self):
        account = self.open_account()
        leave = self.leave(start_at='2026-02-03T09:00:00+10:00', end_at='2026-02-03T17:06:00+10:00')
        advance = self.post_receipt('advances', {'pharmacy_id': self.pharmacy.pk, 'account_id': account.pk,
            'leave_id': leave.pk, 'amount': '7.6', 'employee_signed_at': self.opening_at.isoformat(),
            'employer_signed_at': self.opening_at.isoformat(), 'employee_under_18': False, 'guardian_signed_at': None,
            'document_reference': 'Synthetic retained signed annual advance', 'request_key': 'receipt-advance'})
        self.assertEqual((advance['account_id'], advance['leave_id'], advance['request_key']),
                         (account.pk, leave.pk, 'receipt-advance'))
        self.approve(leave)
        taken = self.post_receipt('taken', {'pharmacy_id': self.pharmacy.pk, 'account_id': account.pk,
            'leave_id': leave.pk, 'source_reference': 'Synthetic completed approved absence', 'request_key': 'receipt-taken'})
        self.assertEqual((taken['account_id'], taken['leave_id'], taken['source_key'], taken['quantity']),
                         (account.pk, leave.pk, 'receipt-taken', '-7.600000'))
        self.assertEqual(taken['source_type'], 'LEAVE_TAKEN')
        self.assertIsNone(taken['reverses_id'])
        self.pharmacy.refresh_from_db()
        self.assertFalse(self.pharmacy.use_chemisttasker_payroll)
