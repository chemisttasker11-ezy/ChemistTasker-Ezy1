import json

from django.contrib import admin
from django.core.serializers.json import DjangoJSONEncoder
from django.http import HttpResponse, HttpResponseBadRequest

from support.models import AdminAction


@admin.register(AdminAction)
class AdminActionAdmin(admin.ModelAdmin):
    list_display = ("occurred_at", "actor_reference", "operation", "target_type", "response_status")
    list_filter = ("target_type", "response_status", "actor_was_superuser")
    search_fields = ("actor_reference", "target_reference", "operation")
    readonly_fields = tuple(field.name for field in AdminAction._meta.fields)
    actions = ("export_selected_history",)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    @admin.action(description="Export selected action history for an approved support request", permissions=["view"])
    def export_selected_history(self, request, queryset):
        if not self.has_view_permission(request):
            return HttpResponse(status=403)
        if queryset.count() > 1000:
            return HttpResponseBadRequest("Select at most 1000 records for one export.")
        rows = list(queryset.order_by("occurred_at", "id").values())
        response = HttpResponse(json.dumps(rows, cls=DjangoJSONEncoder), content_type="application/json")
        response["Content-Disposition"] = 'attachment; filename="administration-history.json"'
        response["Cache-Control"] = "private, no-store"
        return response
