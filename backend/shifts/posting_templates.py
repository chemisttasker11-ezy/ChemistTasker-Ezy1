"""Author-private, same-pharmacy job patterns for a fresh posting form."""
import re
from decimal import Decimal
from unicodedata import category, normalize

from django.db import transaction
from django.shortcuts import get_object_or_404
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response

from onboarding.services.skill_identity import normalize_skills
from organizations.access import user_can_manage_pharmacy
from organizations.publication_scope import current_publication_pharmacy
from shifts.context import validate_support, validate_workload_tags
from shifts.escalation import current_allowed_tiers
from shifts.models import Shift, ShiftPostingTemplate
from shifts.posting_drafts import PrivateDraftView, get_pharmacy
from users.authority_lock import lock_authority_users
from users.lifecycle_policy import current_account_can_participate


JOB_FIELDS = {
    'roleNeeded', 'employmentType', 'description', 'workloadTags', 'supportOnShift',
    'mustHave', 'niceToHave', 'singleUserOnly', 'flexibleTiming',
}
CLOCK_TIME = re.compile(r'(?:[01][0-9]|2[0-3]):[0-5][0-9]')
PAY_DECIMALS = {
    'ownerBonus': 4, 'rateWeekday': 4, 'rateSaturday': 4, 'rateSunday': 4,
    'ratePublicHoliday': 4, 'rateEarlyMorning': 4, 'rateLateNight': 4,
    'minHourly': 5, 'maxHourly': 5, 'minAnnual': 7, 'maxAnnual': 7, 'superPercent': 3,
}
PAY_CHOICES = {
    'rateType': frozenset(dict(Shift.RATE_TYPE_CHOICES)),
    'paymentPreference': {'ABN', 'TFN'},
    'ftptPayMode': {'HOURLY', 'ANNUAL'},
}
AUDIENCE_CHOICES = frozenset(dict(Shift._meta.get_field('visibility').choices))
AUDIENCE_FLAGS = {'postAnonymously', 'notifyPharmacyStaff', 'notifyFavoriteStaff', 'notifyChainMembers'}
AUTOMATIC_INTERVALS = {12, 24, 48}  # The existing web and Expo form presets.


def _require_fields(value, fields, error_field):
    if not isinstance(value, dict) or set(value) - fields:
        raise ValidationError({error_field: 'Use supported pattern fields only.'})
    return value


def _name(value):
    if not isinstance(value, str):
        raise ValidationError({'name': 'Enter a name for the pattern.'})
    value = normalize('NFC', value).strip()
    if not 1 <= len(value) <= 80 or any(category(char) in ('Cc', 'Cs') for char in value):
        raise ValidationError({'name': 'Enter a name of 1 to 80 characters without control characters.'})
    return value


def _revision(value):
    if type(value) is not int or value <= 0:
        raise ValidationError({'expected_revision': 'Use the current pattern revision.'})
    return value


def _string_items(value, field):
    if not isinstance(value, list) or len(value) > 100 or any(
        not isinstance(item, str) or len(item) > 200 for item in value
    ):
        raise ValidationError({'draft': {field: 'Enter a list of supported job options.'}})
    return value


def _validate_job(value):
    value = _require_fields(value, JOB_FIELDS, 'draft')
    role, employment = value.get('roleNeeded'), value.get('employmentType')
    if not isinstance(role, str) or role not in dict(Shift.ROLE_CHOICES):
        raise ValidationError({'draft': {'roleNeeded': 'Choose a supported job role.'}})
    if not isinstance(employment, str) or employment not in dict(Shift.EMPLOYMENT_TYPE_CHOICES):
        raise ValidationError({'draft': {'employmentType': 'Choose a supported job type.'}})
    description = value.get('description', '')
    if (not isinstance(description, str) or len(description) > 10000
            or any((category(char) in ('Cc', 'Cs') and char not in '\n\r\t') for char in description)):
        raise ValidationError({'draft': {'description': 'Use text of at most 10,000 characters.'}})

    selected = {}
    for field in ('singleUserOnly', 'flexibleTiming'):
        choice = value.get(field, False)
        if type(choice) is not bool:
            raise ValidationError({'draft': {field: 'Choose true or false.'}})
        selected[field] = choice

    support = value.get('supportOnShift', [])
    if not isinstance(support, list) or len(support) > 20 or any(
        not isinstance(row, dict) or set(row) != {'role', 'count'}
        or not isinstance(row.get('role'), str) or type(row.get('count')) is not int for row in support
    ):
        raise ValidationError({'draft': {'supportOnShift': 'Use a list of support role codes and counts.'}})

    def validated(field, function, options):
        try:
            return function(options)
        except ValidationError as error:
            raise ValidationError({'draft': {field: error.detail}}) from error

    workload = validated('workloadTags', validate_workload_tags,
                         _string_items(value.get('workloadTags', []), 'workloadTags'))
    support = validated('supportOnShift', validate_support, support)
    for field in ('mustHave', 'niceToHave'):
        skills = _string_items(value.get(field, []), field)
        if role == 'EXPLORER' and skills:
            raise ValidationError({'draft': {field: 'Explorer shifts cannot require professional pharmacy skills.'}})
        selected[field] = validated(field, lambda items: normalize_skills(
            items, strict=True, allowed_role=role, matchable_only=True,
        ), skills)
    if set(selected['mustHave']).intersection(selected['niceToHave']):
        raise ValidationError({'draft': {'niceToHave': 'A skill cannot be both required and preferred.'}})
    return {
        'roleNeeded': role, 'employmentType': employment, 'description': description,
        'workloadTags': workload, 'supportOnShift': support, **selected,
    }


def _validate_clock_windows(value):
    if not isinstance(value, list) or len(value) > 32:
        raise ValidationError({'clock_windows': 'Use up to 32 clock-time hints.'})
    result = {}
    for item in value:
        if not isinstance(item, dict) or set(item) != {'start_time', 'end_time'}:
            raise ValidationError({'clock_windows': 'Each hint contains start and end clock times only.'})
        start, end = item['start_time'], item['end_time']
        if not all(isinstance(clock, str) and CLOCK_TIME.fullmatch(clock) for clock in (start, end)) or start == end:
            raise ValidationError({'clock_windows': 'Use distinct start and end times in HH:MM format.'})
        result[start, end] = {'start_time': start, 'end_time': end}
    return list(result.values())


def _settings_error(group, field, message):
    raise ValidationError({'settings': {group: {field: message}}})


def _validate_settings(value):
    value = _require_fields(value, {'pay', 'audience', 'automaticEscalation'}, 'settings')
    pay = _require_fields(value.get('pay', {}), set(PAY_DECIMALS) | set(PAY_CHOICES) | {'locumSuperIncluded'}, 'settings.pay')
    for field, item in pay.items():
        if field in PAY_CHOICES:
            if not isinstance(item, str) or (item and item not in PAY_CHOICES[field]):
                _settings_error('pay', field, 'Choose a supported pay option.')
        elif field in PAY_DECIMALS:
            whole = PAY_DECIMALS[field]
            if not isinstance(item, str) or (item and not re.fullmatch(rf'[0-9]{{1,{whole}}}(?:\.[0-9]{{1,2}})?', item)):
                _settings_error('pay', field, 'Enter a non-negative decimal amount with up to two decimal places.')
            if field == 'superPercent' and item and Decimal(item) > 100:
                _settings_error('pay', field, 'Enter a super percentage from 0 to 100.')
        elif type(item) is not bool:
            _settings_error('pay', field, 'Choose true or false.')
    for minimum, maximum in (('minHourly', 'maxHourly'), ('minAnnual', 'maxAnnual')):
        if pay.get(minimum) and pay.get(maximum) and Decimal(pay[minimum]) > Decimal(pay[maximum]):
            _settings_error('pay', maximum, 'The maximum cannot be below the minimum.')

    audience = dict(_require_fields(value.get('audience', {}), {'visibility', 'escalationRegion'} | AUDIENCE_FLAGS,
                                    'settings.audience'))
    for field, item in audience.items():
        if field == 'visibility':
            if not isinstance(item, str) or (item and item not in AUDIENCE_CHOICES):
                _settings_error('audience', field, 'Choose a supported audience.')
        elif field == 'escalationRegion':
            if not isinstance(item, str):
                _settings_error('audience', field, 'Choose a supported region.')
            region = normalize('NFC', item).strip().lower()
            if len(region) > 255 or any(category(char) in ('Cc', 'Cs') for char in region):
                _settings_error('audience', field, 'Choose a supported region.')
            audience[field] = region
        elif type(item) is not bool:
            _settings_error('audience', field, 'Choose true or false.')

    automatic = value.get('automaticEscalation')
    if automatic is not None:
        automatic = _require_fields(automatic, {'everyHours'}, 'settings.automaticEscalation')
        hours = automatic.get('everyHours')
        if type(hours) is not int or hours not in AUTOMATIC_INTERVALS:
            _settings_error('automaticEscalation', 'everyHours', 'Choose 12, 24 or 48 hours.')
    return {'pay': dict(pay), 'audience': audience, 'automaticEscalation': automatic}


def _projection(row, *, detail=False):
    result = {'id': str(row.pk), 'pharmacy_id': row.pharmacy_id, 'name': row.name, 'revision': row.revision}
    if not detail:
        return result
    # Absence means no saved preference. Never invent, for example, a false
    # super choice for a pattern created before settings were added.
    return {**result, 'draft': row.draft, 'clock_windows': row.clock_windows,
            'eligible_audience': current_allowed_tiers(row.pharmacy),
            'settings': {'pay': row.settings.get('pay', {}), 'audience': row.settings.get('audience', {}),
                         'automaticEscalation': row.settings.get('automaticEscalation')}}


def _pharmacy_and_actor(actor, raw_pharmacy, *, mutating=False):
    if type(raw_pharmacy) is not int and not (
        isinstance(raw_pharmacy, str) and raw_pharmacy.isascii() and raw_pharmacy.isdecimal()
        and len(raw_pharmacy) <= 19
    ):
        raise ValidationError({'pharmacy_id': 'Choose a pharmacy.'})
    if not 0 < int(raw_pharmacy) < 2**63:
        raise ValidationError({'pharmacy_id': 'Choose a pharmacy.'})
    pharmacy = get_pharmacy(raw_pharmacy)
    if mutating:
        if not user_can_manage_pharmacy(actor, pharmacy):
            raise NotFound()
        # Use posting's parent scope first, then the canonical author mutex.
        # Final account erasure uses the same mutex before deleting templates.
        pharmacy = current_publication_pharmacy(pharmacy)
        actor = lock_authority_users([actor.pk]).get(actor.pk)
    if not actor or not current_account_can_participate(actor.pk) or not user_can_manage_pharmacy(actor, pharmacy):
        raise NotFound()
    return pharmacy, actor


def erase_private_posting_templates(user):
    """Called only from final account erasure under the canonical User mutex."""
    ShiftPostingTemplate.objects.filter(user=user).delete()


class PatternConflict(Exception):
    def __init__(self, code, detail):
        self.code = code
        self.detail = detail


def list_patterns(actor, pharmacy_id):
    pharmacy, actor = _pharmacy_and_actor(actor, pharmacy_id)
    rows = ShiftPostingTemplate.objects.filter(user=actor, pharmacy=pharmacy).order_by('name_key', 'pk')
    return [_projection(row) for row in rows]


def _current_pattern(actor, pk, pharmacy_id, *, mutating=False):
    pharmacy, actor = _pharmacy_and_actor(actor, pharmacy_id, mutating=mutating)
    rows = ShiftPostingTemplate.objects.filter(user=actor, pharmacy=pharmacy)
    if mutating:
        rows = rows.select_for_update()
    row = get_object_or_404(rows, pk=pk)
    row.pharmacy = pharmacy
    return row


def get_pattern(actor, pk, pharmacy_id):
    return _projection(_current_pattern(actor, pk, pharmacy_id), detail=True)


def _name_conflict():
    return PatternConflict('PATTERN_NAME_TAKEN', 'You already have a pattern with this name at this pharmacy.')


@transaction.atomic
def create_pattern(actor, data):
    body = _require_fields(data, {'pharmacy_id', 'name', 'draft', 'clock_windows', 'settings'}, 'detail')
    pharmacy, actor = _pharmacy_and_actor(actor, body.get('pharmacy_id'), mutating=True)
    name = _name(body.get('name'))
    name_key = name.casefold()
    draft = _validate_job(body.get('draft'))
    windows = _validate_clock_windows(body.get('clock_windows', []))
    settings = _validate_settings(body.get('settings', {}))
    if ShiftPostingTemplate.objects.filter(user=actor, pharmacy=pharmacy, name_key=name_key).exists():
        raise _name_conflict()
    row = ShiftPostingTemplate.objects.create(
        user=actor, pharmacy=pharmacy, name=name, name_key=name_key, draft=draft, clock_windows=windows,
        settings=settings,
    )
    return _projection(row, detail=True)


@transaction.atomic
def rename_pattern(actor, pk, data):
    body = _require_fields(data, {'pharmacy_id', 'name', 'expected_revision'}, 'detail')
    row = _current_pattern(actor, pk, body.get('pharmacy_id'), mutating=True)
    if _revision(body.get('expected_revision')) != row.revision:
        raise PatternConflict('PATTERN_CHANGED', 'Reload the pattern before renaming it.')
    name = _name(body.get('name'))
    if name != row.name:
        key = name.casefold()
        if ShiftPostingTemplate.objects.filter(user_id=row.user_id, pharmacy_id=row.pharmacy_id,
                                               name_key=key).exclude(pk=row.pk).exists():
            raise _name_conflict()
        row.name, row.name_key, row.revision = name, key, row.revision + 1
        row.save(update_fields=['name', 'name_key', 'revision'])
    return _projection(row, detail=True)


@transaction.atomic
def delete_pattern(actor, pk, data):
    body = _require_fields(data, {'pharmacy_id', 'expected_revision'}, 'detail')
    row = _current_pattern(actor, pk, body.get('pharmacy_id'), mutating=True)
    if _revision(body.get('expected_revision')) != row.revision:
        raise PatternConflict('PATTERN_CHANGED', 'Reload the pattern before deleting it.')
    row.delete()


class PostingPatternSummarySerializer(serializers.Serializer):
    id = serializers.UUIDField()
    pharmacy_id = serializers.IntegerField()
    name = serializers.CharField(max_length=80)
    revision = serializers.IntegerField()


class PostingPatternDetailSerializer(PostingPatternSummarySerializer):
    draft = serializers.DictField()
    clock_windows = serializers.ListField(child=serializers.DictField())
    eligible_audience = serializers.ListField(child=serializers.CharField())
    settings = serializers.DictField()


PHARMACY_SCOPE = OpenApiParameter('pharmacy_id', int, required=True)
PATTERN_ID = OpenApiParameter('id', OpenApiTypes.UUID, location='path')


def _conflict_response(conflict):
    return Response({'code': conflict.code, 'detail': conflict.detail}, status=status.HTTP_409_CONFLICT)


class PostingTemplateListView(PrivateDraftView):
    @extend_schema(parameters=[PHARMACY_SCOPE], responses=PostingPatternSummarySerializer(many=True))
    def get(self, request):
        return Response(list_patterns(request.user, request.query_params.get('pharmacy_id')))

    @extend_schema(
        request=inline_serializer('CreatePostingPattern', fields={
            'pharmacy_id': serializers.IntegerField(),
            'name': serializers.CharField(max_length=80),
            'draft': serializers.DictField(),
            'clock_windows': serializers.ListField(child=serializers.DictField(), required=False),
            'settings': serializers.DictField(required=False),
        }),
        responses={201: PostingPatternDetailSerializer, 409: OpenApiTypes.OBJECT},
    )
    def post(self, request):
        try:
            return Response(create_pattern(request.user, request.data), status=status.HTTP_201_CREATED)
        except PatternConflict as conflict:
            return _conflict_response(conflict)


class PostingTemplateDetailView(PrivateDraftView):
    @extend_schema(parameters=[PATTERN_ID, PHARMACY_SCOPE], responses=PostingPatternDetailSerializer)
    def get(self, request, pk):
        return Response(get_pattern(request.user, pk, request.query_params.get('pharmacy_id')))

    @extend_schema(
        parameters=[PATTERN_ID],
        request=inline_serializer('RenamePostingPattern', fields={
            'pharmacy_id': serializers.IntegerField(),
            'name': serializers.CharField(max_length=80),
            'expected_revision': serializers.IntegerField(),
        }),
        responses={200: PostingPatternDetailSerializer, 409: OpenApiTypes.OBJECT},
    )
    def patch(self, request, pk):
        try:
            return Response(rename_pattern(request.user, pk, request.data))
        except PatternConflict as conflict:
            return _conflict_response(conflict)

    @extend_schema(
        parameters=[PATTERN_ID],
        request=inline_serializer('DeletePostingPattern', fields={
            'pharmacy_id': serializers.IntegerField(),
            'expected_revision': serializers.IntegerField(),
        }),
        responses={204: None, 409: OpenApiTypes.OBJECT},
    )
    def delete(self, request, pk):
        try:
            delete_pattern(request.user, pk, request.data)
        except PatternConflict as conflict:
            return _conflict_response(conflict)
        return Response(status=status.HTTP_204_NO_CONTENT)
