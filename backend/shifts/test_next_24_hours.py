"""GM-11-Q09: real discovery handlers use a rolling, pharmacy-local start window."""
from datetime import date, datetime, time, timedelta, timezone
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.test import TestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from organizations.models import Pharmacy
from organizations.proprietor_test_support import verified_publication_proprietor
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment


class Next24HoursTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Rolling starts')
        verified_publication_proprietor(self.pharmacy, self.owner)
        self.pharmacy.timezone = 'Australia/Sydney'
        self.pharmacy.save(update_fields=['timezone'])
        self.worker = make_user('PHARMACIST')
        Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role='PHARMACIST',
                                  employment_type='FULL_TIME', status=Membership.Status.ACCEPTED)
        self.now = datetime(2026, 11, 30, 2, 30, tzinfo=timezone.utc)

    def shift_at(self, instant, *, pharmacy=None, **values):
        pharmacy = pharmacy or self.pharmacy
        local = instant.astimezone(ZoneInfo(pharmacy.timezone))
        shift = Shift.objects.create(pharmacy=pharmacy, created_by=self.owner, role_needed='PHARMACIST',
                                     employment_type='LOCUM', visibility='PLATFORM',
                                     single_user_only=False, **values)
        slot = ShiftSlot.objects.create(shift=shift, date=local.date(), start_time=local.time(),
                                        end_time=(local + timedelta(hours=8)).time())
        return shift, slot

    def response(self, endpoint='public-job-board', *, viewer=None, **params):
        with patch('django.utils.timezone.now', return_value=self.now):
            response = client_for(viewer).get(f'/api/v1/{endpoint}/', {'next_24_hours': 'true', **params})
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def ids(self, endpoint='public-job-board', **params):
        return {row['id'] for row in self.response(endpoint, **params)['results']}

    def test_inclusive_now_and_24_hour_edges_before_pagination_on_all_boards(self):
        before, _ = self.shift_at(self.now - timedelta(seconds=1))
        at_now, _ = self.shift_at(self.now)
        near, _ = self.shift_at(self.now + timedelta(hours=24, seconds=-1))
        boundary, _ = self.shift_at(self.now + timedelta(hours=24))
        after, _ = self.shift_at(self.now + timedelta(hours=24, seconds=1))
        expected = {at_now.pk, near.pk, boundary.pk}
        for endpoint, viewer in [('public-job-board', None), ('public-shifts', self.worker),
                                 ('community-shifts', self.worker)]:
            with self.subTest(endpoint=endpoint):
                first = self.response(endpoint, viewer=viewer, page_size=2)
                second = self.response(endpoint, viewer=viewer, page_size=2, page=2)
                self.assertEqual(first['count'], 3)
                self.assertEqual(len(first['results']), 2)
                self.assertEqual(len(second['results']), 1)
                self.assertIsNotNone(first['next'])
                self.assertIsNone(second['next'])
                self.assertEqual({row['id'] for row in first['results'] + second['results']}, expected)
                unfiltered = self.response(endpoint, viewer=viewer, next_24_hours='false')
                self.assertTrue({before.pk, after.pk} <= {row['id'] for row in unfiltered['results']})

    def test_same_wall_time_has_different_result_in_different_pharmacy_zones(self):
        self.now = datetime(2026, 11, 29, 13, 30, tzinfo=timezone.utc)  # Monday 00:30 Sydney.
        perth = Pharmacy.objects.create(name='West', owner=self.pharmacy.owner, timezone='Australia/Perth')
        verified_publication_proprietor(perth, self.owner)
        sydney_0015 = datetime(2026, 11, 30, 0, 15, tzinfo=ZoneInfo('Australia/Sydney'))
        perth_0015 = datetime(2026, 11, 30, 0, 15, tzinfo=ZoneInfo('Australia/Perth'))
        past, _ = self.shift_at(sydney_0015)
        upcoming, _ = self.shift_at(perth_0015, pharmacy=perth)
        self.assertEqual(self.ids(), {upcoming.pk})
        self.assertNotIn(past.pk, self.ids('public-shifts', viewer=self.worker))

    def test_overnight_start_is_used_and_slotless_jobs_have_no_start_in_window(self):
        self.now = datetime(2026, 11, 29, 13, 30, tzinfo=timezone.utc)
        ongoing, _ = self.shift_at(self.now - timedelta(hours=2))
        tonight, _ = self.shift_at(self.now + timedelta(hours=23))
        slotless = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST',
                                       employment_type='FULL_TIME', visibility='PLATFORM',
                                       min_hourly_rate='50.00', max_hourly_rate='60.00')
        self.assertEqual(self.ids(), {tonight.pk})
        self.assertNotIn(ongoing.pk, self.ids())
        self.assertNotIn(slotless.pk, self.ids())

    def test_recurring_template_matches_the_real_weekday_occurrence_and_end_date(self):
        monday, slot = self.shift_at(self.now - timedelta(days=14, hours=3))
        slot.is_recurring, slot.recurring_days = True, [1]  # Existing canonical expansion: Sunday is 0.
        slot.start_time, slot.end_time = time(15), time(23)
        slot.recurring_end_date = date(2026, 12, 7)
        slot.save()
        tuesday, other = self.shift_at(self.now - timedelta(days=14, hours=3))
        other.is_recurring, other.recurring_days = True, [2]
        other.start_time, other.end_time = time(15), time(23)
        other.recurring_end_date = date(2026, 12, 8)
        other.save()
        self.assertEqual(self.ids(), {monday.pk})
        slot.recurring_end_date = date(2026, 11, 29)
        slot.save(update_fields=['recurring_end_date'])
        self.assertEqual(self.ids(), set())
        self.assertNotIn(tuesday.pk, self.ids())

    def test_duration_remains_24_absolute_hours_over_both_daylight_saving_changes(self):
        for day, final_hour in [(date(2026, 10, 3), 13), (date(2026, 4, 4), 11)]:
            with self.subTest(day=day):
                self.now = datetime.combine(day, time(12), tzinfo=ZoneInfo('Australia/Sydney'))
                exact = datetime.combine(day + timedelta(days=1), time(final_hour),
                                         tzinfo=ZoneInfo('Australia/Sydney'))
                self.assertEqual(exact.astimezone(timezone.utc) - self.now.astimezone(timezone.utc),
                                 timedelta(hours=24))
                at_end, _ = self.shift_at(exact)
                outside, _ = self.shift_at(exact + timedelta(seconds=1))
                self.assertIn(at_end.pk, self.ids())
                self.assertNotIn(outside.pk, self.ids())

    def test_urgency_stays_independent_and_audience_anonymity_are_preserved(self):
        normal, _ = self.shift_at(self.now + timedelta(hours=1), post_anonymously=True)
        urgent, _ = self.shift_at(self.now + timedelta(hours=25), is_urgent=True)
        hidden, _ = self.shift_at(self.now + timedelta(hours=1), public_hidden_at=self.now)
        dedicated, _ = self.shift_at(self.now + timedelta(hours=1), dedicated_user=self.worker)
        private, _ = self.shift_at(self.now + timedelta(hours=1))
        private.visibility = 'FULL_PART_TIME'
        private.save(update_fields=['visibility'])
        for endpoint, viewer in [('public-job-board', None), ('public-shifts', self.worker)]:
            with self.subTest(endpoint=endpoint):
                self.assertEqual(self.ids(endpoint, viewer=viewer), {normal.pk})
                self.assertEqual(self.ids(endpoint, viewer=viewer, only_urgent='true'), set())
                self.assertEqual(self.ids(endpoint, viewer=viewer, only_urgent='true', next_24_hours='false'), {urgent.pk})
                body = self.response(endpoint, viewer=viewer)
                self.assertNotIn(self.pharmacy.name, str(body))
                self.assertFalse({hidden.pk, dedicated.pk, private.pk} & {row['id'] for row in body['results']})

    def test_booked_occurrence_cannot_match_a_later_unfilled_shift(self):
        shift, booked = self.shift_at(self.now + timedelta(hours=1))
        later = self.now + timedelta(days=3)
        local = later.astimezone(ZoneInfo(self.pharmacy.timezone))
        ShiftSlot.objects.create(shift=shift, date=local.date(), start_time=local.time(), end_time=time(23))
        ShiftSlotAssignment.objects.create(shift=shift, slot=booked, slot_date=booked.date, user=self.worker)
        self.assertEqual(self.ids(), set())
        self.assertEqual(self.ids('public-shifts', viewer=self.worker), set())
