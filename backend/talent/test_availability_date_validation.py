"""GM-19-Q10: new availability dates use the active local day, including API edits."""
from datetime import datetime, timedelta, time, timezone as datetime_timezone
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import BASE, client_for, make_user
from talent.models import UserAvailability


URL = BASE + 'user-availability/'


class AvailabilityPastDateTests(TestCase):
    def setUp(self):
        self.workers = (make_user('PHARMACIST'), make_user('OTHER_STAFF'))
        self.today = timezone.localdate()

    def payload(self, day, **extra):
        return {'date': str(day), 'start_time': '09:00', 'end_time': '17:00', **extra}

    def test_creating_a_past_date_is_rejected_for_both_worker_roles(self):
        for user in self.workers:
            with self.subTest(role=user.role):
                response = client_for(user).post(URL, self.payload(self.today - timedelta(days=1)), format='json')
                self.assertEqual(response.status_code, 400, response.data)
                self.assertIn('date', response.data)
                self.assertFalse(UserAvailability.objects.filter(user=user).exists())

    def test_new_recurring_schedule_cannot_start_in_the_past(self):
        response = client_for(self.workers[0]).post(URL, self.payload(
            self.today - timedelta(days=1), is_recurring=True, recurring_days=[0, 1, 2, 3, 4, 5, 6],
            recurring_end_date=str(self.today + timedelta(days=14))), format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn('date', response.data)
        self.assertFalse(UserAvailability.objects.exists())

    def test_patch_and_put_cannot_move_a_valid_row_into_the_past(self):
        for user in self.workers:
            client = client_for(user)
            created = client.post(URL, self.payload(self.today + timedelta(days=3)), format='json')
            self.assertEqual(created.status_code, 201, created.data)
            row = UserAvailability.objects.get(pk=created.data['id'])
            original_date, original_version = row.date, row.updated_at
            for method in ('patch', 'put'):
                with self.subTest(role=user.role, method=method):
                    response = getattr(client, method)(f'{URL}{row.pk}/',
                        self.payload(self.today - timedelta(days=1)), format='json')
                    self.assertEqual(response.status_code, 400, response.data)
                    self.assertIn('date', response.data)
                    row.refresh_from_db()
                    self.assertEqual((row.date, row.updated_at), (original_date, original_version))

    def test_today_and_future_are_allowed_without_rejecting_elapsed_hours_today(self):
        # 22:00 in Sydney: the rule concerns the calendar date, not elapsed clock hours.
        now = datetime(2026, 11, 30, 11, tzinfo=datetime_timezone.utc)
        with timezone.override('Australia/Sydney'), patch('django.utils.timezone.now', return_value=now):
            today = timezone.localdate()
            for user in self.workers:
                for day in (today, today + timedelta(days=1)):
                    with self.subTest(role=user.role, day=day):
                        response = client_for(user).post(URL, self.payload(day), format='json')
                        self.assertEqual(response.status_code, 201, response.data)
                        self.assertEqual(response.data['date'], str(day))

    def test_active_local_day_is_used_at_a_utc_date_boundary(self):
        now = datetime(2026, 11, 29, 13, 30, tzinfo=datetime_timezone.utc)
        with timezone.override('Australia/Sydney'), patch('django.utils.timezone.now', return_value=now):
            self.assertEqual(str(timezone.localdate()), '2026-11-30')
            client = client_for(self.workers[0])
            past = client.post(URL, self.payload(now.date()), format='json')
            self.assertEqual(past.status_code, 400, past.data)
            current = client.post(URL, self.payload(timezone.localdate()), format='json')
            self.assertEqual(current.status_code, 201, current.data)

    def test_historical_rows_keep_owner_only_read_metadata_update_and_deletion(self):
        owner, other = self.workers
        historical_date = self.today - timedelta(days=10)
        row = UserAvailability.objects.create(user=owner, date=historical_date,
            start_time=time(9), end_time=time(17), is_recurring=True, recurring_days=[1],
            recurring_end_date=None, notes='Historical schedule')
        url = f'{URL}{row.pk}/'
        foreign = client_for(other)
        self.assertEqual(foreign.get(url).status_code, 404)
        self.assertEqual(foreign.patch(url, {'notes': 'Foreign edit'}, format='json').status_code, 404)
        self.assertEqual(foreign.delete(url).status_code, 404)
        client = client_for(owner)
        self.assertEqual(client.get(url).status_code, 200)
        response = client.patch(url, {'date': str(historical_date), 'notes': 'Reviewed history',
                                     'notify_new_shifts': False}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        row.refresh_from_db()
        self.assertEqual(row.date, historical_date)
        self.assertEqual(row.notes, 'Reviewed history')
        self.assertIsNone(row.recurring_end_date)
        # Keeping the existing date is not a new backdated schedule; moving it is.
        moved = client.patch(url, {'date': str(historical_date + timedelta(days=1)),
                                  'recurring_end_date': str(self.today + timedelta(days=7))}, format='json')
        self.assertEqual(moved.status_code, 400, moved.data)
        self.assertIn('date', moved.data)
        self.assertEqual(client.delete(url).status_code, 204)
        self.assertFalse(UserAvailability.objects.filter(pk=row.pk).exists())

    def test_historical_row_can_move_to_today_or_a_future_date(self):
        user = self.workers[0]
        row = UserAvailability.objects.create(user=user, date=self.today - timedelta(days=1),
                                              start_time=time(9), end_time=time(17))
        client = client_for(user)
        for day in (self.today, self.today + timedelta(days=5)):
            response = client.patch(f'{URL}{row.pk}/', {'date': str(day)}, format='json')
            self.assertEqual(response.status_code, 200, response.data)
            row.refresh_from_db()
            self.assertEqual(row.date, day)
