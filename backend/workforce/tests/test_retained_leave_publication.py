"""GM-06-Q06/Q07: acknowledge an unchanged leave-marked occurrence, never a new assignment."""
from copy import deepcopy
from datetime import time
from uuid import uuid4

from django.test import TestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy
from shifts.models import ShiftSlot, ShiftSlotAssignment
from workforce.models import CoverageRequirement, RosterActionAudit, RosterCoverVacancy, WorkforceLeaveRequest
from workforce.roster.revisions import get_revision_state
from workforce.tests.leave_classification_support import classification_balance_token
from workforce.tests.test_leave_pay_treatment import LeaveTreatmentFixture


BASE = '/api/v1/attendance/roster/'
UNACKNOWLEDGED = 'ROSTER_WARNINGS_REQUIRE_ACKNOWLEDGEMENT'


class RetainedLeavePublicationTests(LeaveTreatmentFixture, TestCase):
    def approve_via_api(self, action='KEEP'):
        response = client_for(self.worker).post('/api/v1/workforce/leave/', {
            'membership_id': self.member.pk, 'leave_type': 'UNPAID',
            'start_at': self.start.isoformat(), 'end_at': self.end.isoformat(),
        }, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        row = WorkforceLeaveRequest.objects.get(pk=response.data['id'])
        choices = [{key: item[key] for key in ('assignment_id', 'start_at', 'end_at')} | {'action': action}
                   for item in response.data['affected_assignments']]
        response = client_for(self.owner).post(f'/api/v1/workforce/leave/{row.pk}/decision/', {
            'decision': 'APPROVED', 'staffing_decisions': choices,
            'balance_token': classification_balance_token(self, row),
        }, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        row.refresh_from_db()
        return row

    def publish_week(self, keys=()):
        return client_for(self.owner).post(BASE + 'publish/', {
            'period_id': self.roster.pk, 'expected_revision': get_revision_state(self.roster).draft_revision,
            'operation_id': str(uuid4()), 'acknowledged_warning_keys': list(keys),
        }, format='json')

    def unpublish_slot(self):
        response = client_for(self.owner).post(BASE + 'shift/unpublish/', {'slot_id': self.slot.pk}, format='json')
        self.assertEqual(response.status_code, 200, response.data)

    def republish_slot(self, **data):
        return client_for(self.owner).post(BASE + 'shift/republish/', {
            'slot_id': self.slot.pk, 'notify': 'none', **data,
        }, format='json')

    def test_week_acknowledges_keep_without_counting_leave_or_changing_pay_terms(self):
        assignment = self.assignment(engagement_terms_snapshot={'booking_timezone': self.zone.key}, unit_rate='50')
        leave = self.approve_via_api()
        self.assertEqual(leave.staffing_decisions[0]['action'], 'KEEP')
        before = ShiftSlotAssignment.objects.values().get(pk=assignment.pk)
        pay = deepcopy(leave.pay_treatment_snapshot)
        CoverageRequirement.objects.create(pharmacy=self.pharmacy, weekday=self.day.weekday(),
            start_time=time(9), end_time=time(17), role='PHARMACIST', minimum_staff=1)
        response = self.publish_week()
        self.assertEqual((response.status_code, response.data['code']), (409, UNACKNOWLEDGED), response.data)
        warnings = {item['type']: item for item in response.data['warnings']}
        self.assertEqual(warnings['APPROVED_LEAVE_RETAINED']['assignment_id'], assignment.pk)
        self.assertEqual(warnings['COVERAGE_SHORTFALL']['scheduled_staff'], 0)
        self.assertEqual(self.publish_week(['invalid']).status_code, 409)
        accepted = self.publish_week([row['warning_key'] for row in warnings.values()])
        self.assertEqual(accepted.status_code, 200, accepted.data)
        self.assertEqual(ShiftSlotAssignment.objects.values().get(pk=assignment.pk), before)
        leave.refresh_from_db()
        self.assertEqual(leave.pay_treatment_snapshot, pay)
        roster = client_for(self.worker).get('/api/v1/roster-worker/', {'start_date': str(self.day), 'end_date': str(self.day)})
        self.assertEqual(roster.status_code, 200, roster.data)
        self.assertIn('APPROVED', str(roster.data))

    def test_single_acknowledgement_is_fenced_to_current_review_and_legacy_unaffected(self):
        assignment = self.assignment()
        self.assertEqual(self.publish_week().status_code, 200)
        self.unpublish_slot()
        self.assertEqual(self.republish_slot().status_code, 200)  # old clients unaffected here
        self.unpublish_slot()
        self.approve_via_api()
        response = self.republish_slot()
        self.assertEqual((response.status_code, response.data['code']), (409, UNACKNOWLEDGED), response.data)
        self.assertIn('web roster', response.data['message'])
        self.assertTrue(ShiftSlot.objects.get(pk=self.slot.pk).unpublished_at)
        self.assertEqual(self.republish_slot(acknowledged_warning_keys=['invalid']).status_code, 409)
        self.assertEqual(self.republish_slot(acknowledged_warning_keys='invalid').status_code, 400)
        key = response.data['warnings'][0]['warning_key']
        foreign, _ = make_owner_with_pharmacy('Unrelated synthetic pharmacy')
        forbidden = client_for(foreign).post(BASE + 'shift/republish/', {
            'slot_id': self.slot.pk, 'notify': 'none', 'acknowledged_warning_keys': [key],
        }, format='json')
        self.assertEqual(forbidden.status_code, 403, forbidden.data)
        accepted = self.republish_slot(acknowledged_warning_keys=[key])
        self.assertEqual(accepted.status_code, 200, accepted.data)
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=assignment.pk, cover_released_at__isnull=True).exists())
        audit = RosterActionAudit.objects.filter(action_type='SHIFT_REPUBLISHED').latest('pk')
        self.assertEqual(audit.details['acknowledged_warning_keys'], [key])

    def test_current_times_and_precise_keep_evidence_are_required_even_with_a_frozen_assignment_snapshot(self):
        assignment = self.assignment(engagement_terms_snapshot={'booking_timezone': self.zone.key})
        self.assertEqual(self.publish_week().status_code, 200)
        self.unpublish_slot()
        leave = self.approve_via_api()
        original = deepcopy(leave.staffing_decisions)
        for change in ({'action': 'NEEDS_COVER'}, {'slot_id': self.slot.pk + 1}, {'timezone': 'Australia/Sydney'}):
            with self.subTest(change=change):
                leave.staffing_decisions = [{**original[0], **change}]
                leave.save(update_fields=['staffing_decisions'])
                result = self.republish_slot()
                self.assertEqual(result.status_code, 400, result.data)
                self.assertIn('approved leave overlapping', str(result.data))
        leave.staffing_decisions = original
        leave.save(update_fields=['staffing_decisions'])
        assignment.engagement_terms_snapshot['occurrences'] = [{'slot_id': self.slot.pk, 'date': str(self.day),
            'start_time': '09:00', 'end_time': '17:00'}]
        assignment.save(update_fields=['engagement_terms_snapshot'])
        # Inject an out-of-band change to test publication's own current-slot fence.
        ShiftSlot.objects.filter(pk=self.slot.pk).update(end_time=time(16))
        rejected = self.republish_slot()
        self.assertEqual(rejected.status_code, 400, rejected.data)
        self.assertIn('approved leave overlapping', str(rejected.data))

    def test_new_overlap_is_blocked_and_already_released_cover_preserves_original(self):
        assignment = self.assignment(engagement_terms_snapshot={'frozen': 'original'}, unit_rate='50')
        leave = self.approve_via_api('NEEDS_COVER')
        response = client_for(self.owner).post('/api/v1/roster/create-and-assign-shift/', {
            'pharmacy_id': self.pharmacy.pk, 'user_id': self.worker.pk, 'role_needed': 'PHARMACIST',
            'slot_date': str(self.day), 'start_time': '08:00', 'end_time': '09:30',
        }, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('approved leave overlapping', str(response.data))
        original = leave.staffing_decisions[0]
        result = client_for(self.owner).post(BASE + 'manager/open-cover/', {
            'assignment_id': assignment.pk, 'visibility': 'FULL_PART_TIME',
            'expected_start_at': original['start_at'], 'expected_end_at': original['end_at'],
        }, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(self.publish_week().status_code, 200)
        assignment.refresh_from_db()
        self.assertTrue(assignment.cover_released_at)
        self.assertEqual(assignment.engagement_terms_snapshot, {'frozen': 'original'})
        self.assertEqual(RosterCoverVacancy.objects.get(original_assignment=assignment).leave_id, leave.pk)
