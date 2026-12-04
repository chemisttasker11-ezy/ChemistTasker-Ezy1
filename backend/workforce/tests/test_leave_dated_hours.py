"""Dated ordinary evidence, exact DST instants and protected source history."""
from copy import deepcopy
from datetime import date, datetime, time, timedelta
from fractions import Fraction
from zoneinfo import ZoneInfo

from django.core.exceptions import PermissionDenied, ValidationError
from django.test import TestCase

from client_profile.characterization_support import client_for
from workforce.leave_accrual import post_certified_accrual
from workforce.leave_balance_policy import LeaveBalanceConflict
from workforce.leave_dated_hours import certify_dated_hours
from workforce.leave_entitlement_models import LeaveDatedHoursCertification
from workforce.leave_ordinary_time import ordinary_segments, fraction
from workforce.tests.test_standalone_leave import StandaloneLeaveFixture


class DatedHoursFixture(StandaloneLeaveFixture):
    def days(self, start=date(2026, 3, 30)):
        return [{'date': str(start + timedelta(days=offset)), 'intervals': [
            [datetime.combine(start + timedelta(days=offset), time(9), self.zone).isoformat(),
             datetime.combine(start + timedelta(days=offset), time(12), self.zone).isoformat()],
            [datetime.combine(start + timedelta(days=offset), time(12, 30), self.zone).isoformat(),
             datetime.combine(start + timedelta(days=offset), time(17, 6), self.zone).isoformat()]] if offset < 5 else []}
            for offset in range(7)]

    def dated(self, **changes):
        return certify_dated_hours(self.owner, self.pharmacy, **{'membership_id': self.member.pk,
            'expected_version': 0, 'start_date': '2026-03-30', 'end_date': '2026-04-05', 'days': self.days(),
            'source_reference': 'Synthetic complete dated ordinary roster record; excludes overtime and unpaid breaks',
            'agreement_reference': 'Synthetic retained employee-agreed ordinary-hours record',
            'request_key': 'dated-week', **changes})


class LeaveDatedHoursContracts(DatedHoursFixture, TestCase):
    def test_dated_only_coverage_never_requires_an_invented_recurring_cycle_or_zero_day(self):
        self.certify(expected_version=1, request_key='dated-only-coverage', effective_from='2026-03-30',
                     ordinary_schedule={'mode': 'DATED_ONLY'})
        with self.assertRaisesMessage(LeaveBalanceConflict, 'No recurring work'):
            ordinary_segments(self.member, self.pharmacy, self.start, self.end)
        self.dated()
        daily, _ = ordinary_segments(self.member, self.pharmacy, self.start, self.end)
        self.assertEqual(daily[0]['basis_quantity'], '7.600000')
        with self.assertRaisesMessage(LeaveBalanceConflict, 'No recurring work'):
            ordinary_segments(self.member, self.pharmacy, self.start + timedelta(days=7), self.end + timedelta(days=7))

    def test_complete_dated_source_reuses_one_engine_and_exact_replay(self):
        self.open_account('50')
        days = self.days()
        # Move a paid interval while keeping the agreed complete weekly hours.
        days[0]['intervals'][0] = ['2026-03-30T08:00:00+10:00', '2026-03-30T11:00:00+10:00']
        row = self.dated(days=days)
        self.assertEqual(self.dated(days=days).pk, row.pk)
        leave = self.leave(start_at='2026-03-30T08:00:00+10:00', end_at='2026-03-30T12:00:00+10:00')
        self.assertEqual(self.quote(leave)['requested_quantity'], '3.000000')
        _, trace = ordinary_segments(self.member, self.pharmacy, self.start, self.end)
        self.assertEqual(trace['dated_hours_certification_ids'], [row.pk])
        with self.assertRaises(LeaveBalanceConflict):
            self.dated(days=self.days())

    def test_missing_dates_overlap_naive_or_impossible_offsets_and_overtime_are_refused(self):
        examples = []
        examples.append(self.days()[:-1])
        overlap = self.days(); overlap[0]['intervals'][1][0] = '2026-03-30T11:59:00+10:00'; examples.append(overlap)
        naive = self.days(); naive[0]['intervals'][0][0] = '2026-03-30T09:00:00'; examples.append(naive)
        nonstandard = self.days(); nonstandard[0]['intervals'][0][0] = '2026-3-30T9:00:00+10:00'; examples.append(nonstandard)
        wrong_zone = self.days(); wrong_zone[0]['intervals'][0][0] = '2026-03-30T09:00:00+11:00'; examples.append(wrong_zone)
        overtime = self.days(); overtime[0]['intervals'][0][0] = '2026-03-30T08:00:00+10:00'; examples.append(overtime)
        for days in examples:
            with self.subTest(days=days), self.assertRaises(ValidationError):
                self.dated(days=days)
        self.assertFalse(LeaveDatedHoursCertification.objects.exists())

    def test_spring_transition_keeps_recurring_abstention_and_accepts_verified_exact_dates(self):
        self.pharmacy.timezone, self.pharmacy.state, self.pharmacy.public_holiday_region = 'Australia/Sydney', 'NSW', 'NSW_SYDNEY'
        self.pharmacy.save(update_fields=['timezone', 'state', 'public_holiday_region'])
        coverage = {**self.coverage, 'instrument': 'ENTERPRISE_AGREEMENT', 'instrument_reference': 'Synthetic verified agreement with agreed shorter ordinary hours'}
        self.certify(expected_version=1, request_key='sydney-site', coverage=coverage,
            ordinary_schedule={'cycle_days': 7, 'anchor_date': '2026-09-28', 'days': [{'day': 6, 'intervals': [['01:00', '03:00']]}]})
        zone = ZoneInfo('Australia/Sydney')
        low, high = datetime(2026, 10, 4, 0, tzinfo=zone), datetime(2026, 10, 5, 0, tzinfo=zone)
        with self.assertRaisesMessage(LeaveBalanceConflict, 'daylight-saving transition'):
            ordinary_segments(self.member, self.pharmacy, low, high)
        days = [{'date': str(date(2026, 9, 28) + timedelta(days=offset)), 'intervals': []} for offset in range(7)]
        days[-1]['intervals'] = [['2026-10-04T01:00:00+10:00', '2026-10-04T03:00:00+11:00']]
        bad = deepcopy(days); bad[-1]['intervals'][0][0] = '2026-10-04T02:00:00+10:00'
        with self.assertRaises(ValidationError):
            self.dated(start_date='2026-09-28', end_date='2026-10-04', days=bad)
        row = self.dated(start_date='2026-09-28', end_date='2026-10-04', days=days)
        _, trace = ordinary_segments(self.member, self.pharmacy, low, high)
        self.assertEqual(sum((fraction(item['ordinary_hours_exact']) for item in trace['segments']), Fraction(0)), Fraction(1))
        self.assertEqual(trace['dated_hours_certification_ids'], [row.pk])

    def test_frozen_accrual_and_approved_charge_basis_need_linked_correction_first(self):
        account = self.open_account('50')
        post_certified_accrual(self.owner, account.pk, through=self.now, request_key='completed-source')
        with self.assertRaises(LeaveBalanceConflict):
            self.dated(start_date='2026-02-02', end_date='2026-02-08', days=self.days(date(2026, 2, 2)))
        self.approve(self.leave())
        with self.assertRaises(LeaveBalanceConflict):
            self.dated()
        self.assertFalse(LeaveDatedHoursCertification.objects.exists())

    def test_recurring_hours_wholly_inside_a_dst_gap_or_fold_require_explicit_dated_instants(self):
        self.pharmacy.timezone = 'Australia/Sydney'
        self.pharmacy.save(update_fields=['timezone'])
        coverage = {**self.coverage, 'instrument': 'ENTERPRISE_AGREEMENT', 'instrument_reference': 'Verified shorter ordinary-hours agreement'}
        zone = ZoneInfo('Australia/Sydney')
        for index, (day, low, high) in enumerate([(date(2026, 4, 5), '02:15', '02:45'), (date(2026, 10, 4), '02:00', '02:30')]):
            self.certify(expected_version=index + 1, request_key=f'dst-small-interval-{index}', coverage=coverage,
                ordinary_schedule={'cycle_days': 7, 'anchor_date': '2026-01-05', 'days': [{'day': 6, 'intervals': [[low, high]]}]})
            with self.subTest(day=day), self.assertRaisesMessage(LeaveBalanceConflict, 'daylight-saving transition'):
                ordinary_segments(self.member, self.pharmacy, datetime.combine(day, time.min, zone),
                                  datetime.combine(day + timedelta(days=1), time.min, zone))

    def test_changed_employment_certification_invalidates_old_dated_evidence(self):
        self.dated()
        self.certify(expected_version=1, request_key='new-verified-terms', effective_from='2026-03-02')
        with self.assertRaisesMessage(LeaveBalanceConflict, 'no longer match'):
            ordinary_segments(self.member, self.pharmacy, self.start, self.end)

    def test_exact_retry_recovers_retained_receipt_after_site_zone_changes(self):
        row = self.dated()
        self.pharmacy.timezone = 'Australia/Perth'
        self.pharmacy.save(update_fields=['timezone'])
        self.assertEqual(self.dated().pk, row.pk)

    def test_current_scope_strict_api_and_receipt_identity(self):
        body = {'pharmacy_id': self.pharmacy.pk, 'membership_id': self.member.pk, 'expected_version': 0,
            'start_date': '2026-03-30', 'end_date': '2026-04-05', 'days': self.days(),
            'source_reference': 'Complete dated ordinary roster', 'agreement_reference': 'Retained accepted agreed hours', 'request_key': 'http-dated'}
        url = '/api/v1/workforce/leave-balance-administration/dated-hours/'
        self.assertEqual(client_for(self.worker).post(url, body, format='json').status_code, 403)
        self.assertEqual(client_for(self.owner).post(url, {**body, 'quantity': '100'}, format='json').status_code, 400)
        result = client_for(self.owner).post(url, body, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual((result.data['membership_id'], result.data['request_key'], result.data['version']),
                         (self.member.pk, 'http-dated', 1))
        self.owner.is_active = False
        self.owner.save(update_fields=['is_active'])
        with self.assertRaises(PermissionDenied):
            self.dated(expected_version=1, request_key='revoked-user')
