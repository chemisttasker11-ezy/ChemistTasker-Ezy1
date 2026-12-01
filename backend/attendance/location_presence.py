"""Server-only GPS presence proof consumed by the canonical attendance engine.

Device locations are evidence, not tamper-proof attestation. No coordinates leave
this validation boundary for storage. Activation requires explicit configured
limits; none of the values below are a new owner-approved location policy.
"""
from dataclasses import dataclass
from datetime import timedelta
import hashlib
import json
import math

from django.conf import settings
from django.core import signing
from django.core.exceptions import ValidationError
from django.utils import timezone
from rest_framework.exceptions import APIException

from attendance.eligibility import AttendanceEligibilityResult, EligibilityType
from attendance.shift_evidence import _booked_bounds
from shifts.engagement import assignment_allows_arrival_stamp, direct_pharmacy_staff_membership

CHALLENGE_SALT = 'attendance.location.v1'


class LocationAttendanceError(APIException):
    status_code = 409

    def __init__(self, code, detail, *, status_code=409):
        self.status_code = status_code
        super().__init__({'code': code, 'detail': detail})


def location_policy():
    policy = getattr(settings, 'ATTENDANCE_LOCATION_POLICY', {})
    keys = ('radius_m', 'max_accuracy_m', 'max_age_seconds', 'challenge_max_age_seconds')
    if not isinstance(policy, dict) or policy.get('enabled') is not True:
        raise LocationAttendanceError('LOCATION_NOT_CONFIGURED',
            'Location attendance is not enabled. You can use the pharmacy kiosk or ask its manager for help.')
    result = {}
    for key in keys:
        value = policy.get(key)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value <= 0:
            raise LocationAttendanceError('LOCATION_NOT_CONFIGURED',
                'Location attendance limits have not been configured. Use another attendance method.')
        result[key] = float(value)
    return result


def require_worker(user):
    if (not user.is_active or user.role not in ('PHARMACIST', 'OTHER_STAFF')
            or getattr(user, 'deleted_at', None) is not None):
        raise LocationAttendanceError('LOCATION_UNAVAILABLE',
            'An active worker account is required for location attendance.', status_code=403)


def require_locum_assignment(user, assignment, *, now, action):
    if assignment is None or assignment.user_id != user.pk:
        raise LocationAttendanceError('BOOKING_CHANGED',
            'This shift is no longer booked to your account. Refresh your shifts.', status_code=404)
    if not assignment_allows_arrival_stamp(assignment, is_direct_staff=bool(
            direct_pharmacy_staff_membership(user=user, pharmacy=assignment.shift.pharmacy))):
        raise LocationAttendanceError('BOOKING_CHANGED',
            'Location attendance is available only for your current confirmed locum bookings.')
    try:
        start, end = _booked_bounds(assignment)
    except (ValueError, TypeError, KeyError):
        raise LocationAttendanceError('BOOKING_CHANGED', 'Refresh this booking before recording attendance.')
    # Reuse the established attendance clock-in window. Clock-out belongs to the
    # existing session and remains possible after that window, as for QR/PIN.
    if action == 'CLOCK_IN' and not start - timedelta(hours=2) <= now <= end + timedelta(hours=2):
        raise LocationAttendanceError('OUTSIDE_ATTENDANCE_WINDOW',
            'Location clock-in is available near the booked shift. Use manager review for a correction.')
    return start, end


def pharmacy_coordinates(pharmacy):
    values = (pharmacy.latitude, pharmacy.longitude)
    try:
        lat, lon = (float(value) for value in values)
        valid = all(math.isfinite(value) for value in (lat, lon)) and -90 <= lat <= 90 and -180 <= lon <= 180
    except (TypeError, ValueError, OverflowError):
        valid = False
    if not valid:
        raise LocationAttendanceError('PHARMACY_LOCATION_UNAVAILABLE',
            'This pharmacy has no usable location. Use its kiosk or contact the manager.')
    return lat, lon


def booking_version(assignment):
    start, end = _booked_bounds(assignment)
    lat, lon = pharmacy_coordinates(assignment.shift.pharmacy)
    # The snapshot is signed, not exposed. A moved pharmacy or amended occurrence
    # requires a new challenge rather than silently changing what was verified.
    payload = [assignment.pk, assignment.user_id, assignment.shift_id, assignment.slot_id,
        assignment.shift.pharmacy_id, start.isoformat(), end.isoformat(), lat, lon]
    return hashlib.sha256(json.dumps(payload, separators=(',', ':')).encode()).hexdigest()


def read_challenge(token, *, user, assignment, action, policy):
    try:
        data = signing.loads(token, salt=CHALLENGE_SALT, max_age=policy['challenge_max_age_seconds'])
    except signing.SignatureExpired:
        raise LocationAttendanceError('LOCATION_CHALLENGE_EXPIRED',
            'The location check expired. Check your location again.')
    except (signing.BadSignature, TypeError, ValueError):
        raise LocationAttendanceError('LOCATION_CHALLENGE_INVALID',
            'This location check is invalid. Start again from your shift.')
    if (not isinstance(data, dict) or data.get('user') != user.pk or data.get('assignment') != assignment.pk
            or data.get('action') != action or not isinstance(data.get('nonce'), str)):
        raise LocationAttendanceError('LOCATION_CHALLENGE_INVALID',
            'This location check does not belong to the selected shift and account.')
    if data.get('booking') != booking_version(assignment):
        raise LocationAttendanceError('BOOKING_CHANGED', 'The booking or pharmacy location changed. Refresh and try again.')
    return data


def distance_metres(lat1, lon1, lat2, lon2):
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi, dlon = phi2 - phi1, math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlon / 2) ** 2
    return 6371008.8 * 2 * math.asin(math.sqrt(min(1.0, max(0.0, a))))


@dataclass(frozen=True)
class VerifiedLocationPresence:
    """Trusted in-process proof; this type is never constructed from a JSON flag."""
    user_id: int
    pharmacy_id: int
    action: str
    assignment: object
    session_id: object
    verified_at: object
    evidence: dict

    def require_match(self, *, user, pharmacy_id, action, now, session_id=None):
        if (self.user_id != user.pk or self.pharmacy_id != pharmacy_id or self.action != action
                or self.verified_at != now or (action == 'CLOCK_OUT' and self.session_id != session_id)):
            raise ValidationError('The verified location does not match this attendance action.')

    def eligibility(self):
        return AttendanceEligibilityResult(is_eligible=True,
            eligibility_type=EligibilityType.CONFIRMED_ASSIGNMENT, is_provisional=False,
            assignment=self.assignment)


def verify_presence(*, user, assignment, data, challenge, policy, now):
    if data.get('mocked') is True:
        raise LocationAttendanceError('LOCATION_MOCKED',
            'This device reported a simulated location. Use another attendance method.')
    age = (now - data['observed_at']).total_seconds()
    # No future timestamps are accepted: device time never becomes attendance time.
    if age < 0 or age > policy['max_age_seconds']:
        raise LocationAttendanceError('LOCATION_STALE',
            'Your location is out of date or the device clock is incorrect. Check your location again.')
    if data['accuracy_m'] > policy['max_accuracy_m']:
        raise LocationAttendanceError('LOCATION_INACCURATE',
            'Location accuracy is too low. Move to a clearer area and try again, or use the kiosk.')
    lat, lon = pharmacy_coordinates(assignment.shift.pharmacy)
    distance = distance_metres(lat, lon, data['latitude'], data['longitude'])
    # Accuracy cannot extend the allowed radius. Require the whole reported
    # uncertainty circle to fit within the configured pharmacy area.
    if distance + data['accuracy_m'] > policy['radius_m']:
        raise LocationAttendanceError('LOCATION_OUTSIDE_AREA',
            'Your location could not be verified within this pharmacy area. Try again at the pharmacy or use the kiosk.')
    evidence = {'observed_at': data['observed_at'].isoformat(),
        'distance_m': round(distance, 2), 'accuracy_m': data['accuracy_m'],
        'policy': policy}
    return VerifiedLocationPresence(user.pk, assignment.shift.pharmacy_id, data['action'], assignment,
        challenge.get('session'), now, evidence)
