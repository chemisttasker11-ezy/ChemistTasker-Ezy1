"""Listing claims cannot make an already booked interval available for search."""
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from onboarding.models import ExplorerOnboarding, PharmacistOnboarding
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment
from talent.models import ExplorerPost


class TalentBookingConflictTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Private booked pharmacy')
        self.pharmacy.timezone = 'Australia/Sydney'
        self.pharmacy.save(update_fields=['timezone'])
        self.worker = make_user('PHARMACIST', is_mobile_verified=True)
        PharmacistOnboarding.objects.create(user=self.worker, verified=True, ahpra_verified=True)
        self.day = timezone.localdate() + timedelta(days=8)
        self.post = ExplorerPost.objects.create(author_user=self.worker, headline='Unique target',
            role_category='PHARMACIST', role_title='PHARMACIST', location_state='NSW',
            availability_days=[str(self.day)])

    def book(self, *, day=None, start=time(9), end=time(17), released=False, terms=None):
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST',
                                     employment_type='LOCUM', visibility='PLATFORM')
        slot = ShiftSlot.objects.create(shift=shift, date=day or self.day, start_time=start, end_time=end)
        return ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date, user=self.worker,
            cover_released_at=timezone.now() if released else None, engagement_terms_snapshot=terms or {})

    def count(self, start=None, end=None, public=True):
        client = client_for(None if public else self.owner)
        response = client.get('/api/v1/explorer-posts/' + ('public-feed/' if public else 'feed/'),
            {'availability_start': str(start or self.day), 'availability_end': str(end or self.day), 'search': 'Unique target'})
        self.assertEqual(response.status_code, 200, response.data)
        for private in ('Private booked pharmacy', 'booking_site', 'assignment_id', 'cover_released_at'):
            self.assertNotIn(private, str(response.data))
        return response.data['count']

    def test_booked_day_is_excluded_but_another_available_date_still_matches(self):
        self.book()
        self.assertEqual(self.count(), 0)
        self.assertEqual(self.count(public=False), 0)
        self.post.availability_days = [str(self.day), str(self.day + timedelta(days=1))]
        self.post.save(update_fields=['availability_days'])
        self.assertEqual(self.count(end=self.day + timedelta(days=1)), 1)

    def test_overnight_previous_day_blocks_both_aliases_but_adjacent_time_is_free(self):
        self.book(day=self.day - timedelta(days=1), start=time(22), end=time(6))
        self.post.availability_days = [{'date': str(self.day), 'startTime': '05:00', 'endTime': '08:00'}]
        self.post.save(update_fields=['availability_days'])
        self.assertEqual(self.count(), 0)
        self.post.availability_days = [{'date': str(self.day), 'start_time': '06:00', 'end_time': '08:00'}]
        self.post.save(update_fields=['availability_days'])
        self.assertEqual(self.count(), 1)

    def test_frozen_occurrence_and_store_timezone_override_mutated_template(self):
        assignment = self.book(start=time(9), end=time(17))
        assignment.engagement_terms_snapshot = {
            'booking_site': {'timezone': 'Australia/Perth'},
            'occurrences': [{'slot_id': assignment.slot_id, 'date': str(self.day),
                             'start_time': '21:00:00', 'end_time': '23:00:00'}],
        }
        assignment.save(update_fields=['engagement_terms_snapshot'])
        # Derive the public wall times so this contract also runs outside DST.
        local_start = datetime.combine(self.day, time(21, 30), ZoneInfo('Australia/Perth')).astimezone(
            ZoneInfo('Australia/Sydney'))
        local_end = local_start + timedelta(minutes=30)
        self.post.availability_days = [{'date': str(local_start.date()),
                                        'start_time': str(local_start.time()), 'end_time': str(local_end.time())}]
        self.post.save(update_fields=['availability_days'])
        self.assertEqual(self.count(local_start.date(), local_start.date()), 0)
        self.post.availability_days = [{'date': str(self.day), 'start_time': '09:00', 'end_time': '10:00'}]
        self.post.save(update_fields=['availability_days'])
        self.assertEqual(self.count(), 1)

    def test_released_history_and_another_workers_booking_do_not_hide_availability(self):
        self.book(released=True)
        other = self.book()
        other.user = make_user('PHARMACIST')
        other.save(update_fields=['user'])
        self.assertEqual(self.count(), 1)
        self.post.refresh_from_db()
        self.assertEqual(self.post.availability_days, [str(self.day)])

    def test_legacy_profile_owner_still_carries_confirmed_commitments(self):
        self.post.author_user = None
        self.post.explorer_profile = ExplorerOnboarding.objects.create(user=self.worker)
        self.post.save(update_fields=['author_user', 'explorer_profile'])
        self.assertEqual(self.count(), 1)
        self.book()
        self.assertEqual(self.count(), 0)

    def test_invalid_accepted_time_fails_closed_without_rewriting_history(self):
        assignment = self.book()
        terms = {'occurrences': [{'slot_id': assignment.slot_id, 'date': str(self.day),
                                  'start_time': 'invalid legacy time', 'end_time': '17:00'}]}
        assignment.engagement_terms_snapshot = terms
        assignment.save(update_fields=['engagement_terms_snapshot'])
        self.assertEqual(self.count(), 0)
        assignment.refresh_from_db()
        self.assertEqual(assignment.engagement_terms_snapshot, terms)
