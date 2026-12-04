"""Additive installed-app location evidence in the disposable native backend.

The seed creates a synthetic booking and clearly non-GPS historical attendance.
Only the installed application may create new GPS events. A simulator reporting
mocked location must be refused; that outcome is negative evidence, not a GPS
clocking pass. Run after the original invoice/PDF verifier and before QR work.
"""
from datetime import timedelta
from decimal import Decimal
import hashlib
import json
from pathlib import Path
from zoneinfo import ZoneInfo

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.serializers.json import DjangoJSONEncoder
from django.db import transaction
from django.utils import timezone

from testing import native_engine_fixture as native


WORKER_EMAIL = 'native-smoke@example.test'
PHARMACY_NAME = 'Native GPS Fixture Pharmacy'
BASELINE = '/tmp/native-location-baseline.json'
FLOW = '/tmp/native-location-attendance.yaml'
HTTP = '/tmp/native-location-http.jsonl'
STATUS = '/api/v1/attendance/worker/location-status/'
CHALLENGE = '/api/v1/attendance/worker/location-challenge/'
CLOCK = '/api/v1/attendance/worker/location-clock/'
SYNTHETIC_LOCATION_POLICY = {'enabled': True, 'radius_m': 100, 'max_accuracy_m': 25,
    'max_age_seconds': 60, 'challenge_max_age_seconds': 120}


def guard():
    native.guard()
    if (getattr(settings, 'NATIVE_LOCATION_ACCEPTANCE', False) is not True
            or getattr(settings, 'ATTENDANCE_LOCATION_POLICY', None) != SYNTHETIC_LOCATION_POLICY):
        raise RuntimeError('Native location fixtures require the explicit synthetic native location policy.')


def _http_path():
    return Path(getattr(settings, 'NATIVE_LOCATION_HTTP_PATH', HTTP))


class NativeLocationAcceptanceMiddleware:
    """Record response metadata only; never retain GPS, signed proof or bodies."""
    def __init__(self, get_response):
        guard()
        native.install_network_fence()
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.path in {STATUS, CHALLENGE, CLOCK}:
            guard()
            data = getattr(response, 'data', {})
            data = data if isinstance(data, dict) else {}
            record = {'method': request.method, 'path': request.path, 'status': response.status_code,
                'worker_id': getattr(request.user, 'pk', None)}
            if request.path == STATUS and response.status_code == 200:
                record.update(enabled=data['enabled'],
                    assignment_ids=[row['assignment_id'] for row in data['assignments']],
                    history_session_ids=[row['session_id'] for row in data['history']])
            for key in ('code', 'event_id', 'session_id', 'assignment_id', 'action'):
                if key in data:
                    record[key] = data[key]
            if request.path == CLOCK and 'status' in data:
                record['outcome'] = data['status']
            native._append(_http_path(), record)
        return response


def _snapshot(queryset):
    rows = list(queryset.order_by('pk').values())
    encoded = json.dumps(rows, cls=DjangoJSONEncoder, sort_keys=True, separators=(',', ':')).encode()
    return {'rows': len(rows), 'sha256': hashlib.sha256(encoded).hexdigest()}


def _unchanged_snapshot():
    from memberships.models import Membership
    from shifts.models import Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment
    from testing.package_c_native_fixture import financial_snapshot
    result = financial_snapshot()
    for model in (Membership, Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment):
        result[model._meta.label_lower] = _snapshot(model.objects.all())
    return result


def _materialize_flow(baseline, path, location_permission):
    template = Path(settings.BASE_DIR).parent / 'frontend_mobile/.maestro/native-location-attendance.yaml'
    flow = template.read_text()
    for name, value in {'ASSIGNMENT': baseline['assignment_id'], 'HISTORY': baseline['history_session_id']}.items():
        token = f'__NATIVE_LOCATION_{name}__'
        assert type(value) is int and value > 0 and token in flow, 'Invalid native location fixture identifier.'
        flow = flow.replace(token, str(value))
    permission_token = '__NATIVE_LOCATION_PERMISSION__'
    assert flow.count(permission_token) == 1, 'Expected one native location permission placeholder.'
    flow = flow.replace(permission_token, location_permission)
    assert '__NATIVE_LOCATION_' not in flow, 'Unresolved location fixture placeholder.'
    Path(path).write_text(flow)
    return hashlib.sha256(flow.encode()).hexdigest()


@transaction.atomic
def seed_native_location(*, baseline_path=BASELINE, flow_path=FLOW, platform='android'):
    guard()
    location_permission = {'android': 'allow', 'ios': 'inuse'}.get(platform)
    if location_permission is None:
        raise ValueError('Unsupported native location fixture platform.')
    from attendance.models import AttendanceEvent, AttendanceSession, LocationClockReceipt
    from organizations.models import Pharmacy
    from shifts.models import Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment
    worker = get_user_model().objects.get(email=WORKER_EMAIL, role='PHARMACIST', is_active=True)
    existing = Pharmacy.objects.select_related('owner__user').get(name='Native Pharmacy A')
    if existing.owner_id is None or Pharmacy.objects.filter(name=PHARMACY_NAME).exists():
        raise RuntimeError('Seed once after the original native fixtures and their invoice verification.')
    if AttendanceSession.objects.filter(user=worker, ended_at__isnull=True).exists():
        raise RuntimeError('Existing native attendance must be closed before the additive GPS fixture.')
    pharmacy = Pharmacy.objects.create(name=PHARMACY_NAME, owner=existing.owner, verified=True,
        timezone='Australia/Brisbane', state='QLD', latitude=Decimal('-27.469800'), longitude=Decimal('153.025100'))
    now = timezone.now().astimezone(ZoneInfo(pharmacy.timezone))
    start = (now - timedelta(hours=1)).replace(second=0, microsecond=0)
    end = (now + timedelta(hours=4)).replace(second=0, microsecond=0)
    shift = Shift.objects.create(pharmacy=pharmacy, created_by=existing.owner.user,
        role_needed='PHARMACIST', employment_type='LOCUM', description='Synthetic native location booking')
    slot = ShiftSlot.objects.create(shift=shift, date=start.date(), start_time=start.time(), end_time=end.time(), rate='70')
    terms = {'booking_site': {'timezone': pharmacy.timezone, 'state': pharmacy.state},
        'occurrences': [{'slot_id': slot.pk, 'date': str(start.date()),
            'start_time': start.time().isoformat(), 'end_time': end.time().isoformat(), 'agreed_rate': '70.00'}]}
    offer = ShiftOffer.objects.create(shift=shift, slot=slot, user=worker, status='ACCEPTED',
        offered_slot_date=start.date(), offered_start_time=start.time(), offered_end_time=end.time(), offered_rate='70',
        settlement_channel='INVOICE', engagement_kind='INDEPENDENT_CONTRACTOR', payment_preference_snapshot='ABN',
        engagement_terms_snapshot=terms, engagement_terms_accepted_at=now-timedelta(hours=2))
    assignment = ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=start.date(), user=worker,
        source_offer=offer, unit_rate='70', settlement_channel='INVOICE', engagement_kind='INDEPENDENT_CONTRACTOR',
        payment_preference_snapshot='ABN', engagement_terms_snapshot=terms,
        engagement_terms_accepted_at=offer.engagement_terms_accepted_at)
    # Seeded read-only history is not a device GPS event or location receipt.
    history = AttendanceSession.objects.create(user=worker, pharmacy=pharmacy, assignment=assignment,
        started_at=start+timedelta(minutes=5), ended_at=now-timedelta(minutes=10))
    AttendanceEvent.objects.create(session=history, event_type='CLOCK_IN', source='MANAGER', occurred_at=history.started_at)
    AttendanceEvent.objects.create(session=history, event_type='CLOCK_OUT', source='MANAGER', occurred_at=history.ended_at,
        clock_out_note='Synthetic history for installed-app display; not GPS evidence.')
    baseline = {'worker_id': worker.pk, 'pharmacy_id': pharmacy.pk, 'assignment_id': assignment.pk,
        'history_session_id': history.pk, 'timezone': pharmacy.timezone, 'unchanged': _unchanged_snapshot()}
    for model in (AttendanceSession, AttendanceEvent, LocationClockReceipt):
        baseline[model.__name__] = {'ids': list(model.objects.order_by('pk').values_list('pk', flat=True)),
            'snapshot': _snapshot(model.objects.all())}
    baseline['http_start'] = len(native._records(_http_path()))
    baseline['flow_sha256'] = _materialize_flow(baseline, flow_path, location_permission)
    Path(baseline_path).write_text(json.dumps(baseline, sort_keys=True, indent=2) + '\n')
    print('NATIVE_LOCATION_SYNTHETIC_BOOKING_AND_NON_GPS_HISTORY=READY')


def verify_native_location(*, baseline_path=BASELINE, flow_path=FLOW):
    """Pair with the mandatory installed flow; API tests alone are not device proof."""
    guard()
    from attendance.models import AttendanceEvent, AttendanceSession, LocationClockReceipt
    baseline = json.loads(Path(baseline_path).read_text())
    assert hashlib.sha256(Path(flow_path).read_bytes()).hexdigest() == baseline['flow_sha256'], 'Native location flow changed.'
    assert _unchanged_snapshot() == baseline['unchanged'], 'Location work changed finance, memberships or accepted bookings.'
    assert not native._records(native._path('NATIVE_ENGINE_NETWORK_PATH', native.NETWORK)), 'External network IO was attempted.'
    for model in (AttendanceSession, AttendanceEvent, LocationClockReceipt):
        before = baseline[model.__name__]
        assert _snapshot(model.objects.filter(pk__in=before['ids'])) == before['snapshot'], 'Pre-existing attendance changed.'
    rows = native._records(_http_path())[baseline['http_start']:]
    assert rows and all(row['worker_id'] == baseline['worker_id'] for row in rows), 'The original native worker must make every location request.'
    reads = [row for row in rows if row['method'] == 'GET' and row['path'] == STATUS and row['status'] == 200]
    assert any(row['enabled'] and row['assignment_ids'] == [baseline['assignment_id']]
        and baseline['history_session_id'] in row['history_session_ids'] for row in reads), 'Installed screen must read its booking and seeded history.'
    events = list(AttendanceEvent.objects.exclude(pk__in=baseline['AttendanceEvent']['ids']).order_by('pk'))
    sessions = list(AttendanceSession.objects.exclude(pk__in=baseline['AttendanceSession']['ids']))
    receipts = list(LocationClockReceipt.objects.exclude(pk__in=baseline['LocationClockReceipt']['ids']))
    if not events:
        assert not sessions and not receipts, 'A refused location action must create no attendance or receipt.'
        assert all(row['method'] == 'GET' and row['path'] == STATUS and row['status'] == 200 for row in rows), 'A client-reported mocked fix must never request a challenge or clock action.'
        print('NATIVE_LOCATION_SCREEN_HISTORY_MOCKED_REFUSAL_NEGATIVE_EVIDENCE=PASS')
        return 'mocked_refusal_negative_evidence'
    assert len(sessions) == 1 and sessions[0].ended_at is not None and not sessions[0].is_provisional
    session = sessions[0]
    assert (session.user_id, session.pharmacy_id, session.assignment_id) == (
        baseline['worker_id'], baseline['pharmacy_id'], baseline['assignment_id'])
    assert [(event.session_id, event.event_type, event.source) for event in events] == [
        (session.pk, 'CLOCK_IN', 'MOBILE_GPS'), (session.pk, 'CLOCK_OUT', 'MOBILE_GPS')]
    assert len(receipts) == 2 and {row.event_id for row in receipts} == {event.pk for event in events}
    assert all(row.user_id == baseline['worker_id'] and not ({'latitude', 'longitude', 'challenge'} & set(row.verification)) for row in receipts)
    assert [(row['action'], row['assignment_id']) for row in rows if row['path'] == CHALLENGE] == [
        ('CLOCK_IN', baseline['assignment_id']), ('CLOCK_OUT', baseline['assignment_id'])]
    clocks = [row for row in rows if row['path'] == CLOCK and row['status'] == 200]
    assert [(row['outcome'], row['event_id']) for row in clocks] == [('CLOCKED_IN', events[0].pk), ('CLOCKED_OUT', events[1].pk)]
    assert all(row['status'] == 200 or row['path'] == CLOCK and row['status'] == 409
        and row.get('code') == 'CONFIRM_OPPOSITE_ACTION' for row in rows), 'Unexpected location failure cannot count as native acceptance.'
    assert any(session.pk in row['history_session_ids'] for row in reads), 'Installed client must refresh the new canonical history.'
    print('NATIVE_LOCATION_SIMULATOR_CANONICAL_CLOCK_IN_OUT=PASS')
    return 'simulator_canonical_clock_in_out'
