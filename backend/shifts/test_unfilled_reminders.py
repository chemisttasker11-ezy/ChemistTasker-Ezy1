"""Owner reminder timing, existing vacancy semantics and delivery revocation."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, time, timedelta, timezone as dt_timezone
from threading import Barrier
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection
from django.test import TestCase, TransactionTestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from notifications.alerts import deliver_alert_email
from notifications.models import AlertEvent, AlertPreference, Notification
from notifications.services import _deliver_notification
from organizations.models import PharmacyAdmin
from shifts.models import Shift, ShiftInterest, ShiftOffer, ShiftSlot, ShiftSlotAssignment
from shifts.unfilled_reminders import KIND, emit_due_unfilled_reminders


class UnfilledReminderFixture:
    def setUp(self):
        super().setUp()
        self.owner, self.pharmacy = make_owner_with_pharmacy('Unfilled pharmacy')
        self.pharmacy.timezone = 'Australia/Sydney'
        self.pharmacy.save(update_fields=['timezone'])
        self.worker = make_user('PHARMACIST')
        # The reminder crosses the start of daylight saving: 48 elapsed hours.
        self.start = datetime(2026, 10, 3, 22, tzinfo=dt_timezone.utc)
        self.queue = patch('notifications.alerts.queue_alert_email').start()
        self.push = patch('notifications.alerts.deliver_created_notification').start()
        self.addCleanup(patch.stopall)

    def posting(self, **changes):
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            role_needed='PHARMACIST', employment_type='LOCUM', visibility='LOCUM_CASUAL', **changes)
        Shift.objects.filter(pk=shift.pk).update(created_at=self.start - timedelta(days=3))
        slot = ShiftSlot.objects.create(shift=shift, date=date(2026, 10, 4), start_time=time(9), end_time=time(17))
        shift.refresh_from_db()
        return shift, slot

    def run_at(self, instant):
        with patch('shifts.unfilled_reminders.timezone.now', return_value=instant):
            return emit_due_unfilled_reminders()


class UnfilledReminderContracts(UnfilledReminderFixture, TestCase):
    def test_exact_48_elapsed_hours_across_dst_and_retries_keep_posting_unchanged(self):
        shift, slot = self.posting()
        self.run_at(self.start - timedelta(hours=48, microseconds=1))
        self.assertFalse(AlertEvent.objects.exists())
        for _ in range(2):
            self.assertEqual(self.run_at(self.start - timedelta(hours=48)), 1)
        event = AlertEvent.objects.get()
        self.assertEqual((event.kind, event.user_id), (KIND, self.owner.pk))
        self.assertEqual(event.action_url, f'/dashboard/owner/shifts/{shift.pk}')
        self.assertIn('2026-10-04 from 09:00 to 17:00 (Australia/Sydney)', event.notification.body)
        self.assertIn('filled elsewhere', event.notification.body)
        self.assertEqual(Notification.objects.count(), 1)
        shift.refresh_from_db()
        self.assertEqual(shift.visibility, 'LOCUM_CASUAL')
        self.assertEqual((Shift.objects.count(), ShiftSlot.objects.count()), (1, 1))
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        self.run_at(self.start)
        self.assertEqual(AlertEvent.objects.count(), 1)

    def test_interest_and_unpaid_offer_do_not_hide_open_work_but_confirmed_and_internal_work_do(self):
        interested, _ = self.posting()
        ShiftInterest.objects.create(shift=interested, user=self.worker)
        unpaid, slot = self.posting()
        ShiftOffer.objects.create(shift=unpaid, slot=slot, user=self.worker, status='ACCEPTED_AWAITING_PAYMENT')
        confirmed, slot = self.posting()
        offer = ShiftOffer.objects.create(shift=confirmed, slot=slot, user=self.worker, status='ACCEPTED')
        ShiftSlotAssignment.objects.create(shift=confirmed, slot=slot, slot_date=slot.date,
            user=self.worker, source_offer=offer, is_rostered=True)
        self.posting(is_roster_container=True)
        self.posting(dedicated_user=self.worker)
        hidden, _ = self.posting(public_hidden_at=self.start - timedelta(days=4))
        internal, slot = self.posting()
        ShiftSlotAssignment.objects.create(shift=internal, slot=slot, slot_date=slot.date,
            user=self.worker, is_rostered=True, engagement_kind='STAFF_EMPLOYMENT')
        self.run_at(self.start - timedelta(hours=48))
        self.assertEqual(set(AlertEvent.objects.values_list('action_url', flat=True)),
            {f'/dashboard/owner/shifts/{shift.pk}' for shift in (interested, unpaid)})

    def test_partly_booked_recurring_post_reminds_only_the_unfilled_occurrence(self):
        shift, slot = self.posting()
        slot.is_recurring = True
        slot.recurring_days = [0, 1]
        slot.recurring_end_date = date(2026, 10, 5)
        slot.save(update_fields=['is_recurring', 'recurring_days', 'recurring_end_date'])
        offer = ShiftOffer.objects.create(shift=shift, slot=slot, user=self.worker, status='ACCEPTED')
        ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date,
            user=self.worker, source_offer=offer)
        self.run_at(self.start - timedelta(hours=24))
        event = AlertEvent.objects.get()
        self.assertIn(':2026-10-05:', event.event_key)
        self.assertIn('2026-10-05', event.notification.body)

    def test_late_postings_started_work_and_unpublished_slots_are_not_reminded(self):
        late, _ = self.posting()
        Shift.objects.filter(pk=late.pk).update(created_at=self.start - timedelta(hours=47))
        unpublished, slot = self.posting()
        slot.unpublished_at = self.start - timedelta(days=3)
        slot.save(update_fields=['unpublished_at'])
        self.run_at(self.start - timedelta(hours=47))
        self.run_at(self.start)
        self.assertFalse(AlertEvent.objects.exists())

    def test_optional_email_without_app_receipt_has_actionable_current_content(self):
        shift, _ = self.posting()
        AlertPreference.objects.create(user=self.owner, category='reminders', app_enabled=False, email_enabled=True)
        self.run_at(self.start - timedelta(hours=48))
        event = AlertEvent.objects.get()
        self.assertIsNone(event.notification_id)
        with patch('shifts.unfilled_reminders.timezone.now', return_value=self.start - timedelta(hours=48)), \
                patch('notifications.alerts.send_mail', return_value=1) as send:
            deliver_alert_email(event.pk)
            deliver_alert_email(event.pk)
        send.assert_called_once()
        self.assertIn('widen its audience', send.call_args.args[1])
        self.assertIn(f'/dashboard/owner/shifts/{shift.pk}', send.call_args.args[1])

    def test_both_optional_channels_can_be_disabled(self):
        self.posting()
        AlertPreference.objects.create(user=self.owner, category='reminders', app_enabled=False, email_enabled=False)
        self.run_at(self.start - timedelta(hours=48))
        event = AlertEvent.objects.get()
        self.assertIsNone(event.notification_id)
        self.assertEqual(event.email_status, 'skipped')

    def test_current_manager_scope_is_checked_again_for_inbox_email_and_push(self):
        manager = make_user('PHARMACIST')
        admin = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, admin_level='ROSTER_MANAGER')
        communication = make_user('PHARMACIST')
        PharmacyAdmin.objects.create(user=communication, pharmacy=self.pharmacy, admin_level='COMMUNICATION_MANAGER')
        self.posting()
        with patch('shifts.unfilled_reminders.timezone.now', return_value=self.start - timedelta(hours=48)):
            emit_due_unfilled_reminders()
            self.assertEqual(set(AlertEvent.objects.values_list('user_id', flat=True)), {self.owner.pk, manager.pk})
            event = AlertEvent.objects.get(user=manager)
            self.assertEqual(client_for(manager).get(f'/api/v1/alerts/{event.notification_id}/').status_code, 200)
            admin.is_active = False
            admin.save(update_fields=['is_active'])
            self.assertEqual(client_for(manager).get(f'/api/v1/alerts/{event.notification_id}/').status_code, 404)
            with patch('notifications.alerts.send_mail') as send, patch('notifications.services._broadcast') as broadcast, \
                    patch('notifications.services._send_expo_push') as push:
                deliver_alert_email(event.pk)
                _deliver_notification(event.notification)
            send.assert_not_called()
            broadcast.assert_not_called()
            push.assert_not_called()

    def test_filled_edited_or_deleted_occurrence_revokes_queued_reminder(self):
        for change in ('filled', 'edited', 'deleted'):
            with self.subTest(change=change):
                shift, slot = self.posting()
                with patch('shifts.unfilled_reminders.timezone.now', return_value=self.start - timedelta(hours=48)):
                    emit_due_unfilled_reminders()
                    event = AlertEvent.objects.get(action_url=f'/dashboard/owner/shifts/{shift.pk}')
                    if change == 'filled':
                        offer = ShiftOffer.objects.create(shift=shift, slot=slot, user=self.worker, status='ACCEPTED')
                        ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date,
                            user=self.worker, source_offer=offer)
                    elif change == 'edited':
                        ShiftSlot.objects.filter(pk=slot.pk).update(start_time=time(10))
                    else:
                        Shift.objects.filter(pk=shift.pk).delete()
                    with patch('notifications.alerts.send_mail') as send:
                        deliver_alert_email(event.pk)
                    send.assert_not_called()
                    event.refresh_from_db()
                    self.assertEqual(event.email_status, 'skipped')
                    self.assertEqual(client_for(self.owner).get(f'/api/v1/alerts/{event.notification_id}/').status_code, 404)


@skipUnless(connection.vendor == 'postgresql', 'Reminder deduplication uses PostgreSQL Shift row locks')
class UnfilledReminderConcurrencyContracts(UnfilledReminderFixture, TransactionTestCase):
    def test_two_scheduler_workers_create_one_receipt_and_queue_one_email(self):
        self.posting()
        barrier = Barrier(2)

        def run():
            close_old_connections()
            try:
                barrier.wait(timeout=10)
                return emit_due_unfilled_reminders()
            finally:
                close_old_connections()

        with patch('shifts.unfilled_reminders.timezone.now', return_value=self.start - timedelta(hours=48)), \
                ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = [future.result(timeout=20) for future in [pool.submit(run), pool.submit(run)]]
        self.assertEqual(outcomes, [1, 1])
        self.assertEqual((AlertEvent.objects.count(), Notification.objects.count()), (1, 1))
        self.queue.assert_called_once()
