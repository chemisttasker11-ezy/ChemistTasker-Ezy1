from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.db import close_old_connections, connection
from django.test import TestCase, TransactionTestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_user
from notifications.alerts import deliver_alert_email
from notifications.models import AlertEvent, AlertPreference
from talent.availability_review import authorize_review_alert, send_due_availability_reviews
from talent.models import AvailabilityReview, UserAvailability

URL = '/api/v1/user-availability/review/'


def slot(user):
    return UserAvailability.objects.create(user=user, date=timezone.localdate() + timedelta(days=20),
                                            start_time='09:00', end_time='17:00')


def body(client, **changes):
    state = client.get(URL).data
    return {'version': state['version'], 'fingerprint': state['fingerprint'],
            'client_request_id': str(uuid4()), 'remind_after_days': None, **changes}


class AvailabilityReviewContracts(TestCase):
    def setUp(self):
        self.user = make_user()
        self.client = client_for(self.user)
        self.slot = slot(self.user)

    def test_optional_read_is_private_and_does_not_create_review_or_change_dates(self):
        result = self.client.get(URL)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result['Cache-Control'], 'private, no-store')
        self.assertEqual((result.data['account_id'], result.data['count'], result.data['version']), (self.user.pk, 1, 0))
        self.assertFalse(result.data['is_current'])
        self.assertFalse(AvailabilityReview.objects.exists())

    def test_explicit_confirmation_and_exact_retry_do_not_move_the_reminder(self):
        original = self.slot.updated_at
        payload = body(self.client, remind_after_days=7)
        first = self.client.post(URL, payload, format='json')
        self.assertEqual(first.status_code, 200, first.data)
        self.assertTrue(first.data['is_current'])
        self.assertEqual(first.data['version'], 1)
        later = timezone.now() + timedelta(hours=5)
        with patch('talent.availability_review.timezone.now', return_value=later):
            retry = self.client.post(URL, payload, format='json')
        self.assertEqual(retry.data, first.data)
        self.slot.refresh_from_db()
        self.assertEqual(self.slot.updated_at, original)
        self.assertEqual(self.client.post(URL, {**payload, 'remind_after_days': 30}, format='json').status_code, 409)

    def test_current_schedule_changes_invalidate_the_reviewed_fingerprint(self):
        payload = body(self.client)
        self.client.patch(f'/api/v1/user-availability/{self.slot.pk}/', {'notes': 'New details'}, format='json')
        self.assertEqual(self.client.post(URL, payload, format='json').status_code, 409)
        self.assertIsNone(AvailabilityReview.objects.get(user=self.user).confirmed_at)
        self.assertEqual(self.client.post(URL, body(self.client), format='json').status_code, 200)
        self.client.delete(f'/api/v1/user-availability/{self.slot.pk}/')
        current = self.client.get(URL).data
        self.assertFalse(current['is_current'])
        self.assertEqual(current['count'], 0)
        self.assertEqual(self.client.post(URL, body(self.client), format='json').status_code, 400)

    def test_cross_account_and_stale_version_cannot_confirm_someone_elses_review(self):
        other = make_user()
        slot(other)
        own = body(self.client)
        self.assertEqual(client_for(other).post(URL, own, format='json').status_code, 409)
        self.client.post(URL, own, format='json')
        self.assertEqual(self.client.post(URL, {**own, 'client_request_id': str(uuid4())}, format='json').status_code, 409)
        self.assertEqual(client_for(other).get(URL).data['version'], 0)

    def test_reminders_are_opt_in_due_once_and_cancelled_notices_are_revoked(self):
        self.client.post(URL, body(self.client), format='json')
        self.assertEqual(send_due_availability_reviews(), 0)
        self.client.post(URL, body(self.client, remind_after_days=7), format='json')
        review = AvailabilityReview.objects.get(user=self.user)
        self.assertEqual(send_due_availability_reviews(), 0)
        with patch('talent.availability_review.timezone.now', return_value=review.remind_at + timedelta(minutes=1)):
            self.assertEqual(send_due_availability_reviews(), 1)
            self.assertEqual(send_due_availability_reviews(), 0)
            event = AlertEvent.objects.get(kind='availability_review_due')
            self.assertTrue(authorize_review_alert(event))
        self.assertEqual(event.action_url, '/dashboard/otherstaff/availability')
        self.client.post(URL, body(self.client), format='json')
        self.assertFalse(authorize_review_alert(event))
        with patch('notifications.alerts.send_mail') as sender:
            deliver_alert_email(event.pk)
            sender.assert_not_called()
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'skipped')

    def test_reminder_preferences_and_empty_schedules_are_respected(self):
        AlertPreference.objects.create(user=self.user, category='reminders', app_enabled=False, email_enabled=False)
        self.client.post(URL, body(self.client, remind_after_days=7), format='json')
        review = AvailabilityReview.objects.get(user=self.user)
        with patch('talent.availability_review.timezone.now', return_value=review.remind_at):
            self.assertEqual(send_due_availability_reviews(), 1)
        event = AlertEvent.objects.get(kind='availability_review_due')
        self.assertIsNone(event.notification_id)
        self.assertEqual(event.email_status, 'skipped')
        self.slot.delete()
        self.assertFalse(authorize_review_alert(event))

    def test_deleting_the_newest_or_final_slot_keeps_the_actual_change_time(self):
        latest = slot(self.user)
        before = self.client.get(URL).data['last_changed_at']
        self.client.delete(f'/api/v1/user-availability/{latest.pk}/')
        after = self.client.get(URL).data['last_changed_at']
        self.assertGreaterEqual(after, before)
        self.client.delete(f'/api/v1/user-availability/{self.slot.pk}/')
        empty = self.client.get(URL).data
        self.assertEqual(empty['count'], 0)
        self.assertGreaterEqual(empty['last_changed_at'], after)

    def test_unknown_fields_and_unoffered_reminders_are_rejected(self):
        for changes in ({'remind_after_days': 1}, {'user': self.user.pk}, {'fingerprint': 'invalid'}):
            self.assertEqual(self.client.post(URL, body(self.client, **changes), format='json').status_code, 400)


@skipUnless(connection.vendor == 'postgresql', 'Requires independent PostgreSQL transactions and row locks.')
class AvailabilityReviewConcurrencyContracts(TransactionTestCase):
    def test_two_same_request_retries_confirm_once(self):
        user = make_user()
        slot(user)
        payload = body(client_for(user), remind_after_days=30)
        barrier = Barrier(2)

        def confirm():
            close_old_connections()
            try:
                barrier.wait(timeout=10)
                response = client_for(user).post(URL, payload, format='json')
                return response.status_code, response.data
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: confirm(), range(2)))
        self.assertEqual([status for status, _ in results], [200, 200])
        self.assertEqual(results[0][1], results[1][1])
        self.assertEqual(AvailabilityReview.objects.get(user=user).version, 1)
