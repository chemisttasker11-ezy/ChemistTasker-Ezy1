from django.contrib import admin
from django import forms
from django.core.exceptions import PermissionDenied
from support.admin_history import ReasonedHistoryAdminMixin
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


@admin.register(OrganizationMembership)
class OrganizationMembershipAdmin(admin.ModelAdmin):
    form = OrganizationMembershipForm
    list_display = ['user', 'organization', 'role', 'region']
    list_filter = ['role', 'organization']
    search_fields = ['user__email', 'organization__name']


@admin.register(ContactMessage)
class ContactMessageAdmin(admin.ModelAdmin):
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


