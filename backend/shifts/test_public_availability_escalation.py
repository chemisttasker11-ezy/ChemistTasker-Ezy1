"""GM-11: public widening delivers only a current matched, opted-in opportunity."""
from datetime import time, timedelta
from unittest import mock

from django.conf import settings
from django.core import mail
from django.db import transaction
from django.test import TestCase, override_settings
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from notifications.alerts import deliver_alert_email
from notifications.models import AlertEvent
from onboarding.models import PharmacistOnboarding
from organizations.proprietor_test_support import verified_publication_proprietor
from shifts.announcements import announce_availability_matches
from shifts.escalation import allowed_tiers, auto_escalate_due_shifts, escalate_shift
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment
from talent.models import UserAvailability

KIND = 'public_shift_availability_match'
TASK = 'shifts.tasks.process_due_audience_escalations'


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend', CELERY_TASK_ALWAYS_EAGER=False)
class PublicAvailabilityEscalationTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Synthetic hidden pharmacy')
        verified_publication_proprietor(self.pharmacy, self.owner)
        self.pharmacy.state = 'NSW'
        self.pharmacy.street_address = 'Synthetic hidden street'
        self.pharmacy.abn_verified = True
        self.pharmacy.save(update_fields=['state', 'street_address', 'abn_verified'])
        self.now = timezone.now()
        self.day = timezone.localdate() + timedelta(days=14)
        self.worker, self.availability = self.available_worker()
        mail.get_connection()

    def available_worker(self, *, notify=True, state='NSW', role='PHARMACIST'):
        worker = make_user(role)
        if role == 'PHARMACIST':
            PharmacistOnboarding.objects.create(user=worker, open_to_travel=True, travel_states=[state])
        row = UserAvailability.objects.create(user=worker, date=self.day,
            start_time=time(8), end_time=time(18), notify_new_shifts=notify)
        return worker, row

    def shift(self, **kwargs):
        options = {'visibility': 'LOCUM_CASUAL', 'escalate_to_platform': self.now - timedelta(minutes=1),
                   'post_anonymously': True, **kwargs}
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            role_needed='PHARMACIST', employment_type='LOCUM', **options)
        ShiftSlot.objects.create(shift=shift, date=self.day, start_time=time(9), end_time=time(17))
        return shift

    def manual(self, shift, **kwargs):
        return escalate_shift(shift, allowed_tiers=allowed_tiers(self.pharmacy),
                           actor=self.owner, target_visibility='PLATFORM', **kwargs)

    def events(self, shift):
        return AlertEvent.objects.filter(kind=KIND, event_key=f'public-shift-match:{shift.pk}')

    def test_manual_widening_notifies_matched_opted_worker_only_and_no_late_direct_duplicate(self):
        self.available_worker(notify=False)
        self.available_worker(state='WA')
        self.available_worker(role='OTHER_STAFF')
        shift = self.shift()
        with mock.patch('notifications.alerts.queue_alert_email'), mock.patch('notifications.alerts.deliver_created_notification') as notify_app, \
                mock.patch('shifts.announcements.async_task') as direct, self.captureOnCommitCallbacks(execute=True):
            self.manual(shift)
            announce_availability_matches(shift)  # Stale direct-post callback still observes the original private tier.
        self.assertEqual(list(self.events(shift).values_list('user_id', flat=True)), [self.worker.pk])
        direct.assert_not_called()
        event = self.events(shift).get()
        self.assertEqual(event.email_status, 'pending')
        notify_app.assert_not_called()
        self.assertIsNone(event.notification_id)
        deliver_alert_email(event.pk)
        deliver_alert_email(event.pk)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [self.worker.email])
        self.assertNotIn('Synthetic hidden pharmacy', mail.outbox[0].body)
        self.assertNotIn('Synthetic hidden street', mail.outbox[0].body)
        self.assertIn('/dashboard/pharmacist/shifts/', mail.outbox[0].body)

    def test_periodic_task_without_requests_respects_owner_due_time_and_is_repeat_safe(self):
        shift = self.shift()
        future = self.shift(escalate_to_platform=self.now + timedelta(hours=1))
        from core.celery import app
        app.loader.import_default_modules()
        entry = settings.CELERY_BEAT_SCHEDULE['shift-audience-escalations-every-five-minutes']
        self.assertEqual((entry['task'], entry['schedule'], entry['options']['queue']), (TASK, 300.0, 'notifications'))
        from shifts import tasks
        with mock.patch.object(tasks.timezone, 'now', return_value=self.now):
            for attempt in (1, 2):
                with self.subTest(attempt=attempt):
                    app.tasks[TASK].run()
                    # Assert after each task run, with no request-driven fallback.
                    shift.refresh_from_db()
                    future.refresh_from_db()
                    self.assertEqual(shift.visibility, 'PLATFORM')
                    self.assertEqual(future.visibility, 'LOCUM_CASUAL')
                    self.assertEqual(self.events(shift).count(), 1)
                    self.assertFalse(self.events(future).exists())

    def test_direct_public_post_keeps_existing_callback_without_escalation_receipt(self):
        shift = self.shift(visibility='PLATFORM')
        with mock.patch('shifts.announcements.async_task') as direct:
            announce_availability_matches(shift)
        direct.assert_called_once()
        auto_escalate_due_shifts(self.now)
        self.assertFalse(self.events(shift).exists())

    def test_owner_public_edit_records_same_single_email_receipt(self):
        shift = self.shift(escalate_to_platform=None)
        client = client_for(self.owner)
        url = f'/api/v1/shifts/{shift.pk}/'
        changed = client.patch(url, {'visibility': 'PLATFORM'}, format='json')
        self.assertEqual(changed.status_code, 200, changed.data)
        self.assertEqual(self.events(shift).get().user_id, self.worker.pk)
        repeated = client.patch(url, {'visibility': 'PLATFORM'}, format='json')
        self.assertEqual(repeated.status_code, 200, repeated.data)
        self.assertEqual(self.events(shift).count(), 1)

    def test_filled_private_and_draft_work_do_not_widen_or_notify(self):
        filled = self.shift()
        slot = filled.slots.get()
        ShiftSlotAssignment.objects.create(shift=filled, slot=slot, slot_date=slot.date, user=self.worker)
        draft = self.shift()
        draft.slots.update(unpublished_at=self.now)
        moderated = self.shift(public_hidden_at=self.now)
        dedicated = self.shift(dedicated_user=self.worker)
        nonpublic = self.shift(visibility='FULL_PART_TIME', escalate_to_platform=None,
                               escalate_to_locum_casual=self.now - timedelta(minutes=1))
        auto_escalate_due_shifts(self.now)
        for shift in (filled, draft, moderated, dedicated, nonpublic):
            shift.refresh_from_db()
            self.assertEqual(shift.visibility, 'LOCUM_CASUAL')
            self.assertFalse(self.events(shift).exists())

    def test_rollback_and_repost_override_create_no_generic_notice(self):
        shift = self.shift()
        with self.assertRaisesMessage(RuntimeError, 'rollback'), transaction.atomic():
            self.manual(shift)
            raise RuntimeError('rollback')
        shift.refresh_from_db()
        self.assertEqual(shift.visibility, 'LOCUM_CASUAL')
        self.assertFalse(self.events(shift).exists())
        self.manual(shift, notify_public_matches=False)
        shift.refresh_from_db()
        self.assertEqual(shift.visibility, 'PLATFORM')
        self.assertFalse(self.events(shift).exists())

    def test_opt_out_after_receipt_prevents_email_dispatch(self):
        shift = self.shift()
        self.manual(shift)
        event = self.events(shift).get()
        self.availability.notify_new_shifts = False
        self.availability.save(update_fields=['notify_new_shifts'])
        deliver_alert_email(event.pk)
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'skipped')
        self.assertEqual(len(mail.outbox), 0)
