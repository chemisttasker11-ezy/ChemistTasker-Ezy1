"""Versioned deployed-source notices, current workforce scope and channel safety."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from threading import Barrier
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection
from django.test import TestCase, TransactionTestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from notifications.alerts import deliver_alert_email, emit_alert
from notifications.models import AlertEvent, AlertPreference, Notification
from notifications.services import _deliver_notification
from organizations.models import PharmacyAdmin
from shifts.models import ShiftSlotAssignment
from workforce import award_rates
from workforce.award_updates import KIND, current_award_release, send_award_update_notices
from workforce.models import EmploymentEngagement
from workforce.tests.test_employment_lifecycle import EmploymentLifecycleFixture


class AwardUpdateFixture(EmploymentLifecycleFixture):
    def setUp(self):
        super().setUp()
        self.queue = patch('notifications.alerts.queue_alert_email').start()
        self.push = patch('notifications.alerts.deliver_created_notification').start()
        self.addCleanup(patch.stopall)

    def manager(self, level='ROSTER_MANAGER'):
        user = make_user('PHARMACIST')
        grant = PharmacyAdmin.objects.create(user=user, pharmacy=self.pharmacy, admin_level=level, is_active=True)
        return user, grant


class AwardUpdateContracts(AwardUpdateFixture, TestCase):
    def test_current_source_once_for_owners_and_staff_or_roster_managers_even_with_external_payroll(self):
        roster, _ = self.manager()
        staff, _ = self.manager('MANAGER')
        comms, _ = self.manager('COMMUNICATION_MANAGER')
        inactive, grant = self.manager()
        grant.is_active = False
        grant.save(update_fields=['is_active'])
        foreign = make_user('OWNER')
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(send_award_update_notices(), 1)
            self.assertEqual(send_award_update_notices(), 1)
        events = AlertEvent.objects.filter(kind=KIND)
        self.assertEqual(set(events.values_list('user_id', flat=True)), {self.owner.pk, staff.pk, roster.pk})
        self.assertFalse(events.filter(user_id__in=[comms.pk, inactive.pk, foreign.pk, self.worker.pk]).exists())
        self.assertEqual(self.queue.call_count, 3)
        self.assertEqual(self.push.call_count, 3)
        release = current_award_release()
        self.assertEqual(release['effective_from'], award_rates.AWARD_EFFECTIVE_FROM)
        for event in events.select_related('notification'):
            self.assertEqual(event.event_key, f'award-update:{self.pharmacy.pk}:{release["version"]}')
            self.assertEqual(event.action_url, f'/dashboard/workforce/settings?pharmacy_id={self.pharmacy.pk}&tab=employment')
            self.assertEqual(event.notification.payload, {'kind': KIND, 'category': 'roster', 'important': False})
            self.assertIn('import the applicable rates into your external payroll', event.notification.body)
            self.assertIn(award_rates.AWARD_EFFECTIVE_BASIS, event.notification.body)
            self.assertIn(award_rates.AWARD_SOURCE_URL, event.notification.body)

    def test_version_is_data_derived_and_a_new_deployed_rate_source_creates_one_new_receipt(self):
        original = current_award_release()
        reordered = dict(reversed(list(award_rates.PERMANENT_WEEKDAY.items())))
        with patch.object(award_rates, 'PERMANENT_WEEKDAY', reordered):
            self.assertEqual(current_award_release(), original)
        send_award_update_notices()
        first = AlertEvent.objects.get(user=self.owner, kind=KIND)
        # Test-only replacement of one source value; the production source file
        # and all authoritative current/future rates remain untouched.
        revised = deepcopy(award_rates.PERMANENT_WEEKDAY)
        revised['PHARMACIST'] = ('41.75', *revised['PHARMACIST'][1:])
        with patch.object(award_rates, 'PERMANENT_WEEKDAY', revised):
            self.assertNotEqual(current_award_release()['version'], original['version'])
            send_award_update_notices()
            send_award_update_notices()
            self.assertEqual(AlertEvent.objects.filter(kind=KIND).count(), 2)
            self.assertEqual(client_for(self.owner).get(f'/api/v1/alerts/{first.notification_id}/').status_code, 404)
            with patch('notifications.alerts.send_mail') as smtp:
                deliver_alert_email(first.pk)
            smtp.assert_not_called()
        first.refresh_from_db()
        self.assertEqual(first.email_status, 'skipped')

    def test_notice_does_not_modify_employment_terms_assignments_or_payroll_configuration(self):
        terms = self.terms()
        self.assignment()
        before_terms = EmploymentEngagement.objects.values().get(pk=terms.pk)
        before_assignment = ShiftSlotAssignment.objects.values().get(pk=self.assigned.pk)
        send_award_update_notices()
        self.assertEqual(EmploymentEngagement.objects.values().get(pk=terms.pk), before_terms)
        self.assertEqual(ShiftSlotAssignment.objects.values().get(pk=self.assigned.pk), before_assignment)
        self.pharmacy.refresh_from_db()
        self.assertFalse(self.pharmacy.use_chemisttasker_payroll)

    def test_optional_email_only_retains_source_and_review_link_without_app_receipt(self):
        AlertPreference.objects.create(user=self.owner, category='roster', app_enabled=False, email_enabled=True)
        send_award_update_notices()
        event = AlertEvent.objects.get(kind=KIND)
        self.assertIsNone(event.notification_id)
        with patch('notifications.alerts.send_mail', return_value=1) as smtp:
            deliver_alert_email(event.pk)
            deliver_alert_email(event.pk)
        smtp.assert_called_once()
        body = smtp.call_args.args[1]
        self.assertIn(award_rates.AWARD_SOURCE_URL, body)
        self.assertIn(award_rates.AWARD_REFERENCE_URL, body)
        self.assertIn(event.action_url, body)
        self.assertIn(self.pharmacy.name, body)

    def test_optional_channels_and_late_opt_out_are_honored(self):
        AlertPreference.objects.create(user=self.owner, category='roster', app_enabled=False, email_enabled=False)
        send_award_update_notices()
        event = AlertEvent.objects.get(kind=KIND)
        self.assertIsNone(event.notification_id)
        self.assertEqual(event.email_status, 'skipped')
        manager, _ = self.manager()
        send_award_update_notices()
        queued = AlertEvent.objects.get(kind=KIND, user=manager)
        AlertPreference.objects.create(user=manager, category='roster', email_enabled=False)
        with patch('notifications.alerts.send_mail') as smtp:
            deliver_alert_email(queued.pk)
        smtp.assert_not_called()
        queued.refresh_from_db()
        self.assertEqual(queued.email_status, 'skipped')

    def test_revoked_manager_cannot_refetch_mark_read_count_or_receive_queued_content(self):
        manager, grant = self.manager()
        send_award_update_notices()
        event = AlertEvent.objects.get(kind=KIND, user=manager)
        client = client_for(manager)
        self.assertEqual(client.get(f'/api/v1/alerts/{event.notification_id}/').status_code, 200)
        grant.is_active = False
        grant.save(update_fields=['is_active'])
        self.assertEqual(client.get(f'/api/v1/alerts/{event.notification_id}/').status_code, 404)
        for route in ('alerts', 'notifications'):
            listed = client.get(f'/api/v1/{route}/')
            self.assertEqual(listed.status_code, 200)
            self.assertEqual(listed.data['count'], 0)
            response = client.post(f'/api/v1/{route}/mark-read/', {'ids': [event.notification_id]}, format='json')
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual(response.data['marked'], 0)
        event.notification.refresh_from_db()
        self.assertIsNone(event.notification.read_at)
        with patch('notifications.alerts.send_mail') as smtp, patch('notifications.services._broadcast') as broadcast, \
                patch('notifications.services._send_expo_push') as push:
            deliver_alert_email(event.pk)
            _deliver_notification(event.notification)
        smtp.assert_not_called()
        broadcast.assert_not_called()
        push.assert_not_called()

    def test_forged_recipient_or_destination_is_not_authorized_by_the_public_award_source(self):
        send_award_update_notices()
        event = AlertEvent.objects.get(kind=KIND)
        foreign, _ = make_owner_with_pharmacy('Another owner')
        with self.assertRaises(ValueError):
            emit_alert(event_key=event.event_key, kind=KIND, recipient_ids=[foreign.pk])
        AlertEvent.objects.filter(pk=event.pk).update(action_url='/dashboard/workforce/settings?pharmacy_id=999&tab=employment')
        with patch('notifications.alerts.send_mail') as smtp:
            deliver_alert_email(event.pk)
        smtp.assert_not_called()
        self.assertFalse(Notification.objects.filter(user=foreign).exists())

    def test_invalid_source_and_receipt_failure_never_claim_a_release_then_retry_repairs_delivery(self):
        with patch.object(award_rates, 'AWARD_EFFECTIVE_FROM', 'not-a-date'):
            self.assertEqual(send_award_update_notices(), 0)
        self.assertFalse(AlertEvent.objects.exists())
        self.manager()
        with patch('notifications.alerts.emit_alert', side_effect=RuntimeError('Temporary receipt failure')):
            self.assertEqual(send_award_update_notices(), 0)
        self.assertFalse(AlertEvent.objects.exists())
        self.assertEqual(send_award_update_notices(), 1)
        self.assertEqual(AlertEvent.objects.filter(kind=KIND).count(), 2)


@skipUnless(connection.vendor == 'postgresql', 'Requires independent PostgreSQL row locks and commits.')
class AwardUpdateConcurrencyContracts(AwardUpdateFixture, TransactionTestCase):
    def test_two_schedulers_create_one_receipt_and_one_transport_enqueue_per_manager(self):
        self.manager('MANAGER')
        gate = Barrier(2)
        def run():
            close_old_connections()
            try:
                gate.wait(timeout=10)
                return send_award_update_notices()
            finally:
                connection.close()
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = [future.result(timeout=30) for future in [pool.submit(run) for _ in range(2)]]
        self.assertEqual(outcomes, [1, 1])
        self.assertEqual(AlertEvent.objects.filter(kind=KIND).count(), 2)
        self.assertEqual(self.queue.call_count, 2)
        self.assertEqual(self.push.call_count, 2)
