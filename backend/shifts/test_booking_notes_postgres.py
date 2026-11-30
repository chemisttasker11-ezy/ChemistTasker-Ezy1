"""Actual row waits protect note identity, current authority and booking context."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Event
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, connections, transaction
from django.test import TransactionTestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_user
from notifications.models import AlertEvent
from organizations.models import PharmacyAdmin
from shifts.models import BookingInformationNote, Shift, ShiftSlot, ShiftSlotAssignment
from shifts.test_booking_notes import BookingNotesFixture


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL booking-note interleavings')
class BookingNotesPostgresTests(BookingNotesFixture, TransactionTestCase):
    def setUp(self):
        super().setUp()
        for name in ('notifications.alerts.queue_alert_email', 'notifications.alerts.deliver_created_notification'):
            patcher = patch(name); patcher.start(); self.addCleanup(patcher.stop)

    def contender(self, action, entered):
        close_old_connections()
        table = f'FROM "{Shift._meta.db_table}"'
        def gate(execute, sql, params, many, context):
            if table in sql and 'FOR UPDATE' in sql:
                entered.set()
            return execute(sql, params, many, context)
        try:
            with connection.execute_wrapper(gate):
                response = action()
                return response.status_code, response.data
        finally:
            connections.close_all()

    def while_locked(self, mutation, action=None):
        entered = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Shift.objects.select_for_update().get(pk=self.shift.pk)
                mutation()
                result = pool.submit(self.contender, action or self.add, entered)
                self.assertTrue(entered.wait(5), 'The competing write never reached its actual posting lock.')
                self.assertFalse(result.done(), 'The write bypassed the uncommitted posting context.')
            return result.result(timeout=15)

    def test_duplicate_request_after_real_row_wait_returns_one_note_and_receipt(self):
        def first():
            response = self.add()
            self.assertEqual(response.status_code, 201, response.data)
        status, data = self.while_locked(first)
        self.assertEqual(status, 200, data)
        self.assertEqual(BookingInformationNote.objects.count(), 1)
        self.assertEqual(AlertEvent.objects.filter(kind='booking_note_added').count(), 1)

    def test_changed_body_with_same_uuid_cannot_follow_first_write(self):
        def first():
            self.assertEqual(self.add().status_code, 201)
        status, data = self.while_locked(first, lambda: self.add({**self.data, 'body': 'A changed decision'}))
        self.assertEqual(status, 409, data)
        self.assertEqual(BookingInformationNote.objects.get().body, self.data['body'])

    def test_current_manager_is_rechecked_after_booking_lock_wait(self):
        manager = make_user('PHARMACIST')
        grant = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        def revoke():
            grant.is_active = False; grant.save(update_fields=['is_active'])
        status, data = self.while_locked(revoke, lambda: self.add(actor=manager))
        self.assertEqual(status, 404, data)
        self.assertFalse(BookingInformationNote.objects.exists())

    def test_new_note_cannot_use_context_changed_while_waiting(self):
        def amend():
            terms = {**self.assignment.engagement_terms_snapshot, 'agreed_booking_changes': {'version': 'new-consent'}}
            ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(engagement_terms_snapshot=terms)
        status, data = self.while_locked(amend)
        self.assertEqual(status, 409, data)
        self.assertFalse(BookingInformationNote.objects.exists())

    def test_released_booking_cannot_receive_a_note_after_row_wait(self):
        def release():
            ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(cover_released_at=timezone.now())
        status, data = self.while_locked(release)
        self.assertEqual(status, 409, data)
        self.assertFalse(BookingInformationNote.objects.exists())

    def test_deactivated_worker_cannot_receive_a_note_after_row_wait(self):
        def deactivate():
            self.worker.is_active = False; self.worker.save(update_fields=['is_active'])
        status, data = self.while_locked(deactivate)
        self.assertEqual(status, 409, data)
        self.assertFalse(BookingInformationNote.objects.exists())

    def test_one_author_request_id_cannot_create_notes_on_two_posts(self):
        other_worker = make_user('PHARMACIST')
        other_shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            role_needed='PHARMACIST', employment_type='LOCUM', visibility='LOCUM_CASUAL')
        other_slot = ShiftSlot.objects.create(shift=other_shift, date=self.slot.date + timedelta(days=1),
            start_time=self.slot.start_time, end_time=self.slot.end_time, rate='75.00')
        other = ShiftSlotAssignment.objects.create(shift=other_shift, slot=other_slot, slot_date=other_slot.date,
            user=other_worker, unit_rate='75.00', settlement_channel='INVOICE')
        url = f'/api/v1/shifts/{other_shift.pk}/booking-notes/'
        version = client_for(self.owner).get(url).data['bookings'][0]['version']
        data = {**self.data, 'assignment_id': other.pk, 'expected_booking_version': version}
        def first():
            self.assertEqual(self.add().status_code, 201)
        status, response = self.while_locked(first, lambda: client_for(self.owner).post(url, data, format='json'))
        self.assertEqual(status, 409, response)
        self.assertEqual(BookingInformationNote.objects.count(), 1)
        self.assertEqual(BookingInformationNote.objects.get().shift_id, self.shift.pk)

