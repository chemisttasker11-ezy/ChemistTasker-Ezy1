"""GM-06-Q08: review retained work at removal and when reopening its roster."""
from datetime import time, timedelta
from decimal import Decimal

from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from organizations.models import PharmacyAdmin
from shifts.models import Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment
from workforce.models import RosterCoverVacancy, RosterPeriod
from workforce.roster.cover_vacancies import fill_internal_roster_cover
from workforce.roster.publication import unpublish_roster_shift


class MemberRemovalContracts(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Removal review')
        self.pharmacy.timezone = 'Australia/Sydney'
        self.pharmacy.save(update_fields=['timezone'])
        self.worker = make_user('PHARMACIST', first_name='Retained', last_name='Worker')
        self.member = Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role='PHARMACIST',
            employment_type='FULL_TIME', status='ACCEPTED', is_active=True)
        self.day = timezone.localdate() + timedelta(days=10)
        self.week = self.day - timedelta(days=self.day.weekday())
        self.period = RosterPeriod.objects.create(pharmacy=self.pharmacy, week_start=self.week, created_by=self.owner)
        self.client = client_for(self.owner)
        self.path = f'/api/v1/memberships/{self.member.pk}/'

    def assign(self, *, internal=True, day=None):
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST',
            employment_type='FULL_TIME' if internal else 'LOCUM', visibility='FULL_PART_TIME', is_roster_container=internal)
        slot = ShiftSlot.objects.create(shift=shift, date=day or self.day, start_time=time(9), end_time=time(17),
                                       roster_period=self.period if internal else None)
        return ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date, user=self.worker,
            is_rostered=internal, engagement_kind='STAFF_EMPLOYMENT' if internal else 'SHIFT_EMPLOYMENT',
            engagement_terms_snapshot={'original': 'retained'}, unit_rate=Decimal('50'))

    def preview(self):
        response = self.client.get(self.path + 'removal-impact/')
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def remove(self, impact):
        return self.client.delete(self.path + f'?confirmed_bookings=keep&removal_review={impact["review_token"]}')

    def test_preview_includes_draft_internal_and_confirmed_work_without_changing_either(self):
        internal, booked = self.assign(), self.assign(internal=False, day=self.day + timedelta(days=1))
        before = list(ShiftSlotAssignment.objects.order_by('pk').values())
        impact = self.preview()
        self.assertEqual([(row['assignment_id'], row['kind']) for row in impact['assignments']],
                         [(internal.pk, 'INTERNAL_ROSTER'), (booked.pk, 'BOOKING')])
        self.assertTrue(impact['assignments'][0]['can_request_cover'])
        self.assertFalse(impact['assignments'][1]['can_request_cover'])
        self.assertEqual(impact['assignments'][0]['timezone'], 'Australia/Sydney')
        self.assertTrue(impact['roster_url'].endswith(f'?pharmacy={self.pharmacy.pk}'))
        self.assertEqual(list(ShiftSlotAssignment.objects.order_by('pk').values()), before)
        self.assertFalse(RosterCoverVacancy.objects.exists())

    def test_explicit_keep_and_current_review_required_then_every_assignment_is_retained(self):
        self.assign()
        self.assign(internal=False, day=self.day + timedelta(days=1))
        before = list(ShiftSlotAssignment.objects.order_by('pk').values())
        refused = self.client.delete(self.path + '?confirmed_bookings=keep')
        self.assertEqual((refused.status_code, refused.data['code']), (409, 'member_removal_needs_review'))
        impact = self.preview()
        refused = self.client.delete(self.path + f'?removal_review={impact["review_token"]}')
        self.assertEqual(refused.status_code, 409)
        self.assertEqual(self.remove(impact).status_code, 204)
        self.assertEqual(list(ShiftSlotAssignment.objects.order_by('pk').values()), before)
        self.assertFalse(Membership.objects.filter(pk=self.member.pk, is_active=True).exists())

    def test_changed_times_or_added_work_invalidate_the_review(self):
        assignment = self.assign()
        old = self.preview()
        assignment.slot.start_time = time(10)
        assignment.slot.save()
        refused = self.remove(old)
        self.assertEqual(refused.status_code, 409, refused.data)
        self.assertTrue(Membership.objects.get(pk=self.member.pk).is_active)
        updated = self.preview()
        self.assign(day=self.day + timedelta(days=1))
        self.assertEqual(self.remove(updated).status_code, 409)

    def test_empty_review_does_not_authorize_work_added_later(self):
        empty = self.preview()
        self.assertEqual(empty['assignments'], [])
        self.assign()
        self.assertEqual(self.remove(empty).status_code, 409)

    def test_other_pharmacy_worker_and_communications_manager_cannot_review_or_remove(self):
        self.assign()
        other, _ = make_owner_with_pharmacy('Foreign removal')
        comms = make_user('OWNER')
        PharmacyAdmin.objects.create(user=comms, pharmacy=self.pharmacy, admin_level='COMMUNICATION_MANAGER', is_active=True)
        for viewer in (other, self.worker, comms):
            client = client_for(viewer)
            self.assertIn(client.get(self.path + 'removal-impact/').status_code, (403, 404))
            self.assertIn(client.delete(self.path + '?confirmed_bookings=keep').status_code, (403, 404))
        self.assertTrue(Membership.objects.get(pk=self.member.pk).is_active)

    def test_removed_worker_is_shown_on_both_roster_reads_with_exact_retained_work(self):
        assignment = self.assign()
        self.assertEqual(self.remove(self.preview()).status_code, 204)
        for endpoint in ('/api/v1/attendance/roster/period/', '/api/v1/workforce/roster/workspace/'):
            response = self.client.get(endpoint, {'pharmacy_id': self.pharmacy.pk, 'week_start': str(self.week)})
            self.assertEqual(response.status_code, 200, response.data)
            row = response.data['removed_member_work'][0]
            self.assertEqual((row['assignment_id'], row['worker_id']), (assignment.pk, self.worker.pk))
            self.assertEqual(row['worker_name'], 'Retained Worker')
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=assignment.pk).exists())

    def test_own_staff_cover_after_removal_reuses_original_slot_then_reminder_clears_after_fill(self):
        assignment = self.assign()
        impact = self.preview()
        row = impact['assignments'][0]
        before = ShiftSlotAssignment.objects.values().get(pk=assignment.pk)
        self.assertEqual(self.remove(impact).status_code, 204)
        response = self.client.post('/api/v1/attendance/roster/manager/open-cover/', {
            'assignment_id': assignment.pk, 'expected_start_at': row['start_at'], 'expected_end_at': row['end_at'],
            'visibility': 'FULL_PART_TIME',
        }, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        vacancy = RosterCoverVacancy.objects.get()
        self.assertEqual((vacancy.shift_id, vacancy.slot_id, vacancy.original_assignment_id, vacancy.audience),
                         (assignment.shift_id, assignment.slot_id, assignment.pk, 'FULL_PART_TIME'))
        after = ShiftSlotAssignment.objects.values().get(pk=assignment.pk)
        self.assertIsNotNone(after.pop('cover_released_at')); before.pop('cover_released_at')
        self.assertEqual(before, after)
        self.assertEqual((Shift.objects.count(), ShiftSlot.objects.count(), ShiftOffer.objects.count()), (1, 1, 0))
        replacement = make_user('PHARMACIST')
        Membership.objects.create(user=replacement, pharmacy=self.pharmacy, role='PHARMACIST',
            employment_type='FULL_TIME', status='ACCEPTED', is_active=True)
        fill_internal_roster_cover(self.owner, assignment.pk, replacement)
        response = self.client.get('/api/v1/attendance/roster/period/', {'pharmacy_id': self.pharmacy.pk, 'week_start': str(self.week)})
        self.assertEqual(response.data['removed_member_work'], [])
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=assignment.pk, user=self.worker).exists())

    def test_published_work_requires_deliberate_unpublish_before_cover_and_new_removal_review(self):
        assignment = self.assign()
        self.period.status = 'PUBLISHED'
        self.period.save(update_fields=['status'])
        old = self.preview()
        row = old['assignments'][0]
        self.assertTrue(row['needs_unpublish'])
        command = {'assignment_id': assignment.pk, 'expected_start_at': row['start_at'], 'expected_end_at': row['end_at'], 'visibility': 'FULL_PART_TIME'}
        self.assertEqual(self.client.post('/api/v1/attendance/roster/manager/open-cover/', command, format='json').status_code, 400)
        unpublish_roster_shift(assignment.slot, self.owner)
        self.assertEqual(self.remove(old).status_code, 409)
        self.assertEqual(self.client.post('/api/v1/attendance/roster/manager/open-cover/', command, format='json').status_code, 200)

    def test_booked_work_cannot_be_reopened_as_internal_cover(self):
        assignment = self.assign(internal=False)
        row = self.preview()['assignments'][0]
        response = self.client.post('/api/v1/attendance/roster/manager/open-cover/', {
            'assignment_id': assignment.pk, 'expected_start_at': row['start_at'], 'expected_end_at': row['end_at'],
            'visibility': 'FULL_PART_TIME',
        }, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(RosterCoverVacancy.objects.exists())
        assignment.refresh_from_db()
        self.assertIsNone(assignment.cover_released_at)

    def test_patch_deactivation_cannot_bypass_internal_roster_review(self):
        self.assign()
        response = self.client.patch(self.path, {'is_active': False}, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertTrue(Membership.objects.get(pk=self.member.pk).is_active)

    def test_past_work_is_retained_but_not_a_future_removal_warning(self):
        assignment = self.assign(day=self.day - timedelta(days=20))
        impact = self.preview()
        self.assertEqual(impact['assignments'], [])
        self.assertEqual(self.remove(impact).status_code, 204)
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=assignment.pk).exists())
