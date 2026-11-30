"""Manager withdrawal retains its exact worker reason without cancelling booked work."""
from unittest.mock import patch

from django.db import transaction
from django.test import TestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from notifications.alerts import deliver_alert_email, emit_alert
from notifications.models import AlertEvent, AlertPreference, Notification
from organizations.models import PharmacyAdmin
from shifts import test_agreements as fixtures
from shifts.models import ShiftOffer, ShiftOfferWithdrawal
from shifts.offer_withdrawals import withdraw_posted_offer
from shifts.test_shift_actions_contract import confirm_free_booking


class OfferWithdrawalTests(fixtures.AgreementFixture, TestCase):
    def setUp(self):
        super().setUp()
        self.withdraw_url = f'/api/v1/shift-offers/{self.offer.pk}/withdraw/'
        self.list_url = f'/api/v1/shifts/{self.shift.pk}/withdrawable-offers/'
        self.reason = 'The roster changed. Thank you for considering these dates.'

    def withdraw(self, actor=None, reason=None):
        return client_for(actor or self.owner).post(self.withdraw_url, {
            'reason': self.reason if reason is None else reason,
        }, format='json')

    def receipt(self):
        return AlertEvent.objects.get(kind='offer_withdrawn')

    def test_pending_reason_is_audited_and_received_only_by_its_worker(self):
        self.shift.post_anonymously = True
        self.shift.save(update_fields=['post_anonymously'])
        response = self.withdraw()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response['Cache-Control'], 'private, no-store')
        row = ShiftOfferWithdrawal.objects.get()
        self.assertEqual((row.actor_id, row.worker_id, row.pharmacy_reference),
                         (self.owner.pk, self.worker.pk, self.pharmacy.pk))
        self.assertEqual(row.reason, self.reason)
        event = self.receipt()
        self.assertEqual(event.user_id, self.worker.pk)
        self.assertEqual(event.notification.body.count(self.reason), 1)
        for private in (self.pharmacy.name, self.pharmacy.street_address, self.owner.email):
            self.assertNotIn(private, event.notification.body)
        with patch('notifications.alerts.send_mail', return_value=1) as smtp:
            deliver_alert_email(event.pk)
        self.assertEqual(smtp.call_args.args[3], [self.worker.email])
        self.assertIn(self.reason, smtp.call_args.args[1])
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.DECLINED)
        self.assertEqual(list(Notification.objects.values_list('user_id', flat=True)), [self.worker.pk])

    def test_same_reason_replay_is_stable_and_different_reason_cannot_replace_it(self):
        first = self.withdraw()
        replay = self.withdraw(reason=f'  {self.reason}  ')
        self.assertEqual(replay.data, first.data)
        changed = self.withdraw(reason='Another reason must not rewrite the first decision.')
        self.assertEqual(changed.status_code, 409)
        self.assertEqual(ShiftOfferWithdrawal.objects.count(), 1)
        self.assertEqual(AlertEvent.objects.filter(kind='offer_withdrawn').count(), 1)
        self.assertEqual(ShiftOfferWithdrawal.objects.get().reason, self.reason)

    def test_current_manager_authority_includes_worker_persona_but_excludes_communications(self):
        manager = make_user('PHARMACIST')
        grant = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
                                             admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        self.assertEqual(client_for(manager).get(self.list_url).status_code, 200)
        foreign, _ = make_owner_with_pharmacy('Foreign')
        comms = make_user('OWNER')
        PharmacyAdmin.objects.create(user=comms, pharmacy=self.pharmacy, is_active=True,
                                     admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)
        for actor in (self.worker, foreign, comms):
            self.assertEqual(client_for(actor).get(self.list_url).status_code, 404)
            self.assertEqual(self.withdraw(actor).status_code, 404)
        self.assertEqual(self.withdraw(manager).status_code, 200)
        grant.is_active = False
        grant.save(update_fields=['is_active'])
        self.assertEqual(self.withdraw(manager).status_code, 404)
        self.assertEqual(client_for(manager).get(self.list_url).status_code, 404)

    def test_required_reason_validation_writes_no_state_or_notice(self):
        for body in ({}, {'reason': None}, {'reason': []}, {'reason': '  '}, {'reason': 'x' * 2001}, {'reason': 'invalid\x00text'}):
            result = client_for(self.owner).post(self.withdraw_url, body, format='json')
            self.assertEqual(result.status_code, 400, result.data)
        self.assertFalse(ShiftOfferWithdrawal.objects.exists())
        self.assertFalse(AlertEvent.objects.exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.PENDING)

    def test_stale_deactivated_actor_cannot_create_or_replay_a_withdrawal(self):
        type(self.owner).objects.filter(pk=self.owner.pk).update(is_active=False)
        self.assertTrue(self.owner.is_active, 'This test must keep the authenticated actor object stale.')
        self.assertEqual(self.withdraw().status_code, 403)
        self.assertFalse(ShiftOfferWithdrawal.objects.exists())
        type(self.owner).objects.filter(pk=self.owner.pk).update(is_active=True)
        self.assertEqual(self.withdraw().status_code, 200)
        type(self.owner).objects.filter(pk=self.owner.pk).update(is_active=False)
        self.assertEqual(self.withdraw().status_code, 403)
        self.assertEqual(ShiftOfferWithdrawal.objects.count(), 1)

    def test_accepted_unpaid_offer_can_be_withdrawn_and_release_requested_after_commit(self):
        self.accept()
        with patch('shifts.events.unpaid_offer_cancelled.send') as release:
            with self.captureOnCommitCallbacks(execute=True), patch('notifications.alerts.queue_alert_email'), \
                    patch('notifications.services.deliver_created_notification'):
                response = self.withdraw()
                release.assert_not_called()
            release.assert_called_once_with(sender=ShiftOffer, shift_id=self.shift.pk, offer_id=self.offer.pk)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(self.offer.slot_assignments.exists())
        self.shift.refresh_from_db()
        self.assertEqual(self.shift.payment_status, 'NOT_REQUIRED')

    def test_confirmed_offer_and_internal_roster_cannot_be_withdrawn(self):
        self.accept()
        confirmed = confirm_free_booking(self.owner, self.offer)
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        self.assertEqual(self.withdraw().status_code, 400)
        self.assertTrue(self.offer.slot_assignments.exists())
        self.assertFalse(ShiftOfferWithdrawal.objects.exists())
        self.assertEqual(client_for(self.owner).get(self.list_url).data, [])
        self.offer.status = ShiftOffer.Status.PENDING
        self.offer.save(update_fields=['status'])
        self.shift.is_roster_container = True
        self.shift.save(update_fields=['is_roster_container'])
        self.assertEqual(self.withdraw().status_code, 400)

    def test_rollback_and_receipt_failure_preserve_pending_offer(self):
        with self.assertRaises(RuntimeError), transaction.atomic():
            withdraw_posted_offer(offer=self.offer, actor=self.owner, reason=self.reason)
            raise RuntimeError('Rollback')
        with patch('shifts.events.booking_alert.send', side_effect=RuntimeError('Receipt unavailable')):
            with self.assertRaises(RuntimeError):
                withdraw_posted_offer(offer=self.offer, actor=self.owner, reason=self.reason)
        self.assertFalse(ShiftOfferWithdrawal.objects.exists())
        self.assertFalse(AlertEvent.objects.exists())
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, ShiftOffer.Status.PENDING)

    def test_email_reason_survives_app_opt_out_and_later_unfilled_post_deletion(self):
        AlertPreference.objects.create(user=self.worker, category='offers', app_enabled=False, email_enabled=True)
        self.assertEqual(self.withdraw().status_code, 200)
        event = self.receipt()
        self.assertIsNone(event.notification_id)
        self.shift.delete()
        row = ShiftOfferWithdrawal.objects.get()
        self.assertIsNone(row.offer_id)
        self.assertEqual(row.reason, self.reason)
        with patch('notifications.alerts.send_mail', return_value=1) as smtp:
            deliver_alert_email(event.pk)
        self.assertIn(self.reason, smtp.call_args.args[1])

    def test_wrong_recipient_and_missing_content_policy_fail_closed(self):
        self.withdraw()
        event = self.receipt()
        other = make_user('PHARMACIST')
        with self.assertRaises(ValueError):
            emit_alert(event_key=event.event_key, kind='offer_withdrawn', recipient_ids=[other.pk])
        forged = AlertEvent.objects.create(user=other, kind='offer_withdrawn', event_key=event.event_key,
                                           email_status='pending')
        with patch('notifications.alerts.send_mail') as smtp:
            deliver_alert_email(forged.pk)
            with patch.dict('notifications.content_port._providers', {}, clear=True):
                deliver_alert_email(event.pk)
        smtp.assert_not_called()
        self.assertFalse(Notification.objects.filter(user=other).exists())

    def test_dispatch_honors_changed_preferences_and_content_preparation_retry(self):
        self.withdraw()
        event = self.receipt()
        with patch('shifts.offer_withdrawals.withdrawal_alert_content', side_effect=RuntimeError('Temporary read error')), \
                patch('notifications.alerts.send_mail') as smtp:
            deliver_alert_email(event.pk)
        smtp.assert_not_called()
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'pending')
        AlertPreference.objects.create(user=self.worker, category='offers', email_enabled=False)
        with patch('notifications.alerts.send_mail') as smtp:
            deliver_alert_email(event.pk)
        smtp.assert_not_called()
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'skipped')
