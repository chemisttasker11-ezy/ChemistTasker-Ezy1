"""GM-12-Q08: server-ordered applicants retain their privacy across real pages."""
from datetime import date, datetime, time, timedelta, timezone

from django.test import TestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from shifts.models import Shift, ShiftInterest, ShiftSlot


class ApplicantOrderingTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Applicant ordering')
        self.worker = make_user('PHARMACIST')
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST',
                                          employment_type='LOCUM', visibility='PLATFORM', single_user_only=False)
        self.slots = [ShiftSlot.objects.create(shift=self.shift, date=date(2026, 12, 7) + timedelta(days=index),
                                               start_time=time(9), end_time=time(17)) for index in range(2)]
        self.slots[0].is_recurring = True
        self.slots[0].recurring_days = [1, 3]
        self.slots[0].recurring_end_date = date(2027, 1, 7)
        self.slots[0].save()
        self.base = datetime(2026, 11, 1, 9, tzinfo=timezone.utc)

    def interest(self, index, *, user=None, slot=None, shift=None):
        interest = ShiftInterest.objects.create(shift=shift or self.shift, user=user or self.worker, slot=slot)
        ShiftInterest.objects.filter(pk=interest.pk).update(expressed_at=self.base + timedelta(seconds=index))
        return interest

    def page(self, viewer=None, **params):
        response = client_for(viewer or self.owner).get('/api/v1/shift-interests/', {'shift': self.shift.pk, **params})
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def test_earliest_timestamp_wins_then_pk_including_same_timestamp_at_page_boundary(self):
        latest = self.interest(100)
        # Insert in reverse time order so accidental database/PK order fails.
        middle = [self.interest(index, slot=self.slots[index % 2]) for index in range(48, 0, -1)]
        tied = [self.interest(49, slot=self.slots[index % 2]) for index in range(3)]
        earliest = self.interest(0, slot=self.slots[0])
        expected = [earliest.pk, *[row.pk for row in reversed(middle)], *[row.pk for row in tied], latest.pk]
        first, second = self.page(), self.page(page=2)
        self.assertEqual(first['count'], 53)
        self.assertEqual(len(first['results']), 50)
        self.assertIn('page=2', first['next'])
        self.assertIsNone(second['next'])
        self.assertEqual([row['id'] for row in first['results'] + second['results']], expected)
        self.assertEqual([row['id'] for row in self.page()['results']], expected[:50])
        for row in first['results'] + second['results']:
            self.assertEqual(row['user'], 'Anonymous Interest User')
            self.assertIsNone(row['user_detail'])
            self.assertIsNone(row['short_bio'])
            self.assertNotIn(self.worker.email, str(row))

    def test_slot_and_whole_shift_filters_keep_server_order(self):
        late = self.interest(3, slot=self.slots[0])
        whole = self.interest(2)
        early = self.interest(1, slot=self.slots[0])
        self.interest(0, slot=self.slots[1])
        self.assertEqual([row['id'] for row in self.page(slot=self.slots[0].pk)['results']], [early.pk, late.pk])
        self.assertEqual([row['id'] for row in self.page(slot='null')['results']], [whole.pk])

    def test_pagination_does_not_widen_worker_or_other_manager_access(self):
        other_worker = make_user('PHARMACIST')
        my_late = self.interest(3)
        self.interest(0, user=other_worker)
        my_early = self.interest(1)
        other_owner, _ = make_owner_with_pharmacy('Different pharmacy')
        self.assertEqual([row['id'] for row in self.page(self.worker)['results']], [my_early.pk, my_late.pk])
        self.assertEqual(self.page(other_owner)['results'], [])
        self.assertEqual(self.page(other_owner, user=self.worker.pk)['results'], [])
        anonymous = client_for().get('/api/v1/shift-interests/', {'shift': self.shift.pk, 'page': 1})
        self.assertEqual(anonymous.status_code, 401)
