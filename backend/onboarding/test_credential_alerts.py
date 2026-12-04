from datetime import timedelta
from unittest.mock import patch

from django.db import transaction
from django.test import TestCase, override_settings
from django.utils import timezone

from client_profile.characterization_support import client_for, make_assignment, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from notifications.alerts import deliver_alert_email
from notifications.models import AlertEvent, AlertPreference
from notifications.services import authorized_notifications, notification_is_authorized
from onboarding.credential_alerts import record_credential_problem
from onboarding.test_ahpra_desktop import NUMBER, TEST_CACHES, check_fixture, profile_fixture, result
from onboarding.verification.desktop import apply_ahpra_result
from onboarding.verification.state import ahpra_state
from organizations.models import Pharmacy, PharmacyAdmin
from shifts.models import ShiftSlotAssignment


@override_settings(AHPRA_SOURCE='desktop', AHPRA_ENFORCEMENT_ENABLED=True, CACHES=TEST_CACHES,
                   CHANNEL_LAYERS={'default': {'BACKEND': 'channels.layers.InMemoryChannelLayer'}},
                   EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend', ADMINS=[])
class CredentialAlertTests(TestCase):
    def setUp(self):
        self.profile = profile_fixture()
        self.worker = self.profile.user
        self.owner, self.pharmacy = make_owner_with_pharmacy()
        self.other_owner, self.other_pharmacy = make_owner_with_pharmacy()
        self.queue = self.enterContext(patch('notifications.alerts.queue_alert_email'))
        self.transport = self.enterContext(patch('notifications.alerts.deliver_created_notification'))
        self.legacy = self.enterContext(patch('users.task_dispatch.async_task'))
        self.enterContext(patch('onboarding.verification.state.close_chat_sockets'))
        self.finish()

    def finish(self, outcome='found', **register):
        check = check_fixture(self.profile)
        self.assertTrue(apply_ahpra_result(check, result(check.pk, outcome, **register)))
        self.profile.refresh_from_db()
        return check

    def booking(self):
        return make_assignment(self.pharmacy, self.owner, self.worker, timezone.localdate() + timedelta(days=2))

    def notices(self):
        return AlertEvent.objects.filter(kind='credential_problem')

    def member(self):
        return Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role='PHARMACIST',
            is_active=True, status=Membership.Status.ACCEPTED, employment_type='FULL_TIME')

    def test_lapse_retains_booking_and_records_worker_plus_only_affected_pharmacy_dual_channels(self):
        _shift, _slot, assignment = self.booking()
        for user in (self.worker, self.owner):
            AlertPreference.objects.create(user=user, category='restrictions_security', app_enabled=False, email_enabled=False)
        with self.captureOnCommitCallbacks(execute=True):
            check = self.finish('not_found')
            self.assertTrue(ShiftSlotAssignment.objects.filter(pk=assignment.pk).exists())
            self.assertEqual(set(self.notices().values_list('user_id', flat=True)), {self.worker.pk, self.owner.pk})
            self.transport.assert_not_called()
        self.assertEqual(self.notices().filter(email_status='pending', notification__isnull=False).count(), 2)
        self.assertEqual(self.queue.call_count, 2)
        self.assertEqual(self.transport.call_count, 2)
        self.legacy.assert_not_called()
        owner_notice = self.notices().get(user=self.owner)
        self.assertIn('Jane Doe', owner_notice.notification.body)
        self.assertIn(self.pharmacy.name, owner_notice.notification.body)
        self.assertNotIn(NUMBER, owner_notice.notification.body)
        self.assertNotIn(NUMBER, str(owner_notice.notification.payload))
        self.assertFalse(self.notices().filter(user=self.other_owner).exists())
        self.assertIn(f'credential:{check.pk}:not_found:booking:{self.pharmacy.pk}', owner_notice.event_key)

    def test_duplicate_result_and_same_state_recheck_do_not_repeat_problem_notices(self):
        self.member()
        check = self.finish(registration_status='Suspended')
        self.assertFalse(apply_ahpra_result(check, result(check.pk, registration_status='Suspended')))
        record_credential_problem(self.profile, ahpra_state(self.profile))
        self.finish(registration_status='Suspended')
        self.assertEqual(self.notices().count(), 2)

    def test_pharmacy_with_booking_and_membership_receives_one_problem_notice(self):
        self.member()
        self.booking()
        with self.captureOnCommitCallbacks(execute=True):
            self.finish(registration_status='Suspended')
        self.assertEqual(self.notices().filter(user=self.owner).count(), 1)
        self.assertEqual(self.notices().filter(user=self.worker).count(), 1)
        self.legacy.assert_not_called()

    def test_problem_is_not_sent_to_pending_or_inactive_team_memberships(self):
        for active, status in [(False, Membership.Status.ACCEPTED), (True, Membership.Status.PENDING)]:
            with self.subTest(active=active, status=status):
                membership = self.member()
                Membership.objects.filter(pk=membership.pk).update(is_active=active, status=status)
                self.finish(registration_status='Suspended')
                self.assertFalse(self.notices().filter(user=self.owner).exists())
                membership.delete()
                self.finish()

    def test_worker_can_read_new_inbox_while_ahpra_frozen_but_other_account_cannot(self):
        self.finish(registration_status='Suspended')
        event = self.notices().get(user=self.worker)
        client = client_for(self.worker)
        self.assertEqual(client.get('/api/v1/alerts/').status_code, 200)
        self.assertEqual(client.get(f'/api/v1/alerts/{event.notification_id}/').status_code, 200)
        self.assertEqual(client.post('/api/v1/alerts/mark-read/', {'ids': [event.notification_id]}, format='json').status_code, 200)
        self.assertEqual(client_for(self.other_owner).get(f'/api/v1/alerts/{event.notification_id}/').status_code, 404)

    def test_departed_manager_is_suppressed_from_inbox_email_and_push(self):
        self.member()
        self.finish('not_found')
        event = self.notices().get(user=self.owner)
        Pharmacy.objects.filter(pk=self.pharmacy.pk).update(owner=self.other_pharmacy.owner)
        self.assertFalse(notification_is_authorized(event.notification))
        self.assertFalse(authorized_notifications(self.owner.pk).filter(pk=event.notification_id).exists())
        with patch('notifications.alerts.send_mail') as send:
            deliver_alert_email(event.pk)
        send.assert_not_called()
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'skipped')

    def test_manager_revocation_between_selection_and_content_does_not_undo_verified_problem(self):
        from composition import credential_scopes
        self.member()
        admin = make_user('PHARMACIST')
        assignment = PharmacyAdmin.objects.create(user=admin, pharmacy=self.pharmacy, is_active=True)
        original = credential_scopes.affected_pharmacies
        def revoke_after_selection(worker_id, booking_pharmacy_ids):
            scopes = original(worker_id, booking_pharmacy_ids)
            self.assertIn(admin.pk, scopes[0]['recipient_ids'])
            PharmacyAdmin.objects.filter(pk=assignment.pk).update(is_active=False)
            return scopes
        with patch('composition.credential_scopes.affected_pharmacies', side_effect=revoke_after_selection):
            self.finish('not_found')
        self.profile.refresh_from_db()
        self.assertEqual(ahpra_state(self.profile)['state'], 'not_found')
        self.assertEqual(set(self.notices().values_list('user_id', flat=True)), {self.worker.pk, self.owner.pk})
        self.assertTrue(notification_is_authorized(self.notices().get(user=self.owner).notification))

    def test_real_receipt_persistence_failure_still_rolls_back_the_verification_transition(self):
        with patch('notifications.alerts.AlertEvent.objects.get_or_create', side_effect=RuntimeError('receipt unavailable')):
            with self.assertRaisesRegex(RuntimeError, 'receipt unavailable'):
                self.finish('not_found')
        self.profile.refresh_from_db()
        self.assertEqual(ahpra_state(self.profile)['state'], 'ok')
        self.assertFalse(self.notices().exists())

    def test_departed_team_member_removes_team_only_notice_from_pharmacy(self):
        membership = self.member()
        self.finish('not_found')
        event = self.notices().get(user=self.owner)
        Membership.objects.filter(pk=membership.pk).update(is_active=False)
        self.assertFalse(notification_is_authorized(event.notification))
        self.assertTrue(notification_is_authorized(self.notices().get(user=self.worker).notification))

    def test_recovery_and_registration_number_change_suppress_old_notices(self):
        self.member()
        self.finish('not_found')
        events = list(self.notices())
        self.finish()
        for event in events:
            self.assertFalse(notification_is_authorized(event.notification))
        self.finish('not_found')
        current = self.notices().order_by('-pk').first()
        self.profile.ahpra_number = 'PHA0007654321'
        self.profile.save(update_fields=['ahpra_number'])
        self.assertFalse(notification_is_authorized(current.notification))

    def test_email_uses_current_address_and_uncertain_smtp_is_never_automatically_repeated(self):
        self.finish('not_found')
        event = self.notices().get(user=self.worker)
        self.worker.email = 'changed@example.test'
        self.worker.save(update_fields=['email'])
        with patch('notifications.alerts.send_mail', side_effect=RuntimeError('SMTP accepted then disconnected')) as send:
            deliver_alert_email(event.pk)
            deliver_alert_email(event.pk)
        send.assert_called_once()
        self.assertEqual(send.call_args.args[3], ['changed@example.test'])
        self.assertNotIn(NUMBER, send.call_args.args[1])
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'uncertain')

    def test_temporary_authorization_failure_can_retry_before_provider(self):
        self.finish('not_found')
        event = self.notices().get(user=self.worker)
        with patch('notifications.alerts.authorize_alert_delivery', side_effect=RuntimeError('database busy')):
            deliver_alert_email(event.pk)
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'pending')
        with patch('notifications.alerts.send_mail', return_value=1) as send:
            deliver_alert_email(event.pk)
        send.assert_called_once()

    def test_rollback_removes_check_state_and_problem_receipts_without_transport(self):
        self.member()
        with self.captureOnCommitCallbacks(execute=True):
            with self.assertRaisesRegex(ValueError, 'rollback'):
                with transaction.atomic():
                    self.finish('not_found')
                    self.assertEqual(self.notices().count(), 2)
                    raise ValueError('rollback')
        self.assertFalse(self.notices().exists())
        self.transport.assert_not_called()
        self.queue.assert_not_called()

    def test_name_mismatch_stays_in_existing_review_without_an_adverse_credential_notice(self):
        _shift, _slot, assignment = self.booking()
        self.finish(name='Different Person')
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=assignment.pk).exists())
        self.assertEqual(ahpra_state(self.profile)['state'], 'review')
        self.assertFalse(self.notices().exists())

    @override_settings(AHPRA_ENFORCEMENT_ENABLED=False)
    def test_enforcement_hold_does_not_activate_problem_notices(self):
        self.member()
        self.finish(registration_status='Suspended')
        self.assertFalse(self.notices().exists())
