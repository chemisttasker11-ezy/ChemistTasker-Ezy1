from django.contrib import admin, messages
from django.db import transaction
from .models import (IdentityVerification, MarketplaceAuditEvent, MarketplaceCatalogueImport, MarketplaceCatalogueProduct, MarketplaceCategory, MarketplaceImage, MarketplaceListing, MarketplaceReport, MarketplaceRestriction, MarketplaceTermsAcceptance)
from .moderation import moderate_image, moderate_listing, save_report_review
from .notification_port import record_marketplace_update

@admin.register(MarketplaceListing)
class MarketplaceListingAdmin(admin.ModelAdmin):
    list_display=("title","seller_context","publication_status","availability_status","created_at")
    list_filter=("seller_context","publication_status","availability_status","category")
    search_fields=("title","description","creator__email","pharmacy__name")
    readonly_fields = ('publication_status', 'availability_status', 'published_at', 'version')
    actions=("publish_selected","reject_selected","hide_selected")

    @transaction.atomic
    def save_model(self, request, obj, form, change):
        if change:
            edits = {field: getattr(obj, field) for field in form.changed_data}
            obj.refresh_from_db(from_queryset=MarketplaceListing.objects.select_for_update())
            for field, value in edits.items():
                setattr(obj, field, value)
            obj.version += 1
            obj.save(update_fields=(*edits, 'version', 'updated_at'))
        else:
            super().save_model(request, obj, form, change)
        record_marketplace_update(event_type='listing_updated' if change else 'listing_created',
                                  target_type='listing', target_id=obj.pk, version=obj.version)
    @admin.action(description="Publish reviewed listings")
    def publish_selected(self,request,queryset):
        for pk in queryset.values_list('pk', flat=True):
            if not moderate_listing(actor=request.user, listing_id=pk, publication_status='PUBLISHED'):
                self.message_user(request, 'A listing could not be published. Check its current state, seller eligibility and catalogue approval.', messages.WARNING)
    @admin.action(description="Reject listings")
    def reject_selected(self,request,queryset):
        for pk in queryset.values_list('pk', flat=True):
            moderate_listing(actor=request.user, listing_id=pk, publication_status='REJECTED')
    @admin.action(description="Hide listings immediately")
    def hide_selected(self,request,queryset):
        for pk in queryset.values_list('pk', flat=True):
            moderate_listing(actor=request.user, listing_id=pk, publication_status='HIDDEN')

@admin.register(MarketplaceImage)
class MarketplaceImageAdmin(admin.ModelAdmin):
    list_display=("id","listing","moderation_status","position","created_at")
    list_filter=("moderation_status",)
    readonly_fields = ('moderation_status',)
    actions=("approve_images","reject_images")
    @admin.action(description="Approve selected listing images")
    def approve_images(self,request,queryset):
        for pk in queryset.values_list('pk', flat=True):
            moderate_image(actor=request.user, image_id=pk, moderation_status='APPROVED')
    @admin.action(description="Reject selected listing images")
    def reject_images(self,request,queryset):
        for pk in queryset.values_list('pk', flat=True):
            moderate_image(actor=request.user, image_id=pk, moderation_status='REJECTED')


@admin.register(MarketplaceReport)
class MarketplaceReportAdmin(admin.ModelAdmin):
    list_display = ('public_reference', 'listing', 'status', 'created_at')
    list_filter = ('status',)
    readonly_fields = ('reporter', 'listing', 'public_reference', 'reason', 'created_at', 'updated_at')

    def has_add_permission(self, request):
        return False

    def save_model(self, request, obj, form, change):
        save_report_review(actor=request.user, report=obj)


@admin.register(MarketplaceRestriction)
class MarketplaceRestrictionAdmin(admin.ModelAdmin):
    list_display = ('user', 'pharmacy', 'starts_at', 'ends_at', 'reviewed_by')
    readonly_fields = ('reviewed_by',)

    def has_delete_permission(self, request, obj=None):
        # End a restriction explicitly; keep the decision and its receipt.
        return False

    @transaction.atomic
    def save_model(self, request, obj, form, change):
        if change:
            MarketplaceRestriction.objects.select_for_update().get(pk=obj.pk)
        obj.reviewed_by = request.user
        super().save_model(request, obj, form, change)
        audit = MarketplaceAuditEvent.objects.create(actor=request.user, action='RESTRICTION_CHANGED',
            target_type='restriction', target_id=str(obj.pk))
        record_marketplace_update(event_type='restriction_changed', target_type='restriction',
                                  target_id=obj.pk, version=f'audit:{audit.pk}')

@admin.register(MarketplaceCategory)
class MarketplaceCategoryAdmin(admin.ModelAdmin):
    list_display=("name","slug","context","is_active","requires_review","policy_version")
    list_filter=("context","is_active","requires_review")
    search_fields=("name","slug","description")

admin.site.register((MarketplaceTermsAcceptance,IdentityVerification,MarketplaceAuditEvent,MarketplaceCatalogueImport))

from . import catalogue_admin  # noqa: F401,E402 -- register the permissioned catalogue workflow
