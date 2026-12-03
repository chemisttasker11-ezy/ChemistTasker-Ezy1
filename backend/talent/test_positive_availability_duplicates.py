"""GM-19-Q10: exact positive schedules cannot be accidentally saved twice."""
from datetime import time, timedelta
from unittest import skipUnless
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.db import connection, transaction
from django.test import TestCase, TransactionTestCase
from django.utils import timezone

from client_profile.characterization_support import BASE, client_for, make_user
from talent.models import AvailabilityOfflineChange, UserAvailability


URL = BASE + 'user-availability/'


def available(day, **changes):
    return {'date': str(day), 'start_time': '09:00', 'end_time': '17:00', **changes}


def offline_payload(values, **changes):
    return {'operation': 'create', 'request_id': str(uuid4()), 'observed_at': timezone.now().isoformat(),
            'values': values, **changes}


class PositiveAvailabilityDuplicateTests(TestCase):
    def setUp(self):
        self.user = make_user('PHARMACIST')
        self.client = client_for(self.user)
        self.day = timezone.localdate() + timedelta(days=7)

    def create(self, **fields):
        return self.client.post(URL, available(self.day, **fields), format='json')

    def test_two_ordinary_requests_cannot_save_the_same_positive_schedule(self):
        first = self.create()
        self.assertEqual(first.status_code, 201, first.data)
        duplicate = self.create()
        self.assertEqual(duplicate.status_code, 400, duplicate.data)
        self.assertEqual(UserAvailability.objects.filter(user=self.user).count(), 1)

    def test_updates_preserve_distinct_overlaps_and_reject_colliding_schedule(self):
        first = self.create()
        second = self.create(start_time='10:00', notes='Overlaps but is distinct')
        self.assertEqual((first.status_code, second.status_code), (201, 201))
        endpoint = f'{URL}{second.data["id"]}/'
        for method, payload in (
            (self.client.patch, {'start_time': '09:00'}),
            (self.client.put, available(self.day)),
        ):
            result = method(endpoint, payload, format='json')
            self.assertEqual(result.status_code, 400, result.data)
        row = UserAvailability.objects.get(pk=second.data['id'])
        replay = offline_payload({'start_time': '09:00'}, operation='update', id=row.pk,
                                 expected_updated_at=row.updated_at.isoformat())
        result = self.client.post(URL + 'offline-change/', replay, format='json')
        self.assertEqual(result.status_code, 400, result.data)
        row.refresh_from_db()
        self.assertEqual(row.start_time, time(10))
        foreign = client_for(make_user('OTHER_STAFF')).post(URL, available(self.day), format='json')
        self.assertEqual(foreign.status_code, 201, foreign.data)

    def test_recurrence_weekday_order_and_unused_all_day_times_do_not_change_schedule(self):
        recurrence = {'is_recurring': True, 'recurring_days': [1, 3],
                      'recurring_end_date': str(self.day + timedelta(days=28))}
        self.assertEqual(self.create(**recurrence).status_code, 201)
        self.assertEqual(self.create(**{**recurrence, 'recurring_days': [3, 1, 3]}).status_code, 400)
        self.assertEqual(self.create(**{**recurrence, 'recurring_days': [1]}).status_code, 201)
        self.assertEqual(self.create(is_all_day=True).status_code, 201)
        self.assertEqual(self.create(is_all_day=True, start_time='08:00').status_code, 400)

    def test_offline_exact_receipt_replays_but_a_different_key_cannot_add_the_same_slot(self):
        schedule = available(self.day)
        original = offline_payload(schedule)
        first = self.client.post(URL + 'offline-change/', original, format='json')
        self.assertEqual(first.status_code, 200, first.data)
        same = self.client.post(URL + 'offline-change/', original, format='json')
        self.assertEqual(same.data, first.data)
        duplicate = self.client.post(URL + 'offline-change/', offline_payload(schedule), format='json')
        self.assertEqual(duplicate.status_code, 400, duplicate.data)
        self.assertEqual(self.create(notify_new_shifts=True, notes='Other note').status_code, 400)
        self.assertEqual(AvailabilityOfflineChange.objects.filter(user=self.user).count(), 1)

    def test_legacy_duplicates_allow_metadata_and_deletion_without_rewriting_siblings(self):
        first, sibling = [UserAvailability.objects.create(
            user=self.user, date=self.day, start_time=time(9), end_time=time(17),
        ) for _ in range(2)]
        endpoint = f'{URL}{first.pk}/'
        notes = self.client.patch(endpoint, {'notes': 'Still usable'}, format='json')
        self.assertEqual(notes.status_code, 200, notes.data)
        self.assertEqual(self.client.get(f'{URL}{sibling.pk}/').data['notes'], '')
        self.assertEqual(self.client.delete(endpoint).status_code, 204)
        self.assertTrue(UserAvailability.objects.filter(pk=sibling.pk).exists())


@skipUnless(connection.vendor == 'postgresql', 'Requires real PostgreSQL writer locks.')
class PositiveAvailabilityDuplicateConcurrencyTests(TransactionTestCase):
    from billing.test_subscription_grace_postgres import SubscriptionGraceConcurrencyTests as Helpers
    worker = Helpers.worker
    assert_waiting_for_lock = Helpers.assert_waiting_for_lock

    def join(self, workers):
        values = []
        for thread, _pid, outcome in workers:
            thread.join(15)
            self.assertFalse(thread.is_alive())
            state, value = outcome.get(timeout=2)
            self.assertEqual(state, 'ok', value)
            values.append(value)
        return values

    def test_online_and_offline_creates_serialize_to_one_positive_schedule(self):
        user = make_user('PHARMACIST')
        data = available(timezone.localdate() + timedelta(days=7))
        payload = offline_payload(data)

        def create_online():
            return client_for(user).post(URL, data, format='json').status_code

        def create_offline():
            return client_for(user).post(URL + 'offline-change/', payload, format='json').status_code

        with transaction.atomic():
            get_user_model().objects.select_for_update(no_key=True).get(pk=user.pk)
            workers = [self.worker(create_online), self.worker(create_offline)]
            for _thread, pid, _outcome in workers:
                self.assert_waiting_for_lock(pid)
        codes = self.join(workers)
        self.assertEqual(sum(code in (200, 201) for code in codes), 1, codes)
        self.assertIn(400, codes)
        self.assertEqual(UserAvailability.objects.filter(user=user).count(), 1)

    def test_waiting_patch_cannot_recreate_row_deleted_before_it_acquires_owner_lock(self):
        user = make_user('PHARMACIST')
        client = client_for(user)
        created = client.post(URL, available(timezone.localdate() + timedelta(days=7)), format='json')
        self.assertEqual(created.status_code, 201, created.data)
        endpoint = f'{URL}{created.data["id"]}/'

        def patch():
            return client_for(user).patch(endpoint, {'notes': 'Waiting change'}, format='json').status_code

        with transaction.atomic():
            get_user_model().objects.select_for_update(no_key=True).get(pk=user.pk)
            worker = self.worker(patch)
            self.assert_waiting_for_lock(worker[1])
            self.assertEqual(client.delete(endpoint).status_code, 204)
        self.assertEqual(self.join([worker]), [404])
        self.assertFalse(UserAvailability.objects.filter(user=user).exists())
