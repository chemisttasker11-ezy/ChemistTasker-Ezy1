import json
from datetime import datetime, timedelta, timezone as datetime_timezone
from io import StringIO
from unittest.mock import patch

from django.core.management import call_command
from django.db import connection
from django.test import SimpleTestCase, TestCase
from django.test.utils import CaptureQueriesContext

from billing.financial_retention_report import (
    nominal_creation_anniversary,
    recorded_payment_creation_age_report,
)
from billing.models import OwnerSubscription, ShiftPayment, SubscriptionPaymentReceipt
from client_profile.characterization_support import make_owner_with_pharmacy


UTC = datetime_timezone.utc


class NominalFinancialAnniversaryTests(SimpleTestCase):
    def test_adds_calendar_years_to_the_UTC_creation_instant(self):
        creation = datetime(2019, 12, 2, 1, 0, tzinfo=datetime_timezone(timedelta(hours=10)))
        self.assertEqual(nominal_creation_anniversary(creation), datetime(2026, 12, 1, 15, 0, tzinfo=UTC))

    def test_unknown_and_ambiguous_inputs_are_not_guessed(self):
        for creation in (None, datetime(2019, 12, 1), datetime(2020, 2, 29, tzinfo=UTC), '2019-12-01'):
            with self.subTest(creation=creation):
                self.assertIsNone(nominal_creation_anniversary(creation))
        with self.assertRaises(ValueError):
            recorded_payment_creation_age_report(as_of=datetime(2026, 12, 1))


class FinancialRecordAgeReportTests(TestCase):
    as_of = datetime(2026, 12, 1, 15, 0, tzinfo=UTC)

    def setUp(self):
        self.owner, _ = make_owner_with_pharmacy('Synthetic age report')
        self.subscription = OwnerSubscription.objects.create(owner=self.owner)

    def payment(self, created_at, *, status='paid'):
        later_payment_time = self.as_of - timedelta(days=1)
        with patch('django.utils.timezone.now', return_value=created_at):
            return ShiftPayment.objects.create(owner=self.owner, payment_type='fulfillment', payment_method='card',
                status=status, amount_aud='1.00', paid_at=later_payment_time)

    def receipt(self, created_at, synthetic_number):
        with patch('django.utils.timezone.now', return_value=created_at):
            return SubscriptionPaymentReceipt.objects.create(subscription=self.subscription,
                provider_invoice_id=f'in_synthetic_{synthetic_number}', provider_subscription_id='sub_synthetic',
                provider_customer_id='cus_synthetic', component='base', amount_paid_cents=100)

    def test_uses_each_records_creation_not_payment_activity_or_other_record_dates(self):
        self.payment(datetime(2019, 12, 1, 15, 0, tzinfo=UTC), status='refunded')
        self.payment(datetime(2019, 12, 1, 15, 1, tzinfo=UTC), status='partially_refunded')
        self.payment(datetime(2018, 1, 1, tzinfo=UTC), status='pending')
        self.payment(datetime(2018, 1, 1, tzinfo=UTC), status='failed')
        self.payment(self.as_of + timedelta(days=1))
        self.receipt(datetime(2020, 2, 29, tzinfo=UTC), 1)
        self.receipt(datetime(2019, 12, 1, 15, 0, tzinfo=UTC), 2)
        self.receipt(datetime(2019, 12, 1, 15, 1, tzinfo=UTC), 3)
        report = recorded_payment_creation_age_report(as_of=self.as_of)
        for record_type in ('paid_or_refunded_shift_payment', 'subscription_payment_receipt'):
            self.assertEqual(report['records'][record_type], {
                'before_nominal_anniversary': 1, 'at_or_after_nominal_anniversary': 1,
                'unknown_or_ambiguous': 1,
            })
        self.assertEqual(report['disposal_eligibility'], 'not_assessed')
        self.assertEqual(report['legal_holds'], 'not_assessed_and_unchanged')
        self.assertEqual(report['other_record_categories'], 'not_assessed')

    def test_operator_command_outputs_only_aggregates_and_executes_no_writes(self):
        self.receipt(datetime(2019, 1, 1, tzinfo=UTC), 4)
        output = StringIO()
        with patch('django.utils.timezone.now', return_value=self.as_of), CaptureQueriesContext(connection) as queries:
            call_command('report_financial_record_creation_ages', stdout=output)
        self.assertTrue(queries.captured_queries)
        # PostgreSQL may stream SELECT via a driver-managed DECLARE cursor.
        self.assertTrue(all(query['sql'].lstrip().upper().startswith(('SELECT', 'DECLARE', 'CLOSE'))
                            for query in queries), [query['sql'] for query in queries])
        raw = output.getvalue()
        self.assertNotIn('in_synthetic', raw)
        self.assertNotIn('cus_synthetic', raw)
        self.assertNotIn(self.owner.email, raw)
        self.assertEqual(json.loads(raw)['records']['subscription_payment_receipt']['at_or_after_nominal_anniversary'], 1)
