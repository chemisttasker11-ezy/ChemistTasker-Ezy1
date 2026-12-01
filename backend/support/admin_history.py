"""Explicit, reasoned ModelAdmin adapters with stale-form protection."""
import json

from django import forms
from django.contrib.admin.helpers import ActionForm
from django.contrib.admin.utils import flatten_fieldsets
from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied, ValidationError
from django.core.serializers.json import DjangoJSONEncoder
from django.db import transaction
from django.http import HttpResponse
from django.utils.crypto import constant_time_compare, salted_hmac

from support.domain_history import REASONS, record_domain_action, validated_reason
from access_control.admin_roles import can_use_admin_authority


def model_version(instance):
    if instance is None or instance.pk is None:
        return ""
    # Hash the current scalar row without persisting its personal information.
    values = {field.attname: field.value_from_object(instance) for field in instance._meta.concrete_fields}
    values["_related"] = {field.name: sorted(str(pk) for pk in getattr(instance, field.name).values_list("pk", flat=True))
                          for field in instance._meta.many_to_many}
    payload = json.dumps(values, cls=DjangoJSONEncoder, sort_keys=True, default=str)
    return salted_hmac("support.admin-form-version", payload, algorithm="sha256").hexdigest()


def require_admin_permission(request, permission):
    actor = request.user
    if not getattr(actor, "is_authenticated", False) or not actor.is_active or not actor.is_staff:
        raise PermissionDenied("This platform administration permission is required.")
    # The OTP AdminSite is the outer gate. Re-read the current persisted role
    # and permissions rather than relying on a stale request permission cache.
    actor = get_user_model()._default_manager.filter(pk=actor.pk, is_active=True, is_staff=True).first()
    if (not can_use_admin_authority(actor)
            or getattr(getattr(actor, "account_lifecycle", None), "state", "ACTIVE") != "ACTIVE"
            or not actor.has_perm(permission)):
        raise PermissionDenied("This platform administration permission is required.")
    return actor


class ReasonActionForm(ActionForm):
    history_reason = forms.ChoiceField(choices=(("", "Choose a reason"), *REASONS), required=True, label="Reason")


class AdminRecordChanged(ValidationError):
    pass


class ReasonedHistoryAdminMixin:
    """Subclasses define an explicit safe snapshot and affected-account set."""
    history_category = None

    def history_snapshot(self, obj):
        raise NotImplementedError

    def history_subjects(self, obj):
        return [obj.user_id]

    def changeform_view(self, request, object_id=None, form_url="", extra_context=None):
        try:
            return super().changeform_view(request, object_id, form_url, extra_context)
        except AdminRecordChanged:
            return HttpResponse("This record changed. Reload it and review the current facts before saving.", status=409)

    def get_form(self, request, obj=None, **kwargs):
        base = kwargs.pop("form", self.form)

        class ReasonedForm(base):
            history_reason = forms.ChoiceField(choices=(("", "Choose a reason"), *REASONS), label="Reason")
            history_version = forms.CharField(widget=forms.HiddenInput, required=False)

            def __init__(self, *args, **form_kwargs):
                super().__init__(*args, **form_kwargs)
                if self.instance.pk:
                    self.fields["history_version"].required = True
                    self.initial["history_version"] = model_version(self.instance)

            def clean(self):
                cleaned = super().clean()
                if self.instance.pk and "history_version" in cleaned:
                    current = type(self.instance)._default_manager.filter(pk=self.instance.pk).first()
                    if current is None or not constant_time_compare(cleaned["history_version"], model_version(current)):
                        self.add_error(None, "This record changed. Reload it and review the current facts before saving.")
                return cleaned

        return super().get_form(request, obj, form=ReasonedForm, **kwargs)

    def get_fieldsets(self, request, obj=None):
        fieldsets = super().get_fieldsets(request, obj)
        existing = set(flatten_fieldsets(fieldsets))
        missing = [name for name in ("history_reason", "history_version") if name not in existing]
        return [*fieldsets, ("Administration reason", {"fields": missing})] if missing else fieldsets

    def has_delete_permission(self, request, obj=None):
        # Account deletion, financial reversal and verification evidence cleanup
        # have canonical lifecycles; a generic admin delete bypasses them.
        return False

    def save_model(self, request, obj, form, change):
        action = "change" if change else "add"
        actor = require_admin_permission(request, f"{self.opts.app_label}.{action}_{self.opts.model_name}")
        reason = validated_reason(form.cleaned_data.get("history_reason"))
        using = obj._state.db or "default"
        with transaction.atomic(using=using):
            current = type(obj)._default_manager.using(using).select_for_update().filter(pk=obj.pk).first() if change else None
            if change and (current is None or not constant_time_compare(
                form.cleaned_data.get("history_version", ""), model_version(current),
            )):
                raise AdminRecordChanged("This record changed. Reload it before saving.")
            before = self.history_snapshot(current) if current else {}
            subjects = set(self.history_subjects(current)) if current else set()
            super().save_model(request, obj, form, change)
            obj.refresh_from_db()
            record_domain_action(
                actor=actor, category=self.history_category, operation=f"admin_{action}", reason_code=reason,
                target_type=obj._meta.label, target_reference=obj.pk,
                subject_references=subjects | set(self.history_subjects(obj)), before=before, after=self.history_snapshot(obj),
                changed_fields=[field for field in form.changed_data if not field.startswith("history_")], using=using,
            )


class ReadOnlyDomainAdminMixin:
    """Inspect canonical financial/legal records without manufacturing a state."""
    def get_readonly_fields(self, request, obj=None):
        return tuple(field.name for field in self.model._meta.fields)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
