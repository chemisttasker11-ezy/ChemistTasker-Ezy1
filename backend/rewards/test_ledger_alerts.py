from unittest.mock import patch

from django.db import transaction
from django.test import TestCase, override_settings

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from notifications.alerts import deliver_alert_email
from notifications.models import AlertEvent, AlertPreference, Notification
from notifications.services import notification_is_authorized
from rewards.alerts import record_pill_movement
from rewards.models import PillLedgerEntry
from rewards.services import (_create_ledger_entry, award_referral_event, create_friend_referral,
                              spend_pills_for_shift_post)
from shifts.models import Shift


@override_settings(CHANNEL_LAYERS={'default': {'BACKEND': 'channels.layers.InMemoryChannelLayer'}})
class PillLedgerAlertTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy()
        self.queue = self.enterContext(patch('notifications.alerts.queue_alert_email'))
        self.transport = self.enterContext(patch('notifications.alerts.deliver_created_notification'))
        self.legacy = self.enterContext(patch('users.tasks.send_async_email'))

    def fund(self, amount=600, key='fund'):
        return _create_ledger_entry(user=self.owner, rule=None, entry_type='ADJUSTMENT', source='MANUAL',
            amount=amount, idempotency_key=key)

    def event(self, ledger):
        return AlertEvent.objects.get(user=self.owner, event_key=f'pills:{ledger.pk}')

    def test_actual_referral_award_records_one_app_receipt_without_duplicate_legacy_email(self):
        referral = create_friend_referral(referrer=self.owner)
        with self.captureOnCommitCallbacks(execute=True):
            ledger = award_referral_event(referral)
            award_referral_event(referral)
            record_pill_movement(ledger)
        event = self.event(ledger)
        self.assertEqual(event.kind, 'pill_balance_changed')
        self.assertEqual(event.email_status, 'skipped')
        self.assertEqual(event.notification.action_url, '/dashboard/rewards/pills')
        self.assertIn(f'{ledger.delta} Pills added', event.notification.body)
        self.assertIn(f'{ledger.balance_after} Pills', event.notification.body)
        self.assertEqual(Notification.objects.filter(user=self.owner).count(), 1)
        self.transport.assert_called_once()
        self.queue.assert_not_called()
        self.legacy.assert_not_called()

    def test_actual_spend_and_replay_share_one_receipt_even_with_optional_channels_disabled(self):
        self.fund()
        AlertPreference.objects.create(user=self.owner, category='rewards', app_enabled=False, email_enabled=False)
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST')
        ledger = spend_pills_for_shift_post(user=self.owner, shift=shift)
        repeat = spend_pills_for_shift_post(user=self.owner, shift=shift)
        self.assertEqual(repeat.pk, ledger.pk)
        self.assertEqual(AlertEvent.objects.filter(event_key=f'pills:{ledger.pk}').count(), 1)
        self.assertIn('200 Pills spent', self.event(ledger).notification.body)
        self.assertEqual(self.event(ledger).email_status, 'skipped')

    def test_failed_spend_does_not_claim_a_balance_movement(self):
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST')
        with self.assertRaisesRegex(ValueError, 'Insufficient'):
            spend_pills_for_shift_post(user=self.owner, shift=shift)
        self.assertFalse(PillLedgerEntry.objects.exists())
        self.assertFalse(AlertEvent.objects.exists())

    def test_rollback_removes_ledger_and_receipt_and_never_delivers(self):
        with self.captureOnCommitCallbacks(execute=True):
            with self.assertRaisesRegex(ValueError, 'rollback'):
                with transaction.atomic():
                    ledger = self.fund()
                    self.assertTrue(AlertEvent.objects.filter(event_key=f'pills:{ledger.pk}').exists())
                    self.transport.assert_not_called()
                    raise ValueError('rollback')
        self.assertFalse(PillLedgerEntry.objects.exists())
        self.assertFalse(AlertEvent.objects.exists())
        self.transport.assert_not_called()

    def test_direct_manual_adjustment_uses_same_ledger_receiver(self):
        ledger = PillLedgerEntry.objects.create(user=self.owner, entry_type='ADJUSTMENT', source='MANUAL',
            delta=30, balance_after=30, idempotency_key='operator-adjustment')
        self.assertIn('+30', self.event(ledger).notification.body)
        self.assertEqual(self.event(ledger).email_status, 'skipped')

    def test_receipt_rechecks_ownership_and_does_not_send_a_legacy_pending_email(self):
        ledger = self.fund()
        event = self.event(ledger)
        event.email_status = 'pending'
        event.save(update_fields=['email_status'])
        with patch('notifications.alerts.send_mail') as send:
            deliver_alert_email(event.pk)
        send.assert_not_called()
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'skipped')
        self.assertTrue(notification_is_authorized(event.notification))
        outsider = make_user('PHARMACIST')
        self.assertEqual(client_for(outsider).get(f'/api/v1/alerts/{event.notification_id}/').status_code, 404)
        PillLedgerEntry.objects.filter(pk=ledger.pk).update(user=outsider)
        self.assertFalse(notification_is_authorized(event.notification))
        self.assertEqual(client_for(self.owner).get(f'/api/v1/alerts/{event.notification_id}/').status_code, 404)

    def test_tampered_destination_and_deactivated_account_cannot_receive_push(self):
        event = self.event(self.fund())
        event.action_url = '/dashboard/otherstaff/onboarding'
        event.save(update_fields=['action_url'])
        self.assertFalse(notification_is_authorized(event.notification))
        event.action_url = event.notification.action_url
        event.save(update_fields=['action_url'])
        self.owner.is_active = False
        self.owner.save(update_fields=['is_active'])
        self.assertFalse(notification_is_authorized(event.notification))
