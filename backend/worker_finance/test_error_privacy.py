"""Actual finance API errors preserve useful validation without raw diagnostics."""
from contextlib import contextmanager
from io import StringIO
import logging
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_user
from invoicing.models import Invoice
from worker_finance.calculations import CalculationError
from worker_finance.models import Customer, Expense, InvoiceRevision, Payment


PRIVATE_MARKER = 'private-person@example.test /private/finance-records/secret-token'
CALCULATION_MESSAGE = 'The calculation could not be completed. Review the entered values and try again.'
TIME_MESSAGE = 'Supply valid ISO start and end times and an unpaid break in minutes.'


class FinanceErrorPrivacyTests(TestCase):
    def setUp(self):
        self.worker = make_user('PHARMACIST')
        self.client = client_for(self.worker)
        self.customer = Customer.objects.create(owner=self.worker, name='Synthetic customer')
        today = str(timezone.localdate())
        self.payload = {
            'request_key': str(uuid4()), 'customer_id': self.customer.pk,
            'invoice_date': today, 'due_date': today, 'issuer_name': 'Synthetic worker',
            'issuer_abn': '', 'gst_registered': False, 'price_mode': 'exclusive',
            'super_mode': 'none', 'super_rate': '12.00',
            'lines': [{'description': 'Synthetic work', 'category_code': 'ProfessionalServices',
                       'unit': 'Hours', 'quantity': '1.00', 'unit_price': '100.00',
                       'discount': '0.00', 'tax_code': 'OUT_OF_SCOPE', 'super_eligible': False}],
        }
        self.hours = {'start': '2026-11-30T09:00:00+10:00',
                      'end': '2026-11-30T17:00:00+10:00', 'break_minutes': 30}
        self.expense_payload = {
            'request_key': str(uuid4()), 'supplier': 'Synthetic supplier',
            'description': 'Synthetic work expense', 'incurred_on': today,
            'amount': '110.00', 'gst_amount': '10.00', 'tax_code': 'GST',
            'business_use_percent': '100.00', 'gst_registered': True,
            'evidence_confirmed': True,
        }

    @contextmanager
    def captured_logs(self):
        output = StringIO()
        handler = logging.StreamHandler(output)
        loggers = [logging.getLogger(name) for name in ('', 'django.request', 'worker_finance')]
        for logger in loggers:
            logger.addHandler(handler)
        try:
            yield output
        finally:
            for logger in loggers:
                logger.removeHandler(handler)

    def assert_private_failure(self, response, logs, expected):
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(response.json(), expected)
        self.assertNotIn(PRIVATE_MARKER, response.content.decode())
        self.assertNotIn(PRIVATE_MARKER, logs.getvalue())
        self.assertNotIn('Traceback', response.content.decode())

    def create_invoice(self):
        response = self.client.post('/api/v1/finance/invoices/', self.payload, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        return Invoice.objects.get(pk=response.data['id'])

    def test_real_datetime_parser_does_not_echo_invalid_private_input(self):
        for field in ('start', 'end'):
            with self.subTest(field=field), self.captured_logs() as logs:
                response = self.client.post('/api/v1/finance/shift-hours/',
                                            {**self.hours, field: PRIVATE_MARKER}, format='json')
                self.assert_private_failure(response, logs, [TIME_MESSAGE])

    def test_hours_boundary_does_not_expose_unexpected_value_type_or_calculation_error(self):
        for error in (ValueError, TypeError, CalculationError):
            with self.subTest(error=error.__name__), self.captured_logs() as logs, patch(
                'worker_finance.views.shift_hours', side_effect=error(PRIVATE_MARKER)
            ):
                response = self.client.post('/api/v1/finance/shift-hours/', self.hours, format='json')
                message = CALCULATION_MESSAGE if error is CalculationError else TIME_MESSAGE
                self.assert_private_failure(response, logs, [message])

    def test_invoice_preview_calculation_failure_is_private_and_creates_no_record(self):
        with self.captured_logs() as logs, patch(
            'worker_finance.services.calculate_invoice', side_effect=CalculationError(PRIVATE_MARKER)
        ):
            response = self.client.post('/api/v1/finance/invoices/preview/', self.payload, format='json')
            self.assert_private_failure(response, logs, {'lines': CALCULATION_MESSAGE})
        self.assertFalse(Invoice.objects.exists())
        self.assertFalse(InvoiceRevision.objects.exists())

    def test_invoice_save_calculation_failure_rolls_back_without_private_response(self):
        with self.captured_logs() as logs, patch(
            'worker_finance.services.calculate_invoice', side_effect=CalculationError(PRIVATE_MARKER)
        ):
            response = self.client.post('/api/v1/finance/invoices/', self.payload, format='json')
            self.assert_private_failure(response, logs, {'lines': CALCULATION_MESSAGE})
        self.assertFalse(Invoice.objects.exists())
        self.assertFalse(InvoiceRevision.objects.exists())

    def test_payment_allocation_failure_keeps_balance_status_and_revision_unchanged(self):
        invoice = self.create_invoice()
        before = (invoice.status, invoice.total, invoice.version, invoice.revisions.count())
        with self.captured_logs() as logs, patch(
            'worker_finance.services.allocate_payment', side_effect=CalculationError(PRIVATE_MARKER)
        ):
            response = self.client.post(f'/api/v1/finance/invoices/{invoice.pk}/payments/',
                {'request_key': str(uuid4()), 'date': str(timezone.localdate()), 'amount': '10.00'},
                format='json')
            self.assert_private_failure(response, logs, [CALCULATION_MESSAGE])
        invoice.refresh_from_db()
        self.assertEqual((invoice.status, invoice.total, invoice.version, invoice.revisions.count()), before)
        self.assertFalse(Payment.objects.exists())

    def test_customer_abn_diagnostic_is_private_and_preserves_saved_registry_metadata(self):
        self.customer.abn = '51824753556'
        self.customer.abn_result = {'entity_name': 'Synthetic verified customer'}
        self.customer.abn_checked_at = timezone.now()
        self.customer.save()
        before = Customer.objects.values().get(pk=self.customer.pk)
        cases = (
            ('post', '/api/v1/finance/customers/'),
            ('patch', f'/api/v1/finance/customers/{self.customer.pk}/'),
        )
        for method, path in cases:
            with self.subTest(method=method), self.captured_logs() as logs, patch(
                'worker_finance.serializers.normalise_abn', side_effect=CalculationError(PRIVATE_MARKER)
            ):
                response = getattr(self.client, method)(path,
                    {'name': 'Changed customer', 'abn': '53004085616'}, format='json')
                self.assert_private_failure(response, logs, {'abn': [CALCULATION_MESSAGE]})
            self.assertEqual(Customer.objects.count(), 1)
            self.assertEqual(Customer.objects.values().get(pk=self.customer.pk), before)

    def test_invoice_customer_snapshot_abn_diagnostic_is_private_without_persistence(self):
        before = Customer.objects.values().get(pk=self.customer.pk)
        payload = {**self.payload, 'customer': {'name': 'Invoice-only customer', 'abn': '51824753556'}}
        for path in ('/api/v1/finance/invoices/preview/', '/api/v1/finance/invoices/'):
            with self.subTest(path=path), self.captured_logs() as logs, patch(
                'worker_finance.serializers.normalise_abn', side_effect=CalculationError(PRIVATE_MARKER)
            ):
                response = self.client.post(path, payload, format='json')
                self.assert_private_failure(response, logs, {'customer': {'abn': [CALCULATION_MESSAGE]}})
            self.assertFalse(Invoice.objects.exists())
            self.assertFalse(InvoiceRevision.objects.exists())
            self.assertEqual(Customer.objects.values().get(pk=self.customer.pk), before)

    def test_invoice_issuer_abn_diagnostic_is_private_without_persistence(self):
        payload = {**self.payload, 'issuer_abn': '51824753556'}
        for path in ('/api/v1/finance/invoices/preview/', '/api/v1/finance/invoices/'):
            with self.subTest(path=path), self.captured_logs() as logs, patch(
                'worker_finance.serializers.normalise_abn', side_effect=CalculationError(PRIVATE_MARKER)
            ):
                response = self.client.post(path, payload, format='json')
                self.assert_private_failure(response, logs, {'issuer_abn': [CALCULATION_MESSAGE]})
            self.assertFalse(Invoice.objects.exists())
            self.assertFalse(InvoiceRevision.objects.exists())

    def test_expense_validation_diagnostic_is_private_and_preserves_amounts_and_version(self):
        created = self.client.post('/api/v1/finance/expenses/', self.expense_payload, format='json')
        self.assertEqual(created.status_code, 201, created.content)
        expense = Expense.objects.get(pk=created.data['id'])
        before = Expense.objects.values().get(pk=expense.pk)
        cases = (
            ('post', '/api/v1/finance/expenses/', {**self.expense_payload, 'request_key': str(uuid4())}),
            ('patch', f'/api/v1/finance/expenses/{expense.pk}/', {'version': expense.version, 'amount': '220.00'}),
        )
        for method, path, payload in cases:
            with self.subTest(method=method), self.captured_logs() as logs, patch(
                'worker_finance.serializers.expense_gst_credit', side_effect=CalculationError(PRIVATE_MARKER)
            ):
                response = getattr(self.client, method)(path, payload, format='json')
                self.assert_private_failure(response, logs, {'non_field_errors': [CALCULATION_MESSAGE]})
            self.assertEqual(Expense.objects.count(), 1)
            self.assertEqual(Expense.objects.values().get(pk=expense.pk), before)

    def test_authored_abn_input_errors_remain_specific_at_all_serializer_boundaries(self):
        for abn, message in (('bad', 'Enter an 11-digit ABN.'), ('11111111111', 'ABN checksum is invalid.')):
            cases = (
                ('/api/v1/finance/customers/', {'name': 'Synthetic customer', 'abn': abn},
                 {'abn': [message]}),
                ('/api/v1/finance/invoices/', {**self.payload, 'customer': {'abn': abn}},
                 {'customer': {'abn': [message]}}),
                ('/api/v1/finance/invoices/', {**self.payload, 'issuer_abn': abn},
                 {'issuer_abn': [message]}),
            )
            for path, payload, expected in cases:
                with self.subTest(abn=abn, path=path, expected=expected):
                    response = self.client.post(path, payload, format='json')
                    self.assertEqual(response.status_code, 400, response.content)
                    self.assertEqual(response.json(), expected)
            self.assertEqual(Customer.objects.count(), 1)
            self.assertFalse(Invoice.objects.exists())
            self.assertFalse(InvoiceRevision.objects.exists())

    def test_authored_expense_input_errors_retain_tax_and_credit_limits(self):
        cases = (
            ({'tax_code': 'GST_FREE'}, 'Only GST-coded purchases may contain a GST amount.'),
            ({'gst_amount': '10.01'}, 'GST exceeds one-eleventh of the tax-inclusive expense.'),
        )
        for changes, message in cases:
            with self.subTest(changes=changes):
                response = self.client.post('/api/v1/finance/expenses/',
                                            {**self.expense_payload, **changes}, format='json')
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(response.json(), {'non_field_errors': [message]})
                self.assertFalse(Expense.objects.exists())

    def test_known_invoice_validation_retains_useful_public_message(self):
        payload = {**self.payload, 'lines': [{**self.payload['lines'][0], 'tax_code': 'GST'}]}
        response = self.client.post('/api/v1/finance/invoices/preview/', payload, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {'lines': 'GST cannot be charged by an unregistered issuer.'})
        self.assertFalse(Invoice.objects.exists())

    def test_known_payment_validation_preserves_overpayment_rule(self):
        invoice = self.create_invoice()
        response = self.client.post(f'/api/v1/finance/invoices/{invoice.pk}/payments/',
            {'request_key': str(uuid4()), 'date': str(timezone.localdate()), 'amount': '100.01'},
            format='json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), ['Payment exceeds the outstanding balance.'])
        self.assertFalse(Payment.objects.exists())

    def test_known_hours_validation_and_success_remain_specific(self):
        cases = [
            ({'start': '2026-11-30T09:00:00'}, 'Shift times must include a timezone offset.'),
            ({'break_minutes': '1.5'}, 'Unpaid break must be whole minutes.'),
            ({'break_minutes': 'NaN'}, 'Unpaid break must be between 0.00 and 1440.'),
            ({'break_minutes': '480'}, 'Shift must be 0-24 hours with a shorter unpaid break.'),
        ]
        for changes, message in cases:
            with self.subTest(changes=changes):
                response = self.client.post('/api/v1/finance/shift-hours/',
                                            {**self.hours, **changes}, format='json')
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), [message])
        response = self.client.post('/api/v1/finance/shift-hours/', self.hours, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'hours': '7.50'})
