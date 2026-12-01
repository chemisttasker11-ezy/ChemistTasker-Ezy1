"""GPS is an optional, authenticated entry point into the real attendance ledger."""
from datetime import datetime, timedelta
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4
from zoneinfo import ZoneInfo
import time

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone

from attendance.approvals import create_attendance_correction
from attendance.models import AttendanceEvent, AttendanceSession, LocationClockReceipt
from client_profile.characterization_support import BASE, client_for, make_assignment, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from shifts.models import ShiftOffer, ShiftSlotAssignment

STATUS = BASE + 'attendance/worker/location-status/'
CHALLENGE = BASE + 'attendance/worker/location-challenge/'
CLOCK = BASE + 'attendance/worker/location-clock/'
POLICY = {'enabled': True, 'radius_m': 100, 'max_accuracy_m': 25, 'max_age_seconds': 60,
          'challenge_max_age_seconds': 120}


class LocationFixture:
    def setUp(self):
        super().setUp()
        cache.clear()
        self.owner, self.pharmacy = make_owner_with_pharmacy('Location Fixture Pharmacy')
        self.pharmacy.state = 'QLD'
        self.pharmacy.latitude, self.pharmacy.longitude = Decimal('-27.469800'), Decimal('153.025100')
        self.pharmacy.save(update_fields=['state', 'latitude', 'longitude'])
        self.worker, self.other = make_user('PHARMACIST'), make_user('PHARMACIST')
        self.day = timezone.localdate()
        self.shift, self.slot, self.assignment = make_assignment(self.pharmacy, self.owner, self.worker, self.day)
        self.start = datetime.combine(self.day, self.slot.start_time, ZoneInfo('Australia/Brisbane'))
        self.now = self.start + timedelta(minutes=30)
        throttle = patch('attendance.throttles.WorkerClockInThrottle.get_rate', return_value='1000/minute')
        throttle.start()
        self.addCleanup(throttle.stop)

    def post(self, url, data, user=None):
        with patch('attendance.location_service.timezone.now', return_value=self.now):
            return client_for(user or self.worker).post(url, data, format='json')

    def status(self, user=None, assignment_id=None):
        with patch('attendance.location_service.timezone.now', return_value=self.now):
            return client_for(user or self.worker).get(STATUS,
                {'assignment_id': assignment_id} if assignment_id else {})

    def challenge(self, action='CLOCK_IN', **extra):
        return self.post(CHALLENGE, {'assignment_id': self.assignment.pk, 'action': action, **extra})

    def payload(self, action='CLOCK_IN', **extra):
        challenge = self.challenge(action)
        self.assertEqual(challenge.status_code, 200, challenge.data)
        payload = {'assignment_id': self.assignment.pk, 'action': action, 'request_id': str(uuid4()),
            'challenge': challenge.data['challenge'], 'latitude': -27.4698, 'longitude': 153.0251,
            'accuracy_m': 10, 'observed_at': (self.now-timedelta(seconds=2)).isoformat()}
        if challenge.data['observed_session_id']:
            payload['observed_session_id'] = challenge.data['observed_session_id']
        return {**payload, **extra}

    def clock_in(self):
        payload = self.payload()
        response = self.post(CLOCK, payload)
        self.assertEqual(response.status_code, 200, response.data)
        return payload, response


@override_settings(ATTENDANCE_LOCATION_POLICY=POLICY)
class LocationAttendanceTests(LocationFixture, TestCase):
    def test_optional_disabled_and_incomplete_policy_never_create_attendance(self):
        for policy in ({}, {'enabled': False}, {**POLICY, 'radius_m': None}, {**POLICY, 'max_accuracy_m': float('nan')}):
            with self.subTest(policy=policy), override_settings(ATTENDANCE_LOCATION_POLICY=policy):
                status = self.status()
                self.assertEqual(status.status_code, 200, status.data)
                self.assertFalse(status.data['enabled'])
                self.assertEqual(status.data['code'], 'LOCATION_NOT_CONFIGURED')
                self.assertFalse(status.data['assignments'][0]['available'])
                self.assertEqual(self.challenge().data['code'], 'LOCATION_NOT_CONFIGURED')
        self.assertFalse(AttendanceSession.objects.exists())

    def test_clock_in_uses_actual_assignment_server_time_and_minimal_private_evidence(self):
        payload, result = self.clock_in()
        session = AttendanceSession.objects.get()
        self.assertEqual(session.assignment_id, self.assignment.pk)
        self.assertEqual(session.pharmacy_id, self.pharmacy.pk)
        self.assertEqual(session.started_at, self.now)
        self.assertFalse(session.is_provisional)
        event = AttendanceEvent.objects.get()
        self.assertEqual((event.event_type, event.source), ('CLOCK_IN', 'MOBILE_GPS'))
        receipt = LocationClockReceipt.objects.get()
        self.assertEqual(receipt.event_id, event.pk)
        self.assertEqual(receipt.verification['distance_m'], 0)
        self.assertNotIn('latitude', receipt.verification)
        self.assertNotIn('longitude', receipt.verification)
        self.assertNotIn('challenge', receipt.verification)
        self.assertNotEqual(event.occurred_at.isoformat(), payload['observed_at'])
        status = self.status().data
        self.assertEqual(status['active_session']['assignment_id'], self.assignment.pk)
        self.assertEqual(status['assignments'][0]['timezone'], 'Australia/Brisbane')
        self.assertEqual(status['history'][0]['timezone'], 'Australia/Brisbane')
        self.assertEqual(status['history'][0]['timeline'][0]['source'], 'MOBILE_GPS')

    def test_breaks_clockout_notes_and_manager_corrections_share_existing_ledger(self):
        self.clock_in()
        self.now += timedelta(hours=1)
        self.assertEqual(self.post(BASE+'attendance/worker/break-start/', {'break_kind': 'PAID'}).status_code, 200)
        payload = self.payload('CLOCK_OUT', note='Closing stock count')
        result = self.post(CLOCK, payload)
        self.assertEqual(result.status_code, 200, result.data)
        events = list(AttendanceEvent.objects.order_by('id'))
        self.assertEqual([event.event_type for event in events], ['CLOCK_IN', 'BREAK_START', 'BREAK_END', 'CLOCK_OUT'])
        self.assertEqual(events[-1].clock_out_note, 'Closing stock count')
        self.assertEqual(events[-1].source, 'MOBILE_GPS')
        self.assertEqual(LocationClockReceipt.objects.count(), 2)
        corrected = events[0].occurred_at + timedelta(minutes=5)
        with patch('attendance.approvals.timezone.now', return_value=self.now):
            create_attendance_correction(self.owner, events[0].pk, corrected_timestamp=corrected, reason='Manager checked arrival')
        timeline = self.status().data['history'][0]['timeline']
        self.assertTrue(timeline[0]['is_corrected'])
        self.assertEqual(timeline[0]['effective_timestamp'], corrected)
        self.assertEqual(events[0].occurred_at, self.start+timedelta(minutes=30))

    def test_successful_exact_retry_survives_expiry_disabled_policy_cancelled_assignment_and_later_session(self):
        payload, first = self.clock_in()
        self.now += timedelta(hours=1)
        self.post(CLOCK, self.payload('CLOCK_OUT'))
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).delete()
        later = AttendanceSession.objects.create(user=self.worker, pharmacy=self.pharmacy, started_at=self.now)
        with override_settings(ATTENDANCE_LOCATION_POLICY={}):
            replay = self.post(CLOCK, payload)
        self.assertEqual(replay.status_code, 200, replay.data)
        self.assertTrue(replay.data['replayed'])
        self.assertEqual(replay.data['event_id'], first.data['event_id'])
        self.assertEqual(AttendanceEvent.objects.filter(event_type='CLOCK_IN').count(), 1)
        later.refresh_from_db()
        self.assertIsNone(later.ended_at)

    def test_changed_idempotency_payload_and_used_challenge_are_rejected(self):
        payload, _ = self.clock_in()
        altered = self.post(CLOCK, {**payload, 'accuracy_m': 11})
        self.assertEqual(altered.status_code, 409)
        self.assertEqual(altered.data['code'], 'IDEMPOTENCY_PAYLOAD_MISMATCH')
        replay = self.post(CLOCK, {**payload, 'request_id': str(uuid4())})
        self.assertEqual(replay.status_code, 409)
        self.assertEqual(replay.data['code'], 'LOCATION_CHALLENGE_INVALID')
        self.assertEqual(LocationClockReceipt.objects.count(), 1)

    def test_outside_accuracy_stale_future_and_mocked_location_are_refused(self):
        payload = self.payload()
        cases = [({'latitude': -28}, 'LOCATION_OUTSIDE_AREA'), ({'accuracy_m': 26}, 'LOCATION_INACCURATE'),
            ({'observed_at': (self.now-timedelta(seconds=61)).isoformat()}, 'LOCATION_STALE'),
            ({'observed_at': (self.now+timedelta(seconds=1)).isoformat()}, 'LOCATION_STALE'),
            ({'mocked': True}, 'LOCATION_MOCKED')]
        for extra, code in cases:
            response = self.post(CLOCK, {**payload, **extra})
            self.assertEqual(response.status_code, 409, response.data)
            self.assertEqual(response.data['code'], code)
        self.assertFalse(AttendanceEvent.objects.exists())
        self.assertFalse(LocationClockReceipt.objects.exists())

    def test_accuracy_cannot_expand_the_pharmacy_radius(self):
        # Approximately 90 metres north: inside the radius, but its 20m accuracy
        # circle extends outside. Low-accuracy devices never get a larger area.
        payload = self.payload(latitude=-27.46899, accuracy_m=20)
        response = self.post(CLOCK, payload)
        self.assertEqual(response.data['code'], 'LOCATION_OUTSIDE_AREA')
        self.assertFalse(AttendanceSession.objects.exists())

    def test_invalid_coordinates_types_untrusted_fields_and_naive_time_fail_closed(self):
        payload = self.payload()
        cases = [{'latitude': 91}, {'longitude': -181}, {'latitude': 'nan'}, {'longitude': 'inf'},
            {'accuracy_m': -1}, {'accuracy_m': 'nan'}, {'latitude': True}, {'assignment_id': True},
            {'pharmacy_id': self.pharmacy.pk}, {'is_verified': True}, {'mocked': 'false'},
            {'observed_at': self.now.replace(tzinfo=None).isoformat()}, {'note': 'clock-in note'}]
        for extra in cases:
            response = self.post(CLOCK, {**payload, **extra})
            self.assertEqual(response.status_code, 400, (extra, response.data))
        self.assertFalse(AttendanceSession.objects.exists())

    def test_pharmacy_without_coordinates_has_clear_status_and_no_challenge(self):
        self.pharmacy.latitude = None
        self.pharmacy.save(update_fields=['latitude'])
        status = self.status().data['assignments'][0]
        self.assertFalse(status['available'])
        self.assertEqual(status['code'], 'PHARMACY_LOCATION_UNAVAILABLE')
        self.assertEqual(self.challenge().data['code'], 'PHARMACY_LOCATION_UNAVAILABLE')

    def test_cross_worker_cross_assignment_action_and_tampered_challenges_do_not_create_sessions(self):
        payload = self.payload()
        self.assertEqual(self.post(CLOCK, payload, self.other).status_code, 404)
        _, _, other_assignment = make_assignment(self.pharmacy, self.owner, self.other, self.day)
        cross = self.post(CLOCK, {**payload, 'assignment_id': other_assignment.pk}, self.other)
        self.assertEqual(cross.data['code'], 'LOCATION_CHALLENGE_INVALID')
        tampered = self.post(CLOCK, {**payload, 'challenge': payload['challenge']+'x'})
        self.assertEqual(tampered.data['code'], 'LOCATION_CHALLENGE_INVALID')
        wrong_action = self.post(CLOCK, {**payload, 'action': 'CLOCK_OUT'})
        self.assertEqual(wrong_action.data['code'], 'LOCATION_CHALLENGE_INVALID')
        self.assertFalse(AttendanceSession.objects.exists())

    def test_short_lived_challenge_expires_and_cannot_adopt_amended_booking_or_moved_pharmacy(self):
        payload = self.payload()
        with patch('django.core.signing.time.time', return_value=time.time()+121):
            self.assertEqual(self.post(CLOCK, payload).data['code'], 'LOCATION_CHALLENGE_EXPIRED')
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(engagement_terms_snapshot={
            'occurrences': [{'slot_id': self.slot.pk, 'date': str(self.day), 'start_time': '10:00', 'end_time': '18:00'}]})
        self.assertEqual(self.post(CLOCK, payload).data['code'], 'BOOKING_CHANGED')
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(engagement_terms_snapshot={})
        self.pharmacy.latitude = Decimal('-27.469900')
        self.pharmacy.save(update_fields=['latitude'])
        self.assertEqual(self.post(CLOCK, payload).data['code'], 'BOOKING_CHANGED')
        self.assertFalse(AttendanceEvent.objects.exists())

    def test_released_cancelled_unpublished_and_staff_assignments_are_ineligible(self):
        payload = self.payload()
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(cover_released_at=self.now)
        self.assertEqual(self.post(CLOCK, payload).data['code'], 'BOOKING_CHANGED')
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(cover_released_at=None)
        self.slot.unpublished_at = self.now
        self.slot.save(update_fields=['unpublished_at'])
        self.assertEqual(self.post(CLOCK, payload).data['code'], 'BOOKING_CHANGED')
        self.slot.unpublished_at = None
        self.slot.save(update_fields=['unpublished_at'])
        offer = ShiftOffer.objects.create(shift=self.shift, slot=self.slot, user=self.worker,
            status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(source_offer=offer)
        self.assertEqual(self.post(CLOCK, payload).data['code'], 'BOOKING_CHANGED')
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(source_offer=None)
        Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role='PHARMACIST',
            employment_type='FULL_TIME', status='ACCEPTED', is_active=True)
        self.assertEqual(self.post(CLOCK, payload).data['code'], 'BOOKING_CHANGED')
        self.assertFalse(AttendanceSession.objects.exists())

    def test_source_offer_locum_is_eligible_despite_rostered_flag(self):
        offer = ShiftOffer.objects.create(shift=self.shift, slot=self.slot, user=self.worker, status=ShiftOffer.Status.ACCEPTED)
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(source_offer=offer, is_rostered=True)
        self.clock_in()
        self.assertEqual(AttendanceSession.objects.get().assignment_id, self.assignment.pk)

    def test_other_workers_history_and_private_success_error_responses_are_not_cached(self):
        payload, _ = self.clock_in()
        self.assertEqual(self.status(self.other).data['history'], [])
        self.assertEqual(self.status(self.other, self.assignment.pk).data['assignments'], [])
        responses = [self.status(), self.post(CLOCK, payload), self.post(CLOCK, {}), client_for().get(STATUS)]
        self.assertEqual(responses[-1].status_code, 401)
        for response in responses:
            self.assertEqual(response['Cache-Control'], 'private, no-store')
            self.assertTrue({'authorization', 'cookie'} <= {v.strip().lower() for v in response['Vary'].split(',')})

    def test_deactivated_deleted_explorer_and_owner_cannot_start_or_replay(self):
        payload, _ = self.clock_in()
        for updates in ({'is_active': False}, {'is_active': True, 'role': 'EXPLORER'}, {'role': 'OWNER'},
                        {'role': 'PHARMACIST', 'deleted_at': self.now}):
            type(self.worker).objects.filter(pk=self.worker.pk).update(**updates)
            self.assertEqual(self.post(CLOCK, payload).status_code, 403)

    def test_clockout_confirmation_is_bound_to_current_session_and_cannot_close_a_later_session(self):
        _, first = self.clock_in()
        out = self.payload('CLOCK_OUT')
        result = self.post(CLOCK, out)
        self.assertEqual(result.data['code'], 'CONFIRM_OPPOSITE_ACTION')
        wrong = self.post(CLOCK, {**out, 'confirm_opposite': True, 'observed_session_id': first.data['session_id']+1})
        self.assertEqual(wrong.data['code'], 'STALE_CONFIRMATION')
        out['confirm_opposite'] = True
        result = self.post(CLOCK, out)
        self.assertEqual(result.status_code, 200, result.data)
        self.now += timedelta(hours=1)
        later = AttendanceSession.objects.create(user=self.worker, pharmacy=self.pharmacy,
            assignment=self.assignment, started_at=self.now)
        replay = self.post(CLOCK, out)
        self.assertTrue(replay.data['replayed'])
        later.refresh_from_db()
        self.assertIsNone(later.ended_at)

    def test_new_request_after_clockout_must_not_reopen_same_old_challenge(self):
        incoming, _ = self.clock_in()
        self.now += timedelta(hours=1)
        self.post(CLOCK, self.payload('CLOCK_OUT'))
        response = self.post(CLOCK, {**incoming, 'request_id': str(uuid4()),
            'observed_at': self.now.isoformat(), 'confirm_opposite': True})
        self.assertEqual(response.data['code'], 'LOCATION_CHALLENGE_INVALID')
        self.assertEqual(AttendanceSession.objects.count(), 1)

    def test_booking_snapshot_timezone_is_preserved_for_border_work_and_history(self):
        ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).update(engagement_terms_snapshot={
            'booking_site': {'timezone': 'Australia/Sydney', 'state': 'NSW'},
        })
        self.start = datetime.combine(self.day, self.slot.start_time, ZoneInfo('Australia/Sydney'))
        self.now = self.start + timedelta(minutes=30)
        self.clock_in()
        self.pharmacy.state = 'WA'
        self.pharmacy.save(update_fields=['state'])
        result = self.status().data
        self.assertEqual(result['assignments'][0]['timezone'], 'Australia/Sydney')
        self.assertEqual(result['assignments'][0]['starts_at'], self.start.isoformat())
        self.assertEqual(result['history'][0]['timezone'], 'Australia/Sydney')

    def test_location_receipt_erasure_preserves_canonical_attendance(self):
        from attendance.account_cleanup import delete_private_shift_evidence
        self.clock_in()
        delete_private_shift_evidence(self.worker)
        self.assertFalse(LocationClockReceipt.objects.exists())
        self.assertEqual(AttendanceEvent.objects.count(), 1)
        self.assertEqual(AttendanceSession.objects.count(), 1)
