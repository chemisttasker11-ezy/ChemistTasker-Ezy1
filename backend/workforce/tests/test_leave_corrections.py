"""Canonical approval correction: ledger, staffing, source and current authority."""
from copy import deepcopy
from datetime import timedelta

from django.core.exceptions import PermissionDenied
from django.test import TestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy
from workforce.leave_balance_ledger import balance
from workforce.leave_balance_models import LeaveBalanceEntry
from workforce.leave_balance_policy import LeaveBalanceConflict
from workforce.leave_corrections import correction_preview, correct_approved_leave
from workforce.leave_entitlement_models import LeaveApprovalCorrection
from workforce.leave_service import decide_leave
from workforce.leave_settlement import settle_completed_leave
from workforce.leave_staffing import staffing_preview
from workforce.roster.cover_vacancies import open_roster_cover
from workforce.tests.test_standalone_leave import StandaloneLeaveFixture


class LeaveCorrectionFixture(StandaloneLeaveFixture):
    def correction(self, leave, **changes):
        leave.refresh_from_db()
        reviewed = changes.pop('review_hash', None) or correction_preview(self.owner, leave)['review_hash']
        return correct_approved_leave(self.owner, self.pharmacy, **{'leave_id': leave.pk,
            'request_key': 'agreed-correction', 'review_hash': reviewed,
            'reason': 'Employee and manager agreed the original absence was incorrect',
            'source_reference': 'Synthetic retained correction agreement', 'replacement': None, **changes})


class LeaveApprovalCorrectionContracts(LeaveCorrectionFixture, TestCase):
    def test_withdrawal_is_atomic_append_only_and_replay_identifies_the_same_facts(self):
        account = self.open_account('50')
        leave = self.approve(self.leave())
        original = deepcopy(leave.pay_treatment_snapshot)
        approver, approved_at = leave.decided_by_id, leave.decided_at
        reviewed = correction_preview(self.owner, leave)['review_hash']
        row = self.correction(leave, review_hash=reviewed)
        leave.refresh_from_db()
        self.assertEqual(leave.status, 'CANCELLED')
        self.assertEqual((leave.pay_treatment_snapshot, leave.decided_by_id, leave.decided_at), (original, approver, approved_at))
        self.assertEqual(len(row.reversal_ids), 1)
        account.refresh_from_db()
        self.assertEqual(balance(account)['available'], '50.000000')
        self.assertEqual(balance(account)['approved_commitments'], '0.000000')
        self.assertEqual(self.correction(leave, review_hash=reviewed).pk, row.pk)
        with self.assertRaises(LeaveBalanceConflict):
            self.correction(leave, review_hash=reviewed, reason='A different command may not reuse the identity')
        self.assertEqual(LeaveApprovalCorrection.objects.count(), 1)
        self.assertEqual(LeaveBalanceEntry.objects.filter(kind='REVERSAL').count(), 1)

    def test_date_or_type_correction_creates_pending_replacement_without_second_approval_path(self):
        self.open_account('50')
        leave = self.approve(self.leave())
        row = self.correction(leave, replacement={'leave_type': 'SICK',
            'start_at': (self.start + timedelta(days=1)).isoformat(),
            'end_at': (self.end + timedelta(days=1)).isoformat(), 'note': 'Corrected at employee request'})
        self.assertEqual((row.replacement.status, row.replacement.user_id, row.replacement.membership_id),
                         ('PENDING', self.worker.pk, self.member.pk))
        self.assertEqual(row.replacement.pay_treatment_snapshot, {})
        self.assertFalse(row.replacement.balance_entries.exists())

    def test_booked_cover_and_original_worker_are_explicitly_preserved_after_review(self):
        self.open_account('50')
        assignment = self.assignment()
        leave = self.leave()
        choices = [{key: value[key] for key in ('assignment_id', 'start_at', 'end_at')} | {'action': 'NEEDS_COVER'}
                   for value in staffing_preview(leave)]
        decide_leave(self.owner, leave.pk, 'APPROVED', staffing_decisions=choices,
                     balance_token=self.quote(leave)['approval_token'])
        vacancy = open_roster_cover(self.owner, assignment.pk)
        assignment.refresh_from_db()
        original = assignment.__class__.objects.values().get(pk=assignment.pk)
        row = self.correction(leave)
        self.assertEqual(row.staffing_snapshot[0]['result'], 'RETAIN_RELEASED_OR_BOOKED_COVER')
        self.assertEqual(assignment.__class__.objects.values().get(pk=assignment.pk), original)
        vacancy.refresh_from_db()
        self.assertEqual(vacancy.status, 'OPEN')

    def test_changed_assignment_or_cover_review_rolls_back_the_whole_correction(self):
        self.open_account('50')
        leave = self.approve(self.leave())
        reviewed = correction_preview(self.owner, leave)['review_hash']
        self.assignment()
        with self.assertRaises(LeaveBalanceConflict):
            self.correction(leave, review_hash=reviewed)
        leave.refresh_from_db()
        self.assertEqual(leave.status, 'APPROVED')
        self.assertFalse(LeaveApprovalCorrection.objects.exists())
        self.assertFalse(LeaveBalanceEntry.objects.filter(kind='REVERSAL').exists())

    def test_taken_history_is_reversed_once_without_restoring_an_obsolete_commitment(self):
        account = self.open_account('50')
        leave = self.leave(start_at='2026-02-03T09:00:00+10:00', end_at='2026-02-03T17:06:00+10:00')
        self.approve(leave)
        taken = settle_completed_leave(self.owner, account.pk, leave_id=leave.pk,
            request_key='actual-completed', source_reference='Synthetic approved absence completion')
        row = self.correction(leave)
        reversal = LeaveBalanceEntry.objects.get(pk=row.reversal_ids[0])
        self.assertEqual(reversal.reverses_id, taken.pk)
        account.refresh_from_db()
        self.assertEqual(balance(account)['posted'], '50.000000')
        self.assertEqual(balance(account)['approved_commitments'], '0.000000')

    def test_current_authority_foreign_scope_and_strict_http_receipts(self):
        self.open_account('50')
        leave = self.approve(self.leave())
        review = correction_preview(self.owner, leave)
        root = '/api/v1/workforce/leave-balance-administration/'
        state = client_for(self.owner).get(root, {'pharmacy_id': self.pharmacy.pk})
        self.assertEqual(state.status_code, 200, state.data)
        self.assertEqual(state.data['leave_requests'][0]['correction_review']['review_hash'], review['review_hash'])
        body = {'pharmacy_id': self.pharmacy.pk, 'leave_id': leave.pk, 'request_key': 'http-correction',
            'review_hash': review['review_hash'], 'reason': 'Agreed correction', 'source_reference': 'Retained evidence', 'replacement': None}
        self.assertEqual(client_for(self.worker).post(root + 'approval-corrections/', body, format='json').status_code, 403)
        other, pharmacy = make_owner_with_pharmacy('Another correction scope')
        self.assertEqual(client_for(other).post(root + 'approval-corrections/', {**body, 'pharmacy_id': pharmacy.pk}, format='json').status_code, 400)
        self.assertEqual(client_for(self.owner).post(root + 'approval-corrections/', {**body, 'quantity': '50'}, format='json').status_code, 400)
        response = client_for(self.owner).post(root + 'approval-corrections/', body, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual((response.data['leave_id'], response.data['review_hash'], response.data['status']),
                         (leave.pk, review['review_hash'], 'CANCELLED'))
        self.owner.is_active = False
        self.owner.save(update_fields=['is_active'])
        with self.assertRaises(PermissionDenied):
            correct_approved_leave(self.owner, self.pharmacy, **{key: value for key, value in body.items() if key != 'pharmacy_id'})
