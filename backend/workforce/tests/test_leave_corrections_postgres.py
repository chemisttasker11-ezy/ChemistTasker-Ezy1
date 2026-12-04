"""Independent PostgreSQL connections protect correction and dated-hour facts."""
from queue import Queue
from threading import Event, Thread
from unittest import skipUnless
from unittest.mock import patch

from django.core.exceptions import ValidationError
from django.db import close_old_connections, connection
from django.test import TransactionTestCase

from workforce.leave_corrections import correct_approved_leave, correction_preview
from workforce.leave_entitlement_models import LeaveApprovalCorrection, LeaveDatedHoursCertification
from workforce.leave_settlement import settle_completed_leave
from workforce.tests.test_leave_dated_hours import DatedHoursFixture


@skipUnless(connection.vendor == 'postgresql', 'Requires real PostgreSQL locks and independent connections.')
class LeaveCorrectionRaces(DatedHoursFixture, TransactionTestCase):
    def run_threads(self, calls):
        results, threads = Queue(), []
        def run(call):
            close_old_connections()
            try:
                results.put(call())
            except Exception as exc:
                results.put(exc)
            finally:
                connection.close()
        for call in calls:
            thread = Thread(target=run, args=(call,), daemon=True)
            thread.start(); threads.append(thread)
        for thread in threads:
            thread.join(15)
        self.assertTrue(all(not thread.is_alive() for thread in threads), 'Canonical source lock order deadlocked')
        return [results.get(timeout=2) for _ in threads]

    def correction_call(self, leave):
        leave.refresh_from_db()
        review = correction_preview(self.owner, leave)['review_hash']
        return lambda: correct_approved_leave(self.owner, self.pharmacy, leave_id=leave.pk,
            request_key='concurrent-correction', review_hash=review, reason='Retained agreed withdrawal',
            source_reference='Synthetic concurrent agreed correction', replacement=None).pk

    def test_duplicate_correctors_return_one_receipt_and_one_linked_reversal(self):
        account = self.open_account('50')
        leave = self.approve(self.leave())
        call = self.correction_call(leave)
        results = self.run_threads([call, call])
        self.assertEqual(results, [LeaveApprovalCorrection.objects.get(leave=leave).pk] * 2)
        self.assertEqual(account.entries.filter(source_type='LEAVE_APPROVAL_CORRECTION').count(), 1)

    def test_taken_and_correction_race_never_double_release_or_leave_an_active_debit_on_cancelled_leave(self):
        account = self.open_account('50')
        leave = self.leave(start_at='2026-02-03T09:00:00+10:00', end_at='2026-02-03T17:06:00+10:00')
        self.approve(leave)
        results = self.run_threads([self.correction_call(leave), lambda: settle_completed_leave(self.owner,
            account.pk, leave_id=leave.pk, request_key='settle-racing', source_reference='Completed absence').pk])
        self.assertTrue(any(isinstance(value, int) for value in results), results)
        self.assertTrue(all(isinstance(value, (int, ValidationError)) for value in results), results)
        leave.refresh_from_db()
        active = account.entries.filter(kind__in=['COMMITMENT', 'TAKEN'], reversal__isnull=True)
        if leave.status == 'CANCELLED':
            self.assertFalse(active.exists())
            self.assertEqual(LeaveApprovalCorrection.objects.filter(leave=leave).count(), 1)
        else:
            self.assertEqual(leave.status, 'APPROVED')
            self.assertEqual(active.count(), 1)
            self.assertFalse(LeaveApprovalCorrection.objects.exists())

    def test_identical_dated_certifiers_share_one_version_and_receipt(self):
        values = self.run_threads([lambda: self.dated().pk, lambda: self.dated().pk])
        row = LeaveDatedHoursCertification.objects.get(membership=self.member)
        self.assertEqual(values, [row.pk, row.pk])

    def test_dated_source_and_approval_have_one_worker_serialization_order(self):
        self.open_account('50')
        leave = self.leave()
        token = self.quote(leave)['approval_token']
        from workforce.leave_service import decide_leave
        results = self.run_threads([lambda: self.dated().pk, lambda: decide_leave(self.owner,
            leave.pk, 'APPROVED', staffing_decisions=[], balance_token=token).status])
        self.assertTrue(all(isinstance(value, (int, str, ValidationError)) for value in results), results)
        self.assertEqual(sum(not isinstance(value, ValidationError) for value in results), 1, results)
        leave.refresh_from_db()
        self.assertNotEqual(leave.status == 'APPROVED', LeaveDatedHoursCertification.objects.exists())
