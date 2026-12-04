"""shifts: cohesive shifts serializers."""
from django.contrib.auth import get_user_model
from rest_framework import serializers
from onboarding.services.skill_identity import normalize_skills
from drf_spectacular.utils import extend_schema_field
from onboarding.models import OtherStaffOnboarding, PharmacistOnboarding
from shifts.models import Shift, ShiftDescriptionTemplate, ShiftOffer, SuspensionRepostCredit
from shifts.escalation import allowed_tiers, validate_visibility
from shifts.pricing import expand_shift_slots
from shifts.selectors import slot_occurrence_ended
from django.utils import timezone
from organizations.access import user_can_manage_pharmacy
from organizations.timezone import get_pharmacy_timezone
from organizations.serializers import PharmacySerializer, user_can_view_full_pharmacy
from shifts.pharmacy_visibility import project_shift_pharmacy, should_mask_shift_pharmacy
from shifts.posting import (
    ensure_escalation_stamps, normalize_money_value, normalize_slots_payload, post_shift,
    revise_shift, role_change_requires_new_post,
)
from shifts.travel import haversine_km
from shifts.rate_visibility import project_published_rates, published_rates_visible
from .slots import ShiftSlotSerializer

User = get_user_model()


class ShiftDescriptionTemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model = ShiftDescriptionTemplate
        fields = [
            "id",
            "pharmacy",
            "role_needed",
            "description",
            "created_by",
            "updated_by",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_by", "updated_by", "created_at", "updated_at"]

    def validate_description(self, value):
        return (value or "").strip()


class ShiftSerializer(serializers.ModelSerializer):
    created_by = serializers.PrimaryKeyRelatedField(read_only=True)
    dedicated_user = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.all(),
        required=False,
        allow_null=True
    )
    slots = serializers.SerializerMethodField()
    interested_users_count = serializers.IntegerField(read_only=True)
    pharmacy = serializers.PrimaryKeyRelatedField(
        write_only=True,
        queryset=Shift._meta.get_field('pharmacy').related_model.objects.all()
    )
    # read‐only nested for listing
    pharmacy_detail = PharmacySerializer(source='pharmacy', read_only=True)
    created_at = serializers.DateTimeField(read_only=True)

    # for multi-slot shifts
    slot_assignments = serializers.SerializerMethodField()
    pending_payment_slot_ids = serializers.SerializerMethodField()
    payment_options = serializers.SerializerMethodField()
    booking_changes = serializers.SerializerMethodField()
    posting_state = serializers.SerializerMethodField()
    recruitment_entitlement = serializers.SerializerMethodField()

    role_label = serializers.SerializerMethodField()
    ui_is_negotiable = serializers.SerializerMethodField()
    ui_is_flexible_time = serializers.SerializerMethodField()
    ui_allow_partial = serializers.SerializerMethodField()
    ui_location_city = serializers.SerializerMethodField()
    ui_location_state = serializers.SerializerMethodField()
    ui_address_line = serializers.SerializerMethodField()
    ui_distance_km = serializers.SerializerMethodField()
    ui_is_urgent = serializers.SerializerMethodField()
    published_rates_visible = serializers.SerializerMethodField()

    # fixed_rate = serializers.DecimalField(max_digits=6, decimal_places=2)
    owner_adjusted_rate = serializers.DecimalField(max_digits=6,decimal_places=2,required=False,allow_null=True)

    allowed_escalation_levels = serializers.SerializerMethodField()
    is_single_user = serializers.BooleanField(source='single_user_only', read_only=True)
    notify_pharmacy_staff = serializers.BooleanField(write_only=True, required=False, default=False)
    notify_favorite_staff = serializers.BooleanField(write_only=True, required=False, default=False)
    notify_chain_members = serializers.BooleanField(write_only=True, required=False, default=False)
    widening_notice_choices = serializers.SerializerMethodField()
    apply_rates_to_pharmacy = serializers.BooleanField(write_only=True, required=False, default=False)

    class Meta:
        model = Shift
        fields = [
            'id', 'created_by','created_at', 'pharmacy',  'pharmacy_detail', 'dedicated_user', 'role_needed', 'employment_type', 'visibility',
            'escalation_level', 'escalate_to_owner_chain', 'escalation_region', 'escalate_to_region', 'escalate_to_org_chain', 'escalate_to_platform',
            'must_have', 'nice_to_have', 'rate_type', 'fixed_rate', 'owner_adjusted_rate','slots','single_user_only',
            'post_anonymously',
            'escalate_to_locum_casual',
            'interested_users_count', 'reveal_quota', 'reveal_count', 'workload_tags','support_on_shift','slot_assignments',
            'pending_payment_slot_ids', 'payment_options', 'booking_changes', 'posting_state', 'recruitment_entitlement',
            'allowed_escalation_levels','is_single_user', 'description',
            'flexible_timing',
            'min_hourly_rate', 'max_hourly_rate', 'min_annual_salary', 'max_annual_salary', 'super_percent',
            'payment_preference',
            'has_travel', 'has_accommodation', 'is_urgent',
            'role_label', 'ui_is_negotiable', 'ui_is_flexible_time', 'ui_allow_partial',
            'ui_location_city', 'ui_location_state', 'ui_address_line', 'ui_distance_km', 'ui_is_urgent',
            'notify_pharmacy_staff', 'notify_favorite_staff', 'notify_chain_members',
            'widening_notice_choices',
            'apply_rates_to_pharmacy',
            'payment_status',
            'published_rates_visible',
        ]
        read_only_fields = [
            'id', 'created_by', 'escalation_level', 'payment_status',
            'interested_users_count', 'reveal_count',
            'allowed_escalation_levels']

    def get_posting_state(self, obj):
        from shifts.post_lifecycle import post_state
        return post_state(obj)

    def get_recruitment_entitlement(self, obj):
        from billing.recruitment_entitlements import recruitment_entitlement_projection
        return recruitment_entitlement_projection(obj)

    def get_fields(self):
        fields = super().get_fields()
        request = self.context.get('request')

        # Only restrict rate fields on write methods
        if request and request.method in ['POST', 'PUT', 'PATCH']:
            # ⬇️ replace this line:
            # role = request.data.get('role_needed') or self.initial_data.get('role_needed')

            # ⬇️ with this guarded version (so schema gen doesn't crash):
            idata = getattr(self, 'initial_data', {}) or {}
            req_role = getattr(request, 'data', {}).get('role_needed') if hasattr(request, 'data') else None
            role = req_role or idata.get('role_needed')

            if role != 'PHARMACIST':
                fields.pop('fixed_rate', None)
                fields.pop('rate_type', None)

        return fields

    def validate_workload_tags(self, value):
        from shifts.context import validate_workload_tags
        return validate_workload_tags(value)

    def validate_support_on_shift(self, value):
        from shifts.context import validate_support
        return validate_support(value)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        if self.instance is not None:
            target = attrs.get('pharmacy')
            if (target is not None and target.pk != self.instance.pharmacy_id
                    and not user_can_manage_pharmacy(self.context['request'].user, target)):
                raise serializers.ValidationError({'pharmacy': 'Shift pharmacy cannot change during edit.'})
        role = attrs.get('role_needed') or getattr(self.instance, 'role_needed', None)
        # Revalidate the complete requirement set when the vacancy role changes.
        # PATCH must not keep pharmacist-only requirements on a technician shift.
        if any(field in attrs for field in ('role_needed', 'must_have', 'nice_to_have')):
            requirements = {}
            for field in ('must_have', 'nice_to_have'):
                values = attrs.get(field, getattr(self.instance, field, []) or [])
                if role == 'EXPLORER' and values:
                    raise serializers.ValidationError({field: 'Explorer shifts cannot require professional pharmacy skills.'})
                try:
                    requirements[field] = normalize_skills(values, strict=True, allowed_role=role, matchable_only=True)
                except serializers.ValidationError as error:
                    raise serializers.ValidationError({field: error.detail})
            attrs.update(requirements)
            if set(requirements['must_have']).intersection(requirements['nice_to_have']):
                raise serializers.ValidationError({'nice_to_have': 'A skill cannot be both required and preferred.'})
        employment_type = attrs.get('employment_type') or getattr(self.instance, 'employment_type', None)
        min_hour = attrs.get('min_hourly_rate') if 'min_hourly_rate' in attrs else getattr(self.instance, 'min_hourly_rate', None)
        max_hour = attrs.get('max_hourly_rate') if 'max_hourly_rate' in attrs else getattr(self.instance, 'max_hourly_rate', None)
        min_annual = attrs.get('min_annual_salary') if 'min_annual_salary' in attrs else getattr(self.instance, 'min_annual_salary', None)
        max_annual = attrs.get('max_annual_salary') if 'max_annual_salary' in attrs else getattr(self.instance, 'max_annual_salary', None)
        super_percent = attrs.get('super_percent') if 'super_percent' in attrs else getattr(self.instance, 'super_percent', None)

        # Default flexible_timing to True for FT/PT if not explicitly provided
        if employment_type in ['FULL_TIME', 'PART_TIME'] and 'flexible_timing' not in attrs:
            attrs['flexible_timing'] = True

        if employment_type in ['FULL_TIME', 'PART_TIME']:
            has_hourly = min_hour is not None or max_hour is not None
            has_annual = min_annual is not None or max_annual is not None
            if not has_hourly and not has_annual:
                raise serializers.ValidationError('Provide hourly or annual pay for full/part-time shifts.')
            if has_hourly and (min_hour is None or max_hour is None):
                raise serializers.ValidationError('Both min and max hourly are required.')
            if has_hourly and min_hour is not None and max_hour is not None and min_hour > max_hour:
                raise serializers.ValidationError('Min hourly cannot exceed max hourly.')
            if has_annual and (min_annual is None or max_annual is None):
                raise serializers.ValidationError('Both min and max annual are required.')
            if has_annual and min_annual is not None and max_annual is not None and min_annual > max_annual:
                raise serializers.ValidationError('Min annual cannot exceed max annual.')
            if has_annual and super_percent is None:
                raise serializers.ValidationError('Super percent is required when annual package is provided.')
        else:
            # Strip FT/PT pay fields for locum/casual
            for key in ['min_hourly_rate', 'max_hourly_rate', 'min_annual_salary', 'max_annual_salary']:
                attrs.pop(key, None)

        pharmacy = attrs.get('pharmacy') or getattr(self.instance, 'pharmacy', None)
        dedicated = attrs.get('dedicated_user', getattr(self.instance, 'dedicated_user_id', None))
        if pharmacy is not None and not dedicated:
            from organizations.regional_escalation import validate_region_selection
            validate_region_selection(pharmacy, attrs, instance=self.instance)
            from organizations.proprietor_publication import is_advertised_shift, validate_public_pharmacist_advertising
            from shifts.escalation import _has_open_posted_work
            opening_work = (self.instance is None or (is_advertised_shift(self.instance) and (
                'slots' in (getattr(self, 'initial_data', {}) or {})
                or _has_open_posted_work(self.instance, timezone.now())
            )))
            actor = getattr(self.context.get('request'), 'user', None)
            if opening_work and user_can_manage_pharmacy(actor, pharmacy):
                validate_public_pharmacist_advertising(
                    pharmacy, role, attrs.get('visibility', getattr(self.instance, 'visibility', None)),
                )

        return attrs

    @extend_schema_field(serializers.DictField(child=serializers.BooleanField()))
    def get_widening_notice_choices(self, instance):
        choices = instance.widening_notice_choices
        if not isinstance(choices, dict):
            return {}
        return {key: choices[key] for key in ('notify_pharmacy_staff', 'notify_favorite_staff', 'notify_chain_members')
                if type(choices.get(key)) is bool}

    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get('request')
        user = getattr(request, 'user', None) if request else None
        data['pharmacy_detail'] = project_shift_pharmacy(instance, user, data.get('pharmacy_detail'))
        can_manage = user_can_manage_pharmacy(user, instance.pharmacy)
        if (not can_manage or getattr(self.context.get('view'), 'action', None) != 'retrieve'
                or instance.dedicated_user_id or instance.is_roster_container):
            data.pop('widening_notice_choices', None)
        if not can_manage:
            data.pop('escalation_region', None)
        elif getattr(self.context.get('view'), 'action', None) == 'retrieve':
            data['role_change_requires_new_post'] = role_change_requires_new_post(instance)
        if (history_copy_as_of := self.context.get('history_copy_as_of')) is not None:
            from shifts.posting_copy import copy_clock_windows
            data['can_copy_for_new_post'] = can_manage and bool(copy_clock_windows(instance, now=history_copy_as_of))
        if not user_can_view_full_pharmacy(user, instance.pharmacy):
            for field in PharmacySerializer.file_fields:
                data.get('pharmacy_detail', {}).pop(field, None)
        return project_published_rates(data, user=user, pharmacy=instance.pharmacy)

    def get_published_rates_visible(self, obj) -> bool:
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        # Serializer contexts are request-scoped. Repeated shifts at one pharmacy
        # reuse the decision; request identity prevents reuse across HTTP calls.
        cache = self.context.setdefault('_published_pay_visibility', {})
        key = (id(request), getattr(user, 'pk', None), obj.pharmacy_id)
        if key not in cache:
            cache[key] = published_rates_visible(user, obj.pharmacy)
        return cache[key]

    def get_role_label(self, obj):
        return obj.get_role_needed_display()

    def get_ui_is_negotiable(self, obj):
        return obj.rate_type == 'FLEXIBLE'

    def get_ui_is_flexible_time(self, obj):
        if obj.employment_type in ['FULL_TIME', 'PART_TIME']:
            return True
        return bool(obj.flexible_timing)

    def get_ui_allow_partial(self, obj):
        return not obj.single_user_only

    def get_ui_location_city(self, obj):
        pharmacy = getattr(obj, 'pharmacy', None)
        return getattr(pharmacy, 'suburb', None) if pharmacy else None

    def get_ui_location_state(self, obj):
        pharmacy = getattr(obj, 'pharmacy', None)
        return getattr(pharmacy, 'state', None) if pharmacy else None

    def _get_address_parts(self, pharmacy, *, anonymize=False):
        if not pharmacy:
            return None
        suburb = getattr(pharmacy, 'suburb', None)
        state = getattr(pharmacy, 'state', None)
        postcode = getattr(pharmacy, 'postcode', None)
        street = getattr(pharmacy, 'street_address', None)

        if anonymize:
            parts = [p for p in [suburb, state, postcode] if p]
        else:
            parts = [p for p in [street, suburb, state, postcode] if p]
        return ", ".join(parts) if parts else None

    def get_ui_address_line(self, obj):
        pharmacy = getattr(obj, 'pharmacy', None)
        request = self.context.get('request')
        user = getattr(request, 'user', None) if request else None
        anonymize = should_mask_shift_pharmacy(obj, user)
        return self._get_address_parts(pharmacy, anonymize=anonymize)

    def _get_user_location(self, user):
        if not user or not getattr(user, "is_authenticated", False):
            return None
        if getattr(user, "role", None) == "PHARMACIST":
            loc = PharmacistOnboarding.objects.filter(user=user).values("latitude", "longitude").first()
            return (loc or {}).get("latitude"), (loc or {}).get("longitude")
        if getattr(user, "role", None) == "OTHER_STAFF":
            loc = OtherStaffOnboarding.objects.filter(user=user).values("latitude", "longitude").first()
            return (loc or {}).get("latitude"), (loc or {}).get("longitude")
        return None

    def _haversine_km(self, lat1, lon1, lat2, lon2):
        return haversine_km(lat1, lon1, lat2, lon2)

    def get_ui_distance_km(self, obj):
        request = self.context.get('request')
        user = getattr(request, 'user', None) if request else None
        user_loc = self._get_user_location(user)
        pharmacy = getattr(obj, 'pharmacy', None)
        if not pharmacy or not user_loc:
            return None
        user_lat, user_lon = user_loc
        pharm_lat = getattr(pharmacy, 'latitude', None)
        pharm_lon = getattr(pharmacy, 'longitude', None)
        if user_lat is None or user_lon is None or pharm_lat is None or pharm_lon is None:
            return None
        return round(self._haversine_km(float(user_lat), float(user_lon), float(pharm_lat), float(pharm_lon)), 1)

    def get_ui_is_urgent(self, obj):
        return bool(obj.is_urgent or SuspensionRepostCredit.objects.filter(
            shift_id=obj.pk, used_at__isnull=True, work_date__gte=timezone.localdate(),
        ).exists())

    # owned by shifts.escalation
    build_allowed_tiers = staticmethod(allowed_tiers)

    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_allowed_escalation_levels(self, obj) -> list[str]:
        return self.build_allowed_tiers(obj.pharmacy)

    # Historical entry point: owned by shifts.posting.
    _ensure_escalation_stamps = staticmethod(ensure_escalation_stamps)

    # Historical entry points: owned by shifts.posting.
    _normalize_money_value = staticmethod(normalize_money_value)

    def _normalize_slots_payload(self, slots_data):
        return normalize_slots_payload(slots_data)

    def _initial_slots_payload(self):
        initial_data = getattr(self, 'initial_data', {}) or {}
        if 'slots' not in initial_data:
            return None
        return initial_data.get('slots') or []

    def create(self, validated_data):
        notify_pharmacy_staff = validated_data.pop('notify_pharmacy_staff', False)
        notify_favorite_staff = validated_data.pop('notify_favorite_staff', False)
        notify_chain_members = validated_data.pop('notify_chain_members', False)
        apply_rates_to_pharmacy = validated_data.pop('apply_rates_to_pharmacy', False)
        slots_payload = self._initial_slots_payload()
        if slots_payload is None:
            raise serializers.ValidationError({'slots': 'This field is required.'})
        slots_data = self._normalize_slots_payload(slots_payload)

        # Build the correct path
        allowed_tiers = self.build_allowed_tiers(validated_data['pharmacy'])

        validate_visibility(validated_data['pharmacy'], validated_data.get('visibility'), allowed_tiers)

        request = self.context.get('request')
        return post_shift(
            validated_data=validated_data,
            slots_data=slots_data,
            created_by=self.context['request'].user,
            allowed_tiers=allowed_tiers,
            request_data=request.data if request and hasattr(request, 'data') else None,
            rate_request_data=getattr(request, 'data', {}),
            notify_pharmacy_staff=notify_pharmacy_staff,
            notify_favorite_staff=notify_favorite_staff,
            notify_chain_members=notify_chain_members,
            apply_rates_to_pharmacy=apply_rates_to_pharmacy,
            posting_purchase_id=self.context.get('posting_purchase_id'),
        )

    def update(self, instance, validated_data):
        notice_choices = {}
        for key in ('notify_pharmacy_staff', 'notify_favorite_staff', 'notify_chain_members'):
            value = validated_data.pop(key, None)
            if key in self.initial_data and value is not None:
                notice_choices[key] = value
        apply_rates_to_pharmacy = validated_data.pop('apply_rates_to_pharmacy', False)
        return revise_shift(
            instance,
            validated_data,
            slots_payload=self._initial_slots_payload(),
            rate_request_data=getattr(self.context.get('request'), 'data', {}),
            apply_rates_to_pharmacy=apply_rates_to_pharmacy,
            actor=getattr(self.context.get('request'), 'user', None),
            notice_choices=notice_choices,
        )

    def get_slots(self, obj): # NEW METHOD
        """
        Active shifts expose only future/unassigned slots. Other shift endpoints
        need the full slot list, especially confirmed/history views.
        """
        request = self.context.get('request')
        path = getattr(request, 'path', '') if request else ''
        resolver_match = getattr(request, 'resolver_match', None) if request else None
        basename = getattr(resolver_match, 'kwargs', {}).get('basename') if resolver_match else None
        is_active_endpoint = basename == 'active-shifts' or '/shifts/active/' in path
        if not is_active_endpoint:
            return ShiftSlotSerializer(obj.slots.all(), many=True).data

        now = timezone.now().astimezone(get_pharmacy_timezone(obj.pharmacy))
        today = now.date()

        # Get all slots for this shift
        assigned_pairs = {
            (assignment.slot_id, assignment.slot_date)
            for assignment in obj.slot_assignments.filter(cover_released_at__isnull=True).all()
        }
        assignment_by_pair = {
            (assignment.slot_id, assignment.slot_date): assignment.id
            for assignment in obj.slot_assignments.filter(cover_released_at__isnull=True).all()
        }
        pending_payment_offers = list(obj.offers.filter(
            status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
            slot_id__isnull=False,
        ))
        pending_payment_by_pair = {}
        for offer in pending_payment_offers:
            pending_payment_by_pair.setdefault((offer.slot_id, offer.offered_slot_date), offer.id)

        filtered_slots = []
        for entry in expand_shift_slots(obj):
            slot = entry.get('slot')
            slot_date = entry.get('date')
            if not slot or not slot_date:
                continue
            if slot_occurrence_ended(slot_date, slot.start_time, slot.end_time, today, now.time()):
                continue
            if (slot.id, slot_date) in assigned_pairs:
                continue
            pending_payment_offer_id = (
                pending_payment_by_pair.get((slot.id, slot_date))
                or pending_payment_by_pair.get((slot.id, None))
            )
            locked_by_offer_id = pending_payment_offer_id if obj.is_roster_container else None
            filtered_slots.append({
                'id': slot.id,
                'date': slot_date.isoformat(),
                'start_time': slot.start_time.isoformat() if slot.start_time else None,
                'end_time': slot.end_time.isoformat() if slot.end_time else None,
                'start_hour': slot.start_time.hour if slot.start_time else None,
                'rate': str(slot.rate) if slot.rate is not None else None,
                'occurrence_id': f'{slot.pk}:{slot_date}',
                'is_recurring': False,
                'recurring_days': [],
                'recurring_end_date': None,
                'awaiting_payment': pending_payment_offer_id is not None,
                'awaiting_payment_offer_id': pending_payment_offer_id,
                'is_locked': locked_by_offer_id is not None,
                'locked_by_offer_id': locked_by_offer_id,
                'confirmed_assignment_id': assignment_by_pair.get((slot.id, slot_date)),
            })
        
        return filtered_slots

    @extend_schema_field(serializers.ListField(child=serializers.DictField()))
    def get_slot_assignments(self, shift) -> list[dict]:
        assignments = []
        # History is an audit view, not a continuing contact authorisation.
        # Enforce this on the API projection, not only the profile-detail endpoint.
        view = self.context.get('view')
        history_view = getattr(view, 'assigned_profile_contact', True) is False
        viewer = getattr(self.context.get('request'), 'user', None)
        visible = shift.slot_assignments.filter(cover_released_at__isnull=True).all()
        if not user_can_manage_pharmacy(viewer, shift.pharmacy):
            visible = visible.filter(user_id=getattr(viewer, 'pk', None))
        for assignment in visible:
            user = assignment.user
            user_name = user.get_full_name() or ('' if history_view else user.email) or getattr(user, 'username', '') or 'Assigned candidate'
            assignments.append({
                'slot_id': assignment.slot.id,
                'user_id': user.id,
                'user': {
                    'id': user.id,
                    'first_name': user.first_name,
                    'last_name': user.last_name,
                    'name': user_name,
                    **({} if history_view else {'email': user.email}),
                },
            })
        return assignments

    def get_pending_payment_slot_ids(self, shift) -> list[int]:
        qs = ShiftOffer.objects.filter(
            shift=shift,
            status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
            slot_id__isnull=False,
        ).values_list('slot_id', flat=True)
        return sorted(set(qs))

    def get_booking_changes(self, shift):
        from shifts.booking_amendments import upcoming_booking_changes

        return upcoming_booking_changes(shift, getattr(self.context.get('request'), 'user', None))

    def get_payment_options(self, shift) -> list[dict]:
        offers = ShiftOffer.objects.filter(
            shift=shift,
            status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
        ).select_related('slot', 'user').order_by('offered_slot_date', 'offered_start_time', 'created_at')
        viewer = getattr(self.context.get('request'), 'user', None)
        can_manage = user_can_manage_pharmacy(viewer, shift.pharmacy)
        if not can_manage:
            offers = offers.filter(user_id=getattr(viewer, 'pk', None))

        from billing.confirmation_options import displayed_confirmation_method
        from shifts.cancellation_agreement import cancellation_consent_enabled, manager_review_required
        from shifts.occurrences import booking_occurrence_id
        from shifts.reduced_dates import active_reduced_date_proposal, booking_occurrences

        options = []
        for offer in offers:
            user = offer.user
            name = user.get_full_name() or user.email or getattr(user, 'username', '') or 'Participant'
            occurrences = booking_occurrences(offer)
            terms = offer.engagement_terms_snapshot
            snapshot_rows = terms.get('occurrences') if can_manage and isinstance(terms, dict) else None
            agreed_rates = {
                (str(row['slot_id']), str(row['date'])): row['agreed_rate']
                for row in snapshot_rows or []
                if isinstance(row, dict) and row.get('slot_id') is not None and row.get('date')
                and isinstance(row.get('agreed_rate'), str)
            } if isinstance(snapshot_rows, list) else {}
            review_required = can_manage and cancellation_consent_enabled() and manager_review_required(
                shift, offer, has_dated_selection=bool(occurrences),
            )
            options.append({
                'offer_id': offer.id,
                'slot_id': offer.slot_id,
                'slot_date': offer.offered_slot_date.isoformat() if offer.offered_slot_date else None,
                'start_time': offer.offered_start_time.isoformat() if offer.offered_start_time else None,
                'end_time': offer.offered_end_time.isoformat() if offer.offered_end_time else None,
                'candidate_user_id': user.id,
                'candidate_name': name,
                'candidate_email': user.email,
                'occurrences': [{
                    'occurrence_id': booking_occurrence_id(row),
                    'slot_id': row['slot'].pk,
                    'date': str(row['date']),
                    'start_time': str(offer.offered_start_time or row['start_time']),
                    'end_time': str(offer.offered_end_time or row['end_time']),
                    **({'agreed_rate': agreed_rate} if (
                        agreed_rate := agreed_rates.get((str(row['slot'].pk), str(row['date'])))
                    ) else {}),
                } for row in occurrences],
                **({'cancellation_agreement_review_required': True} if review_required else {}),
                'confirmation_method': displayed_confirmation_method(shift, offer, actor=viewer),
                'pay_by_at': offer.pay_by_at.isoformat() if offer.pay_by_at else None,
                'payment_due_at': offer.payment_due_at.isoformat() if offer.payment_due_at else None,
                'reduced_date_proposal': (
                    {key: proposal[key] for key in ('version', 'occurrence_ids', 'occurrences', 'expires_at')}
                    if (proposal := active_reduced_date_proposal(offer)) else None
                ),
            })
        return options
