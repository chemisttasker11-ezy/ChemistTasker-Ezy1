"""Server-owned matching over the same visible, masked cards returned to readers.

Location coordinates and onboarding records never leave this service. A distance
or pay filter excludes candidates who have not supplied the relevant preference.
"""
import json
import math
from decimal import Decimal, InvalidOperation

from django.utils import timezone
from rest_framework import serializers

from onboarding.services.skill_identity import normalize_skills, registry
from infrastructure.geography import haversine_km
from talent.contact_privacy import mask_contact_details
from talent.booking_port import talent_booking_services


DISTANCE_GRID_CELL_DEGREES = 0.05  # Roughly 5 km in Australia for suburb-scale matching.


class QueryList(serializers.ListField):
    child = serializers.CharField(max_length=120)

    def get_value(self, dictionary):
        return dictionary.get(self.field_name, serializers.empty)

    def to_internal_value(self, data):
        if isinstance(data, str):
            try:
                data = json.loads(data)
            except ValueError:
                raise serializers.ValidationError('Choose values from the available filters.')
        return super().to_internal_value(data)


class TalentDiscoveryQuery(serializers.Serializer):
    search = serializers.CharField(required=False, allow_blank=True, max_length=200)
    roles = QueryList(required=False, max_length=40)
    states = QueryList(required=False, max_length=20)
    work_types = QueryList(required=False, max_length=20)
    skills = QueryList(required=False, max_length=100)
    willing_to_travel = serializers.BooleanField(required=False)
    placement_seeker = serializers.BooleanField(required=False)
    saved_only = serializers.BooleanField(required=False)
    availability_start = serializers.DateField(required=False)
    availability_end = serializers.DateField(required=False)
    reference_code = serializers.CharField(required=False, max_length=100)
    origin_latitude = serializers.FloatField(required=False, min_value=-90, max_value=90)
    origin_longitude = serializers.FloatField(required=False, min_value=-180, max_value=180)
    max_distance_km = serializers.FloatField(required=False, min_value=1, max_value=2000)
    min_hourly_rate = serializers.DecimalField(required=False, max_digits=8, decimal_places=2, min_value=Decimal('0'))
    max_hourly_rate = serializers.DecimalField(required=False, max_digits=8, decimal_places=2, min_value=Decimal('0'))

    def validate_skills(self, values):
        return normalize_skills(values, strict=True, matchable_only=True)

    def validate(self, values):
        location_keys = ('origin_latitude', 'origin_longitude', 'max_distance_km')
        supplied = [key in values for key in location_keys]
        if any(supplied) and not all(supplied):
            raise serializers.ValidationError({'max_distance_km': 'Choose a search location and distance together.'})
        if any(not math.isfinite(values[key]) for key in location_keys if key in values):
            raise serializers.ValidationError({'max_distance_km': 'Choose a valid search location and distance.'})
        if values.get('saved_only') and not getattr(self.context['request'].user, 'is_authenticated', False):
            raise serializers.ValidationError({'saved_only': 'Sign in to view your privately saved cards.'})
        low, high = values.get('min_hourly_rate'), values.get('max_hourly_rate')
        if low is not None and high is not None and low > high:
            raise serializers.ValidationError({'max_hourly_rate': 'The maximum pay must be at least the minimum.'})
        start, end = values.get('availability_start'), values.get('availability_end')
        if start and end and start > end:
            values['availability_start'], values['availability_end'] = end, start
        return values


def role_label(row):
    value = next((row.get(key) for key in ('role_title', 'explorer_role_type', 'role_category') if row.get(key)), '')
    code = str(value).upper()
    # These are the existing shared-core public role labels, not account identities.
    labels = {'EXPLORER': 'New to pharmacy', 'OTHER_STAFF': 'Pharmacy team',
              'OVERSEAS': 'Overseas-qualified', 'JUNIOR': 'School student or junior',
              'STUDENT': 'Looking for an internship or placement', 'CAREER_SWITCHER': 'New to the field'}
    return labels.get(code, str(value).replace('_', ' ').title()) or 'New to pharmacy'


def weekday_preference(profile):
    preferences = getattr(profile, 'rate_preference', None)
    raw = preferences.get('weekday') if isinstance(preferences, dict) else None
    if isinstance(raw, bool) or raw in (None, ''):
        return None
    try:
        value = Decimal(str(raw))
        return value if value.is_finite() and value > 0 else None
    except (InvalidOperation, ValueError, TypeError):
        return None


def _within_distance(profile, query):
    if 'max_distance_km' not in query:
        return True
    try:
        lat, lng = float(profile.latitude), float(profile.longitude)
        if not math.isfinite(lat) or not math.isfinite(lng) or abs(lat) > 90 or abs(lng) > 180:
            return False
        cell_lat = round(lat / DISTANCE_GRID_CELL_DEGREES) * DISTANCE_GRID_CELL_DEGREES
        cell_lng = round(lng / DISTANCE_GRID_CELL_DEGREES) * DISTANCE_GRID_CELL_DEGREES
        return haversine_km(query['origin_latitude'], query['origin_longitude'], cell_lat, cell_lng) <= query['max_distance_km']
    except (AttributeError, TypeError, ValueError):
        return False


def filter_visible_posts(posts, serializer, query):
    """Filter before pagination; facets describe all currently visible cards.

    Reuse the serializer's batched current skill/profile and private-save readers.
    Search only masked public text; serialize full card details after pagination.
    This avoids evaluating verification and rating presentation for every result.
    """
    entries = registry()['skills']
    software_ids = {row['code'] for row in entries if row['group'] == 'Software & Digital'}
    facets = {'roles': set(), 'states': set(), 'work_types': set(), 'role_skills': {}, 'software': set()}
    matched = []
    availability_candidates = []
    today = timezone.localdate().isoformat()
    search = query.get('search', '').strip().casefold()
    start = str(query['availability_start']) if query.get('availability_start') else None
    end = str(query['availability_end']) if query.get('availability_end') else None
    reader = serializer.child
    for post in posts:
        row = {key: mask_contact_details(getattr(post, key) or '') for key in (
            'role_title', 'body', 'headline', 'location_state', 'location_suburb')}
        row.update({
            'role_category': post.role_category,
            'explorer_role_type': reader.get_explorer_role_type(post),
            'reference_code': post.reference_code, 'work_types': post.work_types,
            'open_to_travel': post.open_to_travel,
            'skills': reader.get_skills(post), 'software': reader.get_software(post),
            'availability_days': reader.fields['availability_days'].to_representation(post.availability_days),
        })
        role = role_label(row)
        state = row.get('location_state') or ''
        work_types = [str(value).replace('_', ' ').title() for value in row.get('work_types') or []]
        skills = set(normalize_skills([*(row.get('skills') or []), *(row.get('software') or [])], matchable_only=True))
        facets['roles'].add(role)
        if state:
            facets['states'].add(state)
        facets['work_types'].update(work_types)
        facets['role_skills'].setdefault(role, set()).update(skills - software_ids)
        facets['software'].update(skills & software_ids)
        if search and search not in ' '.join((role, str(row.get('body') or row.get('headline') or ''),
                str(row.get('location_suburb') or state), 'REF-' + str(row.get('reference_code') or ''))).casefold():
            continue
        if query.get('reference_code') and row.get('reference_code') != query['reference_code']:
            continue
        if query.get('roles') and role not in query['roles']:
            continue
        if query.get('states') and state not in query['states']:
            continue
        if query.get('work_types') and not set(work_types).intersection(query['work_types']):
            continue
        if query.get('skills') and not set(query['skills']).issubset(skills):
            continue
        if query.get('willing_to_travel') and not row.get('open_to_travel'):
            continue
        if query.get('placement_seeker') and not ('student' in role.casefold() or 'intern' in role.casefold()
                or set(work_types).intersection(('Placement', 'Volunteering'))):
            continue
        if query.get('saved_only') and not reader.get_is_liked_by_me(post):
            continue
        selected_slots = []
        if start or end:
            for entry in row.get('availability_days') or []:
                day = entry if isinstance(entry, str) else entry.get('date', '')
                if day >= today and (not start or day >= start) and (not end or day <= end):
                    selected_slots.append(entry)
            if not selected_slots:
                continue
        if any(key in query for key in ('max_distance_km', 'min_hourly_rate', 'max_hourly_rate')):
            profile = reader._profile(post)
            if not _within_distance(profile, query):
                continue
            if 'min_hourly_rate' in query or 'max_hourly_rate' in query:
                rate = weekday_preference(profile)
                if rate is None or ('min_hourly_rate' in query and rate < query['min_hourly_rate']) or ('max_hourly_rate' in query and rate > query['max_hourly_rate']):
                    continue
        matched.append(post)
        if start or end:
            availability_candidates.append({
                'id': post.pk, 'user_id': post.author_user_id or getattr(post.explorer_profile, 'user_id', None),
                'slots': selected_slots,
                'state': post.location_state, 'postcode': post.location_postcode,
            })
    if availability_candidates:
        available = talent_booking_services().available_talent_ids(availability_candidates)
        matched = [post for post in matched if post.pk in available]
    return matched, {key: ({role: sorted(skills) for role, skills in value.items()} if key == 'role_skills'
                          else sorted(value)) for key, value in facets.items()}
