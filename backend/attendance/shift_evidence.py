"""Worker-owned M18 safe offline evidence. It cannot create a booking or a paid clock event."""
import hashlib
import json
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from django.utils.cache import patch_vary_headers
from django.utils.dateparse import parse_datetime
from rest_framework import permissions, serializers
from rest_framework.exceptions import APIException, NotFound, PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from attendance.eligibility import is_draft_roster_assignment
from attendance.models import WorkerShiftEvidence
from shifts.engagement import assignment_allows_arrival_stamp, direct_pharmacy_staff_membership
from shifts.models import ShiftOffer, ShiftSlotAssignment
from shifts.occurrences import assignment_occurrence


class EvidenceConflict(APIException):
    status_code = 409


class ShiftEvidenceInput(serializers.Serializer):
    request_id = serializers.UUIDField()
    kind = serializers.ChoiceField(choices=('note', 'location'))
    assignment_id = serializers.IntegerField(min_value=1)
    shift_id = serializers.IntegerField(min_value=1)
    slot_id = serializers.IntegerField(min_value=1)
    work_date = serializers.DateField()
    expected_start = serializers.DateTimeField()
    expected_end = serializers.DateTimeField()
    observed_at = serializers.DateTimeField()
    note = serializers.CharField(max_length=1000, required=False, allow_blank=False)
    latitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=-90, max_value=90, required=False)
    longitude = serializers.DecimalField(max_digits=10, decimal_places=6, min_value=-180, max_value=180, required=False)
    accuracy_m = serializers.DecimalField(max_digits=7, decimal_places=2, min_value=0, max_value=10000, required=False)

    def validate(self, attrs):
        if set(self.initial_data) - set(self.fields):
            raise serializers.ValidationError('Unsupported shift evidence fields.')
        for field in ('expected_start', 'expected_end', 'observed_at'):
            raw = self.initial_data.get(field)
            parsed = parse_datetime(raw) if isinstance(raw, str) else None
            if parsed is None or timezone.is_naive(parsed):
                raise serializers.ValidationError({field: 'Include the original time zone offset.'})
        location = ('latitude', 'longitude', 'accuracy_m')
        if attrs['kind'] == 'note':
            if not attrs.get('note') or any(field in attrs for field in location):
                raise serializers.ValidationError('A personal note requires text and cannot include location data.')
        elif 'note' in attrs or any(field not in attrs for field in location):
            raise serializers.ValidationError('An arrival stamp requires location and accuracy, without a note.')
        return attrs


def evidence_row(row):
    return {
        'id': row.pk, 'request_id': str(row.request_id), 'kind': row.kind,
        'shift_id': row.shift_id, 'slot_id': row.slot_id, 'work_date': str(row.work_date),
        'observed_at': row.observed_at.astimezone(UTC).isoformat(),
        'received_at': row.received_at.astimezone(UTC).isoformat(),
        'note': row.note, 'latitude': str(row.latitude) if row.latitude is not None else None,
        'longitude': str(row.longitude) if row.longitude is not None else None,
        'accuracy_m': str(row.accuracy_m) if row.accuracy_m is not None else None,
        'status': 'recorded', 'attendance_approved': False,
    }


def _booked_bounds(assignment):
    occurrence = assignment_occurrence(assignment)
    zone = ZoneInfo(occurrence['timezone'])
    date = serializers.DateField().run_validation(occurrence['date'])
    start = serializers.TimeField().run_validation(occurrence['start_time'])
    end = serializers.TimeField().run_validation(occurrence['end_time'])
    return (datetime.combine(date, start, zone),
            datetime.combine(date + timedelta(days=int(end <= start)), end, zone))


@transaction.atomic
def record_shift_evidence(user, payload):
    parsed = ShiftEvidenceInput(data=payload)
    parsed.is_valid(raise_exception=True)
    data = parsed.validated_data
    fingerprint = hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(',', ':'),
                                             allow_nan=False).encode()).hexdigest()
    user = get_user_model().objects.select_for_update().get(pk=user.pk)
    if not user.is_active or user.role not in ('PHARMACIST', 'OTHER_STAFF'):
        raise PermissionDenied('An active worker account is required to record personal shift evidence.')
    receipt = WorkerShiftEvidence.objects.filter(user=user, request_id=data['request_id']).first()
    if receipt:
        if receipt.fingerprint != fingerprint:
            raise EvidenceConflict({'code': 'IDEMPOTENCY_PAYLOAD_MISMATCH',
                                    'detail': 'This request has already recorded different evidence.'})
        # Acknowledging an already-recorded immutable fact does not authorize another write.
        return evidence_row(receipt)
    now = timezone.now()
    if not now - timedelta(days=14) <= data['observed_at'] <= now + timedelta(minutes=5):
        raise EvidenceConflict({'code': 'OFFLINE_CHANGE_EXPIRED',
                                'detail': 'This draft is too old or has an invalid device time. Review it again.'})
    assignment = ShiftSlotAssignment.objects.select_for_update(of=('self',)).filter(
        pk=data['assignment_id'], user=user, shift_id=data['shift_id'], slot_id=data['slot_id'],
    ).select_related('slot', 'source_offer', 'shift__pharmacy').filter(
        # The occurrence, not just the recurring template, identifies the booking.
        slot_date=data['work_date'],
    ).first()
    if assignment is None:
        # Older non-recurring assignments may not yet have slot_date populated.
        assignment = ShiftSlotAssignment.objects.select_for_update(of=('self',)).filter(
            pk=data['assignment_id'], user=user, shift_id=data['shift_id'], slot_id=data['slot_id'], slot_date__isnull=True,
            slot__date=data['work_date'], slot__is_recurring=False,
        ).select_related('slot', 'source_offer', 'shift__pharmacy').first()
    if assignment is None:
        raise NotFound('This shift occurrence is no longer booked to your account.')
    if (getattr(assignment, 'cover_released_at', None) is not None
            or assignment.slot.unpublished_at is not None
            or (assignment.shift.is_roster_container and is_draft_roster_assignment(assignment))
            or (assignment.source_offer_id and assignment.source_offer.status != ShiftOffer.Status.ACCEPTED)):
        raise EvidenceConflict({'code': 'BOOKING_CHANGED', 'detail': 'This booking is no longer current.'})
    start, end = _booked_bounds(assignment)
    if start != data['expected_start'] or end != data['expected_end']:
        raise EvidenceConflict({'code': 'BOOKING_CHANGED',
                                'detail': 'The booked times changed. Refresh the shift and review this draft.'})
    if data['kind'] == 'location':
        if not assignment_allows_arrival_stamp(assignment, is_direct_staff=bool(
                direct_pharmacy_staff_membership(user=user, pharmacy=assignment.shift.pharmacy))):
            raise PermissionDenied('The optional phone arrival stamp is for locum bookings. Staff use attendance.')
        if not start - timedelta(hours=2) <= data['observed_at'] <= end:
            raise EvidenceConflict({'code': 'OUTSIDE_ARRIVAL_WINDOW',
                                    'detail': 'An arrival stamp must be captured near the booked shift.'})
    row = WorkerShiftEvidence.objects.create(
        user=user, assignment=assignment, request_id=data['request_id'], fingerprint=fingerprint,
        kind=data['kind'], shift_id=assignment.shift_id, slot_id=assignment.slot_id,
        work_date=data['work_date'], booked_start=start, booked_end=end,
        observed_at=data['observed_at'], note=data.get('note', ''),
        latitude=data.get('latitude'), longitude=data.get('longitude'), accuracy_m=data.get('accuracy_m'),
    )
    return evidence_row(row)


class WorkerShiftEvidenceView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        patch_vary_headers(response, ('Authorization', 'Cookie'))
        return response

    def get(self, request):
        # This private projection never discloses a colleague's notes or coordinates.
        rows = WorkerShiftEvidence.objects.filter(user=request.user).order_by('-received_at', '-pk')[:100]
        return Response([evidence_row(row) for row in rows])

    def post(self, request):
        return Response(record_shift_evidence(request.user, request.data))
