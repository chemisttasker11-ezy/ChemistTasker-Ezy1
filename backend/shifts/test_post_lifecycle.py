"""Unconfirmed posts retain their identity, decisions and recipient boundaries."""
from datetime import timedelta
import uuid
from unittest.mock import patch

from django.db import transaction
from django.test import TestCase
from django.utils import timezone

from billing.models import FulfillmentCheckout
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from notifications.alerts import deliver_alert_email, emit_alert
from notifications.models import AlertEvent, AlertPreference
from organizations.models import PharmacyAdmin
from shifts.models import Shift, ShiftInterest, ShiftInterestWithdrawal, ShiftOffer, ShiftPostTransition, ShiftSlot
from shifts.post_lifecycle import change_post
from shifts.test_agreements import AgreementFixture
from shifts.test_shift_actions_contract import confirm_free_booking


class PostFixture(AgreementFixture):
    def setUp(self):
        super().setUp()
        self.post_url = f'/api/v1/shifts/{self.shift.pk}/posting-state/'
        self.interest = ShiftInterest.objects.create(shift=self.shift, user=self.worker, slot=self.slot)
        self.body = {'action': 'withdraw', 'expected_revision': 0, 'request_id': str(uuid.uuid4()),
                     'reason': 'The pharmacy found cover.'}

    def change(self, body=None, actor=None):
        return client_for(actor or self.owner).post(self.post_url, body or self.body, format='json')

    def reopen(self):
        return self.change({'action': 'reopen', 'expected_revision': 1, 'request_id': str(uuid.uuid4())})


class PostLifecycleTests(PostFixture, TestCase):
    def test_withdrawal_preserves_post_and_closes_pending_intents_once(self):
        result = self.change()
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result['Cache-Control'], 'private, no-store')
        self.assertEqual(result.data['state'], 'WITHDRAWN')
        self.shift.refresh_from_db(); self.offer.refresh_from_db()
        self.assertIsNotNone(self.shift.withdrawn_at)
        self.assertEqual(self.shift.posting_revision, 1)
        self.assertEqual(self.offer.status, ShiftOffer.Status.DECLINED)
        self.assertTrue(self.shift.slots.filter(pk=self.slot.pk).exists())
        self.assertFalse(self.shift.interests.exists())
        audit = ShiftPostTransition.objects.get()
        self.assertEqual(audit.closed_interest_ids, [self.interest.pk])
        self.assertEqual(audit.closed_offer_ids, [self.offer.pk])
        self.assertEqual(list(audit.affected_workers.values_list('pk', flat=True)), [self.worker.pk])
        self.assertEqual(AlertEvent.objects.filter(kind='shift_post_withdrawn').count(), 1)
        self.assertEqual(self.change().data, result.data)
        self.assertEqual(ShiftPostTransition.objects.count(), 1)

    def test_reopening_keeps_identity_and_requires_fresh_application(self):
        created_at = self.shift.created_at
        self.assertEqual(self.change().status_code, 200)
        response = self.reopen()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data, {'shift_id': self.shift.pk, 'revision': 2,
                                         'state': 'OPEN', 'withdrawn_at': None})
        self.shift.refresh_from_db(); self.offer.refresh_from_db()
        self.assertEqual(self.shift.created_at, created_at)
        self.assertEqual(self.offer.status, ShiftOffer.Status.DECLINED)
        self.assertFalse(self.shift.interests.exists())
        event = AlertEvent.objects.get(kind='shift_post_reopened')
        self.assertEqual(event.user_id, self.worker.pk)
        self.assertIn('apply again', event.notification.body)
        self.assertNotIn(self.pharmacy.name, event.notification.body)
        # A delayed retry is a read of its recorded outcome, not a new withdrawal.
        replay = self.change()
        self.assertEqual(replay.status_code, 200)
        self.assertEqual(replay.data['state'], 'OPEN')
        self.assertEqual(ShiftPostTransition.objects.count(), 2)

    def test_changed_request_and_stale_revision_cannot_replace_decision(self):
        self.assertEqual(self.change().status_code, 200)
        changed = self.change({**self.body, 'reason': 'A different decision'})
        self.assertEqual(changed.status_code, 409)
        stale = self.change({**self.body, 'request_id': str(uuid.uuid4())})
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(ShiftPostTransition.objects.get().reason, self.body['reason'])

    def test_current_management_and_read_boundary(self):
        foreign, _ = make_owner_with_pharmacy('Other post pharmacy')
        comms = make_user('OWNER')
        PharmacyAdmin.objects.create(user=comms, pharmacy=self.pharmacy, is_active=True,
            admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)
        for actor in (self.worker, foreign, comms):
            self.assertEqual(client_for(actor).get(self.post_url).status_code, 404)
            self.assertEqual(self.change(actor=actor).status_code, 404)
        manager = make_user('PHARMACIST')
        grant = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        self.assertEqual(self.change(actor=manager).status_code, 200)
        grant.is_active = False; grant.save(update_fields=['is_active'])
        self.assertEqual(self.change(actor=manager).status_code, 404)
        self.assertEqual(client_for(manager).get(self.post_url).status_code, 404)

    def test_confirmed_or_roster_work_is_not_post_withdrawal(self):
        self.accept()
        self.assertEqual(confirm_free_booking(self.owner, self.offer).status_code, 200)
        self.assertEqual(self.change().status_code, 409)
        self.assertFalse(ShiftPostTransition.objects.exists())
        self.assertTrue(self.shift.slot_assignments.exists())

    def test_payment_owned_pending_and_closed_offers_are_preserved(self):
        attempt = FulfillmentCheckout.objects.create(shift=self.shift, original_shift_id=self.shift.pk,
            actor=self.owner, offer_ids=[self.offer.pk], parameter_hash='a' * 64, expected_amount_cents=3000)
        for state in (ShiftOffer.Status.PENDING, ShiftOffer.Status.DECLINED):
            self.offer.status = state; self.offer.save(update_fields=['status'])
            self.assertEqual(self.change().status_code, 409)
            self.assertFalse(ShiftPostTransition.objects.exists())
        attempt.refresh_from_db()
        self.assertEqual(attempt.state, FulfillmentCheckout.State.PREPARED)
        self.assertTrue(ShiftInterest.objects.filter(pk=self.interest.pk).exists())

    def test_missing_billing_binding_fails_closed_and_no_provider_is_called(self):
        with patch('shifts.post_lifecycle.pending_intent_closure_allowed.send', return_value=[]):
            self.assertEqual(self.change().status_code, 409)
        self.assertFalse(ShiftPostTransition.objects.exists())

    def test_whole_post_keeps_payment_ownership_after_legacy_offer_deletion(self):
        from billing.checkout_reservations import pending_intent_payment_is_clear

        deleted_id = self.offer.pk
        attempt = FulfillmentCheckout.objects.create(shift=self.shift, original_shift_id=self.shift.pk,
            actor=self.owner, offer_ids=[deleted_id], parameter_hash='b' * 64, expected_amount_cents=3000)
        self.offer.delete()
        # Per-offer cleanup remains narrow; whole-post review includes old ownership.
        self.assertTrue(pending_intent_payment_is_clear(self.shift, [deleted_id + 100]))
        self.assertEqual(self.change().status_code, 409)
        self.assertTrue(ShiftInterest.objects.filter(pk=self.interest.pk).exists())
        self.assertFalse(ShiftPostTransition.objects.exists())
        attempt.state = FulfillmentCheckout.State.EXPIRED
        attempt.save(update_fields=['state'])
        self.assertEqual(self.change().status_code, 200)

    def test_malformed_body_is_a_validation_error_without_writes(self):
        for body in ([], ['withdraw'], 'withdraw', 12, {**self.body, 'unknown': True}):
            with self.subTest(body=body):
                response = client_for(self.owner).post(self.post_url, body, format='json')
                self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(ShiftPostTransition.objects.exists())

    def test_reopen_requires_future_dates_and_retains_withdrawal(self):
        self.change()
        self.slot.date = timezone.localdate() - timedelta(days=1)
        self.slot.save(update_fields=['date'])
        response = self.reopen()
        self.assertEqual(response.status_code, 409, response.data)
        self.shift.refresh_from_db()
        self.assertIsNotNone(self.shift.withdrawn_at)
        self.assertEqual(ShiftPostTransition.objects.count(), 1)

    def test_pending_email_and_inbox_read_refuse_obsolete_or_foreign_post_receipt(self):
        self.change()
        event = AlertEvent.objects.get(kind='shift_post_withdrawn')
        with patch('notifications.alerts.send_mail', return_value=1) as smtp:
            deliver_alert_email(event.pk)
        self.assertEqual(smtp.call_count, 1)
        self.assertIn(self.body['reason'], smtp.call_args.args[1])
        for private in (self.pharmacy.name, self.pharmacy.street_address, self.owner.email):
            self.assertNotIn(private, smtp.call_args.args[1])
        with self.assertRaises(ValueError):
            emit_alert(event_key=event.event_key, kind=event.kind, recipient_ids=[self.owner.pk],
                       action_url='/dashboard/alerts')
        self.assertEqual(self.reopen().status_code, 200)
        self.assertEqual(client_for(self.worker).get(f'/api/v1/notifications/{event.notification_id}/').status_code, 404)
        event.email_status = 'pending'; event.save(update_fields=['email_status'])
        with patch('notifications.alerts.send_mail') as smtp:
            deliver_alert_email(event.pk)
        smtp.assert_not_called()

    def test_reopen_rechecks_membership_and_optional_channel_preferences(self):
        AlertPreference.objects.create(user=self.worker, category='offers', app_enabled=False, email_enabled=True)
        self.change()
        event = AlertEvent.objects.get(kind='shift_post_withdrawn')
        self.assertIsNone(event.notification_id)
        from memberships.models import Membership
        Membership.objects.filter(user=self.worker, pharmacy=self.pharmacy).update(is_active=False)
        self.assertEqual(self.reopen().status_code, 200)
        self.assertFalse(AlertEvent.objects.filter(kind='shift_post_reopened').exists())

    def test_org_admin_of_another_pharmacy_is_not_a_worker_reopening_audience(self):
        from memberships.models import Membership
        from organizations.models import Organization
        from users.models import OrganizationMembership

        group = Organization.objects.create(name='Post audience group')
        self.pharmacy.organization = group
        self.pharmacy.save(update_fields=['organization'])
        _, foreign = make_owner_with_pharmacy('Other managed pharmacy')
        foreign.organization = group; foreign.save(update_fields=['organization'])
        grant = OrganizationMembership.objects.create(user=self.worker, organization=group,
            role='REGION_ADMIN', admin_level='ROSTER_MANAGER', region='Other')
        grant.pharmacies.add(foreign)
        self.shift.visibility = 'ORG_CHAIN'; self.shift.save(update_fields=['visibility'])
        self.assertEqual(self.change().status_code, 200)
        Membership.objects.filter(user=self.worker, pharmacy=self.pharmacy).update(is_active=False)
        self.assertEqual(self.reopen().status_code, 200)
        self.assertFalse(AlertEvent.objects.filter(kind='shift_post_reopened').exists())

    def test_unpublished_work_cannot_reopen_or_deliver_queued_reopening(self):
        self.assertEqual(self.change().status_code, 200)
        self.slot.unpublished_at = timezone.now(); self.slot.save(update_fields=['unpublished_at'])
        self.assertEqual(self.reopen().status_code, 409)
        self.slot.unpublished_at = None; self.slot.save(update_fields=['unpublished_at'])
        self.assertEqual(self.reopen().status_code, 200)
        event = AlertEvent.objects.get(kind='shift_post_reopened')
        self.slot.unpublished_at = timezone.now(); self.slot.save(update_fields=['unpublished_at'])
        self.assertEqual(client_for(self.worker).get(f'/api/v1/notifications/{event.notification_id}/').status_code, 404)
        with patch('notifications.alerts.send_mail') as smtp:
            deliver_alert_email(event.pk)
        smtp.assert_not_called()

    def test_public_discovery_share_interest_and_escalation_exclude_withdrawn_post(self):
        self.shift.visibility = 'PLATFORM'; self.shift.share_token = uuid.uuid4()
        self.shift.save(update_fields=['visibility', 'share_token'])
        self.change()
        result = client_for(self.worker).get('/api/v1/public-shifts/')
        values = result.data.get('results', []) if isinstance(result.data, dict) else result.data
        self.assertNotIn(self.shift.pk, [row['id'] for row in values])
        shared = client_for(self.worker).get('/api/v1/view-shared-shift/', {'token': str(self.shift.share_token)})
        self.assertEqual(shared.status_code, 404)
        apply = client_for(self.worker).post(f'/api/v1/shifts/{self.shift.pk}/express_interest/', {}, format='json')
        self.assertEqual(apply.status_code, 404)
        from shifts.escalation import _has_open_posted_work
        self.shift.refresh_from_db()
        self.assertFalse(_has_open_posted_work(self.shift, timezone.now()))
        # Managers retain a way to find and review the withdrawn post.
        active = client_for(self.owner).get('/api/v1/shifts/active/')
        values = active.data.get('results', []) if isinstance(active.data, dict) else active.data
        self.assertIn(self.shift.pk, [row['id'] for row in values])

    def test_ordinary_delete_requires_review_and_cannot_erase_history(self):
        result = client_for(self.owner).delete(f'/api/v1/shifts/{self.shift.pk}/')
        self.assertEqual(result.status_code, 409)
        self.assertEqual(result.data['code'], 'POST_WITHDRAWAL_REQUIRES_REVIEW')
        self.assertTrue(Shift.objects.filter(pk=self.shift.pk).exists())
        self.assertFalse(ShiftPostTransition.objects.exists())

    def test_notification_storage_failure_rolls_back_post_and_intent_decisions(self):
        with patch('notifications.alerts.emit_alert_for_current_recipients', side_effect=RuntimeError('Receipt storage')):
            with self.assertRaises(RuntimeError):
                change_post(shift_id=self.shift.pk, actor=self.owner, **self.body)
        self.shift.refresh_from_db(); self.offer.refresh_from_db()
        self.assertIsNone(self.shift.withdrawn_at)
        self.assertEqual(self.offer.status, ShiftOffer.Status.PENDING)
        self.assertTrue(ShiftInterest.objects.filter(pk=self.interest.pk).exists())
        self.assertFalse(ShiftPostTransition.objects.exists())

    def test_interest_withdrawal_is_own_idempotent_and_does_not_cancel_offer(self):
        self.accept()
        url = f'/api/v1/shift-interests/{self.interest.pk}/'
        self.assertEqual(client_for(self.owner).delete(url, {'shift': self.shift.pk}).status_code, 404)
        for _ in range(2):
            self.assertEqual(client_for(self.worker).delete(url).status_code, 204)
        self.assertEqual(ShiftInterestWithdrawal.objects.count(), 1)
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        events = AlertEvent.objects.filter(kind='shift_interest_withdrawn')
        self.assertEqual(list(events.values_list('user_id', flat=True)), [self.owner.pk])
        self.assertIn(f'#{self.interest.pk}', events.get().notification.body)
        self.assertIsNone(Shift.objects.get(pk=self.shift.pk).withdrawn_at)

    def test_slot_withdrawal_notice_only_lists_dates_for_that_application(self):
        later_occurrence = self.slot.date + timedelta(days=7)
        self.slot.is_recurring = True
        self.slot.recurring_days = [(self.slot.date.weekday() + 1) % 7]
        self.slot.recurring_end_date = later_occurrence
        self.slot.save(update_fields=['is_recurring', 'recurring_days', 'recurring_end_date'])
        sibling_slot = ShiftSlot.objects.create(shift=self.shift, date=self.slot.date + timedelta(days=1),
            start_time=self.slot.start_time, end_time=self.slot.end_time, rate=self.slot.rate)
        sibling_application = ShiftInterest.objects.create(shift=self.shift, user=self.worker, slot=sibling_slot)

        response = client_for(self.worker).delete(f'/api/v1/shift-interests/{self.interest.pk}/')

        self.assertEqual(response.status_code, 204)
        notice = AlertEvent.objects.get(kind='shift_interest_withdrawn', user=self.owner).notification.body
        self.assertIn(str(self.slot.date), notice)
        self.assertIn(str(later_occurrence), notice)
        self.assertNotIn(str(sibling_slot.date), notice)
        self.assertTrue(ShiftInterest.objects.filter(pk=sibling_application.pk).exists())

    def test_whole_post_application_withdrawal_notice_still_lists_multiple_dates(self):
        self.interest.slot = None
        self.interest.save(update_fields=['slot'])
        other_slot = ShiftSlot.objects.create(shift=self.shift, date=self.slot.date + timedelta(days=1),
            start_time=self.slot.start_time, end_time=self.slot.end_time, rate=self.slot.rate)

        response = client_for(self.worker).delete(f'/api/v1/shift-interests/{self.interest.pk}/')

        self.assertEqual(response.status_code, 204)
        notice = AlertEvent.objects.get(kind='shift_interest_withdrawn', user=self.owner).notification.body
        self.assertIn(str(self.slot.date), notice)
        self.assertIn(str(other_slot.date), notice)
        self.assertIsNone(Shift.objects.get(pk=self.shift.pk).withdrawn_at)

    def test_interest_receipt_rechecks_current_manager_for_inbox_and_email(self):
        manager = make_user('PHARMACIST')
        grant = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        client_for(self.worker).delete(f'/api/v1/shift-interests/{self.interest.pk}/')
        event = AlertEvent.objects.get(kind='shift_interest_withdrawn', user=manager)
        grant.is_active = False; grant.save(update_fields=['is_active'])
        self.assertEqual(client_for(manager).get(f'/api/v1/notifications/{event.notification_id}/').status_code, 404)
        with patch('notifications.alerts.send_mail') as smtp:
            deliver_alert_email(event.pk)
        smtp.assert_not_called()
