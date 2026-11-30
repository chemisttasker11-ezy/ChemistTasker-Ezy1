"""Confirmed booking cleanup, precise selections, payment ownership and receipts."""
from concurrent.futures import ThreadPoolExecutor
from datetime import time, timedelta
from decimal import Decimal
from threading import Barrier, Event
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, transaction
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from billing.models import FulfillmentCheckout, FulfillmentReservation, ShiftPayment
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user, make_verified_pharmacist
from notifications.alerts import deliver_alert_email, emit_alert
from notifications.models import AlertEvent, AlertPreference, Notification
from notifications.services import _deliver_notification
from organizations.models import PharmacyAdmin
from shifts import clashing_intents
from shifts.clashing_intents import KIND, close_worker_clashing_intents, recover_clashing_intents
from shifts.models import Shift, ShiftInterest, ShiftOffer, ShiftOpportunityClosure, ShiftSlot, ShiftSlotAssignment
from shifts.test_agreements import AgreementFixture
from shifts.test_shift_actions_contract import confirm_free_booking


class ClashFixture:
    def setUp(self):
        super().setUp()
        self.owner, self.pharmacy = make_owner_with_pharmacy('Pending pharmacy')
        self.booked_owner, self.booked_pharmacy = make_owner_with_pharmacy('Private booked pharmacy')
        for pharmacy in (self.pharmacy, self.booked_pharmacy):
            pharmacy.timezone = 'Australia/Sydney'
            pharmacy.save(update_fields=['timezone'])
        self.worker = make_verified_pharmacist()
        self.day = timezone.localdate() + timedelta(days=14)
        self.queue = patch('notifications.alerts.queue_alert_email').start()
        self.push = patch('notifications.alerts.deliver_created_notification').start()
        self.addCleanup(patch.stopall)

    def posting(self, *, pharmacy=None, owner=None, day=None, start=time(9), end=time(17), **kwargs):
        shift = Shift.objects.create(pharmacy=pharmacy or self.pharmacy, created_by=owner or self.owner,
            role_needed='PHARMACIST', employment_type='LOCUM', visibility='LOCUM_CASUAL', single_user_only=True, **kwargs)
        slot = ShiftSlot.objects.create(shift=shift, date=day or self.day, start_time=start, end_time=end, rate='75')
        return shift, slot

    def booking(self, *, worker=None, **kwargs):
        shift, slot = self.posting(pharmacy=self.booked_pharmacy, owner=self.booked_owner, **kwargs)
        offer = ShiftOffer.objects.create(shift=shift, user=worker or self.worker, status='ACCEPTED')
        assignment = ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date,
            user=worker or self.worker, source_offer=offer, is_rostered=True)
        return assignment

    def pending(self, *, worker=None, status='PENDING', **kwargs):
        shift, slot = self.posting(**kwargs)
        offer = ShiftOffer.objects.create(shift=shift, user=worker or self.worker, status=status)
        return shift, slot, offer

    def checkout(self, offer, state):
        attempt = FulfillmentCheckout.objects.create(shift=offer.shift, original_shift_id=offer.shift_id,
            actor=self.owner, offer_ids=[offer.pk], parameters={}, parameter_hash='fixture',
            expected_amount_cents=1500, state=state)
        FulfillmentReservation.objects.create(checkout=attempt, occurrence_key=f'{offer.shift_id}:whole')
        return attempt


class ClashingIntentContracts(ClashFixture, TestCase):
    def test_confirmed_booking_closes_only_that_workers_overlapping_pending_intents_once(self):
        assignment = self.booking()
        shift, slot, offer = self.pending()
        interest = ShiftInterest.objects.create(shift=shift, user=self.worker)
        interest_id = interest.pk
        other = make_verified_pharmacist()
        other_offer = ShiftOffer.objects.create(shift=shift, user=other)
        other_interest = ShiftInterest.objects.create(shift=shift, user=other)
        _later, _slot, later_offer = self.pending(start=time(17), end=time(21))
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(close_worker_clashing_intents(self.worker.pk), 2)
            self.assertEqual(close_worker_clashing_intents(self.worker.pk), 0)
            self.assertEqual(recover_clashing_intents(), 0)
        offer.refresh_from_db()
        other_offer.refresh_from_db()
        later_offer.refresh_from_db()
        self.assertEqual(offer.status, 'DECLINED')
        self.assertEqual((other_offer.status, later_offer.status), ('PENDING', 'PENDING'))
        self.assertFalse(ShiftInterest.objects.filter(pk=interest_id).exists())
        self.assertTrue(ShiftInterest.objects.filter(pk=other_interest.pk).exists())
        rows = list(ShiftOpportunityClosure.objects.order_by('intent_kind'))
        self.assertEqual(len(rows), 2)
        for row in rows:
            self.assertEqual(row.confirmed_assignment_reference, assignment.pk)
            self.assertEqual(row.overlapping_occurrence_ids, [f'{slot.pk}:{slot.date}'])
            self.assertEqual(row.reason, 'CONFIRMED_OVERLAPPING_BOOKING')
        self.assertEqual(AlertEvent.objects.filter(kind=KIND).count(), 4)
        self.assertEqual(set(AlertEvent.objects.filter(kind=KIND).values_list('user_id', flat=True)),
                         {self.worker.pk, self.owner.pk})
        for notice in Notification.objects.filter(payload__kind=KIND):
            self.assertNotIn(self.booked_pharmacy.name, notice.body)
            self.assertNotIn(self.booked_owner.email, notice.body)
            self.assertIn('overlapping work', notice.body)
        self.assertEqual(ShiftSlotAssignment.objects.get().pk, assignment.pk)

    def test_unpaid_or_released_work_is_not_a_winner_and_confirmed_losing_work_is_preserved(self):
        assignment = self.booking()
        shift, slot, offer = self.pending()
        ShiftOffer.objects.filter(pk=assignment.source_offer_id).update(status='ACCEPTED_AWAITING_PAYMENT')
        self.assertEqual(close_worker_clashing_intents(self.worker.pk), 0)
        ShiftOffer.objects.filter(pk=assignment.source_offer_id).update(status='ACCEPTED')
        ShiftSlotAssignment.objects.filter(pk=assignment.pk).update(cover_released_at=timezone.now())
        self.assertEqual(close_worker_clashing_intents(self.worker.pk), 0)
        ShiftSlotAssignment.objects.filter(pk=assignment.pk).update(cover_released_at=None)
        ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date, user=self.worker, source_offer=offer)
        self.assertEqual(close_worker_clashing_intents(self.worker.pk), 0)
        self.assertFalse(ShiftOpportunityClosure.objects.exists())
        self.assertEqual(ShiftSlotAssignment.objects.count(), 2)

    def test_multi_date_selection_closes_as_one_intent_and_unselected_recurrence_is_untouched(self):
        self.booking()
        shift, slot, offer = self.pending(status='ACCEPTED_AWAITING_PAYMENT')
        slot.is_recurring, slot.recurring_days, slot.recurring_end_date = True, list(range(7)), self.day + timedelta(days=2)
        slot.save(update_fields=['is_recurring', 'recurring_days', 'recurring_end_date'])
        first, second = f'{slot.pk}:{self.day}', f'{slot.pk}:{self.day + timedelta(days=1)}'
        offer.engagement_terms_snapshot = {'booking_occurrence_ids': [second]}
        offer.save(update_fields=['engagement_terms_snapshot'])
        self.assertEqual(close_worker_clashing_intents(self.worker.pk), 0)
        offer.engagement_terms_snapshot = {'booking_occurrence_ids': [first, second]}
        offer.save(update_fields=['engagement_terms_snapshot'])
        self.assertEqual(close_worker_clashing_intents(self.worker.pk), 1)
        row = ShiftOpportunityClosure.objects.get()
        self.assertEqual(row.selected_occurrence_ids, [first, second])
        self.assertEqual(row.overlapping_occurrence_ids, [first])
        offer.refresh_from_db()
        self.assertEqual(offer.engagement_terms_snapshot, {'booking_occurrence_ids': [first, second]})

    def test_slot_scoped_interests_keep_other_slots_and_ignore_filled_or_unpublished_dates(self):
        self.booking()
        shift, first = self.posting()
        later = ShiftSlot.objects.create(shift=shift, date=self.day + timedelta(days=1), start_time=time(9), end_time=time(17))
        clashing = ShiftInterest.objects.create(shift=shift, slot=first, user=self.worker)
        safe = ShiftInterest.objects.create(shift=shift, slot=later, user=self.worker)
        first.unpublished_at = timezone.now()
        first.save(update_fields=['unpublished_at'])
        self.assertEqual(close_worker_clashing_intents(self.worker.pk), 0)
        first.unpublished_at = None
        first.save(update_fields=['unpublished_at'])
        self.assertEqual(close_worker_clashing_intents(self.worker.pk), 1)
        self.assertFalse(ShiftInterest.objects.filter(pk=clashing.pk).exists())
        self.assertTrue(ShiftInterest.objects.filter(pk=safe.pk).exists())

    def test_frozen_winning_timezone_and_overnight_times_drive_utc_overlap(self):
        assignment = self.booking(start=time(22), end=time(7))
        assignment.engagement_terms_snapshot = {'booking_site': {'timezone': 'Australia/Perth'}, 'occurrences': [{
            'slot_id': assignment.slot_id, 'date': str(self.day), 'start_time': '22:00:00', 'end_time': '07:00:00'}]}
        assignment.save(update_fields=['engagement_terms_snapshot'])
        _shift, _slot, overlap = self.pending(day=self.day + timedelta(days=1), start=time(8), end=time(9))
        _shift, _slot, adjacent = self.pending(day=self.day + timedelta(days=1), start=time(10), end=time(11))
        self.assertEqual(close_worker_clashing_intents(self.worker.pk), 1)
        overlap.refresh_from_db()
        adjacent.refresh_from_db()
        self.assertEqual((overlap.status, adjacent.status), ('DECLINED', 'PENDING'))

    def test_unresolved_and_paid_provider_ownership_retains_offer_interest_and_reservations(self):
        self.booking()
        for state in ('prepared', 'open', 'unknown', 'complete'):
            shift, _slot, offer = self.pending(status='ACCEPTED_AWAITING_PAYMENT')
            interest = ShiftInterest.objects.create(shift=shift, user=self.worker)
            attempt = self.checkout(offer, state)
            if state == 'open':
                # Nullable live FKs are not the durable provider ownership key.
                FulfillmentCheckout.objects.filter(pk=attempt.pk).update(shift=None)
            self.assertEqual(close_worker_clashing_intents(self.worker.pk), 0)
            offer.refresh_from_db()
            attempt.refresh_from_db()
            self.assertEqual((offer.status, attempt.state), ('ACCEPTED_AWAITING_PAYMENT', state))
            self.assertTrue(ShiftInterest.objects.filter(pk=interest.pk).exists())
            self.assertTrue(attempt.reservations.get().active)
        self.assertFalse(ShiftOpportunityClosure.objects.exists())

    def test_known_expiry_allows_recovery_but_payment_link_and_ambiguous_legacy_ledger_do_not(self):
        self.booking()
        shift, _slot, offer = self.pending(status='ACCEPTED_AWAITING_PAYMENT')
        attempt = self.checkout(offer, 'expired')
        attempt.reservations.update(active=False)
        payment = ShiftPayment.objects.create(owner=self.owner, shift=shift, payment_type='fulfillment',
            payment_method='card', status='paid', amount_aud='15', stripe_payment_intent_id='pi_clash_owned')
        attempt.payment = payment
        attempt.save(update_fields=['payment'])
        self.assertEqual(recover_clashing_intents(), 0)
        attempt.payment = None
        attempt.save(update_fields=['payment'])
        self.assertEqual(recover_clashing_intents(), 0, 'Unmapped paid legacy money must stay owned.')
        payment.status, payment.reconciliation_required = 'refunded', True
        payment.save(update_fields=['status', 'reconciliation_required'])
        self.assertEqual(recover_clashing_intents(), 0)
        payment.reconciliation_required = False
        payment.save(update_fields=['reconciliation_required'])
        with patch('shifts.events.unpaid_offer_cancelled.send') as release, self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(recover_clashing_intents(), 1)
        release.assert_called_once_with(sender=ShiftOffer, shift_id=shift.pk, offer_id=offer.pk)
        payment.refresh_from_db()
        self.assertEqual(payment.status, 'refunded')

    def test_receipt_failure_rolls_back_closure_and_durable_recovery_repairs_it(self):
        self.booking()
        shift, _slot, offer = self.pending()
        interest = ShiftInterest.objects.create(shift=shift, user=self.worker)
        with patch('shifts.events.booking_alert.send', side_effect=RuntimeError('Transient receipt error')):
            self.assertEqual(close_worker_clashing_intents(self.worker.pk), 0)
        offer.refresh_from_db()
        self.assertEqual(offer.status, 'PENDING')
        self.assertTrue(ShiftInterest.objects.filter(pk=interest.pk).exists())
        self.assertFalse(ShiftOpportunityClosure.objects.exists())
        self.assertFalse(AlertEvent.objects.exists())
        self.assertEqual(recover_clashing_intents(), 2)

    def test_missing_payment_policy_is_not_permission_to_close_pending_work(self):
        self.booking()
        _shift, _slot, offer = self.pending()
        with patch('shifts.events.pending_intent_closure_allowed.send', return_value=[]):
            self.assertEqual(close_worker_clashing_intents(self.worker.pk), 0)
        offer.refresh_from_db()
        self.assertEqual(offer.status, 'PENDING')
        self.assertFalse(ShiftOpportunityClosure.objects.exists())

    def test_manager_receipt_revokes_on_removed_rights_and_forged_scope_never_delivers(self):
        self.booking()
        manager = make_user('PHARMACIST')
        grant = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        _shift, _slot, _offer = self.pending()
        close_worker_clashing_intents(self.worker.pk)
        event = AlertEvent.objects.get(kind=KIND, user=manager)
        url = f'/api/v1/alerts/{event.notification_id}/'
        self.assertEqual(client_for(manager).get(url).status_code, 200)
        grant.is_active = False
        grant.save(update_fields=['is_active'])
        self.assertEqual(client_for(manager).get(url).status_code, 404)
        for route in ('alerts', 'notifications'):
            listed = client_for(manager).get(f'/api/v1/{route}/')
            self.assertEqual(listed.status_code, 200, listed.data)
            self.assertEqual(listed.data['count'], 0)
            marked = client_for(manager).post(f'/api/v1/{route}/mark-read/', {'ids': [event.notification_id]}, format='json')
            self.assertEqual(marked.status_code, 200, marked.data)
            self.assertEqual(marked.data['marked'], 0)
        event.notification.refresh_from_db()
        self.assertIsNone(event.notification.read_at)
        with patch('notifications.alerts.send_mail') as smtp, patch('notifications.services._broadcast') as broadcast, \
                patch('notifications.services._send_expo_push') as push:
            deliver_alert_email(event.pk)
            _deliver_notification(event.notification)
        smtp.assert_not_called()
        broadcast.assert_not_called()
        push.assert_not_called()
        foreign, _ = make_owner_with_pharmacy('Foreign')
        with self.assertRaises(ValueError):
            emit_alert(event_key=event.event_key, kind=KIND, recipient_ids=[foreign.pk])

    def test_email_only_and_both_opt_out_use_the_existing_optional_offers_preference(self):
        self.booking()
        self.pending()
        AlertPreference.objects.create(user=self.worker, category='offers', app_enabled=False, email_enabled=True)
        AlertPreference.objects.create(user=self.owner, category='offers', app_enabled=False, email_enabled=False)
        close_worker_clashing_intents(self.worker.pk)
        worker_event = AlertEvent.objects.get(kind=KIND, user=self.worker)
        manager_event = AlertEvent.objects.get(kind=KIND, user=self.owner)
        self.assertIsNone(worker_event.notification_id)
        self.assertIsNone(manager_event.notification_id)
        self.assertEqual(manager_event.email_status, 'skipped')
        with patch('notifications.alerts.send_mail', return_value=1) as smtp:
            deliver_alert_email(worker_event.pk)
            deliver_alert_email(worker_event.pk)
        smtp.assert_called_once()
        self.assertIn('confirmed booking for overlapping work', smtp.call_args.args[1])
        self.assertIn(worker_event.action_url, smtp.call_args.args[1])


class ClashingConfirmationApiContracts(AgreementFixture, TestCase):
    def setUp(self):
        super().setUp()
        owner, pharmacy = make_owner_with_pharmacy('Another application pharmacy')
        pharmacy.timezone = self.pharmacy.timezone
        pharmacy.save(update_fields=['timezone'])
        other = Shift.objects.create(pharmacy=pharmacy, created_by=owner, role_needed='PHARMACIST',
            employment_type='LOCUM', visibility='LOCUM_CASUAL', single_user_only=True)
        ShiftSlot.objects.create(shift=other, date=self.slot.date, start_time=self.slot.start_time, end_time=self.slot.end_time)
        self.pending_offer = ShiftOffer.objects.create(shift=other, user=self.worker)
        self.accept()

    def test_actual_confirmation_api_defers_closure_until_the_booking_commits(self):
        self.assertFalse(ShiftOpportunityClosure.objects.exists(), 'Unpaid acceptance alone is not a winning booking.')
        with patch('notifications.alerts.queue_alert_email'), patch('notifications.alerts.deliver_created_notification'), \
                self.captureOnCommitCallbacks(execute=True):
            response = confirm_free_booking(self.owner, self.offer)
            self.assertEqual(response.status_code, 200, response.data)
            self.assertFalse(ShiftOpportunityClosure.objects.exists())
            self.pending_offer.refresh_from_db()
            self.assertEqual(self.pending_offer.status, 'PENDING')
        self.pending_offer.refresh_from_db()
        self.assertEqual(self.pending_offer.status, 'DECLINED')
        self.assertEqual(ShiftOpportunityClosure.objects.count(), 1)
        self.assertEqual(ShiftSlotAssignment.objects.count(), 1)

    def test_outer_confirmation_rollback_keeps_the_other_pending_intent(self):
        with self.captureOnCommitCallbacks(execute=True):
            with self.assertRaisesMessage(RuntimeError, 'rollback'), transaction.atomic():
                response = confirm_free_booking(self.owner, self.offer)
                self.assertEqual(response.status_code, 200, response.data)
                raise RuntimeError('rollback')
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        self.assertFalse(ShiftOpportunityClosure.objects.exists())
        self.assertFalse(AlertEvent.objects.filter(kind=KIND).exists())
        self.pending_offer.refresh_from_db()
        self.assertEqual(self.pending_offer.status, 'PENDING')


@skipUnless(connection.vendor == 'postgresql', 'Requires real PostgreSQL locks and independent transactions.')
class ClashingIntentPostgresContracts(ClashFixture, TransactionTestCase):
    @staticmethod
    def thread_call(call):
        close_old_connections()
        try:
            return call()
        finally:
            connection.close()

    def test_competing_cleanup_workers_persist_one_reason_and_each_receipt_once(self):
        self.booking()
        shift, _slot, _offer = self.pending()
        gate = Barrier(2)
        def run():
            gate.wait(timeout=10)
            return clashing_intents._close_for_posting(self.worker.pk, shift.pk)
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = [future.result(timeout=30) for future in [pool.submit(self.thread_call, run) for _ in range(2)]]
        self.assertEqual(sorted(results), [0, 1])
        self.assertEqual(ShiftOpportunityClosure.objects.count(), 1)
        self.assertEqual(AlertEvent.objects.filter(kind=KIND).count(), 2)

    def test_cleanup_rechecks_the_confirmed_assignment_after_waiting_for_the_worker(self):
        assignment = self.booking()
        shift, _slot, offer = self.pending()
        reached = Event()
        canonical = clashing_intents.lock_booking_workers
        def waiting(ids):
            reached.set()
            return canonical(ids)
        # Hold only the worker while the cleanup owns the losing Shift/profile.
        # The booking is released before that wait ends, so it cannot close work.
        with patch.object(clashing_intents, 'lock_booking_workers', waiting), ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                canonical([self.worker.pk])
                future = pool.submit(self.thread_call, lambda: clashing_intents._close_for_posting(self.worker.pk, shift.pk))
                self.assertTrue(reached.wait(timeout=10))
                ShiftSlotAssignment.objects.filter(pk=assignment.pk).update(cover_released_at=timezone.now())
            self.assertEqual(future.result(timeout=30), 0)
        offer.refresh_from_db()
        self.assertEqual(offer.status, 'PENDING')
        self.assertFalse(ShiftOpportunityClosure.objects.exists())

    def test_opposite_workers_can_persist_cross_party_receipts_while_both_worker_locks_are_held(self):
        other = make_verified_pharmacist()
        for worker in (self.worker, other):
            self.booking(worker=worker)
            PharmacyAdmin.objects.create(user=worker, pharmacy=self.pharmacy, is_active=True,
                admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        first, _slot, _offer = self.pending()
        second, _slot, _offer = self.pending(worker=other)
        gate = Barrier(2)
        canonical = clashing_intents.lock_booking_workers
        def held(ids):
            canonical(ids)
            gate.wait(timeout=10)
        with patch.object(clashing_intents, 'lock_booking_workers', held), ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(self.thread_call, lambda: clashing_intents._close_for_posting(self.worker.pk, first.pk)),
                       pool.submit(self.thread_call, lambda: clashing_intents._close_for_posting(other.pk, second.pk))]
            self.assertEqual([future.result(timeout=30) for future in futures], [1, 1])
        self.assertEqual(ShiftOpportunityClosure.objects.count(), 2)
        self.assertEqual(AlertEvent.objects.filter(kind=KIND).count(), 6)

    def test_two_confirmations_holding_opposite_posting_locks_finish_without_cross_post_deadlock(self):
        from shifts import finalize
        first, _slot, offer_a = self.pending(status='ACCEPTED_AWAITING_PAYMENT')
        second, _slot, offer_b = self.pending(status='ACCEPTED_AWAITING_PAYMENT', pharmacy=self.booked_pharmacy, owner=self.booked_owner)
        gate = Barrier(2)
        canonical = finalize.lock_booking_profiles
        def synchronize(workers):
            gate.wait(timeout=10)
            return canonical(workers)
        def confirm(offer_id):
            try:
                finalize.finalize_shift_offer(ShiftOffer.objects.get(pk=offer_id))
                return 'confirmed'
            except ValidationError as exc:
                self.assertEqual(str(exc.detail['code']), 'worker_booking_overlap')
                return 'overlap'
        with patch.object(finalize, 'lock_booking_profiles', synchronize), \
                patch.object(finalize, '_check_fulfillment_credentials'), \
                patch.object(finalize, 'get_locked_rate_for_slot', return_value=(Decimal('75'), {})), \
                ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(self.thread_call, lambda pk=offer.pk: confirm(pk)) for offer in (offer_a, offer_b)]
            self.assertEqual(sorted(future.result(timeout=30) for future in futures), ['confirmed', 'overlap'])
        self.assertEqual(ShiftSlotAssignment.objects.count(), 1)
        self.assertEqual(ShiftOpportunityClosure.objects.count(), 1)
        self.assertEqual(set(ShiftOffer.objects.values_list('status', flat=True)), {'ACCEPTED', 'DECLINED'})
        self.assertEqual(AlertEvent.objects.filter(kind=KIND).count(), 2)
