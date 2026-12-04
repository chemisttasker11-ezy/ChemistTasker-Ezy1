"""Optional locum GPS entry point into canonical attendance transitions."""
from datetime import timedelta
import hashlib
import json
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core import signing
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from attendance.approvals import get_effective_session_timeline
from attendance.location_presence import (
    CHALLENGE_SALT, LocationAttendanceError, booking_version, location_policy,
    pharmacy_coordinates, read_challenge, require_locum_assignment, require_worker, verify_presence,
)
from attendance.shift_evidence import _booked_bounds
from attendance.models import AttendanceEvent, AttendanceSession, LocationClockReceipt
from attendance.transitions import clock_in, clock_out, get_active_session_status
from organizations.models import Pharmacy
from organizations.timezone import get_booking_timezone
from shifts.models import Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment


def _fresh_worker(user, *, lock=False):
    query = get_user_model().objects
    if lock:
        query = query.select_for_update(no_key=True)
    current = query.get(pk=user.pk)
    require_worker(current)
    return current


def _assignments(user):
    return ShiftSlotAssignment.objects.filter(user=user).select_related('shift__pharmacy', 'source_offer', 'slot')


def _locked_assignment(user, assignment_id):
    """Use booking order: Shift -> pharmacy -> offer -> worker -> slot -> assignment.

    The user lock also serializes all online attendance methods. Re-read after
    acquiring every lock; stale request objects never confer booking authority.
    """
    original = _assignments(user).filter(pk=assignment_id).first()
    if original is None:
        raise LocationAttendanceError('BOOKING_CHANGED', 'This booking is no longer available.', status_code=404)
    shift = Shift.objects.select_for_update().filter(pk=original.shift_id).first()
    if shift is None:
        raise LocationAttendanceError('BOOKING_CHANGED', 'This booking is no longer available.', status_code=404)
    Pharmacy.objects.select_for_update(no_key=True).get(pk=shift.pharmacy_id)
    if original.source_offer_id:
        ShiftOffer.objects.select_for_update().filter(pk=original.source_offer_id).first()
    user = _fresh_worker(user, lock=True)
    ShiftSlot.objects.select_for_update().filter(pk=original.slot_id, shift=shift).first()
    current = _assignments(user).select_for_update(of=('self',), no_key=True).filter(
        pk=assignment_id, shift_id=original.shift_id, slot_id=original.slot_id,
        source_offer_id=original.source_offer_id,
    ).first()
    if current is None:
        raise LocationAttendanceError('BOOKING_CHANGED', 'This booking changed. Refresh your shifts.')
    return user, current


def _session_for_action(user, assignment, action, observed_session_id=None):
    session = AttendanceSession.objects.select_for_update().filter(user=user, ended_at__isnull=True).first()
    if action == 'CLOCK_IN':
        if session:
            code = 'ALREADY_CLOCKED_IN' if session.assignment_id == assignment.pk else 'OTHER_ATTENDANCE_ACTIVE'
            raise LocationAttendanceError(code, 'You already have an open attendance session. Review attendance first.')
        last = AttendanceSession.objects.filter(user=user, pharmacy_id=assignment.shift.pharmacy_id,
            ended_at__isnull=False).order_by('-ended_at').first()
        return last.pk if last else None
    if session is None:
        raise LocationAttendanceError('ALREADY_CLOCKED_OUT', 'You have no open attendance session. Review your attendance history.')
    if (session.assignment_id != assignment.pk or session.pharmacy_id != assignment.shift.pharmacy_id
            or (observed_session_id is not None and session.pk != observed_session_id)):
        raise LocationAttendanceError('STALE_CONFIRMATION', 'Your open attendance session changed. Refresh before clocking out.')
    return session.pk


def _assignment_row(assignment):
    start, end = _booked_bounds(assignment)
    return {'assignment_id': assignment.pk, 'shift_id': assignment.shift_id, 'slot_id': assignment.slot_id,
        'work_date': str(assignment.slot_date or assignment.slot.date),
        'pharmacy_id': assignment.shift.pharmacy_id, 'pharmacy_name': assignment.shift.pharmacy.name,
        'starts_at': start.isoformat(), 'ends_at': end.isoformat(), 'timezone': start.tzinfo.key}


def location_status(user, assignment_id=None):
    user = _fresh_worker(user)
    now = timezone.now()
    policy, code, detail = None, None, 'Optional location attendance uses a foreground location check.'
    try:
        policy = location_policy()
    except LocationAttendanceError as exc:
        code, detail = str(exc.detail['code']), str(exc.detail['detail'])
    active = get_active_session_status(user)
    if active is not None:
        active = {'has_active_session': True, **active}
        active['assignment_id'] = AttendanceSession.objects.get(pk=active['session_id']).assignment_id
    candidates = _assignments(user)
    if assignment_id is not None:
        candidates = candidates.filter(pk=assignment_id)
    else:
        # Mirrors attendance's nearby-occurrence search while retaining an active
        # session's assignment even if clock-out happens after its scheduled date.
        near = Q(slot_date__gte=now.date()-timedelta(days=2), slot_date__lte=now.date()+timedelta(days=1))
        near |= Q(slot_date__isnull=True, slot__date__gte=now.date()-timedelta(days=2),
                  slot__date__lte=now.date()+timedelta(days=1))
        if active and active.get('assignment_id'):
            near |= Q(pk=active['assignment_id'])
        candidates = candidates.filter(near)
    rows = []
    for assignment in candidates.order_by('slot_date', 'pk')[:100]:
        try:
            action = 'CLOCK_OUT' if active and active.get('assignment_id') == assignment.pk else 'CLOCK_IN'
            require_locum_assignment(user, assignment, now=now, action=action)
            row = _assignment_row(assignment)
            try:
                pharmacy_coordinates(assignment.shift.pharmacy)
                row.update(available=policy is not None, code=code, detail=detail)
            except LocationAttendanceError as exc:
                row.update(available=False, code=str(exc.detail['code']), detail=str(exc.detail['detail']))
            rows.append(row)
        except LocationAttendanceError:
            continue
    sessions = AttendanceSession.objects.filter(user=user).select_related('pharmacy', 'assignment')
    if assignment_id is not None:
        sessions = sessions.filter(assignment_id=assignment_id)
    history = [{'session_id': row.pk, 'assignment_id': row.assignment_id,
        'pharmacy_id': row.pharmacy_id, 'pharmacy_name': row.pharmacy.name,
        'started_at': row.started_at, 'ended_at': row.ended_at,
        'timezone': get_booking_timezone(row.pharmacy,
            row.assignment.engagement_terms_snapshot if row.assignment else None).key,
        'timeline': get_effective_session_timeline(row)} for row in sessions.order_by('-started_at', '-pk')[:20]]
    return {'enabled': policy is not None, 'code': code, 'detail': detail, 'policy': policy,
        'assignments': rows, 'active_session': active, 'history': history}


@transaction.atomic
def create_location_challenge(user, data):
    policy = location_policy()
    user, assignment = _locked_assignment(user, data['assignment_id'])
    now = timezone.now()
    require_locum_assignment(user, assignment, now=now, action=data['action'])
    session_id = _session_for_action(user, assignment, data['action'], data.get('observed_session_id'))
    payload = {'user': user.pk, 'assignment': assignment.pk, 'booking': booking_version(assignment),
        'action': data['action'], 'session': session_id, 'nonce': str(uuid4())}
    challenge = signing.dumps(payload, salt=CHALLENGE_SALT, compress=False)
    return {'challenge': challenge, 'assignment_id': assignment.pk, 'action': data['action'],
        'observed_session_id': session_id,
        'expires_at': (now+timedelta(seconds=policy['challenge_max_age_seconds'])).isoformat()}


def _receipt_response(receipt, *, replayed):
    event, session = receipt.event, receipt.event.session
    response = {'session_id': session.pk, 'pharmacy_id': session.pharmacy_id,
        'pharmacy_name': session.pharmacy.name, 'started_at': session.started_at.isoformat(),
        'event_id': event.pk, 'replayed': replayed,
        'status': 'CLOCKED_IN' if event.event_type == 'CLOCK_IN' else 'CLOCKED_OUT'}
    if event.event_type == 'CLOCK_OUT':
        response.update(ended_at=event.occurred_at.isoformat(), clock_out_note=event.clock_out_note)
    else:
        response['is_provisional'] = session.is_provisional
    return response


def _replay(user, request_id, fingerprint):
    receipt = LocationClockReceipt.objects.filter(user=user, request_id=request_id).select_related(
        'event__session__pharmacy').first()
    if receipt:
        if receipt.fingerprint != fingerprint:
            raise LocationAttendanceError('IDEMPOTENCY_PAYLOAD_MISMATCH',
                'This request already recorded different attendance. Review your history before trying again.')
        return _receipt_response(receipt, replayed=True)
    return None


@transaction.atomic
def record_location_clock(user, data):
    user = _fresh_worker(user)
    fingerprint = hashlib.sha256(json.dumps(data, sort_keys=True, separators=(',', ':'),
        allow_nan=False, default=str).encode()).hexdigest()
    replay = _replay(user, data['request_id'], fingerprint)
    if replay:
        return replay
    policy = location_policy()
    user, assignment = _locked_assignment(user, data['assignment_id'])
    replay = _replay(user, data['request_id'], fingerprint)
    if replay:
        return replay
    now = timezone.now()
    require_locum_assignment(user, assignment, now=now, action=data['action'])
    challenge = read_challenge(data['challenge'], user=user, assignment=assignment, action=data['action'], policy=policy)
    if LocationClockReceipt.objects.filter(challenge_id=challenge['nonce']).exists():
        raise LocationAttendanceError('LOCATION_CHALLENGE_INVALID',
            'This location check has already been used. Review attendance or check your location again.')
    session_id = _session_for_action(user, assignment, data['action'], data.get('observed_session_id'))
    if challenge.get('session') != session_id or (
            data.get('confirm_opposite') and data.get('observed_session_id') != session_id):
        raise LocationAttendanceError('STALE_CONFIRMATION', 'Attendance changed. Refresh and check your location again.')
    proof = verify_presence(user=user, assignment=assignment, data=data, challenge=challenge, policy=policy, now=now)
    if data['action'] == 'CLOCK_IN':
        session, event = clock_in(user, assignment.shift.pharmacy, assignment_id=assignment.pk,
            request_id=data['request_id'], occurred_at=now, location_presence=proof,
            confirm_opposite=data.get('confirm_opposite', False), expected_closed_session_id=session_id)
    else:
        session, event = clock_out(user, request_id=data['request_id'], occurred_at=now, location_presence=proof,
            confirm_opposite=data.get('confirm_opposite', False), expected_session_id=session_id, note=data.get('note', ''))
    if event.source != AttendanceEvent.Source.MOBILE_GPS or event.request_id != data['request_id']:
        raise LocationAttendanceError('STALE_CONFIRMATION', 'Attendance changed while recording. Review your attendance history.')
    receipt = LocationClockReceipt.objects.create(user=user, request_id=data['request_id'],
        challenge_id=challenge['nonce'], fingerprint=fingerprint, event=event, verification=proof.evidence)
    return _receipt_response(receipt, replayed=False)
