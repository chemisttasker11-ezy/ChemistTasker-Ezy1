from users.feature_port import user_features
from access_control.admin_roles import validate_admin_user_for_api
# users/serializers.py
from users.organization_port import organization_reads
from users.organization_fields import OrganizationPrimaryKeyField, PharmacyPrimaryKeyField

from rest_framework import serializers
from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import make_password
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework_simplejwt.serializers import PasswordField
from users.sessions import is_web_client
from .models import OrganizationMembership, ContactMessage
from users.otp import generate_otp, registration_correction_token
from django.utils import timezone
from django.db import transaction
from users.legal import record_legal_agreements, validate_legal_versions
from .org_roles import (
    ADMIN_LEVEL_DEFINITIONS,
    ROLE_DEFINITIONS,
    get_admin_level_definition,
    get_role_definition,
    membership_has_org_wide_scope,
    role_capabilities,
    role_requires_field,
)
User = get_user_model()


def serialize_org_memberships(queryset):
    queryset = queryset.select_related('organization').prefetch_related('pharmacies')
    memberships = list(queryset)
    org_admin_ids = {membership.organization_id for membership in memberships if membership_has_org_wide_scope(membership)}
    organization_pharmacies = {}
    for pharmacy in organization_reads().organization_pharmacy_summaries(org_admin_ids):
        organization_pharmacies.setdefault(pharmacy['organization_id'], []).append({
            'id': pharmacy['id'], 'name': pharmacy['name'],
        })
    payload = []
    for membership in memberships:
        role_def = get_role_definition(membership.role)
        admin_def = get_admin_level_definition(membership.admin_level)
        pharmacies = getattr(membership, "pharmacies", None)
        pharmacy_data = []
        if pharmacies is not None:
            for pharmacy in sorted(pharmacies.all(), key=lambda p: (p.name or "").lower()):
                pharmacy_data.append(
                    {
                        'id': pharmacy.id,
                        'name': pharmacy.name,
                    }
                )
        payload.append(
            {
                'organization_id': membership.organization_id,
                'organization_name': membership.organization.name,
                'role': membership.role,
                'role_label': getattr(role_def, 'label', membership.role.replace('_', ' ').title()),
                'admin_level': membership.admin_level,
                'admin_level_label': getattr(admin_def, 'label', membership.admin_level.replace('_', ' ').title()),
                'job_title': membership.job_title,
                'region': membership.region,
                'pharmacies': pharmacy_data,
                'organization_pharmacies': organization_pharmacies.get(membership.organization_id, [])
                if membership_has_org_wide_scope(membership) else [],
                'capabilities': sorted(role_capabilities(membership.role, membership.admin_level)),
            }
        )
    return payload


ADMIN_LEVEL_CHOICES = tuple(
    (definition.key, definition.label) for definition in ADMIN_LEVEL_DEFINITIONS.values()
)


class UserRegistrationSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(
        required=True,
        validators=[]
    )
    password = serializers.CharField(write_only=True, min_length=8)
    confirm_password = serializers.CharField(write_only=True)
    accepted_terms = serializers.BooleanField(write_only=True)
    legal_versions = serializers.DictField(child=serializers.CharField(max_length=40), write_only=True)
    correction_token = serializers.SerializerMethodField()
    referral_code = serializers.CharField(required=False, allow_blank=True, write_only=True)
    referral_shift_id = serializers.IntegerField(required=False, write_only=True)
    referral_event_id = serializers.IntegerField(required=False, write_only=True)
    # New to pharmacy only: which kind of newcomer, and the date of birth (minimum age 15).
    newcomer_type = serializers.CharField(required=False, write_only=True)
    date_of_birth = serializers.DateField(required=False, write_only=True)

    class Meta:
        model = User
        fields = [
            'email',
            'password',
            'confirm_password',
            'role',
            'accepted_terms',
            'legal_versions',
            'correction_token',
            'referral_code',
            'referral_shift_id',
            'referral_event_id',
            'newcomer_type',
            'date_of_birth',
        ]

    def get_correction_token(self, user):
        return registration_correction_token(user)

    def validate(self, attrs):
        validate_legal_versions(attrs.get('legal_versions'))
        if attrs.get('password') != attrs.pop('confirm_password'):
            raise serializers.ValidationError({
                'confirm_password': 'Passwords do not match.'
            })
        try:
            validate_password(
                attrs.get('password'),
                user=User(email=attrs.get('email', '').strip().lower()),
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError({
                'password': list(exc.messages)
            })
        if attrs.get('role') == 'EXPLORER':
            from onboarding.models import ExplorerOnboarding  # onboarding builds on users: look it up at call time

            errors = {}
            if attrs.get('newcomer_type') not in dict(ExplorerOnboarding.ROLE_CHOICES):
                errors['newcomer_type'] = 'Tell us which describes you best.'
            born = attrs.get('date_of_birth')
            if not born:
                errors['date_of_birth'] = 'Enter your date of birth.'
            elif ExplorerOnboarding(date_of_birth=born).age() < ExplorerOnboarding.MINIMUM_AGE:
                errors['date_of_birth'] = f'You need to be at least {ExplorerOnboarding.MINIMUM_AGE} to join ChemistTasker.'
            if errors:
                raise serializers.ValidationError(errors)
        else:
            attrs.pop('newcomer_type', None)
            attrs.pop('date_of_birth', None)
        return attrs
    
    def validate_role(self, value):
        # Organisation and pharmacy-manager accounts are created by invitations, never self-selected.
        if value not in User.SELF_REGISTRATION_ROLES:
            raise serializers.ValidationError("Choose Pharmacy Owner, Pharmacist, Pharmacy team or New to pharmacy.")
        return value

    def validate_accepted_terms(self, value):
        if not value:
            raise serializers.ValidationError("You must accept the Terms of Service to register.")
        return value

    def validate_email(self, value):
        return value.strip().lower()

    @transaction.atomic
    def create(self, validated_data):
        validated_data['email'] = validated_data['email'].strip().lower()
        if User.objects.filter(email__iexact=validated_data['email']).exists():
            raise serializers.ValidationError({
                "email": ["An account already exists with this email. Please log in or reset your password."]
            })
        accepted_terms = validated_data.pop('accepted_terms')
        legal_versions = validated_data.pop('legal_versions')
        referral_code = validated_data.pop('referral_code', '')
        referral_shift_id = validated_data.pop('referral_shift_id', None)
        referral_event_id = validated_data.pop('referral_event_id', None)
        newcomer_type = validated_data.pop('newcomer_type', None)
        date_of_birth = validated_data.pop('date_of_birth', None)
        user = User.objects.create_user(
            email=validated_data['email'],
            password=validated_data['password'],
            role=validated_data['role']
        )
        user.accepted_terms = accepted_terms
        if accepted_terms:
            user.accepted_terms_at = timezone.now()
        user.save()

        record_legal_agreements(user=user, versions=legal_versions, source="registration")

        # ---- OTP verification ----
        otp = generate_otp()
        user.otp_code = make_password(otp)
        user.otp_created_at = timezone.now()
        user.is_otp_verified = False
        user.save()
        user._plain_email_otp = otp
        # ---- END NEW BLOCK ----

        if user.role == 'EXPLORER':
            from onboarding.models import ExplorerOnboarding  # onboarding builds on users: look it up at call time

            ExplorerOnboarding.objects.create(user=user, role_type=newcomer_type, date_of_birth=date_of_birth)

        if referral_code:
            user_features().claim_signup_referral(
                user=user, code=referral_code,
                shift_id=referral_shift_id, event_id=referral_event_id,
            )

        return user

class OrganizationMembershipSerializer(serializers.ModelSerializer):
    user_email = serializers.EmailField(source='user.email', read_only=True)
    pharmacies = serializers.SerializerMethodField()

    class Meta:
        model = OrganizationMembership
        fields = [
            'id',
            'user',
            'user_email',
            'role',
            'admin_level',
            'job_title',
            'region',
            'pharmacies',
        ]
        extra_kwargs = {'user': {'write_only': True}}

    def get_pharmacies(self, obj):
        qs = obj.pharmacies.all().order_by('name')
        return [{'id': pharmacy.id, 'name': pharmacy.name} for pharmacy in qs]


class OrganizationMembershipDetailSerializer(serializers.ModelSerializer):
    user = serializers.SerializerMethodField()
    role_label = serializers.SerializerMethodField()
    admin_level_label = serializers.SerializerMethodField()
    pharmacies = serializers.SerializerMethodField()
    pharmacy_ids = serializers.ListField(
        child=serializers.IntegerField(),
        required=False,
        allow_empty=True,
        write_only=True,
    )
    capabilities = serializers.SerializerMethodField()

    class Meta:
        model = OrganizationMembership
        fields = [
            'id',
            'organization',
            'role',
            'role_label',
            'admin_level',
            'admin_level_label',
            'job_title',
            'region',
            'user',
            'pharmacies',
            'pharmacy_ids',
            'capabilities',
        ]
        read_only_fields = ['id', 'organization', 'user', 'pharmacies', 'capabilities']

    def get_user(self, obj):
        user = obj.user
        if not user:
            return None
        return {
            'id': user.id,
            'email': user.email,
            'first_name': user.first_name,
            'last_name': user.last_name,
            'name': user.get_full_name() or user.email,
        }

    def get_role_label(self, obj):
        definition = get_role_definition(obj.role)
        return definition.label if definition else obj.role.replace('_', ' ').title()

    def get_admin_level_label(self, obj):
        definition = get_admin_level_definition(obj.admin_level)
        return definition.label if definition else obj.admin_level.replace('_', ' ').title()

    def get_pharmacies(self, obj):
        return [
            {'id': pharmacy.id, 'name': pharmacy.name}
            for pharmacy in obj.pharmacies.all().order_by('name')
        ]

    def get_capabilities(self, obj):
        return sorted(role_capabilities(obj.role, obj.admin_level))

    def validate(self, attrs):
        instance = self.instance
        if instance:
            validate_admin_user_for_api(instance.user, assignment=instance, changes=attrs)
        role = attrs.get('role', instance.role if instance else None)
        admin_level = attrs.get('admin_level', instance.admin_level if instance else None)
        job_title = attrs.get('job_title', instance.job_title if instance else '')
        region = attrs.get('region', instance.region if instance else '')
        pharmacy_ids = attrs.get('pharmacy_ids', None)

        definition = get_role_definition(role)
        if not definition:
            raise serializers.ValidationError({'role': 'Invalid organization role.'})

        if admin_level not in definition.allowed_admin_levels:
            raise serializers.ValidationError({
                'admin_level': f"{admin_level} is not allowed for {definition.label}."
            })

        if role_requires_field(role, 'job_title') and not job_title:
            raise serializers.ValidationError({'job_title': 'Job title is required for this role.'})
        if role_requires_field(role, 'region') and not (region or '').strip():
            raise serializers.ValidationError({'region': 'Region is required for this role.'})

        self._validated_pharmacy_ids = None
        if pharmacy_ids is not None:
            if role_requires_field(role, 'pharmacy_ids') and not pharmacy_ids:
                raise serializers.ValidationError({'pharmacy_ids': 'Select at least one pharmacy.'})
            org_id = instance.organization_id if instance else None
            if not org_id:
                raise serializers.ValidationError({'organization': 'Organization is required.'})
            unique_ids = list(dict.fromkeys(pharmacy_ids))
            qs = organization_reads().pharmacies_in_organization(unique_ids, org_id)
            if qs.count() != len(unique_ids):
                raise serializers.ValidationError({'pharmacy_ids': 'All pharmacies must belong to this organization.'})
            self._validated_pharmacy_ids = unique_ids

        return attrs

    def update(self, instance, validated_data):
        validated_data.pop('pharmacy_ids', None)
        for field in ['role', 'admin_level', 'job_title', 'region']:
            if field in validated_data:
                setattr(instance, field, validated_data[field])
        instance.save(update_fields=['role', 'admin_level', 'job_title', 'region'])
        pharmacy_ids = getattr(self, '_validated_pharmacy_ids', None)
        if pharmacy_ids is not None:
            instance.pharmacies.set(pharmacy_ids)
        return instance
class UserProfileSerializer(serializers.ModelSerializer):
    memberships = OrganizationMembershipSerializer(
        source='organization_memberships',
        many=True,
        read_only=True
    )
    class Meta:
        model = User
        fields = ['id', 'username', 'email', 'role', 'memberships']
        read_only_fields = fields

class CustomTokenObtainPairSerializer(serializers.Serializer):
    email = serializers.CharField(write_only=True)
    password = PasswordField()
    remember_me = serializers.BooleanField(write_only=True, required=False)
    device_name = serializers.CharField(required=False, allow_blank=True)
    trusted_device_token = serializers.CharField(required=False, allow_blank=True, max_length=1024)

    def get_fields(self):
        fields = super().get_fields()
        if not is_web_client(self.context.get('request')):
            fields.pop('remember_me')
        return fields


class InviteOrgUserSerializer(serializers.Serializer):
    email        = serializers.EmailField()
    organization = OrganizationPrimaryKeyField()
    role         = serializers.ChoiceField(choices=OrganizationMembership.ROLE_CHOICES)
    admin_level  = serializers.ChoiceField(choices=ADMIN_LEVEL_CHOICES, required=False)
    job_title    = serializers.CharField(required=False, allow_blank=True)
    region       = serializers.CharField(required=False, allow_blank=True)
    pharmacies   = PharmacyPrimaryKeyField(
        many=True,
        required=False,
    )

    def validate(self, attrs):
        validate_admin_user_for_api(User.objects.filter(email__iexact=attrs['email']).first())
        role = attrs.get('role')
        definition = get_role_definition(role)
        if not definition:
            raise serializers.ValidationError({'role': 'Invalid organization role.'})

        admin_level = attrs.get('admin_level') or definition.default_admin_level
        if admin_level not in definition.allowed_admin_levels:
            raise serializers.ValidationError({
                'admin_level': f"{admin_level} is not allowed for {definition.label}."
            })
        attrs['admin_level'] = admin_level

        if role_requires_field(role, 'job_title') and not attrs.get('job_title'):
            raise serializers.ValidationError({'job_title': 'Job title is required for this role.'})

        if role_requires_field(role, 'region') and not (attrs.get('region') or '').strip():
            raise serializers.ValidationError({'region': 'Region is required for this role.'})

        supplied_pharmacies = list(attrs.get('pharmacies') or [])
        if role_requires_field(role, 'pharmacy_ids') and not supplied_pharmacies:
            raise serializers.ValidationError({'pharmacies': 'Select at least one pharmacy.'})

        organization = attrs['organization']
        invalid = [
            pharmacy for pharmacy in supplied_pharmacies
            if pharmacy.organization_id != organization.id
        ]
        if invalid:
            raise serializers.ValidationError({
                'pharmacies': 'All selected pharmacies must belong to this organization.'
            })

        attrs['pharmacies'] = supplied_pharmacies
        return attrs


class ContactMessageCreateSerializer(serializers.ModelSerializer):
    captcha_token = serializers.CharField(write_only=True, required=False, allow_blank=True)

    class Meta:
        model = ContactMessage
        fields = (
            'id',
            'name',
            'email',
            'phone',
            'subject',
            'message',
            'source',
            'page_url',
            'app_version',
            'captcha_token',
            'created_at',
        )
        read_only_fields = ('id', 'created_at')

    def validate(self, attrs):
        attrs.pop('captcha_token', None)
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        if user and user.is_authenticated:
            if not attrs.get('email'):
                attrs['email'] = user.email
            if not attrs.get('name'):
                attrs['name'] = user.get_full_name() or user.email
        if not attrs.get('name'):
            raise serializers.ValidationError({'name': 'Name is required.'})
        if not attrs.get('email'):
            raise serializers.ValidationError({'email': 'Email is required.'})
        if not attrs.get('subject'):
            raise serializers.ValidationError({'subject': 'Subject is required.'})
        if not attrs.get('message'):
            raise serializers.ValidationError({'message': 'Message is required.'})
        return attrs
