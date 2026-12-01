"""Populated purchase/leave facts must survive the exact recovery comparator."""
import importlib.util
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import skipUnless
from unittest.mock import patch

from django.db import IntegrityError, connection, transaction
from django.test import TestCase, override_settings
from django.test.utils import CaptureQueriesContext

from billing.models import PostingPurchase, PostingPurchaseAttempt, PostingPurchaseRequest
from testing import recovery_engine_fixture as engines
from core import test_recovery_fixture as fixture
from core.test_recovery_package_c import disposable_test_database
from workforce.leave_balance_models import LeaveBalanceEntry, LeaveBalanceImport, LeaveBalanceScope
from workforce.models import WorkforceLeaveRequest


def comparator():
    path = Path(__file__).resolve().parents[2] / 'scripts' / 'compare-recovery-inventories.py'
    spec = importlib.util.spec_from_file_location('recovery_inventory_comparator', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def raw_change(model, primary_key, column, value):
    """Corrupt a disposable recovered row, never weaken the application guards."""
    table = connection.ops.quote_name(model._meta.db_table)
    field = connection.ops.quote_name(column)
    with connection.cursor() as cursor:
        cursor.execute(f'UPDATE {table} SET {field} = %s WHERE id = %s', [value, primary_key])


@skipUnless(connection.vendor == 'postgresql', 'Recovery controls require PostgreSQL')
class RecoveryEngineOmissionTests(TestCase):
    def setUp(self):
        self.enterContext(patch.object(fixture, 'guard', disposable_test_database))
        fixture.seed_baseline()

    def test_skipping_the_engine_seed_cannot_pass_the_candidate_rehearsal(self):
        with patch.object(engines, 'seed_engines'), self.assertRaisesMessage(AssertionError, 'posting request receipts'):
            fixture.seed_candidate()

    def test_skipping_only_the_leave_seed_cannot_pass_the_candidate_rehearsal(self):
        with patch.object(engines, 'seed_leave_balance'), self.assertRaisesMessage(AssertionError, 'leave opening import'):
            fixture.seed_candidate()

    def test_candidate_seed_supplies_the_client_host_without_test_runner_setup(self):
        with override_settings(ALLOWED_HOSTS=['127.0.0.1']):
            fixture.seed_candidate()
            fixture.verify_candidate()


@skipUnless(connection.vendor == 'postgresql', 'Recovery controls require PostgreSQL')
class RecoveryEngineTests(TestCase):
    def setUp(self):
        self.enterContext(patch.object(fixture, 'guard', disposable_test_database))
        fixture.seed_baseline()
        fixture.seed_candidate()

    def test_candidate_contains_both_purchase_outcomes_and_append_only_leave_history(self):
        self.assertEqual(PostingPurchase.objects.count(), 2)
        self.assertEqual(PostingPurchaseRequest.objects.count(), 2)
        self.assertEqual(PostingPurchaseAttempt.objects.count(), 2)
        self.assertEqual(LeaveBalanceEntry.objects.count(), 4)
        self.assertEqual(LeaveBalanceImport.objects.count(), 1)
        self.assertEqual(LeaveBalanceScope.objects.get().policies.count(), 2)
        fixture.verify_candidate()

    def test_engine_verification_is_read_only_and_needs_no_policy_or_provider_adapter(self):
        # Seeding restores all test adapters first. Recovered verification must
        # be pure persisted-fact inspection, even with no configured policy.
        with patch('requests.sessions.Session.request', side_effect=AssertionError('No provider read.')):
            with CaptureQueriesContext(connection) as captured:
                engines.verify_engines()
        self.assertTrue(captured)
        self.assertTrue(all(row['sql'].lstrip().upper().startswith('SELECT') for row in captured),
                        [row['sql'].split()[0] for row in captured])

    def test_missing_posting_request_is_not_accepted(self):
        PostingPurchaseRequest.objects.filter(request_key=engines.PUBLISHED_REQUEST).delete()
        with self.assertRaisesMessage(AssertionError, 'posting request receipts'):
            fixture.verify_candidate()

    def test_rebound_attempt_or_modified_provider_parameters_are_not_accepted(self):
        receipts = list(PostingPurchaseRequest.objects.select_related('attempt').order_by('pk'))
        with transaction.atomic():
            PostingPurchaseRequest.objects.filter(pk=receipts[0].pk).update(attempt=receipts[1].attempt)
            with self.assertRaisesMessage(AssertionError, 'posting attempts were conflated'):
                engines.verify_posting_purchases()
            transaction.set_rollback(True)
        PostingPurchaseAttempt.objects.filter(pk=receipts[0].attempt_id).update(parameter_hash='0' * 64)
        with self.assertRaisesMessage(AssertionError, 'provider parameters'):
            engines.verify_posting_purchases()

    def test_lost_payment_invoice_or_publication_is_not_accepted(self):
        purchase = PostingPurchase.objects.get(request_receipts__request_key=engines.PUBLISHED_REQUEST)
        with transaction.atomic():
            raw_change(type(purchase.payment), purchase.payment_id, 'stripe_invoice_id', '')
            with self.assertRaisesMessage(AssertionError, 'money/invoice binding'):
                engines.verify_posting_purchases()
            transaction.set_rollback(True)
        PostingPurchase.objects.filter(pk=purchase.pk).update(published_shift=None)
        with self.assertRaisesMessage(AssertionError, 'posting publication'):
            engines.verify_posting_purchases()

    def test_late_payment_reconciliation_cannot_be_silently_cleared(self):
        PostingPurchase.objects.filter(request_receipts__request_key=engines.RECONCILIATION_REQUEST).update(
            reconciliation_reason='')
        with self.assertRaisesMessage(AssertionError, 'posting reconciliation'):
            fixture.verify_candidate()

    def test_missing_opening_receipt_cannot_masquerade_as_a_known_balance(self):
        with connection.cursor() as cursor:
            cursor.execute(f'DELETE FROM {connection.ops.quote_name(LeaveBalanceImport._meta.db_table)}')
        with self.assertRaisesMessage(AssertionError, 'leave opening import'):
            fixture.verify_candidate()

    def test_missing_reversal_is_not_replaced_by_a_recomputed_opening(self):
        reversal = LeaveBalanceEntry.objects.get(kind='REVERSAL')
        with connection.cursor() as cursor:
            cursor.execute(f'DELETE FROM {connection.ops.quote_name(LeaveBalanceEntry._meta.db_table)} WHERE id = %s',
                           [reversal.pk])
        with self.assertRaisesMessage(AssertionError, 'original and compensating facts'):
            fixture.verify_candidate()

    def test_changed_policy_pointer_and_entry_fingerprint_are_not_accepted(self):
        scope = LeaveBalanceScope.objects.get()
        with transaction.atomic():
            LeaveBalanceScope.objects.filter(pk=scope.pk).update(current_policy=scope.policies.get(version=1))
            with self.assertRaisesMessage(AssertionError, 'policy history'):
                engines.verify_leave_balance()
            transaction.set_rollback(True)
        entry = LeaveBalanceEntry.objects.get(kind='ACCRUAL')
        raw_change(LeaveBalanceEntry, entry.pk, 'request_hash', '0' * 64)
        with self.assertRaisesMessage(AssertionError, 'entry fingerprint'):
            engines.verify_leave_balance()

    def test_changed_opening_row_receipt_or_approved_state_is_not_accepted(self):
        batch = LeaveBalanceImport.objects.get()
        with transaction.atomic():
            raw_change(LeaveBalanceImport, batch.pk, 'receipts',
                       json.dumps([{**batch.receipts[0], 'quantity': '21.000000'}]))
            with self.assertRaisesMessage(AssertionError, 'certified opening receipt'):
                engines.verify_leave_balance()
            transaction.set_rollback(True)
        WorkforceLeaveRequest.objects.filter(balance_entries__kind='COMMITMENT').update(status='PENDING')
        with self.assertRaisesMessage(AssertionError, 'approval commitment'):
            engines.verify_leave_balance()

    def test_whole_inventory_rejects_even_same_length_raw_request_fingerprint_corruption(self):
        # Original raw signed quote bodies are not reconstructed from receipts.
        # The unchanged inventory comparator preserves every original cell.
        with TemporaryDirectory() as folder:
            before, after = Path(folder) / 'before.json', Path(folder) / 'after.json'
            fixture.inventory(before)
            PostingPurchaseRequest.objects.filter(request_key=engines.PUBLISHED_REQUEST).update(fingerprint='0' * 64)
            fixture.inventory(after)
            with self.assertRaisesMessage(AssertionError, 'data/schema/sequence inventory differs'):
                comparator().compare(json.loads(before.read_text()), json.loads(after.read_text()))

    def test_populated_request_and_leave_commitment_database_constraints_remain_live(self):
        for model, row in ((PostingPurchaseRequest, PostingPurchaseRequest.objects.first()),
                           (LeaveBalanceEntry, LeaveBalanceEntry.objects.get(kind='COMMITMENT'))):
            names = [field.column for field in model._meta.local_fields if not field.primary_key]
            columns = ', '.join(connection.ops.quote_name(name) for name in names)
            table = connection.ops.quote_name(model._meta.db_table)
            with self.subTest(model=model._meta.label), self.assertRaises(IntegrityError), transaction.atomic():
                with connection.cursor() as cursor:
                    cursor.execute(f'INSERT INTO {table} ({columns}) SELECT {columns} FROM {table} WHERE id = %s',
                                   [row.pk])
        fixture.verify_candidate()
