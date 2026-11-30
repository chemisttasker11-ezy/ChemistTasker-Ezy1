"""Recorded owner notes stay private and do not amend accepted booking terms."""
from copy import deepcopy
from datetime import time
import uuid
from unittest.mock import patch

from django.core.exceptions import ValidationError as ModelValidationError
from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from notifications.alerts import deliver_alert_email, emit_alert
from notifications.models import AlertEvent, AlertPreference
from organizations.models import PharmacyAdmin
from shifts.booking_notes import add_booking_note
from shifts.models import BookingInformationNote, Shift, ShiftSlotAssignment
from shifts.test_agreements import AgreementFixture
from shifts.test_shift_actions_contract import confirm_free_booking


class BookingNotesFixture(AgreementFixture):
    def setUp(self):
        super().setUp()
        self.accept()
        response = confirm_free_booking(self.owner, self.offer)
        self.assertEqual(response.status_code, 200, response.data)
        self.assignment = self.offer.slot_assignments.get()
        self.url = f'/api/v1/shifts/{self.shift.pk}/booking-notes/'
        self.booking = client_for(self.owner).get(self.url).data['bookings'][0]
        self.data = {'assignment_id': self.assignment.pk, 'expected_booking_version': self.booking['version'],
            'request_id': str(uuid.uuid4()), 'body': 'Please arrive at the staff entrance.\nAsk for the duty manager.'}

    def add(self, data=None, actor=None):
        return client_for(actor or self.owner).post(self.url, self.data if data is None else data, format='json')


class BookingNotesTests(BookingNotesFixture, TestCase):
    def test_note_is_private_append_only_and_does_not_amend_booking(self):
        before = deepcopy(ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).values().get())
        result = self.add()
        self.assertEqual(result.status_code, 201, result.data)
        self.assertEqual(result['Cache-Control'], 'private, no-store')
        self.assertEqual(result.data['notes'][0]['body'], self.data['body'])
        self.assertEqual(result.data['notes'][0]['assignment_id'], self.assignment.pk)
        self.assertEqual(result.data['notes'][0]['date'], str(self.slot.date))
        self.assertEqual(result.data['notes'][0]['timezone'], 'Australia/Brisbane')
        self.assertEqual(ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).values().get(), before)
        worker = client_for(self.worker).get(self.url)
        self.assertEqual(worker.status_code, 200)
        self.assertFalse(worker.data['can_write'])
        self.assertEqual(worker.data['notes'], result.data['notes'])
        self.assertEqual(self.add(actor=self.worker).status_code, 404)
        row = BookingInformationNote.objects.get()
        row.body = 'Rewritten'
        with self.assertRaises(ModelValidationError):
            row.save()
        self.assertEqual(client_for(self.owner).delete(self.url).status_code, 405)
        self.assertEqual(BookingInformationNote.objects.get().body, self.data['body'])

    def test_replay_resolves_committed_note_after_booking_changes_without_rewriting_it(self):
        first = self.add()
        self.assertEqual(first.status_code, 201)
        saved = first.data['notes'][0]
        terms = deepcopy(self.assignment.engagement_terms_snapshot)
        terms['agreed_booking_changes'] = {'version': str(uuid.uuid4()), 'notes': 'Agreed separately'}
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(engagement_terms_snapshot=terms)
        response = self.add()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['notes'], [saved])
        self.assertNotEqual(response.data['bookings'][0]['version'], self.data['expected_booking_version'])
        self.assertEqual(BookingInformationNote.objects.count(), 1)
        self.assertEqual(AlertEvent.objects.filter(kind='booking_note_added').count(), 1)
        stale = self.add({**self.data, 'request_id': str(uuid.uuid4())})
        self.assertEqual(stale.status_code, 409)
        changed = self.add({**self.data, 'body': 'Different note'})
        self.assertEqual(changed.status_code, 409)

    def test_current_pharmacy_authority_and_exact_booking_scope(self):
        outsider, other_pharmacy = make_owner_with_pharmacy('Other notes pharmacy')
        stranger = make_user('PHARMACIST')
        comms = make_user('OWNER')
        PharmacyAdmin.objects.create(user=comms, pharmacy=self.pharmacy, is_active=True,
            admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)
        for user in (outsider, stranger, comms):
            self.assertEqual(client_for(user).get(self.url).status_code, 404)
            self.assertEqual(self.add(actor=user).status_code, 404)
        manager = make_user('PHARMACIST')
        grant = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, is_active=True,
            admin_level=PharmacyAdmin.AdminLevel.ROSTER_MANAGER)
        self.assertEqual(self.add(actor=manager).status_code, 201)
        grant.is_active = False; grant.save(update_fields=['is_active'])
        self.assertEqual(client_for(manager).get(self.url).status_code, 404)
        self.assertEqual(self.add(actor=manager).status_code, 404)
        self.assertEqual(BookingInformationNote.objects.count(), 1)
        self.assertEqual(self.add({**self.data, 'assignment_id': self.assignment.pk + 10000}).status_code, 404)

    def test_worker_keeps_own_note_history_after_membership_ends(self):
        self.add()
        Membership.objects.filter(user=self.worker, pharmacy=self.pharmacy).update(is_active=False)
        self.assertEqual(client_for(self.worker).get(self.url).data['notes'][0]['body'], self.data['body'])
        other_worker = make_user('PHARMACIST')
        self.assertEqual(client_for(other_worker).get(self.url).status_code, 404)

    def test_frozen_booking_time_and_timezone_ignore_template_and_store_changes(self):
        self.slot.start_time = time(11); self.slot.save(update_fields=['start_time'])
        self.pharmacy.timezone = 'Australia/Perth'; self.pharmacy.save(update_fields=['timezone'])
        current = client_for(self.owner).get(self.url).data['bookings'][0]
        self.assertEqual(current['start_time'], '09:00:00')
        self.assertEqual(current['timezone'], 'Australia/Brisbane')
        self.assertEqual(current['version'], self.booking['version'])
        self.assertEqual(self.add().status_code, 201)

    def test_real_mutually_accepted_amendment_changes_note_context_only_after_consent(self):
        self.assertEqual(self.add().status_code, 201)
        initial_note = BookingInformationNote.objects.get()
        path = f'/api/v1/shift-offers/{self.offer.pk}/booked-occurrences/{self.assignment.pk}'
        proposed = client_for(self.owner).post(f'{path}/propose-amendment/',
            {'start_time': '10:00', 'end_time': '18:00', 'notes': 'Agreed entrance and hours'}, format='json')
        self.assertEqual(proposed.status_code, 200, proposed.data)
        before_consent = client_for(self.owner).get(self.url).data['bookings'][0]
        self.assertEqual(before_consent['version'], self.booking['version'])
        accepted = client_for(self.worker).post(f'{path}/decide-amendment/',
            {'version': proposed.data['proposal']['version'], 'decision': 'accept'}, format='json')
        self.assertEqual(accepted.status_code, 200, accepted.data)
        current = client_for(self.owner).get(self.url).data['bookings'][0]
        self.assertEqual((current['start_time'], current['end_time']), ('10:00:00', '18:00:00'))
        self.assertNotEqual(current['version'], self.booking['version'])
        result = self.add({**self.data, 'request_id': str(uuid.uuid4()),
            'expected_booking_version': current['version'], 'body': 'The entrance instruction still applies.'})
        self.assertEqual(result.status_code, 201, result.data)
        initial_note.refresh_from_db()
        self.assertEqual(initial_note.context['start_time'], '09:00:00')
        self.assertEqual(result.data['notes'][-1]['start_time'], '10:00:00')

    def test_pending_post_cannot_borrow_another_confirmed_booking(self):
        pending = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            role_needed='PHARMACIST', employment_type='LOCUM', visibility='LOCUM_CASUAL')
        url = f'/api/v1/shifts/{pending.pk}/booking-notes/'
        self.assertEqual(client_for(self.owner).get(url).data, {'can_write': True, 'bookings': [], 'notes': []})
        self.assertEqual(client_for(self.worker).get(url).status_code, 404)
        self.assertEqual(client_for(self.owner).post(url, self.data, format='json').status_code, 404)
        self.assertFalse(BookingInformationNote.objects.exists())

    def test_unpublished_released_or_inactive_bookings_cannot_receive_new_notes(self):
        self.slot.unpublished_at = timezone.now(); self.slot.save(update_fields=['unpublished_at'])
        self.assertEqual(client_for(self.owner).get(self.url).data['bookings'], [])
        self.assertEqual(self.add().status_code, 409)
        self.slot.unpublished_at = None; self.slot.save(update_fields=['unpublished_at'])
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(cover_released_at=timezone.now())
        self.assertEqual(self.add().status_code, 409)
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(cover_released_at=None)
        self.worker.is_active = False; self.worker.save(update_fields=['is_active'])
        self.assertEqual(self.add().status_code, 409)
        self.assertFalse(BookingInformationNote.objects.exists())

    def test_malformed_bodies_do_not_create_notes(self):
        for data in ([], 'note', {}, {**self.data, 'body': '  '}, {**self.data, 'body': 'x' * 2001},
                     {**self.data, 'body': 'hidden\x00control'}, {**self.data, 'assignment_id': True},
                     {**self.data, 'expected_booking_version': 'old'}, {**self.data, 'request_id': 'invalid'},
                     {**self.data, 'pay': '999'}):
            with self.subTest(data=data):
                self.assertEqual(self.add(data).status_code, 400)
        self.assertFalse(BookingInformationNote.objects.exists())

    def test_recorded_worker_receipt_and_email_use_only_the_exact_note(self):
        self.add()
        event = AlertEvent.objects.get(kind='booking_note_added')
        self.assertEqual(event.user_id, self.worker.pk)
        self.assertEqual(event.action_url, '/dashboard/alerts')
        self.assertIn(self.data['body'], event.notification.body)
        self.assertIn('does not change', event.notification.body)
        with patch('notifications.alerts.send_mail', return_value=1) as smtp:
            deliver_alert_email(event.pk)
        self.assertEqual(smtp.call_count, 1)
        self.assertIn('/dashboard/alerts', smtp.call_args.args[1])
        self.assertIn(self.data['body'], smtp.call_args.args[1])
        with self.assertRaises(ValueError):
            emit_alert(event_key=event.event_key, kind=event.kind, recipient_ids=[self.owner.pk],
                       action_url='/dashboard/alerts')

    def test_optional_channels_and_current_booking_at_delayed_delivery(self):
        AlertPreference.objects.create(user=self.worker, category='offers', app_enabled=False, email_enabled=True)
        self.add()
        event = AlertEvent.objects.get(kind='booking_note_added')
        self.assertIsNone(event.notification_id)
        self.slot.unpublished_at = timezone.now(); self.slot.save(update_fields=['unpublished_at'])
        with patch('notifications.alerts.send_mail') as smtp:
            deliver_alert_email(event.pk)
        smtp.assert_not_called()
        self.assertEqual(len(client_for(self.worker).get(self.url).data['notes']), 1)

    def test_obsolete_booking_receipt_is_hidden_but_recorded_history_remains(self):
        self.add()
        event = AlertEvent.objects.get(kind='booking_note_added')
        terms = {**self.assignment.engagement_terms_snapshot, 'agreed_booking_changes': {'version': 'changed'}}
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(engagement_terms_snapshot=terms)
        self.assertEqual(client_for(self.worker).get(f'/api/v1/notifications/{event.notification_id}/').status_code, 404)
        with patch('notifications.alerts.send_mail') as smtp:
            deliver_alert_email(event.pk)
        smtp.assert_not_called()
        self.assertEqual(len(client_for(self.worker).get(self.url).data['notes']), 1)

    def test_deleted_actor_and_tampered_receipt_cannot_disclose_notes(self):
        self.add()
        self.worker.deleted_at = timezone.now(); self.worker.save(update_fields=['deleted_at'])
        self.assertEqual(client_for(self.worker).get(self.url).status_code, 404)
        event = AlertEvent.objects.get(kind='booking_note_added')
        with patch('notifications.alerts.send_mail') as smtp:
            deliver_alert_email(event.pk)
        smtp.assert_not_called()
        self.worker.deleted_at = None; self.worker.save(update_fields=['deleted_at'])
        BookingInformationNote.objects.update(body='Forged text')
        self.assertEqual(client_for(self.worker).get(self.url).data['notes'], [])

    def test_notification_storage_failure_rolls_back_note(self):
        with patch('shifts.booking_notes.booking_note_notice.send', side_effect=RuntimeError('No receipt')):
            with self.assertRaises(RuntimeError):
                add_booking_note(shift_id=self.shift.pk, actor=self.owner, data=self.data)
        self.assertFalse(BookingInformationNote.objects.exists())
        self.assertFalse(AlertEvent.objects.filter(kind='booking_note_added').exists())
        with patch('shifts.booking_notes.booking_note_notice.has_listeners', return_value=False):
            with self.assertRaises(RuntimeError):
                add_booking_note(shift_id=self.shift.pk, actor=self.owner, data=self.data)
        self.assertFalse(BookingInformationNote.objects.exists())

