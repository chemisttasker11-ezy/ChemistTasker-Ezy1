"""Approved standalone policy, real ordinary time, dates and exact ledger facts."""
from copy import deepcopy
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from fractions import Fraction
from unittest.mock import patch

from django.core.exceptions import ValidationError
from django.test import TestCase, override_settings

from workforce.leave_accrual import post_certified_accrual
from workforce.leave_balance_budget import funding_plan
from workforce.leave_balance_imports import import_openings, preview_openings
from workforce.leave_balance_ledger import balance
from workforce.leave_balance_models import LeaveBalanceAccount, LeaveBalanceEntry
from workforce.leave_balance_policy import LeaveBalanceConflict
from workforce.leave_certification import certify_employment, certify_service_exception, configure_national_accounts
from workforce.leave_entitlement_catalog import normalise_coverage
from workforce.leave_ordinary_time import accrual_evidence, fraction, rational, rounded
from workforce.leave_service import decide_leave, serialize_leave
from workforce.leave_settlement import certify_advance, settle_completed_leave
from workforce.leave_source_service import configure_source
from workforce.leave_balance_posting import post_accrual, post_adjustment, reverse_entry
from workforce.leave_balance_models import LeaveBalanceScope
from workforce.leave_entitlement_models import LeaveEmploymentCertification, LeaveServiceException
from client_profile.characterization_support import client_for
from workforce.tests.test_leave_pay_treatment import LeaveTreatmentFixture


class StandaloneLeaveFixture(LeaveTreatmentFixture):
    def setUp(self):
        super().setUp()
        self.now = datetime(2026, 3, 2, 8, tzinfo=self.zone)
        self.enterContext(patch('django.utils.timezone.now', return_value=self.now))
        self.enterContext(patch('workforce.leave_service.async_task'))
        self.enterContext(override_settings(LEAVE_BALANCE_AUTHORITY_ADAPTER=None))
        self.pharmacy.state = 'QLD'
        self.pharmacy.public_holiday_region = 'QLD_BRISBANE'
        self.pharmacy.use_chemisttasker_payroll = False
        self.pharmacy.save(update_fields=['state', 'public_holiday_region', 'use_chemisttasker_payroll'])
        self.opening_at = datetime(2026, 2, 2, tzinfo=self.zone)
        self.terms.effective_from = date(2026, 1, 1)
        self.terms.save(update_fields=['effective_from'])
        self.day = date(2026, 3, 30)
        self.start, self.end = datetime.combine(self.day, time(9), self.zone), datetime.combine(self.day, time(17, 6), self.zone)
        self.policies = configure_national_accounts(self.owner, self.pharmacy, effective_from='2026-01-01', expected_versions={'ANNUAL': 0, 'PERSONAL': 0})
        self.coverage = {'employment_system': 'NATIONAL_SYSTEM', 'jurisdiction_reference': 'Synthetic verified national-system employer scope',
            'instrument': 'PHARMACY_AWARD_MA000012', 'instrument_reference': 'MA000012 current verified employee coverage',
            'scope_reference': 'Synthetic employee duties and employing entity scope evidence',
            'shiftworker': False, 'shiftworker_reference': '', 'annual_weeks': '4', 'personal_weeks': '2', 'higher_terms_reference': ''}
        self.schedule = {'cycle_days': 7, 'anchor_date': '2026-02-02', 'days': [
            {'day': index, 'intervals': [['09:00', '12:00'], ['12:30', '17:06']]} for index in range(5)]}
        self.certification = self.certify()

    def certify(self, **changes):
        return certify_employment(self.owner, self.pharmacy, **{
            'membership_id': self.member.pk, 'engagement_id': self.terms.pk, 'expected_version': 0,
            'effective_from': '2026-01-01', 'effective_to': None, 'coverage': self.coverage,
            'ordinary_schedule': self.schedule, 'use_engagement_pattern': False,
            'source_reference': 'Synthetic signed complete ordinary-hours record', 'request_key': 'initial-certification', **changes})

    def open_account(self, amount='0', code='ANNUAL', mode='STANDALONE'):
        rows = [{'membership_id': self.member.pk, 'account_code': code, 'policy_version': 1,
                 'expected_revision': 0, 'quantity': amount, 'unit': 'hours', 'as_of': self.opening_at.isoformat()}]
        preview = preview_openings(self.owner, self.pharmacy, rows, source_reference='Synthetic certified opening', cutover_policy='Only service after this date is new')
        receipt = import_openings(self.owner, self.pharmacy, 'opening-' + code, rows,
            source_reference='Synthetic certified opening', cutover_policy='Only service after this date is new', preview_hash=preview['preview_hash'])
        account = LeaveBalanceAccount.objects.get(pk=receipt.receipts[0]['account_id'])
        configure_source(self.owner, account.pk, expected_revision=account.revision, expected_source_version=0,
            mode=mode, cutover_at=self.opening_at, target_posted=None, source_reference='Explicit synthetic source selection', request_key='source-' + code)
        account.refresh_from_db()
        return account

    def quote(self, leave):
        leave.refresh_from_db()
        return serialize_leave(leave)['leave_balance']

    def approve(self, leave, **changes):
        quote = self.quote(leave)
        return decide_leave(self.owner, leave.pk, 'APPROVED', staffing_decisions=[], balance_token=changes.get('token', quote['approval_token']))


class StandaloneLeaveContracts(StandaloneLeaveFixture, TestCase):
    def test_new_request_quote_and_approval_share_canonical_instants_across_offset_representations(self):
        self.open_account()
        row = self.leave()
        quote = serialize_leave(row)['leave_balance']
        self.assertEqual(quote['status'], 'READY', quote)
        approved = decide_leave(self.owner, row.pk, 'APPROVED', staffing_decisions=[], balance_token=quote['approval_token'])
        self.assertEqual(approved.status, 'APPROVED')

    def test_changed_pharmacy_time_zone_requires_dated_ordinary_hours_review(self):
        self.open_account('50')
        self.pharmacy.timezone = 'Australia/Perth'
        self.pharmacy.save(update_fields=['timezone'])
        row = self.leave()
        self.assertEqual(self.quote(row)['status'], 'LEAVE_ORDINARY_HOURS_REQUIRED')

    def test_unknown_opening_and_missing_policy_block_paid_leave_but_not_compassionate_or_unpaid(self):
        annual = self.leave()
        self.assertEqual(self.quote(annual)['status'], 'LEAVE_BALANCE_UNINITIALIZED')
        with self.assertRaises(LeaveBalanceConflict):
            self.approve(annual)
        LeaveBalanceScope.objects.filter(pharmacy=self.pharmacy).update(current_policy=None)
        self.assertEqual(self.quote(annual)['status'], 'LEAVE_BALANCE_SOURCE_REQUIRED')
        with self.assertRaises(LeaveBalanceConflict):
            self.approve(annual)
        annual.delete()
        compassionate = self.leave('COMPASSIONATE')
        self.assertEqual(self.approve(compassionate).status, 'APPROVED')
        unpaid = self.leave('UNPAID', start_at=(self.start + timedelta(days=1)).isoformat(), end_at=(self.end + timedelta(days=1)).isoformat())
        self.assertEqual(self.approve(unpaid).status, 'APPROVED')
        self.assertFalse(LeaveBalanceEntry.objects.exists())

    def test_explicit_scope_missing_hours_casual_and_underfloor_do_not_invent_policy(self):
        for changes in ({'employment_system': 'STATE_SYSTEM'}, {'annual_weeks': '3.99'}, {'personal_weeks': '1'},
                        {'shiftworker': True, 'shiftworker_reference': '', 'annual_weeks': '5'}):
            with self.subTest(changes=changes), self.assertRaises(ValidationError):
                normalise_coverage({**self.coverage, **changes})
        with self.assertRaises(ValidationError):
            self.certify(expected_version=1, request_key='missing-hours', ordinary_schedule={})
        self.assertEqual(self.certify().pk, self.certification.pk)
        self.pharmacy.refresh_from_db()
        self.assertFalse(self.pharmacy.use_chemisttasker_payroll)

    def test_four_complete_weeks_credit_actual_152_ordinary_hours_with_retained_residual(self):
        account = self.open_account()
        entry = post_certified_accrual(self.owner, account.pk, through=self.now, request_key='four-weeks')
        self.assertEqual(entry.quantity, Decimal('11.692308'))
        self.assertEqual(fraction(entry.evidence['rounding']['exact_entitlement']), Fraction(152 * 4, 52))
        self.assertEqual(Fraction(entry.quantity) + fraction(entry.evidence['rounding']['carry_after']), Fraction(152 * 4, 52))
        self.assertEqual(post_certified_accrual(self.owner, account.pk, through=self.now, request_key='four-weeks').pk, entry.pk)
        with self.assertRaises(LeaveBalanceConflict):
            post_certified_accrual(self.owner, account.pk, through=self.now, request_key='different-duplicate')
        with self.assertRaises(ValidationError):
            post_certified_accrual(self.owner, account.pk, through=self.now + timedelta(days=1), request_key='future')

    def test_partitioned_accrual_retains_exact_cumulative_rounding_and_higher_dated_terms(self):
        account = self.open_account()
        credits = []
        for index in range(1, 5):
            credits.append(post_certified_accrual(self.owner, account.pk,
                through=self.opening_at + timedelta(days=index * 7), request_key=f'week-{index}'))
        self.assertEqual(sum(row.quantity for row in credits), Decimal('11.692308'))
        self.assertEqual(sum(Fraction(row.quantity) for row in credits)
            + fraction(credits[-1].evidence['rounding']['carry_after']), Fraction(152 * 4, 52))
        self.certify(expected_version=1, effective_from='2026-03-02', request_key='higher-agreed-terms',
            coverage={**self.coverage, 'annual_weeks': '5', 'higher_terms_reference': 'Synthetic verified contractual additional annual week'})
        exact, trace = accrual_evidence(account, self.now, self.start.replace(hour=0))
        self.assertEqual(exact, Fraction(152 * 5, 52))
        self.assertTrue(all(row['annual_weeks'] == '5.000000' for row in trace['segments']))

    def test_manual_basis_cannot_credit_a_standalone_or_external_catalog_account(self):
        account = self.open_account()
        with self.assertRaises(ValidationError):
            post_accrual(self.owner, account.pk, source_key='arbitrary', source_version='1', policy_version=1,
                period_start=self.opening_at, period_end=self.now, basis_quantity='999999', work_unit='ordinary_hours',
                engagement_id=self.terms.pk, source_reference='Untrusted payroll-hours input')
        self.assertFalse(LeaveBalanceEntry.objects.filter(kind='ACCRUAL').exists())

    def test_changed_terms_and_unknown_holiday_year_require_current_evidence(self):
        self.open_account('50')
        row = self.leave()
        token = self.quote(row)['approval_token']
        self.certify(expected_version=1, effective_from='2026-03-02', request_key='new-terms',
            coverage={**self.coverage, 'annual_weeks': '5', 'higher_terms_reference': 'Verified higher terms'})
        with self.assertRaises(LeaveBalanceConflict):
            self.approve(row, token=token)
        distant = self.leave(start_at='2035-03-05T09:00:00+10:00', end_at='2035-03-05T17:06:00+10:00')
        self.assertEqual(self.quote(distant)['status'], 'LEAVE_HOLIDAY_SCOPE_REQUIRED')

    def test_http_commands_scope_strictness_accrual_and_self_history(self):
        root = '/api/v1/workforce/leave-balance-administration/'
        account = self.open_account()
        body = {'pharmacy_id': self.pharmacy.pk, 'account_id': account.pk,
                'through': self.now.isoformat(), 'request_key': 'http-accrual'}
        rejected = client_for(self.worker).post(root + 'accruals/', body, format='json')
        self.assertEqual(rejected.status_code, 403)
        self.assertEqual(client_for(self.owner).post(root + 'accruals/', {**body, 'quantity': '999'}, format='json').status_code, 400)
        result = client_for(self.owner).post(root + 'accruals/', body, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.data['quantity'], '11.692308')
        history = client_for(self.worker).get(root + f'accounts/{account.pk}/history/')
        self.assertEqual(history.status_code, 200, history.data)
        self.assertEqual(len(history.data['history']), 2)


    def test_shared_personal_bank_and_future_projection_reserve_without_posting_future_credit(self):
        account = self.open_account(code='PERSONAL')
        sick = self.leave('SICK')
        quote = self.quote(sick)
        self.assertEqual(quote['status'], 'READY', quote)
        self.assertEqual(quote['requested_quantity'], '7.600000')
        self.assertGreater(Decimal(quote['projection']['available_at_leave']), Decimal('7.6'))
        self.approve(sick)
        carer = self.leave('CARER', start_at=(self.start + timedelta(days=1)).isoformat(), end_at=(self.end + timedelta(days=1)).isoformat())
        second = self.quote(carer)
        self.assertEqual(second['status'], 'INSUFFICIENT', second)
        with self.assertRaises(LeaveBalanceConflict):
            self.approve(carer)
        self.assertEqual(LeaveBalanceEntry.objects.filter(kind='ACCRUAL').count(), 0)
        account.refresh_from_db()
        self.assertEqual(balance(account)['approved_commitments'], '7.600000')
        self.assertEqual(balance(account)['posted'], '0.000000')

    def test_later_accrual_cannot_fund_an_earlier_leave_or_double_spend_an_existing_future_booking(self):
        account = self.open_account()
        later = self.leave(start_at='2026-03-30T09:00:00+10:00', end_at='2026-04-01T17:06:00+10:00')
        self.assertEqual(self.quote(later)['status'], 'READY')
        self.approve(later)
        earlier = self.leave(start_at='2026-02-03T09:00:00+10:00', end_at='2026-02-03T17:06:00+10:00')
        self.assertEqual(self.quote(earlier)['status'], 'INSUFFICIENT')
        with self.assertRaises(LeaveBalanceConflict):
            self.approve(earlier)
        self.assertEqual(LeaveBalanceEntry.objects.filter(kind='COMMITMENT').count(), 1)

    def test_paid_service_accrues_unpaid_does_not_and_community_service_is_not_blanket_excluded(self):
        account = self.open_account()
        unpaid = self.leave('UNPAID', start_at='2026-02-02T00:00:00+10:00', end_at='2026-02-09T00:00:00+10:00')
        self.approve(unpaid)
        exact, _ = accrual_evidence(account, self.opening_at, self.now)
        self.assertEqual(exact, Fraction(114 * 4, 52))
        certify_service_exception(self.owner, self.pharmacy, membership_id=self.member.pk, source_key='statutory-jury-service',
            expected_version=0, start_at=unpaid.start_at, end_at=unpaid.end_at, treatment='COMMUNITY_SERVICE',
            source_reference='Synthetic qualifying statutory community service record, Act s22(2)(b)(i)')
        exact, _ = accrual_evidence(account, self.opening_at, self.now)
        self.assertEqual(exact, Fraction(152 * 4, 52))

    def test_public_holidays_and_meal_breaks_do_not_consume_the_annual_bank(self):
        self.open_account('50')
        holiday = self.leave(start_at='2026-04-03T09:00:00+10:00', end_at='2026-04-03T17:06:00+10:00')
        quote = self.quote(holiday)
        self.assertEqual(quote['requested_quantity'], '0.000000', quote)
        regular = self.leave(start_at='2026-04-02T11:00:00+10:00', end_at='2026-04-02T13:30:00+10:00')
        self.assertEqual(self.quote(regular)['requested_quantity'], '2.000000')

    def test_source_cutover_and_external_reconciliation_never_double_accrue_or_overwrite(self):
        account = self.open_account(mode='EXTERNAL')
        with self.assertRaises(LeaveBalanceConflict):
            post_certified_accrual(self.owner, account.pk, through=self.now, request_key='wrong-source')
        first = configure_source(self.owner, account.pk, expected_revision=account.revision, expected_source_version=1,
            mode='EXTERNAL', cutover_at=self.now, target_posted='12.123456', source_reference='Synthetic externally certified balance', request_key='external-1')
        account.refresh_from_db()
        self.assertEqual(balance(account)['posted'], '12.123456')
        self.assertEqual(LeaveBalanceEntry.objects.filter(kind='OPENING').count(), 1)
        self.assertEqual(LeaveBalanceEntry.objects.filter(source_type='EXTERNAL_RECONCILIATION').count(), 1)
        configure_source(self.owner, account.pk, expected_revision=account.revision, expected_source_version=2,
            mode='STANDALONE', cutover_at=self.now, target_posted=None, source_reference='Synthetic return to standalone', request_key='standalone-return')
        with self.assertRaises(LeaveBalanceConflict):
            post_certified_accrual(self.owner, account.pk, through=self.now, request_key='before-cutover')

    def test_specific_signed_annual_advance_and_taken_settlement_keep_exact_debt_and_history(self):
        account = self.open_account()
        leave = self.leave(start_at='2026-02-03T09:00:00+10:00', end_at='2026-02-03T17:06:00+10:00')
        self.assertEqual(self.quote(leave)['status'], 'INSUFFICIENT')
        with self.assertRaises(ValidationError):
            certify_advance(self.owner, account.pk, leave_id=leave.pk, amount='7.6',
                employee_signed_at=self.opening_at, employer_signed_at=self.opening_at, employee_under_18=True,
                guardian_signed_at=None, document_reference='Missing required guardian signature', request_key='invalid')
        certify_advance(self.owner, account.pk, leave_id=leave.pk, amount='7.6',
            employee_signed_at=self.opening_at, employer_signed_at=self.opening_at, employee_under_18=False,
            guardian_signed_at=None, document_reference='Synthetic retained both-party signed clause23.4 agreement', request_key='signed-advance')
        self.approve(leave)
        before = balance(LeaveBalanceAccount.objects.get(pk=account.pk))
        taken = settle_completed_leave(self.owner, account.pk, leave_id=leave.pk, request_key='taken', source_reference='Completed approved absence')
        account.refresh_from_db()
        after = balance(account)
        self.assertEqual(after['available'], before['available'])
        self.assertEqual(after['approved_commitments'], '0.000000')
        self.assertEqual(after['posted'], '-7.600000')
        self.assertEqual(settle_completed_leave(self.owner, account.pk, leave_id=leave.pk, request_key='taken', source_reference='Completed approved absence').pk, taken.pk)

    def test_correction_cannot_damage_future_commitments(self):
        account = self.open_account('10')
        leave = self.leave()
        self.approve(leave)
        account.refresh_from_db()
        original_revision = account.revision
        with self.assertRaises(LeaveBalanceConflict):
            post_adjustment(self.owner, account.pk, source_key='bad-correction', source_version='1',
                expected_revision=account.revision, amount='-50', effective_at=self.now,
                reason='Synthetic invalid correction', source_reference='Synthetic statement')
        account.refresh_from_db()
        self.assertEqual(account.revision, original_revision)
        self.assertFalse(LeaveBalanceEntry.objects.filter(source_key='bad-correction').exists())

    def test_changed_future_terms_and_unpaid_evidence_cannot_unfund_existing_approval(self):
        account = self.open_account(code='PERSONAL')
        self.approve(self.leave('SICK'))
        with self.assertRaises(LeaveBalanceConflict):
            self.certify(expected_version=1, effective_from='2026-03-02', request_key='lower-future-hours',
                coverage={**self.coverage, 'instrument': 'ENTERPRISE_AGREEMENT', 'instrument_reference': 'Synthetic verified replacement agreement'},
                ordinary_schedule={**self.schedule, 'days': [{'day': 0, 'intervals': [['09:00', '10:00']]}]})
        self.assertEqual(LeaveEmploymentCertification.objects.filter(membership=self.member).count(), 1)
        with self.assertRaises(LeaveBalanceConflict):
            certify_service_exception(self.owner, self.pharmacy, membership_id=self.member.pk,
                source_key='future-unpaid', expected_version=0, start_at=self.now, end_at=self.start,
                treatment='UNPAID_ABSENCE', source_reference='Synthetic proposed unpaid period')
        self.assertFalse(LeaveServiceException.objects.filter(source_key='future-unpaid').exists())
        self.assertTrue(funding_plan(account)['sufficient'])

    def test_moving_or_voiding_frozen_service_requires_prior_interval_correction(self):
        account = self.open_account()
        original = certify_service_exception(self.owner, self.pharmacy, membership_id=self.member.pk,
            source_key='recorded-absence', expected_version=0, start_at=self.opening_at,
            end_at=self.opening_at + timedelta(days=1), treatment='UNPAID_ABSENCE', source_reference='Synthetic unpaid absence')
        post_certified_accrual(self.owner, account.pk, through=self.now, request_key='frozen-absence')
        for treatment in ['VOID', 'PAID_LEAVE']:
            with self.subTest(treatment=treatment), self.assertRaises(LeaveBalanceConflict):
                certify_service_exception(self.owner, self.pharmacy, membership_id=self.member.pk,
                    source_key='recorded-absence', expected_version=1, start_at=self.now,
                    end_at=self.now + timedelta(days=1), treatment=treatment, source_reference='Move old record beyond frozen period')
        self.assertEqual(LeaveServiceException.objects.filter(source_key=original.source_key).count(), 1)

    def test_repaid_advance_is_not_a_permanent_allowance_for_later_negative_corrections(self):
        account = self.open_account()
        leave = self.leave(start_at='2026-02-03T09:00:00+10:00', end_at='2026-02-03T17:06:00+10:00')
        certify_advance(self.owner, account.pk, leave_id=leave.pk, amount='7.6',
            employee_signed_at=self.opening_at, employer_signed_at=self.opening_at, employee_under_18=False,
            guardian_signed_at=None, document_reference='Synthetic signed advance', request_key='advance')
        self.approve(leave)
        settle_completed_leave(self.owner, account.pk, leave_id=leave.pk, request_key='settle', source_reference='Completed absence')
        post_certified_accrual(self.owner, account.pk, through=self.now, request_key='repay-advance')
        account.refresh_from_db()
        self.assertEqual(balance(account)['available'], '4.092308')
        with self.assertRaises(LeaveBalanceConflict):
            post_adjustment(self.owner, account.pk, source_key='reborrow', source_version='1',
                expected_revision=account.revision, amount='-5', effective_at=self.now,
                reason='Would reuse repaid historical advance', source_reference='Synthetic negative statement')
        self.assertFalse(account.entries.filter(source_key='reborrow').exists())

    def test_generic_reversal_cannot_release_approved_leave_while_it_remains_approved(self):
        account = self.open_account('20')
        leave = self.approve(self.leave())
        commitment = account.entries.get(kind='COMMITMENT')
        with self.assertRaises(LeaveBalanceConflict):
            reverse_entry(self.owner, commitment.pk, source_key='incoherent-release', source_version='1',
                reason='Cannot release only the ledger', source_reference='Synthetic correction')
        leave.refresh_from_db()
        self.assertEqual(leave.status, 'APPROVED')
        self.assertFalse(account.entries.filter(reverses=commitment).exists())

    def test_part_time_reuses_written_canonical_pattern_and_never_defaults_full_time_hours(self):
        from workforce.employment_terms import normalise_part_time_pattern
        self.terms.employment_type = 'PART_TIME'
        self.terms.ordinary_hours_pattern = normalise_part_time_pattern({'days': [
            {'weekday': 0, 'start_time': '09:00', 'end_time': '13:00', 'meal_break_minutes': 0},
            {'weekday': 2, 'start_time': '09:00', 'end_time': '13:00', 'meal_break_minutes': 0}]})
        self.terms.save(update_fields=['employment_type', 'ordinary_hours_pattern'])
        self.certify(expected_version=1, request_key='part-time-written', use_engagement_pattern=True,
                     ordinary_schedule=None)
        account = self.open_account()
        exact, _ = accrual_evidence(account, self.opening_at, self.now)
        self.assertEqual(exact, Fraction(32 * 4, 52))
        request = self.leave()
        self.assertEqual(self.quote(request)['requested_quantity'], '4.000000')
