from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase, override_settings

from billing.models import FulfillmentCheckout, FulfillmentReservation, ShiftPayment
from client_profile.characterization_support import client_for, make_user
from organizations.models import PharmacyAdmin
from shifts.cancellation_models import BookingCancellation, CancellationAction
from shifts.models import ShiftSlot, ShiftOffer
from shifts.test_booking_cancellation import CancellationFixture


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class WholePostCancellationPreviewTests(CancellationFixture, TestCase):
    @property
    def url(self):
        return f'/api/v1/shifts/{self.shift.pk}/whole-post-cancellation-preview/'

    def test_current_manager_sees_worker_groups_and_future_unassigned_dates_without_writes(self):
        first_worker = self.worker
        extra = self.book(self.now + timedelta(hours=49))
        self.worker = make_user('PHARMACIST')
        second = self.book(self.now + timedelta(hours=80))
        slot = self.assignment.slot
        recurring_dates = [slot.date + timedelta(days=days) for days in (7, 14)]
        ShiftSlot.objects.filter(pk=slot.pk).update(is_recurring=True,
            recurring_days=[(slot.date.weekday() + 1) % 7], recurring_end_date=recurring_dates[-1])
        ShiftOffer.objects.create(shift=self.shift, slot=slot, user=make_user('PHARMACIST'),
            status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        original = list(self.shift.slot_assignments.order_by('pk').values_list(
            'pk', 'cover_released_at', 'engagement_terms_snapshot'))
        previous_state = self.shift.posting_revision, self.shift.withdrawn_at
        with patch('shifts.whole_post_cancellation_preview.timezone.now', return_value=self.now), \
                self.captureOnCommitCallbacks(execute=False) as callbacks:
            response = client_for(self.owner).get(self.url)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response['Cache-Control'], 'private, no-store')
        previews = {group['worker_id']: group for group in response.data['worker_previews']}
        self.assertEqual(set(previews), {first_worker.pk, self.worker.pk})
        self.assertEqual([row['assignment_id'] for row in previews[first_worker.pk]['occurrences']],
                         [self.assignment.pk, extra.pk])
        self.assertEqual([row['assignment_id'] for row in previews[self.worker.pk]['occurrences']], [second.pk])
        self.assertEqual([row['fee_percent'] for row in previews[first_worker.pk]['occurrences']], [15, 5])
        self.assertEqual(previews[first_worker.pk]['fee_amount'], '96.00')
        self.assertEqual(previews[self.worker.pk]['fee_amount'], '0.00')
        for group in previews.values():
            self.assertNotIn('preview_token', group)
        self.assertEqual([(row['slot_id'], row['date']) for row in response.data['unassigned_future_occurrences']],
                         [(slot.pk, day.isoformat()) for day in recurring_dates])
        self.assertTrue(response.data['has_offers_awaiting_payment'])
        self.assertIn('not checked', response.data['payment_review_note'])
        self.assertEqual(response.data['blocked_assignments'], [])
        self.assertFalse(BookingCancellation.objects.exists())
        self.assertFalse(CancellationAction.objects.exists())
        self.assertEqual(callbacks, [])
        self.assertEqual(list(self.shift.slot_assignments.order_by('pk').values_list(
            'pk', 'cover_released_at', 'engagement_terms_snapshot')), original)
        self.shift.refresh_from_db()
        self.assertEqual((self.shift.posting_revision, self.shift.withdrawn_at), previous_state)
        self.assertEqual(client_for(self.owner).post(self.url, {}, format='json').status_code, 405)

    def test_does_not_return_scope_to_worker_or_unrelated_pharmacy(self):
        for actor in (self.worker, self.other_owner):
            with self.subTest(actor=actor.pk):
                response = client_for(actor).get(self.url)
                self.assertEqual(response.status_code, 404, response.data)

    def test_existing_case_and_completed_work_are_neither_priced_nor_unassigned(self):
        self.cancel(approve=False)
        completed = self.book(self.now - timedelta(days=2))
        with patch('shifts.whole_post_cancellation_preview.timezone.now', return_value=self.now):
            response = client_for(self.owner).get(self.url)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['worker_previews'], [])
        self.assertEqual(response.data['blocked_assignments'], [
            {'assignment_id': self.assignment.pk, 'reason': 'existing_case'}])
        self.assertEqual(response.data['completed_assignment_ids'], [completed.pk])
        self.assertEqual(response.data['unassigned_future_occurrences'], [])
        self.assertEqual(BookingCancellation.objects.count(), 1)


    def _future_slot(self, days):
        reference = self.assignment.slot
        return ShiftSlot.objects.create(shift=self.shift, date=reference.date + timedelta(days=days),
            start_time=reference.start_time, end_time=reference.end_time, rate='60.00')

    def _attempt(self, *, state, keys, payment=None):
        attempt = FulfillmentCheckout.objects.create(shift=self.shift, original_shift_id=self.shift.pk,
            actor=self.owner, offer_ids=[], parameters={}, parameter_hash='synthetic-preview',
            expected_amount_cents=3000, state=state, payment=payment)
        FulfillmentReservation.objects.bulk_create([
            FulfillmentReservation(checkout=attempt, occurrence_key=key) for key in keys
        ])
        return attempt

    def _preview_at_now(self):
        with patch('shifts.whole_post_cancellation_preview.timezone.now', return_value=self.now), \
                self.captureOnCommitCallbacks(execute=False) as callbacks:
            response = client_for(self.owner).get(self.url)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(callbacks, [])
        return response.data

    def test_released_history_and_recorded_checkout_hold_are_not_open_dates(self):
        released = self.cancel()
        held, open_date, formerly_held = [self._future_slot(days) for days in (2, 3, 4)]
        attempt = self._attempt(state=FulfillmentCheckout.State.UNKNOWN,
            keys=[f'{self.shift.pk}:{held.pk}:{held.date}'])
        expired = self._attempt(state=FulfillmentCheckout.State.EXPIRED,
            keys=[f'{self.shift.pk}:{formerly_held.pk}:{formerly_held.date}'])
        before = list(FulfillmentReservation.objects.order_by('pk').values_list('pk', 'active'))
        cases = list(BookingCancellation.objects.values_list('pk', 'state'))
        payload = self._preview_at_now()
        self.assertEqual([row['assignment_id'] for row in payload['released_booking_occurrences']],
                         [self.assignment.pk])
        self.assertEqual([row['slot_id'] for row in payload['checkout_review_occurrences']], [held.pk])
        self.assertEqual([row['slot_id'] for row in payload['unassigned_future_occurrences']],
                         [open_date.pk, formerly_held.pk])
        self.assertFalse(payload['has_offers_awaiting_payment'])
        self.assertEqual(payload['worker_previews'], [])
        self.assertNotIn(str(attempt.pk), str(payload))
        self.assertEqual(list(FulfillmentReservation.objects.order_by('pk').values_list('pk', 'active')), before)
        self.assertEqual(list(BookingCancellation.objects.values_list('pk', 'state')), cases)
        attempt.refresh_from_db()
        expired.refresh_from_db()
        self.assertEqual(attempt.state, FulfillmentCheckout.State.UNKNOWN)
        self.assertEqual(expired.state, FulfillmentCheckout.State.EXPIRED)
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.cover_released_at, released.cancelled_at)

    def test_legacy_or_unmapped_financial_scope_never_asserts_dates_are_open(self):
        first, second = [self._future_slot(days) for days in (2, 3)]
        for keys in ([f'{self.shift.pk}:whole'], [], ['unmapped-history']):
            with self.subTest(keys=keys):
                attempt = self._attempt(state=FulfillmentCheckout.State.OPEN, keys=keys)
                payload = self._preview_at_now()
                self.assertEqual(payload['unassigned_future_occurrences'], [])
                self.assertEqual([row['slot_id'] for row in payload['checkout_review_occurrences']],
                                 [first.pk, second.pk])
                FulfillmentReservation.objects.filter(checkout=attempt).delete()
                attempt.delete()

    def test_unattributed_payment_is_review_only_not_an_ordinary_open_date(self):
        slot = self._future_slot(2)
        payment = ShiftPayment.objects.create(shift=self.shift, owner=self.owner, amount_aud='30.00',
            payment_type='fulfillment', status='pending', payment_method='card')
        payload = self._preview_at_now()
        self.assertEqual(payload['unassigned_future_occurrences'], [])
        self.assertEqual([row['slot_id'] for row in payload['checkout_review_occurrences']], [slot.pk])
        payment.refresh_from_db()
        self.assertEqual(payment.status, 'pending')


    def test_detached_cancellation_receipt_preserves_released_occurrence(self):
        case = self.cancel()
        assignment_id, slot_id, day = self.assignment.pk, self.assignment.slot_id, self.assignment.slot_date
        self.assignment.delete()
        self.assertIsNone(case.occurrences.get().assignment_id)
        payload = self._preview_at_now()
        self.assertEqual(payload['released_booking_occurrences'], [
            {'assignment_id': assignment_id, 'slot_id': slot_id, 'date': day.isoformat()},
        ])
        self.assertEqual(payload['unassigned_future_occurrences'], [])

    def test_current_scoped_manager_can_review_but_revocation_removes_access(self):
        manager = PharmacyAdmin.objects.create(user=self.other_owner, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER, is_active=True)
        client = client_for(self.other_owner)
        response = client.get(self.url)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response['Cache-Control'], 'private, no-store')
        self.assertEqual(response.data['worker_previews'][0]['worker_id'], self.worker.pk)
        manager.is_active = False
        manager.save(update_fields=['is_active'])
        self.assertEqual(client.get(self.url).status_code, 404)

    def test_inactive_paid_reservation_after_recorded_release_does_not_hold_other_dates(self):
        self.cancel()
        future = self._future_slot(3)
        former = self.assignment.slot
        payment = ShiftPayment.objects.create(shift=self.shift, owner=self.owner, amount_aud='30.00',
            payment_type='fulfillment', status='paid', payment_method='card', paid_at=self.now,
            stripe_payment_intent_id='pi_synthetic_released_preview')
        attempt = self._attempt(state=FulfillmentCheckout.State.COMPLETE,
            keys=[f'{self.shift.pk}:{former.pk}:{former.date}'], payment=payment)
        attempt.reservations.update(active=False)
        payload = self._preview_at_now()
        self.assertEqual([row['slot_id'] for row in payload['released_booking_occurrences']], [former.pk])
        self.assertEqual(payload['checkout_review_occurrences'], [])
        self.assertEqual([row['slot_id'] for row in payload['unassigned_future_occurrences']], [future.pk])

    def test_partially_reclaimed_unresolved_checkout_reviews_all_recorded_dates(self):
        still_held, inactive, ordinary = [self._future_slot(days) for days in (2, 3, 4)]
        held_key, inactive_key = [f'{self.shift.pk}:{slot.pk}:{slot.date}' for slot in (still_held, inactive)]
        for state in (FulfillmentCheckout.State.PREPARED, FulfillmentCheckout.State.OPEN,
                      FulfillmentCheckout.State.UNKNOWN):
            with self.subTest(state=state):
                attempt = self._attempt(state=state, keys=[held_key, inactive_key])
                attempt.reservations.filter(occurrence_key=inactive_key).update(active=False)
                payload = self._preview_at_now()
                self.assertEqual([row['slot_id'] for row in payload['checkout_review_occurrences']],
                                 [still_held.pk, inactive.pk])
                self.assertEqual([row['slot_id'] for row in payload['unassigned_future_occurrences']],
                                 [ordinary.pk])
                self.assertEqual(dict(attempt.reservations.values_list('occurrence_key', 'active')),
                                 {held_key: True, inactive_key: False})
                attempt.refresh_from_db()
                self.assertEqual(attempt.state, state)
                attempt.reservations.all().delete()
                attempt.delete()
