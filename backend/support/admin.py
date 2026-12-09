import json

from django import forms
from django.contrib import admin
from django.core.exceptions import ValidationError
from django.core.serializers.json import DjangoJSONEncoder
from django.http import HttpResponse, HttpResponseBadRequest
from django.template.response import TemplateResponse
from django.urls import path

from support.models import AdminAction, DomainAction
from support.case_history import case_choices, export_case_history, naming_subject, visible_case_types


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


class CaseExportForm(forms.Form):
    target_type = forms.ChoiceField(label="Case type")
    target_reference = forms.CharField(max_length=64, label="Case reference")
    subject_reference = forms.RegexField(r"^[0-9]{1,20}$", label="Affected account reference")
    requested_by_account = forms.BooleanField(label="The affected account requested this case history")

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["target_type"].choices = case_choices()


@admin.register(DomainAction)
class DomainActionAdmin(admin.ModelAdmin):
    list_display = ("occurred_at", "category", "operation", "reason_code", "target_type", "target_reference")
    list_filter = ("category", "reason_code", "target_type")
    search_fields = ("target_reference", "actor_reference", "event_key")
    readonly_fields = tuple(field.name for field in DomainAction._meta.fields)
    actions = None
    change_list_template = "admin/support/domainaction_change_list.html"

    def get_queryset(self, request):
        from support.admin_history import require_admin_permission
        actor = require_admin_permission(request, "support.view_domainaction")
        rows = super().get_queryset(request).filter(target_type__in=visible_case_types(actor))
        # As in the cancellation admin, a reviewer (superuser included) never reads a case that names them.
        return rows.exclude(pk__in=naming_subject(DomainAction.objects.all(), str(actor.pk)).values("pk"))

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def get_urls(self):
        return [path("export-case/", self.admin_site.admin_view(self.export_case),
                     name="support_domainaction_export_case"), *super().get_urls()]

    def export_case(self, request):
        from support.admin_history import require_admin_permission
        require_admin_permission(request, "support.export_domainaction")
        form = CaseExportForm(request.POST if request.method == "POST" else None)
        if request.method == "POST" and form.is_valid():
            try:
                result = export_case_history(request=request, **{
                    key: form.cleaned_data[key] for key in ("target_type", "target_reference", "subject_reference")
                })
            except ValidationError as error:
                form.add_error(None, error)
            else:
                response = HttpResponse(json.dumps(result, cls=DjangoJSONEncoder), content_type="application/json")
                response["Content-Disposition"] = 'attachment; filename="affected-account-case-history.json"'
                response["Cache-Control"] = "private, no-store"
                response["X-Content-Type-Options"] = "nosniff"
                return response
        request.current_app = self.admin_site.name
        response = TemplateResponse(request, "admin/support/domainaction_export.html", {
            **self.admin_site.each_context(request), "title": "Export affected account case history", "form": form,
            "opts": self.model._meta,
        })
        response["Cache-Control"] = "private, no-store"
        return response
