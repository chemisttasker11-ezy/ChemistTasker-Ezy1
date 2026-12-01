"""Private phone evidence is idempotent and can never approve payroll or restore an old booking."""
from datetime import datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4
from zoneinfo import ZoneInfo

from django.test import TestCase
from django.utils import timezone

from attendance.models import AttendanceEvent, AttendanceSession, WorkerShiftEvidence
from client_profile.characterization_support import BASE, client_for, make_assignment, make_owner_with_pharmacy, make_user, make_verified_pharmacist
from shifts.models import ShiftOffer, ShiftSlotAssignment
from users.lifecycle import finalize_account_deletion
from users.models import AccountLifecycle
from users.test_lifecycle_support import LifecycleTestBindings

URL = BASE + 'attendance/worker/shift-evidence/'


class WorkerShiftEvidenceTests(LifecycleTestBindings, TestCase):
    def setUp(self):
        super().setUp()
        self.owner, self.pharmacy = make_owner_with_pharmacy()
        self.pharmacy.state = 'QLD'
        self.pharmacy.save(update_fields=['state'])
        self.user = make_user('PHARMACIST')
        self.other = make_user('PHARMACIST')
        self.day = timezone.localdate()
        self.shift, self.slot, self.assignment = make_assignment(self.pharmacy, self.owner, self.user, self.day)
        self.start = datetime.combine(self.day, self.slot.start_time, ZoneInfo('Australia/Brisbane'))
        self.end = datetime.combine(self.day, self.slot.end_time, ZoneInfo('Australia/Brisbane'))
        self.now = self.start + timedelta(minutes=30)

    def payload(self, **extra):
        return {'request_id': str(uuid4()), 'kind': 'note', 'assignment_id': self.assignment.pk,
                'shift_id': self.shift.pk, 'slot_id': self.slot.pk,
                'work_date': str(self.day), 'expected_start': self.start.isoformat(),
                'expected_end': self.end.isoformat(), 'observed_at': self.now.isoformat(),
                'note': 'Personal reminder to bring my badge', **extra}

    def send(self, payload, user=None):
        with patch('attendance.shift_evidence.timezone.now', return_value=self.now):
            return client_for(user or self.user).post(URL, payload, format='json')

    def location(self):
        data = self.payload(kind='location', latitude='-27.469800', longitude='153.025100', accuracy_m='15.00')
        data.pop('note')
        return data

    def assert_no_clock_effect(self):
        self.assertFalse(AttendanceSession.objects.exists())
        self.assertFalse(AttendanceEvent.objects.exists())
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.booking_amendment, {})

    def test_private_note_sync_and_unknown_response_replay(self):
        payload = self.payload()
        first = self.send(payload)
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(self.send(payload).data, first.data)
        self.assertEqual(WorkerShiftEvidence.objects.count(), 1)
        self.assertEqual(client_for(self.other).get(URL).data, [])
        self.assertEqual(client_for(self.owner).get(URL).data, [])
        mine = client_for(self.user).get(URL).data
        self.assertEqual(mine[0]['note'], payload['note'])
        self.assertFalse(mine[0]['attendance_approved'])
        self.assert_no_clock_effect()

    def test_arrival_records_device_time_separately_and_does_not_clock_in(self):
        payload = self.location()
        payload['observed_at'] = (self.now - timedelta(minutes=20)).isoformat()
        first = self.send(payload)
        self.assertEqual(first.status_code, 200, first.data)
        self.assertNotEqual(first.data['observed_at'], first.data['received_at'])
        self.assertEqual(self.send(payload).data, first.data)
        self.assert_no_clock_effect()

    def test_real_m1_finalized_locum_remains_stamp_eligible_despite_rostered_flag_and_unrelated_draft_week(self):
        from shifts.finalize import finalize_shift_offer
        from workforce.models import RosterPeriod

        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).delete()
        self.user = make_verified_pharmacist()
        self.shift.role_needed = 'PHARMACIST'
        self.shift.save(update_fields=['role_needed'])
        offer = ShiftOffer.objects.create(shift=self.shift, slot=self.slot, user=self.user,
                                          status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
                                          offered_rate=Decimal('70'))
        with patch('shifts.finalize.get_locked_rate_for_slot', return_value=(Decimal('70'), {})):
            finalize_shift_offer(offer)
        self.assignment = ShiftSlotAssignment.objects.get(source_offer=offer)
        self.assertTrue(self.assignment.is_rostered, 'exercise the real M1 assignment representation')
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED)
        RosterPeriod.objects.update_or_create(pharmacy=self.pharmacy,
            week_start=self.day - timedelta(days=self.day.weekday()), defaults={'status': RosterPeriod.Status.DRAFT})
        with patch('django.utils.timezone.now', return_value=self.now):
            response = client_for(self.user).get(BASE + 'my-confirmed-shifts/')
        self.assertEqual(response.status_code, 200, response.data)
        shifts = response.data['results'] if isinstance(response.data, dict) else response.data
        booked = next(row for row in shifts if row['id'] == self.shift.pk)
        self.assertEqual(booked['pharmacy_detail']['timezone'], 'Australia/Brisbane')
        self.assertTrue(booked['assigned_occurrences'][0]['arrival_stamp_available'], booked)
        result = self.send(self.location())
        self.assertEqual(result.status_code, 200, result.data)
        self.assert_no_clock_effect()

    def test_staff_roster_and_staff_terms_never_enable_the_locum_phone_stamp(self):
        from memberships.models import Membership
        from shifts.serialization.projections import MyShiftSerializer

        def available():
            return MyShiftSerializer(context={'request': SimpleNamespace(user=self.user)}).get_assigned_occurrences(
                self.shift)[0]['arrival_stamp_available']

        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(is_rostered=True)
        self.assertFalse(available())
        self.assertEqual(self.send(self.location()).status_code, 403)
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(is_rostered=False)
        self.assertTrue(available())
        membership = Membership.objects.create(user=self.user, pharmacy=self.pharmacy, role='PHARMACIST',
                                               status=Membership.Status.ACCEPTED, is_active=True, employment_type='FULL_TIME')
        self.assertFalse(available())
        self.assertEqual(self.send(self.location()).status_code, 403)
        membership.delete()
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(engagement_kind='STAFF_EMPLOYMENT')
        self.assertFalse(available())
        self.assertEqual(self.send(self.location()).status_code, 403)
        self.assertFalse(WorkerShiftEvidence.objects.exists())

    def test_payload_reuse_cannot_change_kind_note_or_location(self):
        payload = self.payload()
        self.assertEqual(self.send(payload).status_code, 200)
        self.assertEqual(self.send({**payload, 'note': 'replacement'}).status_code, 409)
        location = {**self.location(), 'request_id': payload['request_id']}
        self.assertEqual(self.send(location).status_code, 409)
        self.assertEqual(WorkerShiftEvidence.objects.count(), 1)

    def test_other_account_unconfirmed_slot_and_cancelled_booking_are_rejected(self):
        self.assertEqual(self.send(self.payload(), self.other).status_code, 404)
        self.assertEqual(client_for().post(URL, self.payload(), format='json').status_code, 401)
        self.assertEqual(self.send(self.payload(work_date=str(self.day + timedelta(days=1)))).status_code, 404)
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).delete()
        self.assertEqual(self.send(self.payload()).status_code, 404)
        self.assertFalse(WorkerShiftEvidence.objects.exists())

    def test_cancel_and_rebook_same_worker_and_times_does_not_adopt_the_old_assignment_draft(self):
        payload = self.payload()
        original_id = self.assignment.pk
        ShiftSlotAssignment.objects.filter(pk=original_id).delete()
        replacement = ShiftSlotAssignment.objects.create(shift=self.shift, slot=self.slot, slot_date=self.day, user=self.user)
        self.assertNotEqual(replacement.pk, original_id)
        self.assertEqual(self.send(payload).status_code, 404)
        self.assertEqual(self.send({**payload, 'assignment_id': replacement.pk}).status_code, 200)

    def test_deactivated_or_nonworker_account_cannot_replay_an_old_credential(self):
        type(self.user).objects.filter(pk=self.user.pk).update(is_active=False)
        self.assertEqual(self.send(self.payload()).status_code, 403)
        type(self.user).objects.filter(pk=self.user.pk).update(is_active=True, role='EXPLORER')
        self.assertEqual(self.send(self.payload()).status_code, 403)
        self.assertFalse(WorkerShiftEvidence.objects.exists())

    def test_stale_times_unpublished_offer_and_released_assignment_are_rejected(self):
        self.assertEqual(self.send(self.payload(expected_start=(self.start + timedelta(hours=1)).isoformat())).status_code, 409)
        self.slot.unpublished_at = self.now
        self.slot.save(update_fields=['unpublished_at'])
        self.assertEqual(self.send(self.payload()).status_code, 409)
        self.slot.unpublished_at = None
        self.slot.save(update_fields=['unpublished_at'])
        offer = ShiftOffer.objects.create(shift=self.shift, slot=self.slot, user=self.user,
                                          status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(source_offer=offer)
        self.assertEqual(self.send(self.payload()).status_code, 409)
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(source_offer=None)
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(cover_released_at=self.now)
        self.assertEqual(self.send(self.payload()).status_code, 409)
        self.assertFalse(WorkerShiftEvidence.objects.exists())

    def test_snapshot_time_authority_is_shared_with_worker_projection(self):
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(engagement_terms_snapshot={
            'occurrences': [{'slot_id': self.slot.pk, 'date': str(self.day), 'start_time': '10:00', 'end_time': '18:00'}],
        })
        self.assertEqual(self.send(self.payload()).status_code, 409)
        payload = self.payload(expected_start=(self.start + timedelta(hours=1)).isoformat(),
                               expected_end=(self.end + timedelta(hours=1)).isoformat())
        self.assertEqual(self.send(payload).status_code, 200)

    def test_untrusted_fields_old_or_future_time_invalid_coordinates_and_late_arrival_fail(self):
        data = [self.payload(user_id=self.other.pk), self.payload(kind='clock_out'),
                self.payload(observed_at=self.now.replace(tzinfo=None).isoformat()),
                self.payload(observed_at=(self.now - timedelta(days=15)).isoformat()),
                self.payload(observed_at=(self.now + timedelta(minutes=6)).isoformat()),
                {**self.location(), 'latitude': '95'}, {**self.location(), 'longitude': 'nan'},
                {**self.location(), 'observed_at': (self.start - timedelta(hours=3)).isoformat()}]
        for payload in data:
            self.assertIn(self.send(payload).status_code, (400, 409), payload)
        self.assertFalse(WorkerShiftEvidence.objects.exists())
        self.assert_no_clock_effect()

    def test_deleting_original_booking_preserves_evidence_and_replay_does_not_recreate_booking(self):
        payload = self.payload()
        first = self.send(payload)
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).delete()
        self.assertIsNone(WorkerShiftEvidence.objects.get().assignment_id)
        self.assertEqual(self.send(payload).data, first.data)
        self.assertEqual(self.send(self.payload()).status_code, 404)
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_private_evidence_success_refusal_and_anonymous_responses_are_not_cacheable(self):
        responses = [self.send(self.payload()), client_for(self.user).get(URL),
                     self.send(self.payload(), self.other), self.send({}), client_for().get(URL)]
        self.assertEqual([response.status_code for response in responses], [200, 200, 404, 400, 401])
        for response in responses:
            self.assertEqual(response['Cache-Control'], 'private, no-store')
            self.assertTrue({'authorization', 'cookie'} <= {part.strip().lower() for part in response['Vary'].split(',')})

    def test_real_account_erasure_removes_private_evidence_without_deleting_booking_history(self):
        self.assertEqual(self.send(self.payload()).status_code, 200)
        self.assertTrue(WorkerShiftEvidence.objects.filter(user=self.user).exists())
        response = client_for(self.user).delete('/api/v1/account/',
            {'reason': 'Leaving the service', 'pause_offered': True}, format='json')
        self.assertEqual(response.status_code, 202, response.data)
        self.assertTrue(WorkerShiftEvidence.objects.filter(user=self.user).exists())
        lifecycle = AccountLifecycle.objects.get(user=self.user)
        self.assertTrue(finalize_account_deletion(self.user.pk, now=lifecycle.deletion_due_at))
        self.user.refresh_from_db()
        self.assertFalse(self.user.is_active)
        self.assertFalse(WorkerShiftEvidence.objects.filter(user=self.user).exists())
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).exists())
