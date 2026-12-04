from datetime import time, timedelta
from unittest import skipUnless
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.db import connection, transaction
from django.test import TestCase, TransactionTestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from talent.availability_rules import dates_off_conflict, saved_availability_allows
from talent.models import AvailabilityOfflineChange, ExplorerPost, UserAvailability
from workforce.roster.validation import worker_issues

URL = '/api/v1/user-availability/'


def date_off(day):
    return {'date': str(day), 'start_time': '00:00', 'end_time': '23:59', 'is_all_day': True,
            'is_unavailable': True, 'is_recurring': False, 'recurring_days': [],
            'recurring_end_date': None, 'notify_new_shifts': False, 'notes': ''}


def regular(user, day):
    return UserAvailability.objects.create(user=user, date=day - timedelta(days=7),
        start_time=time(8), end_time=time(18), is_recurring=True,
        recurring_days=[(day.weekday() + 1) % 7], recurring_end_date=day + timedelta(days=21), notify_new_shifts=True)


class AvailabilityDatesOffTests(TestCase):
    def setUp(self):
        self.user = make_user('PHARMACIST')
        self.other = make_user('PHARMACIST')
        self.client = client_for(self.user)
        self.day = timezone.localdate() + timedelta(days=14)
        self.regular = regular(self.user, self.day)

    def add(self, **changes):
        response = self.client.post(URL, date_off(self.day) | changes, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    def rows(self):
        return list(UserAvailability.objects.filter(user=self.user))

    def test_whole_date_overrides_regular_hours_without_erasing_the_pattern(self):
        original = (self.regular.date, self.regular.recurring_days, self.regular.updated_at)
        self.assertTrue(saved_availability_allows(self.rows(), self.day, time(9), time(17)))
        data = self.add(start_time='12:00', end_time='13:00', is_all_day=False)
        self.assertEqual((data['start_time'], data['end_time'], data['is_all_day']), ('00:00:00', '23:59:00', True))
        self.assertTrue(data['is_unavailable'])
        self.assertFalse(saved_availability_allows(self.rows(), self.day, time(9), time(17)))
        self.assertFalse(saved_availability_allows(self.rows(), self.day, time(0), time(0)))
        self.assertTrue(saved_availability_allows(self.rows(), self.day + timedelta(days=7), time(9), time(17)))
        self.regular.refresh_from_db()
        self.assertEqual((self.regular.date, self.regular.recurring_days, self.regular.updated_at), original)
        self.assertEqual(self.client.delete(f'{URL}{data["id"]}/').status_code, 204)
        self.assertTrue(saved_availability_allows(self.rows(), self.day, time(9), time(17)))

    def test_negative_date_never_becomes_positive_availability_on_its_own(self):
        self.regular.delete()
        self.add()
        self.assertFalse(saved_availability_allows(self.rows(), self.day, time(9), time(17)))
        self.assertFalse(saved_availability_allows(self.rows(), self.day + timedelta(days=1), time(9), time(17)))

    def test_date_off_is_private_and_current_other_account_cannot_change_it(self):
        data = self.add(user=self.other.pk)
        row = UserAvailability.objects.get(pk=data['id'])
        self.assertEqual(row.user, self.user)
        other = client_for(self.other)
        result = other.get(URL)
        self.assertEqual(result.data['results'] if isinstance(result.data, dict) else result.data, [])
        for response in (other.get(f'{URL}{row.pk}/'), other.patch(f'{URL}{row.pk}/', {'notes': 'foreign'}, format='json'),
                         other.delete(f'{URL}{row.pk}/')):
            self.assertEqual(response.status_code, 404)
        own = self.client.get(f'{URL}{row.pk}/')
        self.assertEqual(own['Cache-Control'], 'private, no-store')

    def test_dates_off_cannot_repeat_opt_into_alerts_be_duplicated_or_be_backdated(self):
        for changes in ({'is_recurring': True, 'recurring_days': [1], 'recurring_end_date': str(self.day)},
                        {'notify_new_shifts': True}, {'date': str(timezone.localdate() - timedelta(days=1))}):
            with self.subTest(changes=changes):
                self.assertEqual(self.client.post(URL, date_off(self.day) | changes, format='json').status_code, 400)
        data = self.add()
        self.assertEqual(self.client.post(URL, date_off(self.day), format='json').status_code, 400)
        self.assertEqual(UserAvailability.objects.filter(user=self.user, is_unavailable=True).count(), 1)
        self.assertEqual(self.client.patch(f'{URL}{data["id"]}/', {'notify_new_shifts': True}, format='json').status_code, 400)

    def test_dates_off_affect_review_fingerprint_and_actual_last_changed_timestamp(self):
        initial = self.client.get(URL + 'review/').data
        confirm = {'version': initial['version'], 'fingerprint': initial['fingerprint'],
                   'client_request_id': str(uuid4()), 'remind_after_days': None}
        data = self.add()
        current = self.client.get(URL + 'review/').data
        self.assertNotEqual(current['fingerprint'], initial['fingerprint'])
        self.assertGreaterEqual(current['last_changed_at'], initial['last_changed_at'])
        self.assertEqual(self.client.post(URL + 'review/', confirm, format='json').status_code, 409)
        self.assertEqual(self.client.delete(f'{URL}{data["id"]}/').status_code, 204)
        deleted = self.client.get(URL + 'review/').data
        self.assertGreaterEqual(deleted['last_changed_at'], current['last_changed_at'])
        self.assertEqual(deleted['fingerprint'], initial['fingerprint'])

    def test_saved_public_talent_snapshot_is_not_silently_rewritten(self):
        post = ExplorerPost.objects.create(author_user=self.user, headline='Existing published dates',
            availability_days=[{'date': str(self.day), 'start_time': '09:00', 'end_time': '17:00'}])
        before = (post.availability_days, post.updated_at)
        data = self.add()
        post.refresh_from_db()
        self.assertEqual((post.availability_days, post.updated_at), before)
        self.client.delete(f'{URL}{data["id"]}/')
        post.refresh_from_db()
        self.assertEqual((post.availability_days, post.updated_at), before)

    def test_overnight_intersections_respect_midnight_exclusive_boundary(self):
        self.add()
        previous = self.day - timedelta(days=1)
        for start, end, blocked in ((time(22), time(7), True), (time(9), time(9), True),
                                    (time(22), time(0), False), (time(0), time(0), False)):
            with self.subTest(start=start, end=end):
                self.assertEqual(dates_off_conflict(self.rows(), previous, start, end), blocked)

    def test_roster_planning_warns_about_date_off_without_treating_it_as_leave_or_cancelling(self):
        _owner, pharmacy = make_owner_with_pharmacy()
        Membership.objects.create(user=self.user, pharmacy=pharmacy, role='PHARMACIST', employment_type='FULL_TIME',
            is_active=True, status=Membership.Status.ACCEPTED)
        data = self.add()
        errors, warnings = worker_issues(pharmacy, self.user, self.day, time(9), time(17), 'PHARMACIST')
        self.assertEqual(errors, [])
        self.assertEqual([row['type'] for row in warnings], ['AVAILABILITY_CONFLICT'])
        self.assertIn('whole date off', warnings[0]['message'])
        previous = self.day - timedelta(days=1)
        self.assertEqual([row['type'] for row in worker_issues(pharmacy, self.user, previous, time(22), time(7), 'PHARMACIST')[1]], ['AVAILABILITY_CONFLICT'])
        self.assertEqual(worker_issues(pharmacy, self.user, previous, time(22), time(0), 'PHARMACIST')[1], [])
        self.client.delete(f'{URL}{data["id"]}/')
        self.assertEqual(worker_issues(pharmacy, self.user, self.day, time(9), time(17), 'PHARMACIST')[1], [])

    def test_offline_protocol_retries_same_date_off_and_fences_changed_payload_and_delete_version(self):
        payload = {'operation': 'create', 'request_id': str(uuid4()), 'observed_at': timezone.now().isoformat(),
                   'values': date_off(self.day)}
        created = self.client.post(URL + 'offline-change/', payload, format='json')
        replay = self.client.post(URL + 'offline-change/', payload, format='json')
        self.assertEqual((created.status_code, replay.status_code), (200, 200))
        self.assertEqual(created.data, replay.data)
        self.assertEqual(UserAvailability.objects.filter(user=self.user, is_unavailable=True).count(), 1)
        changed = payload | {'values': date_off(self.day + timedelta(days=1))}
        self.assertEqual(self.client.post(URL + 'offline-change/', changed, format='json').status_code, 409)
        delete = {'operation': 'delete', 'request_id': str(uuid4()), 'observed_at': timezone.now().isoformat(),
                  'id': created.data['id'], 'expected_updated_at': created.data['updated_at']}
        self.assertEqual(client_for(self.other).post(URL + 'offline-change/', delete, format='json').status_code, 404)
        self.client.patch(f'{URL}{created.data["id"]}/', {'notes': 'Still unavailable'}, format='json')
        self.assertEqual(self.client.post(URL + 'offline-change/', delete, format='json').status_code, 409)
        row = UserAvailability.objects.get(pk=created.data['id'])
        delete['expected_updated_at'] = row.updated_at.isoformat()
        deleted = self.client.post(URL + 'offline-change/', delete, format='json')
        self.assertEqual(deleted.status_code, 200, deleted.data)
        self.assertEqual(self.client.post(URL + 'offline-change/', delete, format='json').data, deleted.data)
        self.assertTrue(saved_availability_allows(self.rows(), self.day, time(9), time(17)))


@skipUnless(connection.vendor == 'postgresql', 'Requires independent PostgreSQL connections and row locks.')
class AvailabilityDatesOffConcurrencyTests(TransactionTestCase):
    from billing.test_subscription_grace_postgres import SubscriptionGraceConcurrencyTests as Helpers
    worker = Helpers.worker
    assert_waiting_for_lock = Helpers.assert_waiting_for_lock

    def setUp(self):
        self.user = make_user('PHARMACIST')
        self.day = timezone.localdate() + timedelta(days=14)
        regular(self.user, self.day)

    def join(self, threads):
        responses = []
        for thread, _pid, result in threads:
            thread.join(15)
            self.assertFalse(thread.is_alive())
            status, value = result.get(timeout=2)
            self.assertEqual(status, 'ok', value)
            responses.append(value)
        return responses

    def test_duplicate_online_creates_serialize_into_one_date_off_and_a_validation_response(self):
        def create():
            return client_for(self.user).post(URL, date_off(self.day), format='json').status_code
        with transaction.atomic():
            get_user_model().objects.select_for_update(no_key=True).get(pk=self.user.pk)
            threads = [self.worker(create), self.worker(create)]
            for _thread, pid, _result in threads:
                self.assert_waiting_for_lock(pid)
        self.assertEqual(sorted(self.join(threads)), [201, 400])
        self.assertEqual(UserAvailability.objects.filter(user=self.user, is_unavailable=True).count(), 1)

    def test_date_off_committed_before_waiting_review_refuses_stale_fingerprint(self):
        client = client_for(self.user)
        initial = client.get(URL + 'review/').data
        body = {'version': initial['version'], 'fingerprint': initial['fingerprint'],
                'client_request_id': str(uuid4()), 'remind_after_days': None}
        with transaction.atomic():
            get_user_model().objects.select_for_update(no_key=True).get(pk=self.user.pk)
            thread = self.worker(lambda: client_for(self.user).post(URL + 'review/', body, format='json').status_code)
            self.assert_waiting_for_lock(thread[1])
            self.assertEqual(client.post(URL, date_off(self.day), format='json').status_code, 201)
        self.assertEqual(self.join([thread]), [409])

    def test_same_offline_create_retries_serialize_into_one_date_and_receipt(self):
        payload = {'operation': 'create', 'request_id': str(uuid4()), 'observed_at': timezone.now().isoformat(),
                   'values': date_off(self.day)}
        def create():
            response = client_for(self.user).post(URL + 'offline-change/', payload, format='json')
            return response.status_code, response.data
        with transaction.atomic():
            get_user_model().objects.select_for_update(no_key=True).get(pk=self.user.pk)
            threads = [self.worker(create), self.worker(create)]
            for _thread, pid, _result in threads:
                self.assert_waiting_for_lock(pid)
        results = self.join(threads)
        self.assertEqual([row[0] for row in results], [200, 200])
        self.assertEqual(results[0][1], results[1][1])
        self.assertEqual(UserAvailability.objects.filter(user=self.user, is_unavailable=True).count(), 1)
        self.assertEqual(AvailabilityOfflineChange.objects.filter(user=self.user).count(), 1)
