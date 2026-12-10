"""Serializers for organisations, pharmacies, chains, pharmacy admins and pharmacy claims."""
from organizations.feature_port import pharmacy_features
import logging

from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from drf_spectacular.utils import extend_schema_field, OpenApiTypes
from organizations.models import Chain, Organization, Pharmacy, PharmacyAdmin, PharmacyClaim
from organizations.timezone import get_known_pharmacy_timezone
from organizations.pharmacy_profile import (
    mark_marketplace_rereview_required, marketplace_review_inputs_changed,
    normalized_business_number, normalized_state, reset_business_number_verification,
)
from access_control.admin_roles import validate_admin_user_for_api
from users.serializers import UserProfileSerializer
from django.db import transaction
from organizations.access import org_wide_admin_organization_ids, user_can_edit_pharmacy_record, user_can_manage_pharmacy
from organizations.chains import (
    OWNER_CHAIN_LIMIT,
    active_owner_chains_for_pharmacy,
    has_other_active_owner_chain,
    lock_chain_pharmacies,
)
from users.task_dispatch import async_task
from infrastructure.serializer_lifecycle import RemoveOldFilesMixin
from infrastructure.serializer_mixins import UploadValidationMixin
from infrastructure.file_validation import DOCUMENT_UPLOAD_POLICY, IMAGE_UPLOAD_POLICY
from users.models import OrganizationMembership
from users.org_roles import ORG_WIDE_ADMIN_ROLES

logger = logging.getLogger(__name__)


# === Onboardings ===
class OrganizationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Organization
        fields = ['id', 'name']
        read_only_fields = ['id']


class PublicOrganizationSerializer(serializers.ModelSerializer):
    cover_image_url = serializers.SerializerMethodField()

    class Meta:
        model = Organization
        fields = ['id', 'name', 'slug', 'about', 'cover_image_url']
        read_only_fields = fields

    def get_cover_image_url(self, obj):
        request = self.context.get("request")
        if not obj.cover_image:
            return None
        url = obj.cover_image.url
        if request is not None:
            return request.build_absolute_uri(url)
        return url


# The full pharmacy details are visible to whoever manages the pharmacy: one rule, owned by organizations.access.
user_can_view_full_pharmacy = user_can_manage_pharmacy


def anonymize_pharmacy_detail(detail: dict | None) -> dict | None:
    """
    Keep suburb-level and registry-backed work context without pharmacy identity.
    """
    if not isinstance(detail, dict):
        return detail

    suburb = detail.get('suburb')
    state = detail.get('state')
    postcode = detail.get('postcode')

    masked = {
        'id': detail.get('id'),
        'name': 'Anonymous Pharmacy',
        'suburb': suburb,
    }
    if detail.get('timezone'):
        masked['timezone'] = detail['timezone']
    if state is not None:
        masked['state'] = state
    if postcode is not None:
        masked['postcode'] = postcode
    for key in ('script_volume_weekday', 'script_volume_weekend'):
        if detail.get(key):
            masked[key] = detail[key]
    # GM-11-Q07 retains this context; GM-11-Q08/D37 still owns identity reveal.
    from organizations.pharmacy_profile import public_pharmacy_context
    masked.update(public_pharmacy_context(detail))

    return masked


class PharmacySerializer(RemoveOldFilesMixin, UploadValidationMixin, serializers.ModelSerializer):
    # explicitly declare your FileFields so DRF will return the URLs
    methadone_s8_protocols = serializers.FileField(
        use_url=True, allow_null=True, required=False
    )
    qld_sump_docs = serializers.FileField(
        use_url=True, allow_null=True, required=False
    )
    sops = serializers.FileField(
        use_url=True, allow_null=True, required=False
    )
    induction_guides = serializers.FileField(
        use_url=True, allow_null=True, required=False
    )
    has_chain = serializers.SerializerMethodField()
    claimed   = serializers.SerializerMethodField()
    claim_status = serializers.SerializerMethodField()
    claim_request_id = serializers.SerializerMethodField()
    public_holiday_dates = serializers.SerializerMethodField()
    public_holiday_windows = serializers.SerializerMethodField()
    public_holiday_calendar_status = serializers.SerializerMethodField()
    email = serializers.EmailField(required=False, allow_blank=True, allow_null=True)
    phone = serializers.CharField(source='marketplace_business_phone', required=False, allow_blank=True, max_length=32)
    submitted_for_verification = serializers.BooleanField(write_only=True, required=False)
    file_fields = [
        'methadone_s8_protocols',
        'qld_sump_docs',
        'sops',
        'induction_guides',
    ]
    abn = serializers.CharField(required=True, allow_blank=False)
    upload_validation_map = {
        "methadone_s8_protocols": DOCUMENT_UPLOAD_POLICY,
        "qld_sump_docs": DOCUMENT_UPLOAD_POLICY,
        "sops": DOCUMENT_UPLOAD_POLICY,
        "induction_guides": DOCUMENT_UPLOAD_POLICY,
    }

    class Meta:
        model = Pharmacy

        fields = [
            "id",
            "name",
            "email",
            "phone",
            "street_address",
            "suburb",
            "postcode",
            "google_place_id",
            "latitude",
            "longitude",
            "state",
            "public_holiday_region",
            "owner",
            "organization",
            "verified",
            "abn",
            "abn_entity_name",
            "abn_entity_type",
            "abn_status",
            "abn_gst_registered",
            "abn_gst_from",
            "abn_gst_to",
            "abn_last_checked",
            "abn_entity_confirmed",
            "abn_verification_note",
            "timezone",
            # "asic_number",
            # your file fields:
            "methadone_s8_protocols",
            "qld_sump_docs",
            "sops",
            "induction_guides",
            # hours:
            "weekdays_start",
            "weekdays_end",
            "monday_start",
            "monday_end",
            "monday_closed",
            "tuesday_start",
            "tuesday_end",
            "tuesday_closed",
            "wednesday_start",
            "wednesday_end",
            "wednesday_closed",
            "thursday_start",
            "thursday_end",
            "thursday_closed",
            "friday_start",
            "friday_end",
            "friday_closed",
            "saturdays_start",
            "saturdays_end",
            "saturdays_closed",
            "sundays_start",
            "sundays_end",
            "sundays_closed",
            "public_holidays_start",
            "public_holidays_end",
            "public_holidays_closed",
            "public_holiday_dates",
            "public_holiday_windows",
            "public_holiday_calendar_status",
            # arrays:
            "employment_types",
            "roles_needed",
            "software",
            "services",
            "script_volume_weekday",
            "script_volume_weekend",
            "use_chemisttasker_payroll",
            # rates & about:
            "default_rate_type",
            "default_fixed_rate",
            "rate_weekday",
            "rate_saturday",
            "rate_sunday",
            "rate_public_holiday",
            "rate_early_morning",
            "rate_late_night",
            "about",
            "auto_publish_worker_requests",

            'has_chain',
            'claimed',
            'claim_status',
            'claim_request_id',
            'submitted_for_verification',
        ]

        read_only_fields = ["owner", "organization", "verified"]
        extra_kwargs = {
            "abn_entity_name": {"read_only": True},
            "abn_entity_type": {"read_only": True},
            "abn_status": {"read_only": True},
            "abn_gst_registered": {"read_only": True},
            "abn_gst_from": {"read_only": True},
            "abn_gst_to": {"read_only": True},
            "abn_last_checked": {"read_only": True},
            "abn_verification_note": {"read_only": True},
        }

    _weekday_day_names = ("monday", "tuesday", "wednesday", "thursday", "friday")
    _hours_day_names = _weekday_day_names + ("saturdays", "sundays", "public_holidays")

    def get_public_holiday_dates(self, obj):
        full_day_public_holidays = pharmacy_features().full_day_public_holidays
        return full_day_public_holidays(
            getattr(obj, "state", ""), getattr(obj, "public_holiday_region", ""),
        )

    def get_public_holiday_windows(self, obj):
        part_day_public_holidays = pharmacy_features().part_day_public_holidays
        return part_day_public_holidays(
            getattr(obj, "state", ""), getattr(obj, "public_holiday_region", ""),
        )

    def get_public_holiday_calendar_status(self, obj):
        holiday_calendar_status = pharmacy_features().holiday_calendar_status
        return holiday_calendar_status(
            getattr(obj, "state", ""), getattr(obj, "public_holiday_region", ""),
        )

    def validate_public_holiday_region(self, value):
        return str(value or "").strip().upper()

    @staticmethod
    def _require_payroll_activation_preflight(instance, validated_data):
        # Runs in update(), under the view's Pharmacy row lock, which period creation also takes.
        if validated_data.get("use_chemisttasker_payroll") and not instance.use_chemisttasker_payroll:
            from django.core.exceptions import ValidationError as DjangoValidationError
            try:
                pharmacy_features().payroll_activation_preflight(instance)
            except DjangoValidationError as exc:
                raise serializers.ValidationError({"use_chemisttasker_payroll": exc.message_dict["use_chemisttasker_payroll"]})

    def _apply_weekday_hours_compat(self, attrs):
        weekday_start = attrs.get("weekdays_start", serializers.empty)
        weekday_end = attrs.get("weekdays_end", serializers.empty)

        if weekday_start is not serializers.empty:
            for day_name in self._weekday_day_names:
                if not attrs.get(f"{day_name}_closed", getattr(self.instance, f"{day_name}_closed", False) if self.instance else False):
                    attrs.setdefault(f"{day_name}_start", weekday_start)
        if weekday_end is not serializers.empty:
            for day_name in self._weekday_day_names:
                if not attrs.get(f"{day_name}_closed", getattr(self.instance, f"{day_name}_closed", False) if self.instance else False):
                    attrs.setdefault(f"{day_name}_end", weekday_end)

        monday_start = attrs.get("monday_start", serializers.empty)
        monday_end = attrs.get("monday_end", serializers.empty)
        if "weekdays_start" not in attrs and monday_start is not serializers.empty:
            attrs["weekdays_start"] = monday_start
        if "weekdays_end" not in attrs and monday_end is not serializers.empty:
            attrs["weekdays_end"] = monday_end

        return attrs

    def _clear_closed_day_hours(self, attrs):
        for day_name in self._hours_day_names:
            closed_key = f"{day_name}_closed"
            is_closed = attrs.get(
                closed_key,
                getattr(self.instance, closed_key, False) if self.instance else False,
            )
            if is_closed:
                attrs[f"{day_name}_start"] = None
                attrs[f"{day_name}_end"] = None
        if any(attrs.get(f"{day_name}_closed") for day_name in self._weekday_day_names):
            attrs["weekdays_start"] = None
            attrs["weekdays_end"] = None
        return attrs

    def validate_services(self, value):
        from organizations.pharmacy_profile import validate_services
        return validate_services(value)

    def validate_phone(self, value):
        if not value.strip():
            return ''
        digits = ''.join(char for char in value if char.isascii() and char.isdigit())
        if len(digits) < 8 or len(digits) > 15 or any(char not in '+()- 0123456789' for char in value):
            raise serializers.ValidationError('Enter the pharmacy’s business phone number.')
        return value.strip()

    def validate_script_volume_weekday(self, value):
        from organizations.pharmacy_profile import validate_script_band
        return validate_script_band(value)

    def validate_script_volume_weekend(self, value):
        from organizations.pharmacy_profile import validate_script_band
        return validate_script_band(value)

    def validate_software(self, value):
        from organizations.pharmacy_profile import validate_software
        return validate_software(value)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        if self.instance:
            self._validate_abn_edit(self.instance, attrs)
        region_details = pharmacy_features().region_details
        PricingDataError = pharmacy_features().pricing_data_error()

        state = attrs.get("state", getattr(self.instance, "state", None))
        region = attrs.get(
            "public_holiday_region",
            getattr(self.instance, "public_holiday_region", ""),
        )
        if region:
            try:
                region_details(state, region)
            except PricingDataError as exc:
                logger.warning("Public holiday region validation failed", exc_info=True)
                raise serializers.ValidationError({
                    "public_holiday_region": "Select a valid public holiday region for this state.",
                }) from exc

        attrs = self._apply_weekday_hours_compat(attrs)
        return self._clear_closed_day_hours(attrs)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        weekday_start = data.get("weekdays_start")
        weekday_end = data.get("weekdays_end")
        for day_name in self._weekday_day_names:
            start_key = f"{day_name}_start"
            end_key = f"{day_name}_end"
            if not data.get(start_key):
                data[start_key] = weekday_start
            if not data.get(end_key):
                data[end_key] = weekday_end
        if not weekday_start:
            data["weekdays_start"] = data.get("monday_start")
        if not weekday_end:
            data["weekdays_end"] = data.get("monday_end")
        return data

    @extend_schema_field(OpenApiTypes.BOOL)
    def get_has_chain(self, obj) -> bool:
        return active_owner_chains_for_pharmacy(obj).exists()


    @extend_schema_field(OpenApiTypes.BOOL)
    def get_claimed(self, obj) -> bool:
        if obj.organization_id:
            return True
        return obj.claims.filter(status__in=["PENDING", "ACCEPTED"]).exists()

    def _get_active_claim(self, obj):
        cached = getattr(obj, "_active_pharmacy_claim", None)
        if cached is not None:
            return cached
        claim = obj.claims.filter(status__in=["PENDING", "ACCEPTED"]).order_by('-created_at').first()
        setattr(obj, "_active_pharmacy_claim", claim)
        return claim

    def get_claim_status(self, obj):
        claim = self._get_active_claim(obj)
        return claim.status if claim else None

    def get_claim_request_id(self, obj):
        claim = self._get_active_claim(obj)
        return claim.id if claim else None

    def validate_abn(self, value: str) -> str:
        digits = normalized_business_number(value)
        if len(digits) != 11:
            raise serializers.ValidationError("ABN must be 11 digits.")
        # store normalized (digits only)
        return digits

    @staticmethod
    def _validate_abn_edit(pharmacy, attrs):
        if ("abn" in attrs and pharmacy.abn_verified and pharmacy.abn_entity_confirmed
                and normalized_business_number(attrs["abn"]) != normalized_business_number(pharmacy.abn)):
            raise serializers.ValidationError({"abn": ["This ABN is locked after verification and confirmation."]})

    def validate_state(self, value):
        if not value:
            return value
        upper = normalized_state(value)
        allowed = {"QLD","NSW","VIC","SA","WA","TAS","ACT","NT"}
        if upper not in allowed:
            raise serializers.ValidationError("Invalid Australian state/territory.")
        return upper

    def _owner_identity_for_abn(self, instance: Pharmacy):
        owner_user = getattr(getattr(instance, "owner", None), "user", None)
        return (
            getattr(owner_user, "first_name", "") or "",
            getattr(owner_user, "last_name", "") or "",
            getattr(owner_user, "email", "") or "",
        )

    def _apply_abn_side_effects(
        self,
        instance: Pharmacy,
        *,
        previous_abn: str | None,
        submitted_for_verification: bool,
        confirmation_provided: bool,
        confirmation_value: bool,
    ) -> None:
        update_fields: list[str] = []
        current_abn = getattr(instance, "abn", None)
        abn_changed = normalized_business_number(previous_abn) != normalized_business_number(current_abn)

        if abn_changed:
            update_fields.extend(reset_business_number_verification(instance))

        if confirmation_provided:
            instance.abn_entity_confirmed = confirmation_value
            update_fields.append("abn_entity_confirmed")
            if confirmation_value and instance.abn_entity_name:
                instance.abn_verified = True
                if not instance.abn_verification_note:
                    instance.abn_verification_note = "User confirmed ABN entity details."
                update_fields.extend(["abn_verified", "abn_verification_note"])
            else:
                instance.abn_verified = False
                update_fields.append("abn_verified")

        if update_fields:
            instance.save(update_fields=list(dict.fromkeys(update_fields)))

        if submitted_for_verification and instance.abn:
            first_name, last_name, email = self._owner_identity_for_abn(instance)

            def enqueue_abn_check():
                async_task(
                    "client_profile.tasks.verify_abn_task",
                    instance._meta.model_name,
                    instance.pk,
                    instance.abn,
                    first_name,
                    last_name,
                    email,
                    note_field="abn_verification_note",
                )

            transaction.on_commit(enqueue_abn_check)

    def create(self, validated_data):
        submitted_for_verification = bool(validated_data.pop("submitted_for_verification", False))
        confirmation_provided = "abn_entity_confirmed" in validated_data
        confirmation_value = bool(validated_data.pop("abn_entity_confirmed", False))
        instance = super().create(validated_data)
        self._apply_abn_side_effects(
            instance,
            previous_abn=None,
            submitted_for_verification=submitted_for_verification,
            confirmation_provided=confirmation_provided,
            confirmation_value=confirmation_value,
        )
        return instance

    def update(self, instance, validated_data):
        # The view refreshes this instance under its Pharmacy lock.
        self._validate_abn_edit(instance, validated_data)
        self._require_payroll_activation_preflight(instance, validated_data)
        submitted_for_verification = bool(validated_data.pop("submitted_for_verification", False))
        confirmation_provided = "abn_entity_confirmed" in validated_data
        confirmation_value = bool(validated_data.pop("abn_entity_confirmed", False))
        previous_abn = instance.abn
        if marketplace_review_inputs_changed(instance, validated_data):
            mark_marketplace_rereview_required(instance)
        instance = super().update(instance, validated_data)
        self._apply_abn_side_effects(
            instance,
            previous_abn=previous_abn,
            submitted_for_verification=submitted_for_verification,
            confirmation_provided=confirmation_provided,
            confirmation_value=confirmation_value,
        )
        return instance


class PharmacyWithEditSerializer(PharmacySerializer):
    resolved_timezone = serializers.SerializerMethodField()
    # Only PharmacyViewSet adds can_edit: nested pharmacy_detail would pay one query per row.
    can_edit = serializers.SerializerMethodField()
    proprietor = serializers.SerializerMethodField()
    proprietor_details = serializers.JSONField(write_only=True, required=False)
    public_pharmacist_advertising = serializers.SerializerMethodField()
    regional_escalation = serializers.SerializerMethodField()
    marketplace_rereview_required_at = serializers.SerializerMethodField()

    class Meta(PharmacySerializer.Meta):
        fields = PharmacySerializer.Meta.fields + ["can_edit", "proprietor", "proprietor_details",
            "public_pharmacist_advertising", "regional_escalation", "marketplace_rereview_required_at", "resolved_timezone"]

    def get_resolved_timezone(self, obj) -> str | None:
        zone = get_known_pharmacy_timezone(obj)
        return zone.key if zone else None

    def validate_proprietor_details(self, value):
        import json
        from organizations.proprietors import ProprietorInput
        if isinstance(value, str):
            try:
                value = json.loads(value)
            except ValueError:
                raise serializers.ValidationError('Enter the proprietor pharmacist details.')
        data = ProprietorInput(data=value, context=self.context)
        data.is_valid(raise_exception=True)
        return data.validated_data

    def validate(self, attrs):
        attrs = super().validate(attrs)
        # Nomination is optional during setup; public pharmacist advertising
        # consumes the current verification in the publication service.
        if 'proprietor_details' in attrs:
            email = attrs.get('email', getattr(self.instance, 'email', None))
            phone = attrs.get('marketplace_business_phone', getattr(self.instance, 'marketplace_business_phone', ''))
            if not email or not phone:
                raise serializers.ValidationError({'proprietor_details': 'Add the pharmacy email and business phone before nominating its proprietor.'})
        return attrs

    def get_proprietor(self, obj):
        from organizations.models import PharmacyProprietor
        from organizations.proprietors import status_payload
        if not self.get_can_edit(obj):
            return None
        return status_payload(PharmacyProprietor.objects.filter(pharmacy=obj).first())

    @extend_schema_field(serializers.DateTimeField(allow_null=True))
    def get_marketplace_rereview_required_at(self, obj):
        if not self.get_can_edit(obj) or not obj.marketplace_rereview_required_at:
            return None
        return serializers.DateTimeField().to_representation(obj.marketplace_rereview_required_at)

    def get_public_pharmacist_advertising(self, obj):
        from organizations.models import PharmacyProprietor
        from organizations.proprietor_publication import publication_status
        if not self._can_view_management_policy(obj):
            return None
        return publication_status(PharmacyProprietor.objects.filter(pharmacy=obj).first())

    def get_regional_escalation(self, obj):
        from organizations.regional_escalation import pharmacy_region_policy
        if not self._can_view_management_policy(obj):
            return None
        return pharmacy_region_policy(obj)

    def _can_view_management_policy(self, obj):
        request = self.context.get('request')
        if request is None:
            return False
        # Owners and organization-wide admins already have current edit authority.
        # Reuse its request-scoped organization lookup; scoped roster managers
        # still pass through the canonical, broader management permission check.
        return self.get_can_edit(obj) or user_can_manage_pharmacy(request.user, obj)

    def create(self, validated_data):
        from organizations.proprietors import save_nomination
        data = validated_data.pop('proprietor_details', None)
        pharmacy = super().create(validated_data)
        if data is not None:
            save_nomination(pharmacy, self.context['request'].user, data)
        return pharmacy

    def update(self, instance, validated_data):
        from organizations.proprietors import save_nomination
        data = validated_data.pop('proprietor_details', None)
        pharmacy = super().update(instance, validated_data)
        if data is not None:
            save_nomination(pharmacy, self.context['request'].user, data)
        return pharmacy

    @extend_schema_field(OpenApiTypes.BOOL)
    def get_can_edit(self, obj) -> bool:
        request = self.context.get("request")
        if request is None or not request.user.is_authenticated:
            return False
        # Shared by every row of a list response, so the admin lookup runs once per request.
        if "admin_organization_ids" not in self.context:
            self.context["admin_organization_ids"] = org_wide_admin_organization_ids(request.user)
        return user_can_edit_pharmacy_record(request.user, obj, self.context["admin_organization_ids"])


class PharmacyClaimSerializer(serializers.ModelSerializer):
    pharmacy = serializers.SerializerMethodField()
    organization = serializers.SerializerMethodField()
    requested_by_user = UserProfileSerializer(source='requested_by', read_only=True)
    responded_by_user = UserProfileSerializer(source='responded_by', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    can_respond = serializers.SerializerMethodField()

    class Meta:
        model = PharmacyClaim
        fields = [
            'id',
            'pharmacy',
            'organization',
            'status',
            'status_display',
            'message',
            'response_message',
            'requested_by',
            'requested_by_user',
            'responded_by',
            'responded_by_user',
            'responded_at',
            'can_respond',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id',
            'pharmacy',
            'organization',
            'requested_by_user',
            'responded_by_user',
            'responded_at',
            'created_at',
            'updated_at',
            'status_display',
            'requested_by',
            'responded_by',
            'can_respond',
        ]

    def get_pharmacy(self, obj):
        pharmacy = obj.pharmacy
        owner = getattr(pharmacy, "owner", None)
        owner_user = getattr(owner, "user", None)
        owner_payload = None
        if owner_user:
            owner_payload = {
                "id": owner.id,
                "user_id": owner_user.id,
                "email": owner_user.email,
                "first_name": owner_user.first_name,
                "last_name": owner_user.last_name,
            }
        return {
            "id": pharmacy.id,
            "name": pharmacy.name,
            "email": pharmacy.email,
            "organization_id": pharmacy.organization_id,
            "owner": owner_payload,
        }

    def get_organization(self, obj):
        org = obj.organization
        return {"id": org.id, "name": org.name}

    def get_can_respond(self, obj):
        request = self.context.get('request')
        if not request or not hasattr(request, 'user'):
            return False
        user = request.user
        if not user or not user.is_authenticated:
            return False
        owner = getattr(obj.pharmacy, "owner", None)
        owner_user = getattr(owner, "user", None)
        return owner_user and owner_user.id == user.id and obj.status == PharmacyClaim.Status.PENDING


class PharmacyClaimCreateSerializer(serializers.Serializer):
    pharmacy_id = serializers.IntegerField(required=False)
    pharmacy_email = serializers.EmailField(required=False)
    message = serializers.CharField(required=False, allow_blank=True)

    def validate(self, attrs):
        if not attrs.get("pharmacy_id") and not attrs.get("pharmacy_email"):
            raise serializers.ValidationError("Provide either pharmacy_id or pharmacy_email.")
        return attrs


class ChainSerializer(RemoveOldFilesMixin, UploadValidationMixin, serializers.ModelSerializer):
    file_fields = ['logo']
    upload_validation_map = {
        "logo": IMAGE_UPLOAD_POLICY,
    }
    # nested readout of pharmacies
    pharmacies = PharmacySerializer(many=True, read_only=True)
    # write-only field to set pharmacies by ID list
    pharmacy_ids = serializers.PrimaryKeyRelatedField(
        many=True,
        write_only=True,
        required=False,
        queryset=Pharmacy.objects.all(),
        source='pharmacies'
    )

    def validate_pharmacy_ids(self, pharmacies):
        chain = self.instance
        if chain is None:
            user = self.context['request'].user
            owner = getattr(user, 'owneronboarding', None)
            org_mem = None
            if owner is None:
                org_mem = OrganizationMembership.objects.filter(
                    user=user, role__in=ORG_WIDE_ADMIN_ROLES
                ).first()
            chain = Chain(owner=owner, organization=org_mem.organization if org_mem else None)

        self._validate_pharmacy_scope(chain, pharmacies)
        return pharmacies

    @staticmethod
    def _validate_pharmacy_scope(chain, pharmacies):
        for pharmacy in pharmacies:
            if chain.owner_id:
                if pharmacy.owner_id != chain.owner_id:
                    raise PermissionDenied("You don’t own that pharmacy.")
            elif chain.organization_id:
                if pharmacy.organization_id != chain.organization_id:
                    raise PermissionDenied("That pharmacy isn't in your organization.")
            else:
                raise PermissionDenied("Chain has no owner or organization.")

    def _lock_current_chain(self, chain_id):
        chain = Chain.objects.select_for_update().filter(pk=chain_id).first()
        view = self.context.get("view")
        if chain is None or (view is not None and not view.get_queryset().filter(pk=chain_id).exists()):
            raise PermissionDenied("This chain is no longer available.")
        return chain

    @staticmethod
    def _validate_new_owner_chain_links(chain, pharmacy_ids):
        if has_other_active_owner_chain(chain, pharmacy_ids):
            raise serializers.ValidationError({"pharmacy_ids": OWNER_CHAIN_LIMIT})

    @transaction.atomic
    def create(self, validated_data):
        if "pharmacies" in validated_data:
            selected = lock_chain_pharmacies(row.pk for row in validated_data["pharmacies"])
            chain = Chain(owner=validated_data.get("owner"), organization=validated_data.get("organization"))
            self._validate_pharmacy_scope(chain, selected.values())
            self._validate_new_owner_chain_links(chain, selected)
            validated_data["pharmacies"] = list(selected.values())
        return super().create(validated_data)

    @transaction.atomic
    def update(self, instance, validated_data):
        # Multipart PUT represents an omitted many-valued field as an empty list.
        if 'pharmacy_ids' not in self.initial_data:
            validated_data.pop('pharmacies', None)
        if "pharmacies" in validated_data:
            desired = {row.pk for row in validated_data["pharmacies"]}
            original = set(instance.pharmacies.values_list("pk", flat=True))
            locked = lock_chain_pharmacies(desired | original)
            instance = self._lock_current_chain(instance.pk)
            current = set(instance.pharmacies.values_list("pk", flat=True))
            if not current <= locked.keys():
                raise serializers.ValidationError("The chain's pharmacy links changed. Reload and try again.")
            selected = [locked[pk] for pk in sorted(desired)]
            self._validate_pharmacy_scope(instance, selected)
            self._validate_new_owner_chain_links(instance, desired - current)
            validated_data["pharmacies"] = selected
        else:
            instance = self._lock_current_chain(instance.pk)
        return super().update(instance, validated_data)

    @transaction.atomic
    def attach_pharmacy(self, pharmacy):
        locked = lock_chain_pharmacies([pharmacy.pk])[pharmacy.pk]
        chain = self._lock_current_chain(self.instance.pk)
        self._validate_pharmacy_scope(chain, [locked])
        if not chain.pharmacies.filter(pk=locked.pk).exists():
            self._validate_new_owner_chain_links(chain, [locked.pk])
            chain.pharmacies.add(locked)

    @transaction.atomic
    def detach_pharmacy(self, pharmacy):
        locked = lock_chain_pharmacies([pharmacy.pk])[pharmacy.pk]
        chain = self._lock_current_chain(self.instance.pk)
        # Detachment is a valid repair even if the owner link is no longer current.
        chain.pharmacies.remove(locked)

    class Meta:
        model = Chain
        fields = [
            'id', 'owner', 'organization', 'name', 'logo',
            'subscription_plan','primary_contact_email',
            'is_active','created_at','updated_at',
            'pharmacies','pharmacy_ids'
        ]
        read_only_fields = ['owner','organization','created_at','updated_at', 'is_active']


class PharmacyAdminSerializer(serializers.ModelSerializer):
    user_details = UserProfileSerializer(source='user', read_only=True)
    pharmacy_detail = PharmacySerializer(source='pharmacy', read_only=True)
    capabilities = serializers.SerializerMethodField()
    can_remove = serializers.SerializerMethodField()

    class Meta:
        model = PharmacyAdmin
        fields = [
            "id",
            "user",
            "user_details",
            "pharmacy",
            "pharmacy_detail",
            "membership",
            "admin_level",
            "staff_role",
            "job_title",
            "is_active",
            "capabilities",
            "can_remove",
            "created_by",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "admin_level",
            "capabilities",
            "can_remove",
            "created_by",
            "created_at",
            "updated_at",
        ]

    def validate(self, attrs):
        user = attrs.get("user", getattr(self.instance, "user", None))
        pharmacy = attrs.get("pharmacy", getattr(self.instance, "pharmacy", None))
        admin_level = attrs.get("admin_level", getattr(self.instance, "admin_level", None))

        if not user or not pharmacy:
            raise serializers.ValidationError("user and pharmacy are required.")

        validate_admin_user_for_api(user, assignment=self.instance, changes=attrs)

        existing = PharmacyAdmin.objects.filter(
            user=user,
            pharmacy=pharmacy,
        )
        if self.instance:
            existing = existing.exclude(pk=self.instance.pk)
        if existing.exists():
            raise serializers.ValidationError("This user is already an admin for the selected pharmacy.")

        owner_user_id = getattr(getattr(pharmacy, "owner", None), "user_id", None)
        if owner_user_id and owner_user_id == getattr(user, "id", None):
            if admin_level != PharmacyAdmin.AdminLevel.OWNER:
                raise serializers.ValidationError({
                    "admin_level": "Pharmacy owners must remain OWNER admin level."
                })
        return attrs

    def create(self, validated_data):
        request = self.context.get("request")
        if request and request.user.is_authenticated:
            validated_data.setdefault("created_by", request.user)
        return super().create(validated_data)

    def get_capabilities(self, obj) -> list[str]:
        return sorted(list(obj.capabilities))

    def get_can_remove(self, obj) -> bool:
        request = self.context.get("request")
        if not request or not request.user.is_authenticated:
            return False
        return obj.can_be_removed_by(request.user)
