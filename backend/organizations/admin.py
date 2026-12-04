"""Django admin for the organizations app (moved from client_profile/admin.py)."""
from django import forms
from django.contrib import admin
from django.core.exceptions import ValidationError
from organizations.foundation_history import FoundationHistoryAdminMixin
from organizations.identity_reads import lock_admin_foundations
from organizations.membership_port import membership_operations
from support.authority_history import AuthorityHistoryAdminMixin
from users.authority_lock import lock_authority_users
from organizations.models import Chain, Organization, Pharmacy, PharmacyAdmin
from organizations.pharmacy_profile import validate_marketplace_review


@admin.register(Organization)
class OrganizationAdmin(FoundationHistoryAdminMixin, admin.ModelAdmin):
    list_display  = ['id', 'name']
    search_fields = ['name']


@admin.register(Chain)
class ChainAdmin(FoundationHistoryAdminMixin, admin.ModelAdmin):
    list_display = (
        'name',
        'owner',
        'organization',
        'primary_contact_email',
        'is_active',
        'created_at',
        'updated_at',
    )
    list_filter = (
        'is_active',
        'owner',
        'organization',
    )
    search_fields = (
        'name',
        'primary_contact_email',
        'owner__user__email',
        'organization__name',
    )
    readonly_fields = ('created_at', 'updated_at')
    filter_horizontal = ('pharmacies',)
    raw_id_fields = ('owner',)   # ← makes owner searchable by ID/email
    fieldsets = (
        (None, {
            'fields': (
                'name',
                'logo',
                'primary_contact_email',
                'subscription_plan',
                'pharmacies',
                'is_active',
            )
        }),
        ('Ownership', {
            'fields': ('owner', 'organization'),
        }),
        ('Timestamps', {
            'fields': ('created_at', 'updated_at'),
        }),
    )


class PharmacyMarketplaceReviewForm(forms.ModelForm):
    confirm_marketplace_rereview = forms.BooleanField(
        required=False, label="Approve the updated marketplace details",
        help_text="For an already approved pharmacy awaiting re-review. Check the current business identity, approval number, premises and contact details first.",
    )

    class Meta:
        model = Pharmacy
        fields = "__all__"

    def clean(self):
        data = super().clean()
        if "marketplace_review_status" in self.changed_data:
            if self.instance.marketplace_review_status and not data.get("marketplace_review_status"):
                raise ValidationError("Choose a review decision to change the existing decision.")
            validate_marketplace_review(self.instance, data)
        return data


@admin.register(Pharmacy)
class PharmacyModelAdmin(FoundationHistoryAdminMixin, admin.ModelAdmin):
    form = PharmacyMarketplaceReviewForm
    readonly_fields = ("verified", "marketplace_reviewed_by", "marketplace_reviewed_at", "proprietor_check",
                       "marketplace_rereview_required_at", "street_address", "suburb", "postcode")
    list_display = (
        'name',
        'owner',
        'organization',
        'verified',
        'abn',
        'state',
        'email',
    )
    list_filter = (
        'verified',
        'marketplace_rereview_required_at',
        'owner',
        'organization',
        'state',
        'email',
    )
    search_fields = (
        'name',
        'owner__user__email',
        'organization__name',
        'state',
    )
    fieldsets = (
        (None, {
            'fields': (
                'name',
                'street_address',
                'suburb',
                'state',
                'postcode',
                'owner',
                'organization',
                'verified',
                'abn',
                'email',
            ),
        }),
        ("Marketplace review", {
            "fields": (
                "marketplace_approval_number", "marketplace_business_phone", "marketplace_review_status",
                "marketplace_review_note", "marketplace_reviewed_by", "marketplace_reviewed_at",
                "marketplace_rereview_required_at", "confirm_marketplace_rereview",
                "proprietor_check",
            ),
        }),
    )

    @admin.display(description='Proprietor pharmacist confirmation')
    def proprietor_check(self, obj):
        record = getattr(obj, 'proprietor_record', None)
        if not record:
            return 'Not supplied. The pharmacy must name its proprietor pharmacist.'
        return (f'{record.first_name} {record.last_name} — {record.ahpra_number}; '
                f'confirmation: {record.confirmed_at or "pending"}; '
                f'AHPRA: {record.ahpra_verification_note or "pending"}; '
                f'complete: {"yes" if record.is_verified else "no"}')

class PharmacyAdminGrantForm(forms.ModelForm):
    class Meta:
        model = PharmacyAdmin
        fields = "__all__"

    def clean(self):
        data = super().clean()
        user, pharmacy = data.get("user"), data.get("pharmacy")
        member = data.get("membership")
        if user and pharmacy:
            owner_id = getattr(pharmacy.owner, "user_id", None)
            if data.get("admin_level") == PharmacyAdmin.AdminLevel.OWNER and user.pk != owner_id:
                self.add_error("admin_level", "OWNER access belongs only to the pharmacy owner.")
            if user.pk == owner_id and not data.get("is_active"):
                self.add_error("is_active", "The pharmacy owner's access cannot be revoked here.")
            if member and (member.user_id != user.pk or member.pharmacy_id != pharmacy.pk):
                self.add_error("membership", "The membership must belong to this account and pharmacy.")
            if member and data.get("is_active") and (member.status != "ACCEPTED" or not member.is_active):
                self.add_error("membership", "Pending or inactive membership cannot authorize active access.")
        return data


@admin.register(PharmacyAdmin)
class PharmacyAdminAssignmentAdmin(AuthorityHistoryAdminMixin, admin.ModelAdmin):
    form = PharmacyAdminGrantForm
    authority_unique_fields = ("user_id", "pharmacy_id")
    lock_authority_accounts = staticmethod(lock_authority_users)
    list_display = (
        'user',
        'pharmacy',
        'admin_level',
        'staff_role',
        'is_active',
        'created_by',
        'created_at',
    )
    list_filter = ('admin_level', 'staff_role', 'is_active', 'pharmacy')
    search_fields = ('user__email', 'user__username', 'pharmacy__name')
    autocomplete_fields = ('user', 'pharmacy', 'membership', 'created_by')
    readonly_fields = ('created_at', 'updated_at', 'created_by')
    fieldsets = (
        (None, {
            'fields': (
                'user',
                'pharmacy',
                'membership',
                'admin_level',
                'staff_role',
                'job_title',
                'is_active',
            ),
        }),
        ('Audit', {
            'fields': ('created_by', 'created_at', 'updated_at'),
        }),
    )


    def lock_authority_foundations(self, obj, previous, form):
        return lock_admin_foundations([], [obj.pharmacy_id, previous.pharmacy_id if previous else None])

    def authority_foundations_covered(self, current, foundations):
        return current.pharmacy_id in foundations["pharmacies"]

    def validate_authority_change(self, obj, current, form):
        # The foundation lock precedes Users. Refresh the form's cached parent
        # before deciding whether the current subject is the pharmacy owner.
        obj.pharmacy = Pharmacy.objects.select_related("owner").get(pk=obj.pharmacy_id)
        if current is not None:
            original_pharmacy = Pharmacy.objects.select_related("owner").get(pk=current.pharmacy_id)
            if (getattr(original_pharmacy.owner, "user_id", None) == current.user_id
                    and (obj.user_id != current.user_id or obj.pharmacy_id != current.pharmacy_id
                         or obj.admin_level != PharmacyAdmin.AdminLevel.OWNER or not obj.is_active)):
                raise ValidationError("The original pharmacy owner's access cannot be reassigned or revoked here.")
        super().validate_authority_change(obj, current, form)
        owner_id = getattr(obj.pharmacy.owner, "user_id", None)
        if obj.admin_level == PharmacyAdmin.AdminLevel.OWNER and obj.user_id != owner_id:
            raise ValidationError("OWNER access belongs only to the pharmacy owner.")
        if obj.user_id == owner_id and not obj.is_active:
            raise ValidationError("The pharmacy owner's access cannot be revoked here.")
        membership_operations().validate_admin_membership(obj)

    def persist_authority(self, request, obj, form, change, current):
        if not change:
            obj.created_by = request.user
        elif not obj.is_active:
            # Use the same membership-owned release as the existing API. An
            # old pending invitation must not reactivate an administratively
            # revoked grant after this transaction commits.
            membership_operations().deactivate_admin_assignment(current)
            obj.membership = None
        super().persist_authority(request, obj, form, change, current)

    def revoke_authority(self, obj):
        pharmacy = Pharmacy.objects.select_related("owner").get(pk=obj.pharmacy_id)
        if getattr(pharmacy.owner, "user_id", None) == obj.user_id:
            raise ValidationError("The pharmacy owner's access cannot be revoked here.")
        return membership_operations().deactivate_admin_assignment(obj)

    def history_snapshot(self, obj):
        return {
            "grant_kind": "PHARMACY_ADMIN", "grant_holder_reference": str(obj.user_id),
            "scope_kind": "PHARMACY", "pharmacy_references": [str(obj.pharmacy_id)],
            "admin_level": obj.admin_level, "staff_role": obj.staff_role or "UNSPECIFIED",
            "is_active": obj.is_active, "membership_linked": obj.membership_id is not None,
        }
