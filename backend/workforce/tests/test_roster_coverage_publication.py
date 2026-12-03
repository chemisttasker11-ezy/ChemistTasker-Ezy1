"""GM-06-Q09: the real publication endpoints require current coverage acknowledgement."""
from datetime import datetime, time, timedelta
from unittest import mock
from zoneinfo import ZoneInfo

from django.test import TestCase

from client_profile.characterization_support import make_user
from shifts.models import Shift, ShiftSlotAssignment
from workforce.models import CoverageRequirement, RosterOperation, RosterPeriod, RosterPublicationAudit, WorkforceLeaveRequest
from workforce.roster.revisions import serialize_workspace
from workforce.tests.test_publication_contract import BASES, PublicationFixture


class RosterCoveragePublicationTests(PublicationFixture, TestCase):
    def requirement(self, **changes):
        values = dict(pharmacy=self.pharmacy, weekday=0, start_time=time(9), end_time=time(17),
                      role='PHARMACIST', minimum_staff=2)
        values.update(changes)
        return CoverageRequirement.objects.create(**values)

    def validate(self, base):
        body = self.payload()
        return self.client.post(base + 'validate/', {
            key: body[key] for key in ('period_id', 'expected_revision')
        }, format='json')

    def coverage_warning(self, validation):
        return [w for w in validation['warnings'] if w['type'] == 'COVERAGE_SHORTFALL']

    def test_each_adapter_requires_explicit_acknowledgement_and_records_review(self):
        requirement = self.requirement()
        self.requirement(pharmacy=self.other_pharmacy)
        self.requirement(active=False, weekday=1)
        body = self.payload()
        for base in BASES:
            with self.subTest(base=base):
                refused = self.client.post(base + 'publish/', body, format='json')
                self.assertEqual(refused.status_code, 409, refused.data)
                self.assertEqual(refused.data['code'], 'ROSTER_WARNINGS_REQUIRE_ACKNOWLEDGEMENT')
                review = self.validate(base)
                self.assertEqual(review.status_code, 200, review.data)
                self.assertTrue(review.data['is_valid'])
                [warning] = self.coverage_warning(review.data)
                self.assertEqual(warning['requirement_id'], requirement.pk)
                self.assertEqual(warning['date'], str(self.period.week_start))
                self.assertEqual((warning['role'], warning['start_time'], warning['end_time']),
                                 ('PHARMACIST', '09:00', '17:00'))
                self.assertEqual((warning['minimum_staff'], warning['scheduled_staff'], warning['shortfall']), (2, 0, 2))
                self.assertEqual(refused.data['warnings'], [warning])
                self.assertEqual(refused.data['missing_warning_keys'], [warning['warning_key']])
        self.period.refresh_from_db()
        self.assertEqual(self.period.status, RosterPeriod.Status.DRAFT)
        self.assertFalse(RosterOperation.objects.exists())
        self.assertFalse(RosterPublicationAudit.objects.exists())
        workspace = serialize_workspace(self.pharmacy, self.period.week_start)
        self.assertEqual(workspace['validation']['warnings'], [warning])
        body['acknowledged_warning_keys'] = [warning['warning_key']]
        with mock.patch('workforce.roster.publication.notify_roster_publication'):
            published = self.client.post(BASES[1] + 'publish/', body, format='json')
        self.assertEqual(published.status_code, 200, published.data)
        self.assertEqual(published.data['status'], RosterPeriod.Status.PUBLISHED)
        self.assertEqual(RosterPublicationAudit.objects.get().validation_snapshot['warnings'], [warning])

    def test_changed_leave_interval_replaces_warning_key_even_with_same_headcount(self):
        self.pharmacy.timezone = 'Australia/Brisbane'
        self.pharmacy.save(update_fields=['timezone'])
        self.requirement(minimum_staff=1, start_time=time(0), end_time=time(4))
        worker = make_user('PHARMACIST')
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST')
        slot = shift.slots.create(date=self.period.week_start - timedelta(days=1),
                                  start_time=time(22), end_time=time(4))
        assignment = ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date,
                                                        user=worker, is_rostered=True)
        tz = ZoneInfo('Australia/Brisbane')

        def at(hour):
            return datetime.combine(self.period.week_start, time(hour), tzinfo=tz)

        # This approved leave affects adjacent-week overnight staffing. The
        # source assignment is not subject to this week's assignment validation.
        leave = WorkforceLeaveRequest.objects.create(pharmacy=self.pharmacy, user=worker, leave_type='ANNUAL',
                                                      status='APPROVED', start_at=at(1), end_at=at(2))
        first = self.validate(BASES[0])
        self.assertEqual(first.status_code, 200, first.data)
        [old_warning] = self.coverage_warning(first.data)
        self.assertIn('01:00 to 02:00', old_warning['message'])
        body = self.payload()
        body['acknowledged_warning_keys'] = [old_warning['warning_key']]
        WorkforceLeaveRequest.objects.filter(pk=leave.pk).update(start_at=at(2), end_at=at(3))
        changed = self.client.post(BASES[0] + 'publish/', body, format='json')
        self.assertEqual(changed.status_code, 409, changed.data)
        [current] = self.coverage_warning(changed.data)
        self.assertEqual(current['scheduled_staff'], old_warning['scheduled_staff'])
        self.assertNotEqual(current['warning_key'], old_warning['warning_key'])
        self.assertIn('02:00 to 03:00', current['message'])
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=assignment.pk, user=worker).exists())
        self.assertFalse(RosterPublicationAudit.objects.exists())

        WorkforceLeaveRequest.objects.filter(pk=leave.pk).update(status='PENDING')
        covered = self.validate(BASES[0])
        self.assertEqual(covered.status_code, 200, covered.data)
        self.assertEqual(self.coverage_warning(covered.data), [])
        with mock.patch('workforce.roster.publication.notify_roster_publication'):
            published = self.client.post(BASES[0] + 'publish/', self.payload(), format='json')
        self.assertEqual(published.status_code, 200, published.data)
