import base64
import hashlib
import json
import uuid
from datetime import timedelta

from django.test import TestCase
from rest_framework.test import APIClient

from attendance.models import AttendanceEvent, KioskAttendanceEvent
from attendance.protocol import calculate_event_hash, canonical_event_payload, sync_offline_batch
from attendance.test_kiosk_review import KioskReviewFixture
from client_profile.characterization_support import client_for


class RecordedBreakKindTests(KioskReviewFixture, TestCase):
    def signed(self, worker, *, kind=None, event_type='BREAK_START', needs_review=False):
        self.sequence += 1
        payload = {
            'protocol_version': 1, 'event_id': str(uuid.uuid4()), 'device_id': str(self.device.installation_id),
            'device_seq': self.sequence, 'employee_id': worker.pk, 'shift_id': None, 'event_type': event_type,
            'device_timestamp': (self.now - timedelta(minutes=30) if needs_review else self.now).isoformat(),
            'trusted_time_estimate': self.now.isoformat(), 'monotonic_elapsed_ms': 1000 * self.sequence,
            'boot_session_id': 'typed-break', 'previous_event_hash': self.previous_hash,
            'credential_generation': self.enrolled_generation(worker),
        }
        if kind is not None:
            payload['break_kind'] = kind
        digest = calculate_event_hash(payload)
        self.previous_hash = digest
        return {**payload, 'event_hash': digest,
                'signature': base64.b64encode(self.private_key.sign(digest.encode('ascii'))).decode('ascii')}

    def test_worker_http_choice_is_immutable_and_legacy_omission_stays_blank(self):
        for kind in ('PAID', 'UNPAID', None):
            with self.subTest(kind=kind):
                worker, session = self.prepare_worker('BREAK_START')
                body = {} if kind is None else {'break_kind': kind}
                response = client_for(worker).post('/api/v1/attendance/worker/break-start/', body, format='json')
                self.assertEqual(response.status_code, 200, response.data)
                event = AttendanceEvent.objects.get(pk=response.data['event_id'])
                self.assertEqual((event.session_id, event.break_kind), (session.pk, kind or ''))
                self.assertEqual(response.data['break_kind'], kind or '')

    def test_worker_invalid_type_cannot_append_evidence(self):
        worker, session = self.prepare_worker('BREAK_START')
        before = session.events.count()
        for bad in ('', None, ['PAID'], {'kind': 'PAID'}, 'paid', 'PAID_30'):
            if bad == '':
                continue  # Blank is deliberately retained for old clients.
            response = client_for(worker).post('/api/v1/attendance/worker/break-start/', {'break_kind': bad}, format='json')
            self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(session.events.count(), before)

    def test_kiosk_existing_choice_is_recorded_and_invalid_choice_rejected(self):
        api = APIClient()
        api.credentials(HTTP_X_DEVICE_TOKEN='private-device-token')
        for choice, expected in [('TEA_10', 'PAID'), ('LUNCH_30', 'UNPAID'), (None, '')]:
            worker, session = self.prepare_worker('BREAK_START')
            body = {'worker_id': worker.pk, 'action': 'START'}
            if choice is not None:
                body['break_type'] = choice
            response = api.post('/api/v1/attendance/kiosk/break/', body, format='json')
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual(session.events.latest('occurred_at').break_kind, expected)
        worker, session = self.prepare_worker('BREAK_START')
        before = session.events.count()
        response = api.post('/api/v1/attendance/kiosk/break/', {'worker_id': worker.pk, 'action': 'START', 'break_type': 'FREE_FORM'}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(session.events.count(), before)

    def test_signed_type_is_applied_once_and_legacy_hash_is_unchanged(self):
        worker, session = self.prepare_worker('BREAK_START')
        legacy = self.signed(worker)
        raw = {key: value for key, value in legacy.items() if key not in ('event_hash', 'signature')}
        original_hash = hashlib.sha256(json.dumps(raw, ensure_ascii=False, allow_nan=False, separators=(',', ':'), sort_keys=True).encode()).hexdigest()
        self.assertNotIn('break_kind', canonical_event_payload(legacy))
        self.assertEqual(legacy['event_hash'], original_hash)
        result = sync_offline_batch(self.device, [legacy])
        self.assertEqual(result['results'][0]['result'], 'accepted', result)
        self.assertEqual(session.events.latest('occurred_at').break_kind, '')
        worker, session = self.prepare_worker('BREAK_START')
        typed = self.signed(worker, kind='PAID')
        result = sync_offline_batch(self.device, [typed])
        self.assertEqual(result['results'][0]['result'], 'accepted', result)
        evidence = KioskAttendanceEvent.objects.get(event_id=typed['event_id'])
        self.assertEqual(evidence.canonical_payload['break_kind'], 'PAID')
        self.assertEqual(evidence.attendance_event.break_kind, 'PAID')
        before = session.events.count()
        repeat = sync_offline_batch(self.device, [typed])
        self.assertEqual(repeat['results'][0]['result'], 'already_received')
        self.assertEqual(session.events.count(), before)

    def test_signed_type_cannot_be_tampered_with_or_attached_to_other_event(self):
        worker, session = self.prepare_worker('BREAK_START')
        typed = self.signed(worker, kind='PAID')
        before = session.events.count()
        for raw in [{**typed, 'break_kind': 'UNPAID'}, self.signed(worker, kind='PAID', event_type='BREAK_END'),
                    self.signed(worker, kind='ARBITRARY')]:
            result = sync_offline_batch(self.device, [raw])
            self.assertEqual(result['results'][0]['result'], 'rejected', result)
        self.assertEqual(session.events.count(), before)

    def test_manager_replay_preserves_the_signed_choice(self):
        worker, session = self.prepare_worker('BREAK_START')
        raw = self.signed(worker, kind='PAID', needs_review=True)
        result = sync_offline_batch(self.device, [raw])
        self.assertEqual(result['results'][0]['result'], 'needs_review', result)
        evidence = KioskAttendanceEvent.objects.get(event_id=raw['event_id'])
        pending = self.api.get('/api/v1/attendance/manager/kiosk-review/pending/', {'pharmacy_id': self.pharmacy.pk})
        self.assertEqual(pending.status_code, 200, pending.data)
        self.assertEqual(pending.data[0]['break_kind'], 'PAID')
        response = self.decide(evidence)
        self.assertEqual(response.status_code, 200, response.data)
        event = AttendanceEvent.objects.get(pk=response.data['attendance_event_id'])
        self.assertEqual((event.break_kind, event.session_id), ('PAID', session.pk))
