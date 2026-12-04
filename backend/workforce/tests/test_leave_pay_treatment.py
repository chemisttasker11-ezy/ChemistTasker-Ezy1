"""Owner row 207: frozen classification, with no new payable-time or balance math."""
from copy import deepcopy
import csv
from datetime import date, datetime, time, timedelta
from decimal import Decimal
import io
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError
from django.db import transaction
from django.test import TestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from organizations.models import PharmacyAdmin
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment
from workforce.leave_pay_treatment import leave_pay_treatment
from workforce.tests.leave_classification_support import classification_balance_token, prepare_classification_balance
from workforce.leave_service import create_leave, decide_leave, serialize_leave
from workforce.leave_staffing import staffing_preview
from workforce.models import EmploymentEngagement, RosterActionAudit, RosterPeriod, Timesheet, TimesheetPeriod, WorkforceLeaveRequest
from workforce.timesheet_builder import build_timesheet
from workforce.timesheet_transitions import approve_timesheet, lock_period
from workforce.payroll_export import payroll_csv


class LeaveTreatmentFixture:
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Leave classification')
        self.pharmacy.timezone = 'Australia/Brisbane'
        self.pharmacy.save(update_fields=['timezone'])
        self.worker = make_user('PHARMACIST', first_name='Mia')
        self.member = Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role='PHARMACIST',
            employment_type='FULL_TIME', status='ACCEPTED', is_active=True)
        self.day = date(2030, 1, 7)
        self.zone = ZoneInfo('Australia/Brisbane')
        self.start = datetime.combine(self.day, time(9), self.zone)
        self.end = datetime.combine(self.day, time(17), self.zone)
        self.terms = self.engagement('FULL_TIME', self.day - timedelta(days=30))

    def engagement(self, kind, start, end=None):
        return EmploymentEngagement.objects.create(membership=self.member, employment_type=kind,
            effective_from=start, effective_to=end, role='PHARMACIST', pay_basis='ABOVE_AWARD',
            rate_weekday=Decimal('50'), rate_saturday=Decimal('60'), rate_sunday=Decimal('70'),
            rate_public_holiday=Decimal('100'), created_by=self.owner, updated_by=self.owner)

    def leave(self, leave_type='ANNUAL', **changes):
        return create_leave(self.worker, {'membership_id': self.member.pk, 'leave_type': leave_type,
            'start_at': self.start.isoformat(), 'end_at': self.end.isoformat(), **changes})

    def approve(self, leave, actor=None):
        choices = [{key: row[key] for key in ('assignment_id', 'start_at', 'end_at')} | {'action': 'KEEP'}
                   for row in staffing_preview(leave)]
        return decide_leave(actor or self.owner, leave.pk, 'APPROVED', staffing_decisions=choices,
                            balance_token=classification_balance_token(self, leave))

    def assignment(self, **changes):
        self.roster = RosterPeriod.objects.create(pharmacy=self.pharmacy, week_start=self.day, created_by=self.owner)
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST',
            employment_type='FULL_TIME', visibility='FULL_PART_TIME', is_roster_container=True)
        self.slot = ShiftSlot.objects.create(shift=self.shift, date=self.day, start_time=time(9), end_time=time(17),
            roster_period=self.roster)
        return ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.slot, slot_date=self.day,
            user=self.worker, is_rostered=True, **{'engagement_kind': 'STAFF_EMPLOYMENT',
            'settlement_channel': 'PAYROLL', 'payment_preference_snapshot': 'TFN', **changes})


class LeaveTreatmentContracts(LeaveTreatmentFixture, TestCase):
    def test_all_seven_types_follow_each_frozen_employee_type_without_changing_rates(self):
        original_rate = self.terms.rate_weekday
        for employee_type in ('FULL_TIME', 'PART_TIME', 'CASUAL'):
            self.terms.employment_type = employee_type
            self.terms.save(update_fields=['employment_type'])
            for leave_type, _label in WorkforceLeaveRequest.LEAVE_TYPES:
                with self.subTest(employee_type=employee_type, leave_type=leave_type):
                    row = self.approve(self.leave(leave_type))
                    expected = 'PAID' if employee_type != 'CASUAL' and leave_type in {'ANNUAL', 'SICK', 'COMPASSIONATE', 'CARER'} else 'UNPAID'
                    treatment = serialize_leave(row)['pay_treatment']
                    self.assertEqual(treatment['classification'], expected)
                    self.assertEqual(treatment['intervals'][0]['employment_evidence'][0]['employment_type'], employee_type)
                    self.assertIn('does not add payable time', treatment['explanation'])
                    self.start += timedelta(days=1)
                    self.end += timedelta(days=1)
        self.terms.refresh_from_db()
        self.assertEqual(self.terms.rate_weekday, original_rate)

    def test_missing_or_ambiguous_terms_and_unrecorded_history_remain_unknown(self):
        old = self.leave()
        old.status = 'APPROVED'
        old.save(update_fields=['status'])
        self.assertEqual(serialize_leave(old)['pay_treatment']['reason'], 'HISTORICAL_NOT_RECORDED')
        old.delete()
        duplicate = self.engagement('CASUAL', self.terms.effective_from + timedelta(days=1))
        annual = self.leave()
        with self.assertRaises(ValidationError):
            self.approve(annual)
        annual.delete()
        row = self.approve(self.leave('COMPASSIONATE'))
        self.assertEqual(row.pay_treatment_snapshot['classification'], 'UNKNOWN')
        row.delete()
        duplicate.delete()
        self.terms.delete()
        row = self.approve(self.leave('UNPAID'))
        self.assertEqual(row.pay_treatment_snapshot['classification'], 'UNKNOWN')

    def test_dated_term_boundary_splits_partial_overnight_leave_and_midnight_is_half_open(self):
        self.terms.effective_to = self.day
        self.terms.save(update_fields=['effective_to'])
        self.engagement('CASUAL', self.day + timedelta(days=1))
        self.start = datetime.combine(self.day, time(22), self.zone)
        self.end = self.start + timedelta(hours=4)
        # Isolate the two original scenarios without deleting append-only facts.
        scenario = transaction.savepoint()
        row = self.approve(self.leave())
        self.assertEqual(row.pay_treatment_snapshot['classification'], 'MIXED')
        self.assertEqual([item['classification'] for item in row.pay_treatment_snapshot['intervals']], ['PAID', 'UNPAID'])
        self.assertEqual(row.pay_treatment_snapshot['intervals'][0]['end_at'], datetime.combine(self.day + timedelta(days=1), time.min, self.zone).isoformat())
        transaction.savepoint_rollback(scenario)
        self._classification_balance_ready = False
        self.end = datetime.combine(self.day + timedelta(days=1), time.min, self.zone)
        self.assertEqual(self.approve(self.leave()).pay_treatment_snapshot['classification'], 'PAID')

    def test_frozen_staff_assignment_terms_and_timezone_take_priority(self):
        assignment = self.assignment(engagement_terms_snapshot={
            'version': 1, 'engagement_kind': 'STAFF_EMPLOYMENT', 'employment_type': 'CASUAL',
            'effective_from': str(self.day), 'effective_to': str(self.day), 'membership_id': self.member.pk,
            'employment_engagement_public_id': str(self.terms.public_id),
            'booking_site': {'timezone': 'Australia/Perth'},
        })
        row = self.approve(self.leave(slot_assignment_id=assignment.pk))
        self.assertEqual(row.pay_treatment_snapshot['classification'], 'UNPAID')
        self.assertEqual(row.pay_treatment_snapshot['timezone'], 'Australia/Perth')
        self.assertEqual(row.pay_treatment_snapshot['intervals'][0]['employment_evidence'][0]['source'], 'FROZEN_STAFF_ASSIGNMENT')

    def test_date_range_leave_uses_dated_term_boundary_in_accepted_occurrence_timezone(self):
        self.assignment(engagement_terms_snapshot={'booking_site': {'timezone': 'Australia/Perth'}})
        self.slot.start_time, self.slot.end_time = time(22), time(2)
        self.slot.save(update_fields=['start_time', 'end_time'])
        self.terms.effective_to = self.day
        self.terms.save(update_fields=['effective_to'])
        self.engagement('CASUAL', self.day + timedelta(days=1))
        perth = ZoneInfo('Australia/Perth')
        self.start = datetime.combine(self.day, time(22), perth)
        self.end = self.start + timedelta(hours=4)
        row = self.approve(self.leave())  # Generic date range, not slot-linked.
        periods = row.pay_treatment_snapshot['intervals']
        self.assertEqual([item['classification'] for item in periods], ['PAID', 'UNPAID'])
        self.assertEqual(datetime.fromisoformat(periods[0]['end_at']).astimezone(perth).hour, 0)

    def test_invoice_abn_and_outside_work_never_infer_paid_leave_from_staff_membership(self):
        assignment = self.assignment(settlement_channel='INVOICE', payment_preference_snapshot='ABN',
            engagement_kind='INDEPENDENT_CONTRACTOR')
        for slot_linked in (False, True):
            annual = self.leave(**({'slot_assignment_id': assignment.pk} if slot_linked else {}))
            with self.assertRaises(ValidationError):
                self.approve(annual)
            annual.delete()
            row = self.approve(self.leave('COMPASSIONATE', **({'slot_assignment_id': assignment.pk} if slot_linked else {})))
            self.assertEqual(row.pay_treatment_snapshot['classification'], 'UNKNOWN')
            self.assertEqual(row.pay_treatment_snapshot['intervals'][0]['reason'], 'NON_EMPLOYEE_ASSIGNMENT')
            row.delete()

    def test_approval_evidence_survives_changed_terms_timezone_and_removed_membership(self):
        self.assertFalse(WorkforceLeaveRequest._meta.get_field('pay_treatment_snapshot').editable)
        row = self.approve(self.leave())
        frozen = deepcopy(row.pay_treatment_snapshot)
        self.terms.employment_type = 'CASUAL'
        self.terms.save(update_fields=['employment_type'])
        self.member.is_active = False
        self.member.employment_type = 'LOCUM'
        self.member.save(update_fields=['is_active', 'employment_type'])
        self.pharmacy.timezone = 'Australia/Perth'
        self.pharmacy.save(update_fields=['timezone'])
        row.refresh_from_db()
        self.assertEqual(leave_pay_treatment(row), frozen)
        own = client_for(self.worker).get('/api/v1/workforce/leave/')
        self.assertEqual(own.status_code, 200)
        self.assertEqual(own.data[0]['pay_treatment'], frozen)
        row.pay_treatment_snapshot = {**frozen, 'classification': 'UNPAID'}
        with self.assertRaisesMessage(ValidationError, 'frozen history'):
            row.save(update_fields=['pay_treatment_snapshot'])

    def test_actual_http_scope_overposting_replay_and_current_manager_visibility(self):
        for key in ('pay_treatment', 'pay_treatment_snapshot'):
            response = client_for(self.worker).post('/api/v1/workforce/leave/', {
                'membership_id': self.member.pk, 'leave_type': 'ANNUAL',
                'start_at': self.start.isoformat(), 'end_at': self.end.isoformat(), key: {'classification': 'PAID'},
            }, format='json')
            self.assertEqual(response.status_code, 400, response.data)
        row = self.leave()
        foreign, _ = make_owner_with_pharmacy('Foreign leave')
        manager = make_user('OWNER')
        admin = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        url = f'/api/v1/workforce/leave/{row.pk}/decision/'
        body = {'decision': 'APPROVED', 'staffing_decisions': [], 'balance_token': classification_balance_token(self, row)}
        for actor in (self.worker, foreign):
            self.assertEqual(client_for(actor).post(url, body, format='json').status_code, 403)
        self.assertEqual(client_for(manager).post(url, body, format='json').status_code, 200)
        row.refresh_from_db()
        frozen = deepcopy(row.pay_treatment_snapshot)
        self.assertEqual(client_for(manager).post(url, body, format='json').status_code, 400)
        row.refresh_from_db()
        self.assertEqual(row.pay_treatment_snapshot, frozen)
        scope = f'/api/v1/workforce/leave/?pharmacy_id={self.pharmacy.pk}'
        self.assertEqual(client_for(manager).get(scope).data[0]['pay_treatment'], frozen)
        admin.is_active = False
        admin.save(update_fields=['is_active'])
        self.assertEqual(client_for(manager).get(scope).data, [])
        self.assertEqual(client_for(foreign).get(scope).data, [])

    def test_classification_failure_rolls_back_staffing_approval_and_notice(self):
        assignment = self.assignment()
        row = self.leave(slot_assignment_id=assignment.pk)
        with self.captureOnCommitCallbacks(execute=False) as callbacks:
            with patch('workforce.leave_service.freeze_leave_pay_treatment', side_effect=RuntimeError('evidence unavailable')):
                with self.assertRaisesMessage(RuntimeError, 'evidence unavailable'):
                    self.approve(row)
        row.refresh_from_db()
        self.assertEqual(row.status, 'PENDING')
        self.assertEqual(row.staffing_decisions, [])
        self.assertEqual(row.pay_treatment_snapshot, {})
        self.assertFalse(RosterActionAudit.objects.filter(details__leave_request_id=row.pk).exists())
        self.assertEqual(callbacks, [])

    def test_classification_in_reviewed_snapshot_never_adds_worked_or_exported_payroll_minutes(self):
        assignment = self.assignment()
        self.pharmacy.use_chemisttasker_payroll = True
        self.pharmacy.save(update_fields=['use_chemisttasker_payroll'])
        self.roster.status = 'PUBLISHED'
        self.roster.save(update_fields=['status'])
        row = self.approve(self.leave(slot_assignment_id=assignment.pk))
        period = TimesheetPeriod.objects.create(pharmacy=self.pharmacy, start_date=self.day,
            end_date=self.day + timedelta(days=6), timezone=self.zone.key, created_by=self.owner)
        sheet = Timesheet.objects.create(period=period, user=self.worker, membership=self.member)
        revision = build_timesheet(sheet.pk, actor=self.owner)
        self.assertEqual(revision.approved_leave_minutes, 480)
        self.assertEqual(revision.worked_minutes, 0)
        self.assertEqual(revision.snapshot['leave'][0]['pay_treatment']['classification'], 'PAID')
        segment = revision.segments.get(segment_type='LEAVE')
        self.assertEqual(segment.metadata['pay_treatment']['classification'], 'PAID')
        approve_timesheet(sheet, self.owner, revision.revision_number)
        sheet.refresh_from_db()
        self.assertEqual(sheet.reviewed_minutes, 0)
        lock_period(period, self.owner)
        original_csv = payroll_csv(period.pk, self.owner)[0]
        self.assertNotIn('paid_leave', original_csv)
        exported = list(csv.DictReader(io.StringIO(original_csv)))
        self.assertEqual(exported, [])  # A leave-only day adds no worked payroll row.
        self.terms.employment_type = 'CASUAL'
        self.terms.save(update_fields=['employment_type'])
        self.member.is_active = False
        self.member.save(update_fields=['is_active'])
        revision.refresh_from_db()
        self.assertEqual(revision.snapshot['leave'][0]['pay_treatment']['classification'], 'PAID')
        self.assertEqual(payroll_csv(period.pk, self.owner)[0], original_csv)
        self.assertEqual(leave_pay_treatment(row)['classification'], 'PAID')

    def test_old_approved_leave_does_not_gain_new_fingerprint_fields(self):
        self.assignment()
        self.roster.status = 'PUBLISHED'
        self.roster.save(update_fields=['status'])
        row = self.leave()
        row.status = 'APPROVED'
        row.save(update_fields=['status'])
        period = TimesheetPeriod.objects.create(pharmacy=self.pharmacy, start_date=self.day,
            end_date=self.day + timedelta(days=6), timezone=self.zone.key, created_by=self.owner)
        sheet = Timesheet.objects.create(period=period, user=self.worker, membership=self.member)
        revision = build_timesheet(sheet.pk, actor=self.owner)
        self.assertNotIn('pay_treatment', revision.snapshot['leave'][0])
        self.assertNotIn('pay_treatment', revision.segments.get(segment_type='LEAVE').metadata)
        self.assertEqual(serialize_leave(row)['pay_treatment']['classification'], 'UNKNOWN')
