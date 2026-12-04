"""Decision 59: real pending work, provider ownership, recovery and PG races."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import timedelta
from threading import Barrier, Event
from unittest import skipUnless
from unittest.mock import patch
import uuid

from django.db import DatabaseError, close_old_connections, connection, transaction
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from billing.checkout_reservations import prepare_checkout
from billing.models import FulfillmentCheckout, FulfillmentReservation
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from notifications import content_port, delivery_port
from notifications.alerts import deliver_alert_email, emit_alert
from notifications.models import AlertEvent, Notification
from notifications.services import _deliver_notification
from organizations.models import PharmacyAdmin
from shifts import account_intents, booking
from shifts.account_intents import (AccountIntentClosurePending, KIND, account_intent_alert_content,
                                    authorize_account_intent_alert, close_account_intents)
from shifts.assignment import offer_shift
from shifts.finalize import finalize_shift_offer
from shifts.interest import express_interest
from shifts.models import (Shift, ShiftAccountIntentClosure, ShiftCounterOffer, ShiftInterest, ShiftOffer,
                           ShiftSlot, ShiftSlotAssignment)
from shifts.test_agreements import AgreementFixture
from shifts.test_shift_actions_contract import confirm_free_booking
from users.lifecycle import change_account_state, close_pending_account_intents, request_account_deletion
from users.models import AccountLifecycle, User
from users.test_lifecycle_support import LifecycleTestBindings


class AccountIntentFixture(LifecycleTestBindings, AgreementFixture):
    def setUp(self):
        super().setUp()
        self.lifecycle_services = replace(self.lifecycle_services, close_account_intents=close_account_intents)
        patches = [
            patch('users.lifecycle_port._services', self.lifecycle_services),
            # The assembled parent owns composition; exercise its exact domain
            # provider contracts here with real M14 receipts and delivery checks.
            patch.dict(content_port._providers, {KIND: account_intent_alert_content}),
            patch.dict(delivery_port._policies, {}),
            patch('notifications.alerts.queue_alert_email'),
            patch('notifications.alerts.deliver_created_notification'),
        ]
        for item in patches:
            item.start()
            self.addCleanup(item.stop)
        delivery_port.configure_alert_delivery_policy(KIND, authorize_account_intent_alert)

    def pending(self, user=None):
        user = user or self.worker
        row, _ = AccountLifecycle.objects.update_or_create(user=user, defaults={
            'state': AccountLifecycle.State.DELETION_PENDING, 'request_id': uuid.uuid4(),
            'reason': 'Private deletion reason that must not be disclosed.', 'requested_at': timezone.now(),
            'deletion_due_at': timezone.now() + timedelta(days=30),
        })
        return row

    def checkout(self, state='prepared'):
        self.offer.status = ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT
        self.offer.save(update_fields=['status'])
        attempt = FulfillmentCheckout.objects.create(shift=self.shift, original_shift_id=self.shift.pk,
            actor=self.owner, offer_ids=[self.offer.pk], parameters={}, parameter_hash='fixture',
            expected_amount_cents=1500, state=state)
        FulfillmentReservation.objects.create(checkout=attempt, occurrence_key=f'{self.shift.pk}:whole')
        return attempt

    def other_post(self, *, owner=None, pharmacy=None, worker=None):
        shift = Shift.objects.create(pharmacy=pharmacy or self.pharmacy, created_by=owner or self.owner,
            role_needed='PHARMACIST', employment_type='LOCUM', visibility='LOCUM_CASUAL', single_user_only=True)
        ShiftSlot.objects.create(shift=shift, date=self.slot.date + timedelta(days=1), start_time=self.slot.start_time,
                                 end_time=self.slot.end_time, rate='75')
        return shift, ShiftOffer.objects.create(shift=shift, user=worker or self.worker)


class AccountIntentContracts(AccountIntentFixture, TestCase):
    def test_worker_request_closes_own_pending_work_once_and_preserves_other_accounts(self):
        lifecycle = self.pending()
        interest = ShiftInterest.objects.create(shift=self.shift, user=self.worker)
        counter = ShiftCounterOffer.objects.create(shift=self.shift, user=self.worker, message='Private terms')
        other = make_user('PHARMACIST')
        other_offer = ShiftOffer.objects.create(shift=self.shift, user=other)
        other_interest = ShiftInterest.objects.create(shift=self.shift, user=other)
        for _ in range(2):
            self.assertTrue(close_account_intents(self.worker, lifecycle.request_id))
        self.offer.refresh_from_db(); counter.refresh_from_db(); other_offer.refresh_from_db()
        self.assertEqual((self.offer.status, counter.status, other_offer.status), ('DECLINED', 'REJECTED', 'PENDING'))
        self.assertFalse(ShiftInterest.objects.filter(pk=interest.pk).exists())
        self.assertTrue(ShiftInterest.objects.filter(pk=other_interest.pk).exists())
        self.assertEqual(ShiftAccountIntentClosure.objects.count(), 3)
        self.assertEqual(AlertEvent.objects.filter(kind=KIND).count(), 6)
        for receipt in ShiftAccountIntentClosure.objects.all():
            self.assertEqual((receipt.request_id, receipt.subject_reference, receipt.reason_code),
                             (lifecycle.request_id, self.worker.pk, 'ACCOUNT_CLOSURE'))
        for notice in Notification.objects.filter(payload__kind=KIND):
            self.assertNotIn(lifecycle.reason, notice.body)
            self.assertNotIn(self.worker.email, notice.body)
            self.assertNotIn(self.pharmacy.name, notice.body)

    def test_cancel_deletion_and_real_reinvite_can_close_a_later_generation(self):
        first = client_for(self.worker).delete('/api/v1/account/',
            {'reason': 'First request', 'pause_offered': True}, format='json')
        self.assertEqual(first.status_code, 202, first.data)
        self.assertFalse(first.data['cleanup_pending'])
        first_request = AccountLifecycle.objects.get(user=self.worker).request_id
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, 'DECLINED')
        change_account_state(self.worker, 'cancel_deletion')
        response = client_for(self.owner).post(f'/api/v1/shifts/{self.shift.pk}/accept_user/',
            {'user_id': self.worker.pk}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        new_offer = ShiftOffer.objects.get(pk=response.data['offer_id'])
        self.assertNotEqual(new_offer.pk, self.offer.pk, 'Canonical reinvitation creates a new intent.')
        second = client_for(self.worker).delete('/api/v1/account/',
            {'reason': 'Later request', 'pause_offered': True}, format='json')
        self.assertEqual(second.status_code, 202, second.data)
        self.assertFalse(second.data['cleanup_pending'])
        current = AccountLifecycle.objects.get(user=self.worker)
        self.assertNotEqual(current.request_id, first_request)
        new_offer.refresh_from_db(); self.offer.refresh_from_db()
        self.assertEqual((self.offer.status, new_offer.status), ('DECLINED', 'DECLINED'))
        receipts = ShiftAccountIntentClosure.objects.filter(intent_kind='OFFER')
        self.assertEqual(set(receipts.values_list('request_id', flat=True)), {first_request, current.request_id})
        self.assertEqual(set(receipts.values_list('intent_reference', flat=True)), {self.offer.pk, new_offer.pk})
        self.assertTrue(close_account_intents(self.worker, current.request_id))
        self.assertEqual(receipts.count(), 2)

    def test_interest_only_closure_does_not_claim_another_workers_mapped_checkout(self):
        self.offer.delete()
        interest = ShiftInterest.objects.create(shift=self.shift, user=self.worker)
        other = make_user('PHARMACIST')
        other_offer = ShiftOffer.objects.create(shift=self.shift, user=other, status='ACCEPTED_AWAITING_PAYMENT')
        attempt = FulfillmentCheckout.objects.create(shift=self.shift, original_shift_id=self.shift.pk,
            actor=self.owner, offer_ids=[other_offer.pk], parameters={}, parameter_hash='unrelated',
            expected_amount_cents=1500, state='unknown')
        reserve = FulfillmentReservation.objects.create(checkout=attempt, occurrence_key=f'{self.shift.pk}:whole')
        lifecycle = self.pending()
        self.assertTrue(close_account_intents(self.worker, lifecycle.request_id))
        self.assertFalse(ShiftInterest.objects.filter(pk=interest.pk).exists())
        other_offer.refresh_from_db(); attempt.refresh_from_db(); reserve.refresh_from_db()
        self.assertEqual((other_offer.status, attempt.state, reserve.active), ('ACCEPTED_AWAITING_PAYMENT', 'unknown', True))
        self.assertEqual(ShiftAccountIntentClosure.objects.get().intent_kind, 'INTEREST')

    def test_current_pharmacy_owner_closes_pending_candidates_but_former_creator_does_not(self):
        lifecycle = self.pending(self.owner)
        other = make_user('PHARMACIST')
        other_offer = ShiftOffer.objects.create(shift=self.shift, user=other)
        ShiftInterest.objects.create(shift=self.shift, user=other)
        owner2, pharmacy2 = make_owner_with_pharmacy('Unrelated pharmacy')
        _old_post, old_offer = self.other_post(owner=self.owner, pharmacy=pharmacy2)
        self.assertTrue(close_account_intents(self.owner, lifecycle.request_id))
        self.offer.refresh_from_db(); other_offer.refresh_from_db(); old_offer.refresh_from_db()
        self.assertEqual((self.offer.status, other_offer.status, old_offer.status), ('DECLINED', 'DECLINED', 'PENDING'))
        self.assertFalse(self.shift.interests.exists())
        self.assertFalse(ShiftAccountIntentClosure.objects.filter(pharmacy_reference=pharmacy2.pk).exists())

    def test_stale_canceled_paused_and_foreign_request_generations_do_not_close_work(self):
        lifecycle = self.pending()
        self.assertFalse(close_account_intents(self.worker, uuid.uuid4()))
        self.assertFalse(close_account_intents(self.owner, lifecycle.request_id))
        self.assertFalse(close_account_intents(self.worker, 'invalid'))
        for state in (AccountLifecycle.State.ACTIVE, AccountLifecycle.State.PAUSED):
            AccountLifecycle.objects.filter(pk=lifecycle.pk).update(state=state)
            self.assertFalse(close_account_intents(self.worker, lifecycle.request_id))
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, 'PENDING')
        self.assertFalse(ShiftAccountIntentClosure.objects.exists())

    def test_confirmed_assignment_and_application_history_are_not_canceled(self):
        self.offer.status = 'ACCEPTED'
        self.offer.engagement_terms_snapshot = {'private': 'retained accepted financial terms'}
        self.offer.save(update_fields=['status', 'engagement_terms_snapshot'])
        assignment = ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.slot, slot_date=self.slot.date,
            user=self.worker, source_offer=self.offer, is_rostered=True)
        interest = ShiftInterest.objects.create(shift=self.shift, user=self.worker)
        lifecycle = self.pending()
        self.assertTrue(close_account_intents(self.worker, lifecycle.request_id))
        assignment.refresh_from_db(); self.offer.refresh_from_db()
        self.assertIsNone(assignment.cover_released_at)
        self.assertEqual(self.offer.status, 'ACCEPTED')
        self.assertEqual(self.offer.engagement_terms_snapshot, {'private': 'retained accepted financial terms'})
        self.assertTrue(ShiftInterest.objects.filter(pk=interest.pk).exists())
        self.assertFalse(ShiftAccountIntentClosure.objects.exists())

    def test_internal_roster_assignment_is_preserved_while_unconfirmed_offer_closes(self):
        self.shift.is_roster_container = True
        self.shift.save(update_fields=['is_roster_container'])
        assignment = ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.slot, slot_date=self.slot.date,
            user=self.worker, is_rostered=True)
        lifecycle = self.pending()
        self.assertTrue(close_account_intents(self.worker, lifecycle.request_id))
        self.offer.refresh_from_db(); assignment.refresh_from_db()
        self.assertEqual(self.offer.status, 'DECLINED')
        self.assertIsNone(assignment.cover_released_at)

    def test_open_unknown_and_completed_provider_attempts_remain_owned(self):
        lifecycle = self.pending()
        interest = ShiftInterest.objects.create(shift=self.shift, user=self.worker)
        attempt = self.checkout()
        for state in ('prepared', 'open', 'unknown', 'complete'):
            with self.subTest(state=state):
                FulfillmentCheckout.objects.filter(pk=attempt.pk).update(state=state, shift=None)
                with self.assertRaises(AccountIntentClosurePending):
                    close_account_intents(self.worker, lifecycle.request_id)
                self.offer.refresh_from_db()
                self.assertEqual(self.offer.status, 'ACCEPTED_AWAITING_PAYMENT')
                self.assertTrue(ShiftInterest.objects.filter(pk=interest.pk).exists())
                self.assertTrue(attempt.reservations.get().active)
        self.assertFalse(ShiftAccountIntentClosure.objects.exists())

    def test_expired_provider_attempt_recovers_through_existing_release_once(self):
        lifecycle = self.pending()
        attempt = self.checkout('expired')
        attempt.reservations.update(active=False)
        with patch('shifts.events.unpaid_offer_cancelled.send') as release, self.captureOnCommitCallbacks(execute=True):
            self.assertTrue(close_account_intents(self.worker, lifecycle.request_id))
            self.assertTrue(close_account_intents(self.worker, lifecycle.request_id))
        release.assert_called_once_with(sender=ShiftOffer, shift_id=self.shift.pk, offer_id=self.offer.pk)
        attempt.refresh_from_db()
        self.assertEqual(attempt.state, 'expired')
        self.assertEqual(ShiftAccountIntentClosure.objects.count(), 1)

    def test_missing_billing_binding_and_receipt_failure_roll_back_posting(self):
        lifecycle = self.pending()
        for target, kwargs in [('shifts.events.pending_intent_closure_allowed.send', {'return_value': []}),
                               ('shifts.events.booking_alert.send', {'side_effect': RuntimeError('receipt unavailable')})]:
            with patch(target, **kwargs), self.assertRaises(RuntimeError):
                close_account_intents(self.worker, lifecycle.request_id)
            self.offer.refresh_from_db()
            self.assertEqual(self.offer.status, 'PENDING')
            self.assertFalse(ShiftAccountIntentClosure.objects.exists())
            self.assertFalse(AlertEvent.objects.filter(kind=KIND).exists())
        self.assertTrue(close_account_intents(self.worker, lifecycle.request_id))

    def test_partial_posting_progress_retries_without_repeating_receipts(self):
        _shift2, offer2 = self.other_post()
        lifecycle = self.pending()
        real_notify = account_intents._notify
        def interrupted(receipt, shift):
            if shift.pk != self.shift.pk:
                raise RuntimeError('interrupted after first posting')
            return real_notify(receipt, shift)
        with patch.object(account_intents, '_notify', interrupted), self.assertRaises(RuntimeError):
            close_account_intents(self.worker, lifecycle.request_id)
        self.offer.refresh_from_db(); offer2.refresh_from_db()
        self.assertEqual((self.offer.status, offer2.status), ('DECLINED', 'PENDING'))
        self.assertEqual(ShiftAccountIntentClosure.objects.count(), 1)
        self.assertTrue(close_account_intents(self.worker, lifecycle.request_id))
        self.assertEqual(ShiftAccountIntentClosure.objects.count(), 2)
        self.assertEqual(AlertEvent.objects.filter(kind=KIND).count(), 4)

    def test_real_deletion_api_keeps_durable_waiting_state_until_payment_cleanup_recovers(self):
        attempt = self.checkout('open')
        response = client_for(self.worker).delete('/api/v1/account/',
            {'reason': 'Private reason', 'pause_offered': True}, format='json')
        self.assertEqual(response.status_code, 202, response.data)
        self.assertTrue(response.data['cleanup_pending'])
        lifecycle = AccountLifecycle.objects.get(user=self.worker)
        self.assertIsNone(lifecycle.intents_closed_at)
        self.assertEqual(lifecycle.deletion_due_at - lifecycle.requested_at, timedelta(days=30))
        attempt.state = 'expired'; attempt.save(update_fields=['state'])
        attempt.reservations.update(active=False)
        self.assertTrue(close_pending_account_intents(self.worker.pk, lifecycle.request_id))
        lifecycle.refresh_from_db(); self.offer.refresh_from_db()
        self.assertIsNotNone(lifecycle.intents_closed_at)
        self.assertEqual(self.offer.status, 'DECLINED')

    def test_current_recipient_scope_revokes_inbox_email_push_and_forged_receipts(self):
        manager = make_user('PHARMACIST')
        grant = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        lifecycle = self.pending()
        close_account_intents(self.worker, lifecycle.request_id)
        event = AlertEvent.objects.get(kind=KIND, user=manager)
        url = f'/api/v1/alerts/{event.notification_id}/'
        self.assertEqual(client_for(manager).get(url).status_code, 200)
        grant.is_active = False; grant.save(update_fields=['is_active'])
        self.assertEqual(client_for(manager).get(url).status_code, 404)
        with patch('notifications.alerts.send_mail') as mail, patch('notifications.services._broadcast') as broadcast, \
                patch('notifications.services._send_expo_push') as push:
            deliver_alert_email(event.pk)
            _deliver_notification(event.notification)
        mail.assert_not_called(); broadcast.assert_not_called(); push.assert_not_called()
        stranger = make_user('PHARMACIST')
        with self.assertRaises(ValueError):
            emit_alert(event_key=event.event_key, kind=KIND, recipient_ids=[stranger.pk])

    def test_minimal_receipt_survives_personal_erasure_and_rejects_rewriting(self):
        lifecycle = self.pending()
        close_account_intents(self.worker, lifecycle.request_id)
        row = ShiftAccountIntentClosure.objects.get()
        User.objects.filter(pk=self.worker.pk).update(email=f'deleted+{self.worker.pk}@chemisttasker.invalid',
            first_name='', last_name='', is_active=False, deleted_at=timezone.now())
        self.assertTrue(ShiftAccountIntentClosure.objects.filter(pk=row.pk).exists())
        for call in (lambda: row.delete(), lambda: ShiftAccountIntentClosure.objects.filter(pk=row.pk).delete(),
                     lambda: ShiftAccountIntentClosure.objects.filter(pk=row.pk).update(next_state='OPEN'),
                     lambda: row.save()):
            with self.assertRaises(ValueError):
                call()
        if connection.vendor == 'postgresql':
            for sql in ('UPDATE shifts_shiftaccountintentclosure SET next_state = %s WHERE id = %s',
                        'DELETE FROM shifts_shiftaccountintentclosure WHERE next_state = %s AND id = %s'):
                with self.assertRaises(DatabaseError), transaction.atomic():
                    with connection.cursor() as cursor:
                        cursor.execute(sql, ['DECLINED', row.pk])
        row.refresh_from_db()
        self.assertEqual(row.next_state, 'DECLINED')


class AccountAdmissionContracts(AccountIntentFixture, TestCase):
    def test_worker_and_owner_pause_refuse_new_interest_offer_counteroffer_and_acceptance(self):
        for actor in (self.worker, self.owner):
            change_account_state(actor, 'pause')
            with self.assertRaises(ValidationError):
                express_interest(shift=self.shift, user=self.worker)
            with self.assertRaises(ValidationError):
                offer_shift(shift=self.shift, candidate=self.worker, slot_id=None)
            counter = client_for(self.worker).post(f'/api/v1/shifts/{self.shift.pk}/counter-offers/',
                                                  {'message': 'New terms'}, format='json')
            self.assertEqual(counter.status_code, 400, counter.data)
            accepted = client_for(self.worker).post(f'/api/v1/shift-offers/{self.offer.pk}/accept/', {}, format='json')
            self.assertEqual(accepted.status_code, 400, accepted.data)
            self.assertFalse(ShiftInterest.objects.exists())
            self.assertFalse(ShiftCounterOffer.objects.exists())
            self.assertFalse(ShiftSlotAssignment.objects.exists())
            change_account_state(actor, 'resume')
        interests, created = express_interest(shift=self.shift, user=self.worker)
        self.assertEqual((len(interests), len(created)), (1, 1))

    def test_deleted_and_pending_accounts_refuse_new_work_from_stale_user_instances(self):
        self.pending()
        with self.assertRaises(ValidationError):
            express_interest(shift=self.shift, user=self.worker)
        AccountLifecycle.objects.filter(user=self.worker).update(state='ACTIVE')
        User.objects.filter(pk=self.worker.pk).update(deleted_at=timezone.now(), is_active=False)
        self.assertTrue(self.worker.is_active, 'The calling object is deliberately stale.')
        with self.assertRaises(ValidationError):
            express_interest(shift=self.shift, user=self.worker)
        self.assertFalse(ShiftInterest.objects.exists())

    def test_current_owner_pause_prevents_checkout_creation_and_free_confirmation(self):
        self.accept()
        change_account_state(self.owner, 'pause')
        with patch('billing.checkout_reservations.verified_invoice_configuration',
                   return_value={'fingerprint': 'synthetic-verified-tax-config'}), self.assertRaises(ValidationError) as error:
            prepare_checkout(shift_id=self.shift.pk, actor=self.owner, offer_ids=[self.offer.pk], parameters={})
        self.assertEqual(str(error.exception.detail['code']), 'account_participation_paused')
        self.assertFalse(FulfillmentCheckout.objects.exists())
        response = confirm_free_booking(self.owner, self.offer)
        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        change_account_state(self.owner, 'resume')
        self.assertEqual(confirm_free_booking(self.owner, self.offer).status_code, 200)

    def test_legacy_checkout_refuses_paused_worker_before_persisting_a_provider_attempt(self):
        self.offer.status = ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT
        self.offer.save(update_fields=['status'])
        change_account_state(self.worker, 'pause')
        with patch('billing.checkout_reservations.verified_invoice_configuration',
                   return_value={'fingerprint': 'synthetic-verified-tax-config'}), self.assertRaises(ValidationError) as error:
            prepare_checkout(shift_id=self.shift.pk, actor=self.owner, offer_ids=[self.offer.pk], parameters={})
        self.assertEqual(str(error.exception.detail['code']), 'account_participation_paused')
        self.assertFalse(FulfillmentCheckout.objects.exists())

    def test_worker_pause_refuses_new_finalization_but_accepted_replay_remains_idempotent(self):
        self.accept()
        change_account_state(self.worker, 'pause')
        with self.assertRaises(ValidationError):
            finalize_shift_offer(self.offer)
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        change_account_state(self.worker, 'resume')
        self.assertEqual(confirm_free_booking(self.owner, self.offer).status_code, 200)
        self.offer.refresh_from_db()
        original = list(ShiftSlotAssignment.objects.values_list('pk', flat=True))
        change_account_state(self.worker, 'pause')
        finalize_shift_offer(self.offer)
        self.assertEqual(list(ShiftSlotAssignment.objects.values_list('pk', flat=True)), original)

    def test_paused_delegated_actor_cannot_offer_or_post_for_an_active_owner(self):
        manager = make_user('PHARMACIST')
        PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
                                     admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        self.pharmacy.abn_verified = True
        self.pharmacy.save(update_fields=['abn_verified'])
        payload = {'pharmacy': self.pharmacy.pk, 'role_needed': 'PHARMACIST', 'employment_type': 'LOCUM',
            'visibility': 'LOCUM_CASUAL', 'rate_type': 'FLEXIBLE', 'single_user_only': True,
            'slots': [{'date': str(self.slot.date), 'start_time': '09:00', 'end_time': '17:00', 'rate': '75'}]}
        for actor in (manager, self.owner):
            change_account_state(actor, 'pause')
            response = client_for(actor).post(f'/api/v1/shifts/{self.shift.pk}/accept_user/',
                                              {'user_id': self.worker.pk}, format='json')
            self.assertEqual(response.status_code, 400, response.data)
            self.assertEqual(str(response.data['code']), 'account_participation_paused')
            response = client_for(actor).post('/api/v1/shifts/', payload, format='json')
            self.assertEqual(response.status_code, 400, response.data)
            self.assertEqual(str(response.data['code']), 'account_participation_paused')
            self.assertEqual(Shift.objects.count(), 1)
            change_account_state(actor, 'resume')
        response = client_for(manager).post('/api/v1/shifts/', payload, format='json')
        self.assertEqual(response.status_code, 201, response.data)

    def test_legacy_free_confirmation_refuses_paused_delegate_before_assignments(self):
        from shifts.occurrences import uses_posted_booking_policy
        manager = make_user('PHARMACIST')
        PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        self.offer.status = ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT
        self.offer.engagement_terms_snapshot = {}
        self.offer.save(update_fields=['status', 'engagement_terms_snapshot'])
        self.assertFalse(uses_posted_booking_policy(self.offer))
        change_account_state(manager, 'pause')
        with patch('billing.views.get_billing_state_for_account', return_value='PRE_LIVE'):
            response = client_for(manager).post(f'/api/v1/billing/charge-fulfillment/{self.shift.pk}/',
                {'offer_ids': [self.offer.pk]}, format='json')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(str(response.data['code']), 'account_participation_paused')
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, 'ACCEPTED_AWAITING_PAYMENT')
        change_account_state(manager, 'resume')
        with patch('billing.views.get_billing_state_for_account', return_value='PRE_LIVE'):
            allowed = client_for(manager).post(f'/api/v1/billing/charge-fulfillment/{self.shift.pk}/',
                {'offer_ids': [self.offer.pk]}, format='json')
        self.assertEqual(allowed.status_code, 200, allowed.data)
        self.assertTrue(allowed.data['free'])
        self.assertEqual(ShiftSlotAssignment.objects.count(), 1)

    def test_revoked_actor_cannot_reuse_a_previously_authorized_offer_instance(self):
        manager = make_user('PHARMACIST')
        grant = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
                                             admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        grant.is_active = False
        grant.save(update_fields=['is_active'])
        from rest_framework.exceptions import PermissionDenied
        with self.assertRaises(PermissionDenied):
            offer_shift(shift=self.shift, candidate=self.worker, slot_id=None, actor=manager)
        self.assertEqual(self.shift.offers.count(), 1)


@skipUnless(connection.vendor == 'postgresql', 'Requires real PostgreSQL transactions and row locks.')
class AccountIntentPostgresContracts(AccountIntentFixture, TransactionTestCase):
    @staticmethod
    def thread_call(call):
        close_old_connections()
        try:
            return call()
        finally:
            connection.close()

    def test_duplicate_cleanup_workers_persist_one_closure_and_each_notice_once(self):
        lifecycle = self.pending()
        gate = Barrier(2)
        def run():
            gate.wait(timeout=10)
            return close_account_intents(self.worker, lifecycle.request_id)
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(self.thread_call, run) for _ in range(2)]
            self.assertEqual([future.result(timeout=30) for future in futures], [True, True])
        self.assertEqual(ShiftAccountIntentClosure.objects.count(), 1)
        self.assertEqual(AlertEvent.objects.filter(kind=KIND).count(), 2)

    def test_canceled_request_after_cleanup_preflight_cannot_close_a_new_generation(self):
        lifecycle = self.pending()
        reached = Event()
        real_lock = account_intents.lock_booking_participants
        def waiting(shift, ids=()):
            reached.set()
            return real_lock(shift, ids)
        with patch.object(account_intents, 'lock_booking_participants', waiting), ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=self.worker.pk)
                future = pool.submit(self.thread_call, lambda: close_account_intents(self.worker, lifecycle.request_id))
                self.assertTrue(reached.wait(timeout=10))
                AccountLifecycle.objects.filter(pk=lifecycle.pk).update(state='ACTIVE', request_id=uuid.uuid4())
            self.assertFalse(future.result(timeout=30))
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, 'PENDING')
        self.assertFalse(ShiftAccountIntentClosure.objects.exists())

    def test_interest_waiting_on_owner_observes_committed_pause(self):
        reached = Event()
        real_lock = booking.lock_booking_workers
        def waiting(ids):
            reached.set()
            return real_lock(ids)
        with patch.object(booking, 'lock_booking_workers', waiting), ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=self.owner.pk)
                future = pool.submit(self.thread_call, lambda: express_interest(shift=self.shift, user=self.worker))
                self.assertTrue(reached.wait(timeout=10))
                AccountLifecycle.objects.create(user=self.owner, state='PAUSED')
            with self.assertRaises(ValidationError):
                future.result(timeout=30)
        self.assertFalse(ShiftInterest.objects.exists())

    def test_delegated_offer_waiting_on_actor_observes_committed_pause(self):
        manager = make_user('PHARMACIST')
        PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
                                     admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        reached = Event()
        real_lock = booking.lock_booking_workers
        def waiting(ids):
            reached.set()
            return real_lock(ids)
        previous_updated = self.offer.updated_at
        with patch.object(booking, 'lock_booking_workers', waiting), ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=manager.pk)
                future = pool.submit(self.thread_call, lambda: offer_shift(
                    shift=self.shift, candidate=self.worker, slot_id=None, actor=manager))
                self.assertTrue(reached.wait(timeout=10))
                AccountLifecycle.objects.create(user=manager, state='PAUSED')
            with self.assertRaises(ValidationError):
                future.result(timeout=30)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.updated_at, previous_updated)

    def test_legacy_free_confirmation_rechecks_delegate_pause_or_revocation_after_lock_wait(self):
        manager = make_user('PHARMACIST')
        grant = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        self.offer.status = ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT
        self.offer.engagement_terms_snapshot = {}
        self.offer.save(update_fields=['status', 'engagement_terms_snapshot'])
        for change in ('pause', 'revoke'):
            with self.subTest(change=change):
                change_account_state(manager, 'resume')
                reached = Event()
                real_lock = booking.lock_booking_workers
                def waiting(ids):
                    self.assertIn(manager.pk, ids, 'Acting delegate joins the complete ordered account lock.')
                    reached.set()
                    return real_lock(ids)
                def confirm():
                    return client_for(manager).post(f'/api/v1/billing/charge-fulfillment/{self.shift.pk}/',
                        {'offer_ids': [self.offer.pk]}, format='json')
                with patch('billing.views.get_billing_state_for_account', return_value='PRE_LIVE'), \
                        patch.object(booking, 'lock_booking_workers', waiting), ThreadPoolExecutor(max_workers=1) as pool:
                    with transaction.atomic():
                        User.objects.select_for_update().get(pk=manager.pk)
                        future = pool.submit(self.thread_call, confirm)
                        self.assertTrue(reached.wait(timeout=10))
                        if change == 'pause':
                            AccountLifecycle.objects.update_or_create(user=manager, defaults={'state': 'PAUSED'})
                        else:
                            PharmacyAdmin.objects.filter(pk=grant.pk).update(is_active=False)
                    result = future.result(timeout=30)
                self.assertEqual(result.status_code, 400, result.data)
                self.assertFalse(ShiftSlotAssignment.objects.exists())
                self.offer.refresh_from_db()
                self.assertEqual(self.offer.status, 'ACCEPTED_AWAITING_PAYMENT')

    def test_finalization_waiting_on_worker_observes_committed_deletion_request(self):
        self.accept()
        reached = Event()
        real_lock = booking.lock_booking_workers
        def waiting(ids):
            reached.set()
            return real_lock(ids)
        with patch.object(booking, 'lock_booking_workers', waiting), ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                User.objects.select_for_update().get(pk=self.worker.pk)
                future = pool.submit(self.thread_call, lambda: finalize_shift_offer(self.offer))
                self.assertTrue(reached.wait(timeout=10))
                self.pending()
            with self.assertRaises(ValidationError):
                future.result(timeout=30)
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_owner_deletion_preflight_and_new_confirmation_serialize_without_user_shift_cycle(self):
        self.accept()
        entered = Event()
        proceed = Event()
        real = self.lifecycle_services.booking_obligations
        def preflight(user):
            result = real(user)
            if user.pk == self.owner.pk:
                entered.set()
                if not proceed.wait(timeout=10):
                    raise RuntimeError('test confirmation did not reach the owner mutex')
            return result
        services = replace(self.lifecycle_services, booking_obligations=preflight)
        reached = Event()
        real_lock = booking.lock_booking_workers
        def waiting(ids):
            if self.owner.pk in ids:
                reached.set()
            return real_lock(ids)
        with patch('users.lifecycle_port._services', services), patch.object(booking, 'lock_booking_workers', waiting), \
                ThreadPoolExecutor(max_workers=2) as pool:
            deletion = pool.submit(self.thread_call, lambda: request_account_deletion(
                self.owner, reason='Leaving', pause_offered=True))
            self.assertTrue(entered.wait(timeout=10))
            confirmation = pool.submit(self.thread_call, lambda: finalize_shift_offer(self.offer))
            self.assertTrue(reached.wait(timeout=10))
            proceed.set()
            with self.assertRaises(ValidationError):
                confirmation.result(timeout=30)
            self.assertEqual(deletion.result(timeout=30)['state'], 'DELETION_PENDING')
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, 'DECLINED')
