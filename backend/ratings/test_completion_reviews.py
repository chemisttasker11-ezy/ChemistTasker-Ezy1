from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, time, timedelta
from threading import Barrier
from unittest import skipUnless
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.db import close_old_connections, connection
from django.test import TransactionTestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_assignment, make_owner_with_pharmacy, make_user
from notifications.alerts import deliver_alert_email
from notifications.models import AlertEvent, AlertPreference
from ratings.completion_reviews import completion_version, send_due_completion_reviews, authorize_completion_alert
from ratings.models import Rating, ShiftCompletionReview
from ratings.test_api import RatingsBase
from shifts.models import ShiftOffer, ShiftSlotAssignment

URL = '/api/v1/ratings/completed-shifts/'


class CompletionReviewContracts(RatingsBase):
    def setUp(self):
        super().setUp()
        self.client = client_for(self.owner)
        self.assignment.slot_date = timezone.localdate() - timedelta(days=1)
        self.assignment.save(update_fields=['slot_date'])
        self.assignment.engagement_kind = 'INDEPENDENT_CONTRACTOR'
        self.assignment.save(update_fields=['engagement_kind'])

    def rows(self, user=None):
        return client_for(user or self.owner).get(URL, {'pharmacy_id': self.pharmacy.pk})

    def payload(self, **changes):
        return {'pharmacy_id': self.pharmacy.pk, 'assignment_id': self.assignment.pk,
                'version': completion_version(self.assignment), 'confirmed_worked': True,
                'note': 'Completed as arranged.', **changes}

    def test_current_manager_scope_and_private_pagination(self):
        result = self.rows()
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result['Cache-Control'], 'private, no-store')
        self.assertEqual((result.data['account_id'], result.data['pharmacy_id']), (self.owner.pk, self.pharmacy.pk))
        self.assertTrue(result.data['results'][0]['expect_invoice'])
        for actor in (self.worker, self.stranger):
            self.assertEqual(self.rows(actor).status_code, 403)
            self.assertEqual(client_for(actor).post(URL, self.payload(), format='json').status_code, 403)
        self.assertEqual(self.client.get(URL).status_code, 400)
        self.assertEqual(self.client.get(URL, {'pharmacy_id': self.pharmacy.pk, 'worker_id': self.worker.pk}).status_code, 400)

    def test_explicit_review_is_immutable_replayable_and_does_not_change_work_or_rating(self):
        terms = self.assignment.engagement_terms_snapshot.copy()
        first = self.client.post(URL, self.payload(), format='json')
        retry = self.client.post(URL, self.payload(), format='json')
        self.assertEqual((first.status_code, retry.status_code), (201, 200))
        self.assertEqual(first.data, retry.data)
        self.assertEqual(self.client.post(URL, self.payload(note='Changed later'), format='json').status_code, 409)
        self.assertEqual(ShiftCompletionReview.objects.count(), 1)
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.engagement_terms_snapshot, terms)
        self.assertEqual(self.assignment.source_offer.status, ShiftOffer.Status.ACCEPTED)
        self.assertFalse(Rating.objects.exists())

    def test_unconfirmed_response_is_a_private_review_not_a_no_show(self):
        result = self.client.post(URL, self.payload(confirmed_worked=False, note='Need to speak with the worker.'), format='json')
        self.assertEqual(result.status_code, 201, result.data)
        self.assertFalse(result.data['review']['confirmed_worked'])
        self.assignment.refresh_from_db()
        self.assertIsNone(self.assignment.cover_released_at)
        self.assertEqual(self.assignment.source_offer.status, ShiftOffer.Status.ACCEPTED)
        self.assertFalse(Rating.objects.exists())

    def test_missing_confirmation_unknown_fields_and_stale_terms_fail_closed(self):
        payload = self.payload()
        del payload['confirmed_worked']
        self.assertEqual(self.client.post(URL, payload, format='json').status_code, 400)
        self.assertEqual(self.client.post(URL, self.payload(confirmed_worked='true'), format='json').status_code, 400)
        self.assertEqual(self.client.post(URL, self.payload(mark_paid=True), format='json').status_code, 400)
        old = self.payload()
        self.assignment.engagement_terms_snapshot = {**self.assignment.engagement_terms_snapshot, 'agreed_booking_changes': {'end_time': '15:00'}}
        self.assignment.save(update_fields=['engagement_terms_snapshot'])
        self.assertEqual(self.client.post(URL, old, format='json').status_code, 409)
        self.assertFalse(ShiftCompletionReview.objects.exists())

    def test_internal_unknown_unpaid_future_and_released_work_never_becomes_an_end_of_shift_review(self):
        self.assignment.delete()
        internal = self.make_posted_assignment(source='STAFF', visibility='FULL_PART_TIME')
        pending = self.make_posted_assignment(status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        future = self.make_posted_assignment(day=timezone.localdate() + timedelta(days=2))
        released = self.make_posted_assignment()
        released.cover_released_at = timezone.now()
        released.save(update_fields=['cover_released_at'])
        make_assignment(self.pharmacy, self.owner, self.worker)
        self.assertEqual(self.rows().data['results'], [])
        for row in (internal, pending, future, released):
            self.assertEqual(self.client.post(URL, self.payload(assignment_id=row.pk, version=completion_version(row)), format='json').status_code, 409)
        self.assertEqual(send_due_completion_reviews(), 0)

    def test_overnight_pharmacy_time_does_not_prompt_before_the_actual_scheduled_end(self):
        zone = ZoneInfo('Australia/Brisbane')
        day = timezone.localdate() - timedelta(days=1)
        self.assignment.slot_date = day
        self.assignment.slot.start_time = time(22)
        self.assignment.slot.end_time = time(6)
        self.assignment.slot.save(update_fields=['start_time', 'end_time'])
        self.assignment.save(update_fields=['slot_date'])
        with patch('ratings.completion_reviews.timezone.now', return_value=datetime.combine(day + timedelta(days=1), time(5, 59), zone)):
            self.assertEqual(self.rows().data['results'], [])
            self.assertEqual(send_due_completion_reviews(), 0)
        with patch('ratings.completion_reviews.timezone.now', return_value=datetime.combine(day + timedelta(days=1), time(6), zone)):
            self.assertEqual(len(self.rows().data['results']), 1)
            send_due_completion_reviews()
        self.assertEqual(AlertEvent.objects.filter(kind='shift_completion_review_due').count(), 1)

    def test_end_email_deduplicates_and_only_contractor_copy_mentions_invoice(self):
        self.assertEqual(send_due_completion_reviews(), 1)
        send_due_completion_reviews()
        event = AlertEvent.objects.get(kind='shift_completion_review_due')
        self.assertEqual(event.user_id, self.owner.pk)
        self.assertEqual(event.action_url, f'/dashboard/shift-reviews?pharmacy_id={self.pharmacy.pk}')
        self.assertIn('expect their invoice', event.notification.body)
        self.assertIn('does not confirm attendance', event.notification.body)
        with patch('notifications.alerts.send_mail', return_value=1) as send:
            deliver_alert_email(event.pk)
        self.assertIn(event.action_url, send.call_args.args[1])
        self.assertEqual(AlertEvent.objects.filter(kind='shift_completion_review_due').count(), 1)
        self.assignment.engagement_kind = 'SHIFT_EMPLOYMENT'
        self.assignment.save(update_fields=['engagement_kind'])
        from ratings.completion_reviews import completion_alert_content
        text = completion_alert_content(kind=event.kind, event_key=event.event_key, user_id=event.user_id)
        self.assertIsNone(text)
        self.assertFalse(authorize_completion_alert(event))
        self.assertEqual(self.rows().data['results'][0]['expect_invoice'], False)

    def test_notification_preferences_and_current_manager_revocation_are_respected(self):
        AlertPreference.objects.create(user=self.owner, category='reminders', app_enabled=False, email_enabled=True)
        send_due_completion_reviews()
        event = AlertEvent.objects.get(kind='shift_completion_review_due')
        self.assertIsNone(event.notification_id)
        self.assertTrue(authorize_completion_alert(event))
        _other_owner, other = make_owner_with_pharmacy()
        self.pharmacy.owner = other.owner
        self.pharmacy.save(update_fields=['owner'])
        self.assertFalse(authorize_completion_alert(event))
        self.assertEqual(self.rows().status_code, 403)
        with patch('notifications.alerts.send_mail') as send:
            deliver_alert_email(event.pk)
        send.assert_not_called()

    def test_existing_review_stops_a_new_prompt_and_old_work_is_reviewable_without_backfill_email(self):
        self.client.post(URL, self.payload(), format='json')
        self.assertEqual(send_due_completion_reviews(), 0)
        old = self.make_posted_assignment(day=timezone.localdate() - timedelta(days=30))
        self.assertEqual(send_due_completion_reviews(), 0)
        self.assertIn(old.pk, [row['assignment_id'] for row in self.rows().data['results']])

    def test_changed_worker_or_occurrence_never_inherits_a_prior_confirmation(self):
        old = self.payload()
        self.assertEqual(self.client.post(URL, old, format='json').status_code, 201)
        self.assignment.slot_date -= timedelta(days=1)
        self.assignment.save(update_fields=['slot_date'])
        current = self.rows().data['results'][0]
        self.assertIsNone(current['review'])
        self.assertNotEqual(current['version'], old['version'])
        self.assertEqual(self.client.post(URL, old, format='json').status_code, 409)
        self.assertEqual(self.client.post(URL, self.payload(note='Reviewed changed occurrence.'), format='json').status_code, 201)
        self.assertEqual(ShiftCompletionReview.objects.count(), 2)

    def test_reassigned_worker_cannot_inherit_the_original_workers_review(self):
        self.client.post(URL, self.payload(), format='json')
        ShiftOffer.objects.filter(pk=self.assignment.source_offer_id).update(user=self.stranger)
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(user=self.stranger)
        current = self.rows().data['results'][0]
        self.assertEqual(current['worker_id'], self.stranger.pk)
        self.assertIsNone(current['review'])
        self.assertEqual(ShiftCompletionReview.objects.get().worker_id, self.worker.pk)

    def test_recording_the_current_review_revokes_an_already_queued_prompt(self):
        send_due_completion_reviews()
        event = AlertEvent.objects.get(kind='shift_completion_review_due')
        self.assertEqual(self.client.post(URL, self.payload(), format='json').status_code, 201)
        self.assertFalse(authorize_completion_alert(event))
        with patch('notifications.alerts.send_mail') as send:
            deliver_alert_email(event.pk)
        send.assert_not_called()

    def test_complete_history_is_paginated_in_deterministic_latest_first_order(self):
        for index in range(21):
            self.make_posted_assignment(day=timezone.localdate() - timedelta(days=index + 2))
        first = self.rows()
        self.assertEqual(first.data['count'], 22)
        self.assertEqual(len(first.data['results']), 20)
        second = self.client.get(URL, {'pharmacy_id': self.pharmacy.pk, 'page': 2})
        self.assertEqual(len(second.data['results']), 2)
        self.assertFalse(set(row['assignment_id'] for row in first.data['results']) & set(row['assignment_id'] for row in second.data['results']))


@skipUnless(connection.vendor == 'postgresql', 'Requires independent PostgreSQL transactions and row locks.')
class CompletionReviewConcurrencyContracts(TransactionTestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy()
        self.worker = make_user('PHARMACIST')
        shift, slot, self.assignment = make_assignment(self.pharmacy, self.owner, self.worker, day=timezone.localdate() - timedelta(days=1))
        terms = {'source_visibility': 'PLATFORM', 'booking_source': 'PUBLIC', 'booking_site': {'timezone': 'Australia/Brisbane'}}
        offer = ShiftOffer.objects.create(shift=shift, slot=slot, user=self.worker, status=ShiftOffer.Status.ACCEPTED, engagement_terms_snapshot=terms)
        self.assignment.source_offer = offer
        self.assignment.engagement_terms_snapshot = terms
        self.assignment.save(update_fields=['source_offer', 'engagement_terms_snapshot'])

    def test_duplicate_manager_submissions_create_one_review(self):
        barrier = Barrier(2)
        payload = {'pharmacy_id': self.pharmacy.pk, 'assignment_id': self.assignment.pk,
                   'version': completion_version(self.assignment), 'confirmed_worked': True, 'note': 'Reviewed.'}
        def save():
            close_old_connections()
            try:
                barrier.wait(timeout=10)
                response = client_for(self.owner).post(URL, payload, format='json')
                return response.status_code
            finally:
                close_old_connections()
        with ThreadPoolExecutor(max_workers=2) as pool:
            statuses = list(pool.map(lambda _: save(), range(2)))
        self.assertEqual(sorted(statuses), [200, 201])
        self.assertEqual(ShiftCompletionReview.objects.count(), 1)

    def test_two_periodic_runs_keep_one_durable_receipt(self):
        barrier = Barrier(2)
        def send():
            close_old_connections()
            try:
                barrier.wait(timeout=10)
                return send_due_completion_reviews()
            finally:
                close_old_connections()
        with patch('notifications.alerts.queue_alert_email'), patch('notifications.alerts.deliver_created_notification'):
            with ThreadPoolExecutor(max_workers=2) as pool:
                list(pool.map(lambda _: send(), range(2)))
        self.assertEqual(AlertEvent.objects.filter(kind='shift_completion_review_due').count(), 1)
