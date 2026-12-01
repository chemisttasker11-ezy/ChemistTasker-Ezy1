"""Scheduled standalone service uses the same authority, source and exact ledger."""
from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase

from client_profile.characterization_support import client_for
from workforce.leave_accrual_jobs import run_standalone_accrual_batch
from workforce.leave_accrual_run_models import LeaveAccrualRun
from workforce.leave_balance_models import LeaveBalanceEntry
from workforce.leave_balance_budget import funding_plan
from workforce.tests.test_standalone_leave import StandaloneLeaveFixture


class StandaloneAccrualJobContracts(StandaloneLeaveFixture, TestCase):
    def test_daily_credit_reuses_cursor_and_repeat_runs_do_not_double_accrue(self):
        account = self.open_account()
        first = run_standalone_accrual_batch()
        self.assertEqual(first['posted'], 1)
        second = run_standalone_accrual_batch()
        self.assertEqual(second['posted'], 0)
        self.assertEqual(second['results'][0]['status'], 'UP_TO_DATE')
        self.assertEqual(account.entries.filter(kind='ACCRUAL').count(), 1)
        self.assertEqual(str(account.entries.get(kind='ACCRUAL').quantity), '11.692308')
        self.assertFalse(self.pharmacy.use_chemisttasker_payroll)
        response = client_for(self.owner).get('/api/v1/workforce/leave-balance-administration/', {'pharmacy_id': self.pharmacy.pk})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['accrual_reviews'][0]['status'], 'UP_TO_DATE')

    def test_current_owner_authority_and_changed_hours_fail_closed_with_recorded_review(self):
        account = self.open_account()
        self.owner.is_active = False
        self.owner.save(update_fields=['is_active'])
        result = run_standalone_accrual_batch()
        self.assertEqual(result['review_required'], 1)
        self.assertEqual(LeaveAccrualRun.objects.latest('pk').code, 'LEAVE_ADMIN_FORBIDDEN')
        self.assertFalse(account.entries.filter(kind='ACCRUAL').exists())
        self.owner.is_active = True
        self.owner.save(update_fields=['is_active'])
        self.terms.employment_type = 'PART_TIME'
        self.terms.save(update_fields=['employment_type'])
        self.assertEqual(run_standalone_accrual_batch()['review_required'], 1)
        self.assertFalse(account.entries.filter(kind='ACCRUAL').exists())

    def test_external_mode_posts_no_standalone_credit_and_batches_are_bounded(self):
        first = self.open_account(mode='EXTERNAL')
        second = self.open_account(code='PERSONAL')
        result = run_standalone_accrual_batch(limit=1)
        self.assertEqual(result['processed'], 1)
        self.assertEqual(result['next_cursor'], first.pk)
        self.assertEqual(result['results'][0]['status'], 'EXTERNAL')
        self.assertFalse(LeaveBalanceEntry.objects.filter(kind='ACCRUAL').exists())
        following = run_standalone_accrual_batch(after_account_id=result['next_cursor'], limit=1)
        self.assertEqual(following['results'][0]['account_id'], second.pk)
        self.assertEqual(following['posted'], 1)
        self.assertIsNone(following['next_cursor'])
        for values in [{'limit': 101}, {'after_account_id': -1}, {'now': self.now + timedelta(days=1)}]:
            with self.subTest(values=values), self.assertRaises(ValueError):
                run_standalone_accrual_batch(**values)

    def test_protected_unpaid_approval_remains_valid_and_changed_future_funding_is_reported(self):
        account = self.open_account(code='PERSONAL')
        sick = self.approve(self.leave('SICK'))
        unpaid = self.approve(self.leave('UNPAID', start_at='2026-03-03T00:00:00+10:00', end_at='2026-03-28T00:00:00+10:00'))
        self.assertEqual(unpaid.status, 'APPROVED')
        self.assertFalse(funding_plan(account)['sufficient'])
        result = run_standalone_accrual_batch()
        self.assertEqual(result['review_required'], 1)
        self.assertEqual(result['posted'], 1, 'Already earned entitlement must still be retained.')
        audit = LeaveAccrualRun.objects.latest('pk')
        self.assertEqual(audit.code, 'LEAVE_BALANCE_INSUFFICIENT')
        self.assertIsNotNone(audit.entry_id)
        sick.refresh_from_db(); unpaid.refresh_from_db()
        self.assertEqual((sick.status, unpaid.status), ('APPROVED', 'APPROVED'))
        self.assertEqual(account.entries.filter(kind='COMMITMENT', reversal__isnull=True).count(), 1)

    def test_celery_continuation_carries_only_bounded_cursor_and_keeps_task_result(self):
        from workforce.tasks import post_due_standalone_leave_accruals
        result = {'next_cursor': 123, 'processed': 100}
        with patch('workforce.tasks.run_standalone_accrual_batch', return_value=result) as run, patch.object(post_due_standalone_leave_accruals, 'delay') as schedule:
            self.assertEqual(post_due_standalone_leave_accruals(77), result)
        run.assert_called_once_with(after_account_id=77)
        schedule.assert_called_once_with(123)
