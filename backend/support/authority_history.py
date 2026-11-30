"""Reasoned platform grant changes using the canonical User authority mutex.

Decision 61 / GM26-Q38: scalar and M2M changes commit with minimal permanent
facts. This adapter does not authorize an organisation API caller or replace
membership-owned invitation transitions.
"""
from django import forms
from django.contrib import admin
from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import connections, router, transaction
from django.http import Http404, HttpResponse, HttpResponseRedirect
from django.template.response import TemplateResponse
from django.urls import path, reverse
from django.utils.crypto import constant_time_compare

from access_control.admin_roles import can_use_admin_authority, validate_admin_user
from support.admin_history import AdminRecordChanged, ReasonedHistoryAdminMixin, model_version
from support.domain_history import REASONS, record_domain_action, validated_reason


class RevokeAuthorityForm(forms.Form):
    history_reason = forms.ChoiceField(choices=(("", "Choose a reason"), *REASONS), label="Reason")
    history_version = forms.CharField(widget=forms.HiddenInput)


class AuthorityHistoryAdminMixin(ReasonedHistoryAdminMixin):
    history_category = "authority"
    change_form_template = "admin/support/authority_change_form.html"
    authority_unique_fields = ()
    actions = None

    def _current_admin(self, request, action, locked_users=None):
        if locked_users is None:
            actor = get_user_model().objects.filter(pk=getattr(request.user, "pk", None)).first()
        else:
            actor = locked_users.get(getattr(request.user, "pk", None))
        if (not can_use_admin_authority(actor) or not actor.is_staff
                or getattr(getattr(actor, "account_lifecycle", None), "state", "ACTIVE") != "ACTIVE"):
            raise PermissionDenied("Current platform administration access is required.")
        permission = f"{self.opts.app_label}.{action}_{self.opts.model_name}"
        if not actor.has_perm(permission):
            raise PermissionDenied("This platform administration permission is required.")
        return actor

    def _allowed(self, request, action):
        try:
            self._current_admin(request, action)
        except PermissionDenied:
            return False
        return True

    def has_add_permission(self, request):
        return self._allowed(request, "add")

    def has_change_permission(self, request, obj=None):
        return self._allowed(request, "change")

    def has_view_permission(self, request, obj=None):
        return self._allowed(request, "view") or self._allowed(request, "change")

    def has_module_permission(self, request):
        return any(self._allowed(request, action) for action in ("view", "add", "change", "delete"))

    def has_delete_permission(self, request, obj=None):
        # The explicit revoke route supplies a reason and current form version.
        return False

    def get_urls(self):
        info = self.opts.app_label, self.opts.model_name
        return [
            path("<path:object_id>/revoke/", self.admin_site.admin_view(self.revoke_view),
                 name="%s_%s_revoke" % info),
        ] + super().get_urls()

    def render_change_form(self, request, context, add=False, change=False, form_url="", obj=None):
        if obj is not None and self._allowed(request, "delete"):
            context["authority_revoke_url"] = reverse(
                f"{self.admin_site.name}:{self.opts.app_label}_{self.opts.model_name}_revoke",
                args=[obj.pk],
            )
        return super().render_change_form(request, context, add, change, form_url, obj)

    def changeform_view(self, request, object_id=None, form_url="", extra_context=None):
        try:
            return super().changeform_view(request, object_id, form_url, extra_context)
        except ValidationError:
            # Model/subject policy can change while a submitted form waits.
            # Django's inner changeform transaction has already rolled back.
            return HttpResponse("The current account or scope no longer permits this change. Reload and review it.", status=400)

    def lock_authority_accounts(self, user_ids):
        """Domain adapter supplies the canonical sorted User mutex."""
        raise NotImplementedError

    def lock_authority_foundations(self, obj, previous, form):
        """Domain adapter locks parent scope before User and grant rows."""
        raise NotImplementedError

    def authority_foundations_covered(self, current, foundations):
        """Reject target drift outside the already held parent scope."""
        raise NotImplementedError

    def additional_authority_user_ids(self, obj, previous):
        return ()

    def validate_authority_mutex_scope(self, obj, current, locked):
        pass

    def _lock_change(self, request, obj, *, change, action, expected_version, form=None):
        using = obj._state.db or router.db_for_write(self.model)
        if not connections[using].in_atomic_block:
            raise RuntimeError("Grant persistence and its history require the admin form transaction.")
        previous = self.model._default_manager.using(using).filter(pk=obj.pk).first() if change else None
        if change and previous is None:
            raise AdminRecordChanged("This grant no longer exists.")
        foundations = self.lock_authority_foundations(obj, previous, form)
        locked = self.lock_authority_accounts([
            getattr(request.user, "pk", None), obj.user_id,
            previous.user_id if previous is not None else None,
            *self.additional_authority_user_ids(obj, previous),
        ])
        actor = self._current_admin(request, action, locked)
        current = self.model._default_manager.using(using).select_for_update().filter(pk=obj.pk).first() if change else None
        if change and (current is None or current.user_id not in locked
                or not self.authority_foundations_covered(current, foundations) or not constant_time_compare(
                expected_version or "", model_version(current))):
            raise AdminRecordChanged("This grant changed. Reload its current account and pharmacy scope.")
        if obj.user_id not in locked:
            raise AdminRecordChanged("The selected account changed. Reload the grant.")
        # Rebind the target to the persisted User read under the mutex. A form's
        # earlier FK object must not hide a new Explorer/deletion state.
        obj.user = locked[obj.user_id]
        self.validate_authority_mutex_scope(obj, current, locked)
        return actor, current, using

    def validate_current_subject(self, obj, current, form):
        eligible = (can_use_admin_authority(obj.user)
                    and getattr(getattr(obj.user, "account_lifecycle", None), "state", "ACTIVE") == "ACTIVE")
        if eligible:
            return
        # Inaccessible historical rows remain maintainable/revocable. They may
        # not gain a new holder, target, role, level, active state or invitation.
        if current is None or obj.user_id != current.user_id:
            raise ValidationError("The current account cannot receive administration access.")
        for name in ("organization_id", "pharmacy_id", "role", "admin_level", "region"):
            if hasattr(obj, name) and getattr(obj, name) != getattr(current, name):
                raise ValidationError("The current account cannot receive changed administration access.")
        if getattr(obj, "is_active", False) and not getattr(current, "is_active", False):
            raise ValidationError("The current account cannot reactivate administration access.")
        if getattr(obj, "membership_id", None) not in (None, getattr(current, "membership_id", None)):
            raise ValidationError("The current account cannot receive an administration invitation.")
        if "pharmacies" in form.cleaned_data and (
                {row.pk for row in form.cleaned_data["pharmacies"]}
                - set(current.pharmacies.values_list("pk", flat=True))):
            raise ValidationError("The current account cannot receive additional pharmacy scope.")

    def validate_authority_change(self, obj, current, form):
        self.validate_current_subject(obj, current, form)
        changes = {}
        if "pharmacies" in form.cleaned_data:
            changes["pharmacies"] = form.cleaned_data["pharmacies"]
        validate_admin_user(obj.user, assignment=obj, changes=changes)
        obj.full_clean()

    def persist_authority(self, request, obj, form, change, current):
        admin.ModelAdmin.save_model(self, request, obj, form, change)

    def save_model(self, request, obj, form, change):
        reason = validated_reason(form.cleaned_data.get("history_reason"))
        actor, current, using = self._lock_change(
            request, obj, change=change, action="change" if change else "add",
            expected_version=form.cleaned_data.get("history_version"), form=form,
        )
        if not change and self.authority_unique_fields and self.model._default_manager.using(using).filter(
                **{name: getattr(obj, name) for name in self.authority_unique_fields}).exists():
            raise AdminRecordChanged("This grant was created by another request. Reload it.")
        self.validate_authority_change(obj, current, form)
        before = self.history_snapshot(current) if current is not None else {}
        subjects = set(self.history_subjects(current)) if current is not None else set()
        self.persist_authority(request, obj, form, change, current)
        request._authority_history_pending = {
            "model": self.model, "pk": obj.pk, "actor": actor, "reason": reason,
            "before": before, "subjects": subjects, "using": using, "change": change,
            "changed_fields": [name for name in form.changed_data if not name.startswith("history_")],
        }

    def save_related(self, request, form, formsets, change):
        pending = getattr(request, "_authority_history_pending", None)
        if (pending is None or pending["model"] is not self.model
                or pending["pk"] != form.instance.pk
                or not connections[pending["using"]].in_atomic_block):
            raise RuntimeError("The grant history transaction is unavailable.")
        # Django saves the actual ModelForm M2M relation here. Recording in
        # save_model would silently retain the previous pharmacy scope instead.
        admin.ModelAdmin.save_related(self, request, form, formsets, change)
        obj = self.model._default_manager.using(pending["using"]).get(pk=pending["pk"])
        record_domain_action(
            actor=pending["actor"], category="authority",
            operation="admin_change" if pending["change"] else "admin_add",
            reason_code=pending["reason"], target_type=self.opts.label, target_reference=obj.pk,
            subject_references=pending["subjects"] | set(self.history_subjects(obj)),
            before=pending["before"], after=self.history_snapshot(obj),
            changed_fields=pending["changed_fields"], using=pending["using"],
        )
        del request._authority_history_pending

    def revoke_authority(self, obj):
        obj.delete()
        return None

    def revoke_view(self, request, object_id):
        self._current_admin(request, "delete")
        obj = self.get_object(request, object_id)
        if obj is None:
            raise Http404("This grant no longer exists.")
        form = RevokeAuthorityForm(
            request.POST if request.method == "POST" else None,
            initial={"history_version": model_version(obj)},
        )
        if request.method == "POST" and form.is_valid():
            using = obj._state.db or router.db_for_write(self.model)
            try:
                with transaction.atomic(using=using):
                    actor, current, using = self._lock_change(
                        request, obj, change=True, action="delete",
                        expected_version=form.cleaned_data["history_version"],
                    )
                    reference = current.pk
                    before = self.history_snapshot(current)
                    subjects = self.history_subjects(current)
                    after = self.revoke_authority(current)
                    record_domain_action(
                        actor=actor, category="authority", operation="admin_revoke",
                        reason_code=validated_reason(form.cleaned_data["history_reason"]),
                        target_type=self.opts.label, target_reference=reference,
                        subject_references=subjects, before=before,
                        after=self.history_snapshot(after) if after is not None else {},
                        changed_fields=["is_active", "membership"] if after is not None else ["deleted"],
                        using=using,
                    )
            except AdminRecordChanged:
                return HttpResponse("This grant changed. Reload and review the current facts before revoking access.", status=409)
            except ValidationError:
                return HttpResponse("The current account or scope cannot be revoked here. Reload and review it.", status=400)
            self.message_user(request, "Access revoked. Its action history has been retained.")
            return HttpResponseRedirect(reverse(
                f"{self.admin_site.name}:{self.opts.app_label}_{self.opts.model_name}_changelist",
            ))
        context = {
            **self.admin_site.each_context(request), "opts": self.opts, "original": obj,
            "title": "Revoke access", "form": form, "media": self.media,
        }
        return TemplateResponse(request, "admin/support/revoke_authority.html", context)
