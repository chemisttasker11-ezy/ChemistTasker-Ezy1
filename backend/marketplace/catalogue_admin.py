"""Platform catalogue actions use the same permissioned review operation as HTTP."""
from uuid import uuid4

from django.contrib import admin, messages
from rest_framework.exceptions import APIException

from .catalogue import review_product
from .models import MarketplaceCatalogueProduct


@admin.register(MarketplaceCatalogueProduct)
class CatalogueProductAdmin(admin.ModelAdmin):
    list_display = ('name', 'brand', 'category', 'status', 'proposed_by', 'reviewed_by', 'reviewed_at')
    list_filter = ('status', 'is_medicine', 'category')
    search_fields = ('name', 'brand', 'identifiers__value')
    readonly_fields = ('status', 'proposed_by', 'rights_attested', 'proposal_key', 'reviewed_by', 'reviewed_at', 'version')
    actions = ('approve_products', 'reject_products')

    def get_readonly_fields(self, request, obj=None):
        fields = super().get_readonly_fields(request, obj)
        if obj and obj.status != 'PENDING':
            fields = (*fields, 'review_note')
        if obj and (obj.proposed_by_id or obj.status != 'PENDING'):
            return (*fields, 'name', 'brand', 'description', 'category', 'provenance', 'is_medicine')
        return fields

    def _review(self, request, queryset, decision):
        for product in queryset.order_by('pk'):
            if not product.review_note.strip():
                self.message_user(request, f'Add a review note to {product.name} before deciding.', messages.ERROR)
                continue
            try:
                review_product(request.user, product.pk, decision=decision, reason=product.review_note,
                               expected_version=product.version, client_request_id=uuid4())
            except APIException as exc:
                self.message_user(request, str(exc.detail), messages.ERROR)
            else:
                self.message_user(request, f'{product.name}: {decision.lower()}.', messages.SUCCESS)

    @admin.action(description='Approve pending ordinary catalogue products')
    def approve_products(self, request, queryset):
        self._review(request, queryset, 'APPROVED')

    @admin.action(description='Reject pending catalogue products')
    def reject_products(self, request, queryset):
        self._review(request, queryset, 'REJECTED')
