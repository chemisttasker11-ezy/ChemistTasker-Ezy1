from datetime import time, timedelta
from unittest.mock import patch

from django.db import transaction
from django.test import TestCase, override_settings
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from notifications.alerts import deliver_alert_email
from notifications.models import AlertEvent, AlertPreference, Notification
from notifications.services import notification_is_authorized
from onboarding.models import PharmacistOnboarding
from organizations.models import Chain, Pharmacy, PharmacyAdmin
from shifts.assignment import check_shift_offer_credentials
from shifts.models import Shift, ShiftSlot
from shifts.notifications import notify_worker_credentials


@override_settings(AHPRA_ENFORCEMENT_ENABLED=True,
                   CHANNEL_LAYERS={'default': {'BACKEND': 'channels.layers.InMemoryChannelLayer'}},
                   EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class GroupBookingCredentialAlertTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Receiving pharmacy')
        self.outsider, self.outside_pharmacy = make_owner_with_pharmacy('Unrelated pharmacy')
        self.worker = make_user('PHARMACIST', mobile_number='0411111111')
        self.profile = PharmacistOnboarding.objects.create(user=self.worker, verified=False)
        self.sibling = Pharmacy.objects.create(name='Home pharmacy', owner=self.pharmacy.owner)
        chain = Chain.objects.create(name='Existing group', owner=self.pharmacy.owner)
        chain.pharmacies.add(self.pharmacy, self.sibling)
        self.membership = Membership.objects.create(user=self.worker, pharmacy=self.sibling, role='PHARMACIST',
            employment_type='FULL_TIME', is_active=True, status=Membership.Status.ACCEPTED)
        self.shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner, role_needed='PHARMACIST',
            employment_type='LOCUM', visibility='OWNER_CHAIN', single_user_only=False)
        self.slot = ShiftSlot.objects.create(shift=self.shift, date=timezone.localdate() + timedelta(days=10),
            start_time=time(9), end_time=time(17), rate='65.00')
        self.queue = self.enterContext(patch('notifications.alerts.queue_alert_email'))
        self.transport = self.enterContext(patch('notifications.alerts.deliver_created_notification'))
        self.recheck = self.enterContext(patch('onboarding.verification.state.queue_public_recheck'))
        self.enterContext(patch('users.task_dispatch.async_task'))

    def offer(self):
        return client_for(self.owner).post(f'/api/v1/shifts/{self.shift.pk}/accept_user/',
            {'user_id': self.worker.pk, 'slot_id': self.slot.pk}, format='json')

    def events(self):
        return AlertEvent.objects.filter(kind='credential_problem', event_key__startswith='booking-credential:')

    def test_actual_allowed_group_offer_records_worker_and_current_pharmacy_dual_receipts_once(self):
        for user in (self.owner, self.worker):
            AlertPreference.objects.create(user=user, category='restrictions_security', app_enabled=False, email_enabled=False)
        with self.captureOnCommitCallbacks(execute=True):
            response = self.offer()
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual(response.data['worker_credentials'], {'ok': False, 'code': 'booking_onboarding_required'})
            self.assertEqual(set(self.events().values_list('user_id', flat=True)), {self.owner.pk, self.worker.pk})
            self.transport.assert_not_called()
        self.assertEqual(self.events().filter(email_status='pending', notification__isnull=False).count(), 2)
        self.assertEqual(self.transport.call_count, 2)
        self.assertEqual(self.queue.call_count, 2)
        owner_event = self.events().get(user=self.owner)
        self.assertIn(self.pharmacy.name, owner_event.notification.body)
        self.assertIn(self.worker.get_full_name(), owner_event.notification.body)
        self.assertNotIn('worker_credentials', owner_event.notification.payload)
        self.assertEqual(owner_event.action_url, '/dashboard/alerts')
        self.assertEqual(self.events().get(user=self.worker).action_url, '/onboarding/pharmacist?step=basic')
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.offer().status_code, 200)
        self.assertEqual(self.events().count(), 2)
        self.assertEqual(self.queue.call_count, 2)
        self.assertEqual(self.transport.call_count, 2)

    def test_current_reads_and_delivery_do_not_schedule_verification_or_change_booking(self):
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.offer().status_code, 200)
        self.recheck.reset_mock()
        for event in self.events():
            with self.captureOnCommitCallbacks(execute=True):
                self.assertTrue(notification_is_authorized(event.notification))
                with patch('notifications.alerts.send_mail', return_value=1) as send:
                    deliver_alert_email(event.pk)
                    deliver_alert_email(event.pk)
                send.assert_called_once()
                self.assertIn('does not itself cancel or change a booking', send.call_args.args[1])
        self.recheck.assert_not_called()
        self.assertEqual(self.shift.offers.get().status, 'PENDING')

    def test_recovery_suppresses_current_inbox_email_and_push(self):
        self.assertEqual(self.offer().status_code, 200)
        self.profile.verified = True
        self.profile.save(update_fields=['verified'])
        for event in self.events():
            self.assertFalse(notification_is_authorized(event.notification))
            self.assertEqual(client_for(event.user).get(f'/api/v1/alerts/{event.notification_id}/').status_code, 404)
            with patch('notifications.alerts.send_mail') as send:
                deliver_alert_email(event.pk)
            send.assert_not_called()
            event.refresh_from_db()
            self.assertEqual(event.email_status, 'skipped')

    def test_lost_group_membership_suppresses_old_warning_for_both_recipients(self):
        self.assertEqual(self.offer().status_code, 200)
        self.membership.is_active = False
        self.membership.save(update_fields=['is_active'])
        for event in self.events():
            self.assertFalse(notification_is_authorized(event.notification))

    def test_removed_pharmacy_manager_cannot_read_or_send_private_warning(self):
        self.assertEqual(self.offer().status_code, 200)
        event = self.events().get(user=self.owner)
        Pharmacy.objects.filter(pk=self.pharmacy.pk).update(owner=self.outside_pharmacy.owner)
        self.assertFalse(notification_is_authorized(event.notification))
        with patch('notifications.alerts.send_mail') as send:
            deliver_alert_email(event.pk)
        send.assert_not_called()
        self.assertEqual(client_for(self.outsider).get(f'/api/v1/alerts/{event.notification_id}/').status_code, 404)

    def test_manager_revocation_during_warning_selection_does_not_undo_allowed_group_offer(self):
        from composition import credential_scopes
        admin = make_user('PHARMACIST')
        assignment = PharmacyAdmin.objects.create(user=admin, pharmacy=self.pharmacy, is_active=True)
        original = credential_scopes._managers
        selections = []
        def revoke_after_selection(pharmacy):
            ids = original(pharmacy)
            if not selections:
                self.assertIn(admin.pk, ids)
                PharmacyAdmin.objects.filter(pk=assignment.pk).update(is_active=False)
            selections.append(ids)
            return ids
        with patch('composition.credential_scopes._managers', side_effect=revoke_after_selection):
            response = self.offer()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(self.shift.offers.get().status, 'PENDING')
        self.assertEqual(set(self.events().values_list('user_id', flat=True)), {self.worker.pk, self.owner.pk})

    def test_legacy_manager_warning_is_not_repeated_when_old_booking_is_retried(self):
        Notification.objects.create(user=self.owner, title='Existing notice', body='Existing warning',
            payload={'notification_kind': 'shift_worker_credentials_notice', 'shift_id': self.shift.pk,
                     'worker_id': self.worker.pk, 'worker_credentials': {'ok': False, 'code': 'booking_onboarding_required'}})
        self.assertEqual(self.offer().status_code, 200)
        self.assertEqual(set(self.events().values_list('user_id', flat=True)), {self.worker.pk})
        self.assertEqual(Notification.objects.filter(user=self.owner, title='Existing notice').count(), 1)

    def test_rollback_discards_warning_and_transport(self):
        with self.captureOnCommitCallbacks(execute=True):
            with self.assertRaisesRegex(ValueError, 'rollback'):
                with transaction.atomic():
                    self.assertEqual(self.offer().status_code, 200)
                    self.assertEqual(self.events().count(), 2)
                    raise ValueError('rollback')
        self.assertFalse(self.events().exists())
        self.queue.assert_not_called()
        self.transport.assert_not_called()

    def test_public_booking_refusal_does_not_turn_into_warning_or_booking(self):
        self.shift.visibility = 'PLATFORM'
        self.shift.save(update_fields=['visibility'])
        response = self.offer()
        self.assertEqual((response.status_code, response.data['code']), (403, 'candidate_ahpra_ineligible'))
        self.assertFalse(self.events().exists())
        self.assertFalse(self.shift.offers.exists())

    def test_existing_direct_employee_exception_does_not_grow_a_warning(self):
        Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role='PHARMACIST',
            employment_type='FULL_TIME', is_active=True, status=Membership.Status.ACCEPTED)
        credentials = check_shift_offer_credentials(self.worker, self.shift, schedule_recheck=False)
        self.assertIsNone(credentials)
        notify_worker_credentials(self.shift, self.worker, credentials)
        self.assertFalse(self.events().exists())

    def test_recovered_worker_does_not_receive_stale_callback_and_code_is_not_trusted(self):
        self.profile.verified = True
        self.profile.save(update_fields=['verified'])
        notify_worker_credentials(self.shift, self.worker, {'ok': False, 'code': 'booking_onboarding_required'})
        self.assertFalse(self.events().exists())
