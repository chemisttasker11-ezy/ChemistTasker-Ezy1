"""Private posting draft lifecycle with optimistic versioning and delete tombstones."""
import json
import uuid
from datetime import date

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from organizations.access import user_can_manage_pharmacy
from organizations.models import Pharmacy
from shifts.models import ShiftPostingDraft


STRING_FIELDS = set('roleNeeded employmentType description vacancyCount visibility escalationRegion rateType ownerBonus paymentPreference rateWeekday rateSaturday rateSunday ratePublicHoliday rateEarlyMorning rateLateNight ftptPayMode minHourly maxHourly minAnnual maxAnnual superPercent'.split())
BOOL_FIELDS = set('singleUserOnly flexibleTiming postAnonymously hasTravel hasAccommodation isUrgent notifyPharmacyStaff notifyFavoriteStaff notifyChainMembers locumSuperIncluded'.split())
LIST_FIELDS = set('workloadTags supportOnShift mustHave niceToHave slots slotRateRows'.split())
FIELDS = STRING_FIELDS | BOOL_FIELDS | LIST_FIELDS | {'escalationDates', 'dedicatedUserId'}


def validate_payload(value):
    if not isinstance(value, dict) or set(value) - FIELDS:
        raise ValidationError({'payload': 'Use the supported draft form fields only.'})
    if len(json.dumps(value, ensure_ascii=False).encode('utf-8')) > 131072:
        raise ValidationError({'payload': 'The draft is too large.'})
    for key, item in value.items():
        valid = (
            (key in STRING_FIELDS and isinstance(item, str))
            or (key in BOOL_FIELDS and isinstance(item, bool))
            or (key in LIST_FIELDS and isinstance(item, list) and len(item) <= 1500)
            or (key == 'escalationDates' and isinstance(item, dict))
            or (key == 'dedicatedUserId' and (item is None or type(item) is int and item > 0))
        )
        if not valid:
            raise ValidationError({'payload': f'Invalid draft field: {key}.'})
    try:
        for key in ('workloadTags', 'mustHave', 'niceToHave'):
            if not all(isinstance(item, str) and len(item) <= 200 for item in value.get(key, [])):
                raise ValueError
        for row in value.get('supportOnShift', []):
            if not isinstance(row, dict) or not isinstance(row.get('role'), str) or type(row.get('count')) is not int or not 0 <= row['count'] <= 1000:
                raise ValueError
        for row in value.get('slots', []):
            if not isinstance(row, dict) or not all(isinstance(row.get(key), str) for key in ('date', 'startTime', 'endTime')):
                raise ValueError
            start = date.fromisoformat(row['date']) if row['date'] else None
            end = date.fromisoformat(row['recurringEndDate']) if row.get('recurringEndDate') else start
            if (start and end and abs((end - start).days) > 367) or type(row.get('isRecurring')) is not bool:
                raise ValueError
            if not isinstance(row.get('recurringDays'), list) or not all(type(day) is int and 0 <= day <= 6 for day in row['recurringDays']):
                raise ValueError
        for row in value.get('slotRateRows', []):
            if not isinstance(row, dict) or not isinstance(row.get('rate'), str) or type(row.get('dirty', False)) is not bool:
                raise ValueError
        dates = value.get('escalationDates', {})
        if set(dates) - {'LOCUM_CASUAL', 'OWNER_CHAIN', 'REGION', 'ORG_CHAIN', 'PLATFORM'} or not all(item is None or isinstance(item, str) for item in dates.values()):
            raise ValueError
    except (ValueError, TypeError):
        raise ValidationError({'payload': 'The saved form contains invalid dates, rates or requirements.'})
    return value


def serialize_draft(row):
    return {'id': str(row.pk), 'pharmacy_id': row.pharmacy_id, 'revision': row.revision,
            'payload': row.payload, 'created_at': row.created_at.isoformat(), 'updated_at': row.updated_at.isoformat()}


def require_draft_scope(user, pharmacy):
    if not user.is_active or not user_can_manage_pharmacy(user, pharmacy):
        raise PermissionDenied('You cannot manage posting drafts for this pharmacy.')


class PrivateDraftView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        return response


def get_pharmacy(raw_id):
    try:
        pharmacy_id = int(raw_id)
    except (TypeError, ValueError):
        raise ValidationError({'pharmacy_id': 'Choose a pharmacy.'})
    return get_object_or_404(Pharmacy, pk=pharmacy_id)


class PostingDraftListView(PrivateDraftView):

    def get(self, request):
        pharmacy = get_pharmacy(request.query_params.get('pharmacy_id'))
        require_draft_scope(request.user, pharmacy)
        rows = ShiftPostingDraft.objects.filter(user=request.user, pharmacy=pharmacy, deleted_at__isnull=True).order_by('-updated_at', '-id')
        return Response([serialize_draft(row) for row in rows])

    def post(self, request):
        try:
            draft_id = uuid.UUID(str(request.data.get('id')))
        except (ValueError, AttributeError):
            raise ValidationError({'id': 'A stable draft ID is required.'})
        revision = request.data.get('expected_revision')
        if type(revision) is not int or revision < 0:
            raise ValidationError({'expected_revision': 'A non-negative revision is required.'})
        pharmacy = get_pharmacy(request.data.get('pharmacy_id'))
        require_draft_scope(request.user, pharmacy)
        payload = validate_payload(request.data.get('payload'))
        with transaction.atomic():
            row = ShiftPostingDraft.objects.select_for_update().filter(pk=draft_id).first()
            if row is None:
                if revision != 0:
                    raise NotFound('The saved draft is no longer available.')
                row, created = ShiftPostingDraft.objects.get_or_create(pk=draft_id, defaults={
                    'user': request.user, 'pharmacy': pharmacy, 'payload': payload,
                })
                if created:
                    return Response(serialize_draft(row), status=status.HTTP_201_CREATED)
                row = ShiftPostingDraft.objects.select_for_update().get(pk=draft_id)
            if row.user_id != request.user.pk or row.pharmacy_id != pharmacy.pk or row.deleted_at:
                raise NotFound('The saved draft is no longer available.')
            if row.revision == revision + 1 and row.payload == payload:
                return Response(serialize_draft(row))  # the same unknown-outcome write
            if row.revision != revision:
                return Response({'detail': 'This draft changed on another device. Reload it before saving.', 'code': 'DRAFT_CHANGED'}, status=409)
            row.payload = payload
            row.revision += 1
            row.save(update_fields=['payload', 'revision', 'updated_at'])
            return Response(serialize_draft(row))


class PostingDraftDetailView(PrivateDraftView):

    def _draft(self, request, pk):
        row = get_object_or_404(ShiftPostingDraft.objects.select_related('pharmacy'), pk=pk, user=request.user, deleted_at__isnull=True)
        require_draft_scope(request.user, row.pharmacy)
        return row

    def get(self, request, pk):
        return Response(serialize_draft(self._draft(request, pk)))

    def delete(self, request, pk):
        with transaction.atomic():
            row = self._draft(request, pk)
            row = ShiftPostingDraft.objects.select_for_update().get(pk=row.pk)
            if type(request.data.get('expected_revision')) is not int or request.data['expected_revision'] != row.revision:
                return Response({'detail': 'This draft changed. Reload it before deleting.', 'code': 'DRAFT_CHANGED'}, status=409)
            row.deleted_at = timezone.now()
            row.payload = {}  # retain only the consumed identity to fence late saves
            row.save(update_fields=['deleted_at', 'payload', 'updated_at'])
        return Response(status=204)
