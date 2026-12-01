from django.contrib import admin
from django import forms
from django.core.exceptions import NON_FIELD_ERRORS, PermissionDenied, ValidationError
from support.admin_history import ReasonedHistoryAdminMixin
from support.authority_history import AuthorityHistoryAdminMixin
from users.authority_lock import lock_authority_users
from users.contact_admin import ContactPrivacyAdminMixin
from users.organization_port import organization_reads
from users.org_roles import ORG_WIDE_ADMIN_ROLES
from users.organization_admin_policy import ensure_org_admin_retained
from support.admin_history import AdminRecordChanged
from access_control.admin_roles import validate_admin_user
from .models import User, OrganizationMembership, ContactMessage, LegalAgreement


@admin.register(User)
class UserAdmin(ReasonedHistoryAdminMixin, admin.ModelAdmin):
    list_display = ('id', 'email', 'username', 'role', 'is_active')
    list_filter = ('role', 'is_active')
    search_fields = ('email', 'username')
    ordering = ('-date_joined',)
    exclude = ('groups', 'user_permissions')
    history_category = 'account'
    # Identity correction remains available; account lifecycle, verification,
    # credentials and privilege provisioning keep their canonical workflows.
    fields = ('email', 'username', 'first_name', 'last_name', 'mobile_number', 'role',
              'is_active', 'is_staff', 'is_superuser', 'deleted_at', 'accepted_terms',
              'accepted_terms_at', 'is_otp_verified', 'is_mobile_verified', 'date_joined', 'last_login')
    readonly_fields = tuple(name for name in fields if name not in ('username', 'first_name', 'last_name'))

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        if obj is not None and obj.deleted_at is not None:
            return False
        if obj is not None and obj.is_superuser and not request.user.is_superuser:
            return False
        return super().has_change_permission(request, obj)

    def history_subjects(self, obj):
        return [obj.pk]

    def history_snapshot(self, obj):
        return {'is_active': obj.is_active, 'is_staff': obj.is_staff, 'is_superuser': obj.is_superuser,
                'role': obj.role, 'deleted': obj.deleted_at is not None, 'accepted': obj.accepted_terms}

    def save_model(self, request, obj, form, change):
        if not change or not self.has_change_permission(request, obj):
            raise PermissionDenied('Use the canonical account workflow for this operation.')
        current = User.objects.get(pk=obj.pk)
        for field in User._meta.concrete_fields:
            if field.name not in ('username', 'first_name', 'last_name') and field.value_from_object(current) != field.value_from_object(obj):
                raise PermissionDenied('Account lifecycle, verification and security fields cannot be changed here.')
        super().save_model(request, obj, form, change)


def _organization_region_scope_fingerprint(organization_id, region):
    """Compare scope without retaining region text or an unkeyed dictionary hash."""
    from django.utils.crypto import salted_hmac

    # Keep this identical to the API's delegation and target-scope comparison.
    normalized_region = (region or "").strip().casefold()
    return salted_hmac(
        "users.OrganizationMembership.region-scope.v1",
        f"{int(organization_id)}:{normalized_region}",
        algorithm="sha256",
    ).hexdigest()


def validate_organization_grant(instance, cleaned):
    """Reuse the API's role/admin-level/scope policy without executing an API write."""
    from rest_framework.exceptions import ValidationError as APIValidationError
    from users.serializers import OrganizationMembershipDetailSerializer

    fields = ("user", "organization", "role", "admin_level", "job_title", "region")
    values = {name: cleaned[name] for name in fields if name in cleaned}
    values["pharmacy_ids"] = [row.pk for row in cleaned.get("pharmacies", ())]
    try:
        OrganizationMembershipDetailSerializer(instance=instance).validate(values)
    except APIValidationError as exc:
        detail = exc.detail if isinstance(exc.detail, dict) else {NON_FIELD_ERRORS: exc.detail}
        errors = {}
        for key, value in detail.items():
            field = "pharmacies" if key == "pharmacy_ids" else key
            if field not in {*fields, "pharmacies"}:
                field = NON_FIELD_ERRORS
            errors[field] = [str(item) for item in value] if isinstance(value, list) else [str(value)]
        raise ValidationError(errors) from exc


class OrganizationMembershipForm(forms.ModelForm):
    class Meta:
        model = OrganizationMembership
        fields = '__all__'

    def clean(self):
        cleaned = super().clean()
        user = cleaned.get('user')
        if user and 'pharmacies' in cleaned:
            validate_admin_user(user, assignment=self.instance, changes={
                **cleaned, 'pharmacies': cleaned['pharmacies'],
            })
        return cleaned

    def _post_clean(self):
        super()._post_clean()
        if not self.errors:
            try:
                validate_organization_grant(self.instance, self.cleaned_data)
            except ValidationError as exc:
                self.add_error(None, exc)


@admin.register(OrganizationMembership)
class OrganizationMembershipAdmin(AuthorityHistoryAdminMixin, admin.ModelAdmin):
    form = OrganizationMembershipForm
    list_display = ['user', 'organization', 'role', 'region']
    list_filter = ['role', 'organization']
    search_fields = ['user__email', 'organization__name']
    authority_unique_fields = ("user_id", "organization_id")
    lock_authority_accounts = staticmethod(lock_authority_users)

    def lock_authority_foundations(self, obj, previous, form):
        selected = [row.pk for row in form.cleaned_data.get("pharmacies", ())] if form else []
        previous_scope = list(previous.pharmacies.values_list("pk", flat=True)) if previous else []
        return organization_reads().lock_admin_foundations(
            [obj.organization_id, previous.organization_id if previous else None],
            [*selected, *previous_scope],
        )

    def authority_foundations_covered(self, current, foundations):
        return (current.organization_id in foundations["organizations"]
                and set(current.pharmacies.values_list("pk", flat=True)) <= foundations["pharmacies"])

    def additional_authority_user_ids(self, obj, previous):
        organizations = {obj.organization_id, previous.organization_id if previous else obj.organization_id}
        return OrganizationMembership.objects.filter(organization_id__in=organizations, role="ORG_ADMIN").values_list("user_id", flat=True)

    def validate_authority_mutex_scope(self, obj, current, locked):
        organizations = {obj.organization_id, current.organization_id if current else obj.organization_id}
        current_admins = set(OrganizationMembership.objects.filter(
            organization_id__in=organizations, role="ORG_ADMIN").values_list("user_id", flat=True))
        if not current_admins <= locked.keys():
            raise AdminRecordChanged("The organization administrators changed. Reload its current scope.")

    def validate_authority_change(self, obj, current, form):
        super().validate_authority_change(obj, current, form)
        validate_organization_grant(obj, form.cleaned_data)
        ensure_org_admin_retained(current, replacement_role=obj.role,
            replacement_organization_id=obj.organization_id)

    def revoke_authority(self, obj):
        ensure_org_admin_retained(obj)
        return super().revoke_authority(obj)

    def history_snapshot(self, obj):
        snapshot = {
            "grant_kind": "ORGANIZATION_MEMBERSHIP",
            "grant_holder_reference": str(obj.user_id),
            "organization_reference": str(obj.organization_id),
            "scope_kind": "ORGANIZATION" if obj.role in ORG_WIDE_ADMIN_ROLES else "SELECTED_PHARMACIES",
            "pharmacy_references": [str(pk) for pk in obj.pharmacies.order_by("pk").values_list("pk", flat=True)[:1001]],
            "role": obj.role, "admin_level": obj.admin_level, "is_active": True,
        }
        if obj.role == "REGION_ADMIN":
            snapshot["region_scope_sha256"] = _organization_region_scope_fingerprint(
                obj.organization_id, obj.region,
            )
        return snapshot


@admin.register(ContactMessage)
class ContactMessageAdmin(ContactPrivacyAdminMixin, admin.ModelAdmin):
    list_display = ('id', 'subject', 'email', 'name', 'source', 'created_at')
    search_fields = ('subject', 'email', 'name', 'message')
    list_filter = ('source', 'created_at')
    readonly_fields = ('created_at',)


@admin.register(LegalAgreement)
class LegalAgreementAdmin(admin.ModelAdmin):
    list_display = ('user', 'document', 'version', 'accepted_at', 'source')
    search_fields = ('user__email', 'document', 'version')
    list_filter = ('document', 'version', 'source')
    readonly_fields = ('user', 'document', 'version', 'accepted_at', 'source',
                       'content_sha256', 'document_snapshot')
    actions = None

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


