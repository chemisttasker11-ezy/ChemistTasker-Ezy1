"""Reasoned administration of organization, pharmacy and chain foundations.

Parent scope precedes sorted Users and the child Chain row. Permanent facts
describe ownership and scope without retaining names, contacts or free text.
"""
from django.contrib import admin
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import connections, router
from django.http import HttpResponse
from django.utils.crypto import constant_time_compare
from rest_framework.exceptions import APIException

from access_control.admin_roles import can_use_admin_authority
from onboarding.models import OwnerOnboarding
from organizations.chains import (
    OWNER_CHAIN_LIMIT,
    has_other_active_owner_chain,
    would_activate_conflicting_owner_chains,
)
from organizations.feature_port import pharmacy_features
from organizations.foundation_facts import foundation_snapshot, foundation_subjects
from organizations.identity_reads import lock_admin_foundations
from organizations.membership_port import membership_operations
from organizations.models import Chain, Organization, Pharmacy, PharmacyClaim
from organizations.pharmacy_profile import (
    mark_marketplace_rereview_required, marketplace_review_inputs_changed, normalized_business_number,
    record_marketplace_review, reset_business_number_verification, validate_marketplace_review,
)
from support.admin_history import AdminRecordChanged, ReasonedHistoryAdminMixin, model_version, require_admin_permission
from support.domain_history import record_domain_action, validated_reason
from users.authority_lock import lock_authority_users


class FoundationHistoryAdminMixin(ReasonedHistoryAdminMixin):
    history_category = "foundation"
    actions = None

    def _allowed(self, request, action):
        try:
            require_admin_permission(request, f"{self.opts.app_label}.{action}_{self.opts.model_name}")
            return True
        except PermissionDenied:
            return False

    def has_add_permission(self, request):
        return self._allowed(request, "add")

    def has_change_permission(self, request, obj=None):
        return self._allowed(request, "change")

    def has_view_permission(self, request, obj=None):
        return self._allowed(request, "view") or self._allowed(request, "change")

    def has_module_permission(self, request):
        return any(self._allowed(request, action) for action in ("view", "add", "change"))

    def changeform_view(self, request, object_id=None, form_url="", extra_context=None):
        try:
            return super().changeform_view(request, object_id, form_url, extra_context)
        except ValidationError as failure:
            # The inner admin transaction has rolled back. These domain
            # validation messages identify the consent/scope needing review.
            return HttpResponse(" ".join(failure.messages), status=400, content_type="text/plain")

    def _scope(self, obj, previous, form):
        if isinstance(obj, Organization):
            return ([obj.pk] if previous else []), []
        organizations = [obj.organization_id, previous.organization_id if previous else None]
        if isinstance(obj, Pharmacy):
            return organizations, [obj.pk] if previous else []
        desired = list(form.cleaned_data.get("pharmacies", []))
        pharmacies = [row.pk for row in desired]
        if previous:
            pharmacies.extend(previous.pharmacies.values_list("pk", flat=True))
        return organizations, pharmacies

    def _lock_change(self, request, obj, form, change):
        using = obj._state.db or router.db_for_write(self.model)
        if not connections[using].in_atomic_block:
            raise RuntimeError("Foundation persistence and history require the admin form transaction.")
        previous = self.model._default_manager.using(using).filter(pk=obj.pk).first() if change else None
        if change and previous is None:
            raise AdminRecordChanged("This foundation no longer exists.")
        organizations, pharmacies = self._scope(obj, previous, form)
        try:
            foundations = lock_admin_foundations(organizations, pharmacies, strong_pharmacies=True)
        except APIException as failure:
            if failure.status_code != 409:
                raise
            raise AdminRecordChanged("The pharmacy bookings changed. Reload before saving.") from failure
        profiles = {getattr(obj, "owner_id", None), getattr(previous, "owner_id", None)} - {None}
        profiles.update(Pharmacy.objects.using(using).filter(pk__in=foundations["pharmacies"])
                        .exclude(owner_id=None).values_list("owner_id", flat=True))
        owner_users = dict(OwnerOnboarding.objects.using(using).filter(pk__in=profiles).values_list("pk", "user_id"))
        if set(owner_users) != profiles:
            raise AdminRecordChanged("An owner profile changed. Reload the current foundation.")
        locked = lock_authority_users([getattr(request.user, "pk", None), *owner_users.values()])
        if getattr(request.user, "pk", None) not in locked:
            raise PermissionDenied("Current platform administration access is required.")
        actor = require_admin_permission(request, f"{self.opts.app_label}.{'change' if change else 'add'}_{self.opts.model_name}")
        # User precedes onboarding/grant rows. Rebind form FK caches to their
        # fresh persisted owner and account before applying current policy.
        fresh_profiles = {row.pk: row for row in OwnerOnboarding.objects.using(using).select_for_update(no_key=True)
                          .filter(pk__in=profiles).order_by("pk")}
        if {pk: row.user_id for pk, row in fresh_profiles.items()} != owner_users or any(uid not in locked for uid in owner_users.values()):
            raise AdminRecordChanged("An owner's account changed. Reload the current foundation.")
        for profile in fresh_profiles.values():
            profile.user = locked[profile.user_id]
        if getattr(obj, "owner_id", None):
            obj.owner = fresh_profiles[obj.owner_id]
        if "owner" in form.cleaned_data:
            form.cleaned_data["owner"] = obj.owner if obj.owner_id else None
        current_rows = self.model._default_manager.using(using)
        # Organization/Pharmacy are already locked before Users. Do not upgrade
        # their locks after taking a User; a Chain is the subsequent child row.
        if isinstance(obj, Chain):
            current_rows = current_rows.select_for_update()
        current = current_rows.filter(pk=obj.pk).first() if change else None
        if isinstance(current, Chain):
            # The Chain row fences new FK links; deleting a through row does
            # not lock that parent. Hold the actual current links too so a
            # concurrent remove cannot change scope before evidence commits.
            list(Chain.pharmacies.through.objects.using(using).select_for_update()
                 .filter(chain_id=current.pk).order_by("pk").values_list("pk", flat=True))
        if change and (current is None or not constant_time_compare(form.cleaned_data.get("history_version", ""), model_version(current))):
            raise AdminRecordChanged("This foundation changed. Reload its current ownership and scope.")
        if current is not None:
            owner_id = getattr(current, "owner_id", None)
            if owner_id and owner_id not in fresh_profiles:
                raise AdminRecordChanged("The original owner changed. Reload before saving.")
            if owner_id:
                current.owner = fresh_profiles[owner_id]
            if isinstance(current, Chain) and not set(current.pharmacies.values_list("pk", flat=True)).issubset(foundations["pharmacies"]):
                raise AdminRecordChanged("The chain's pharmacy scope changed. Reload before saving.")
        return actor, current, using, foundations

    def _validate_foundation(self, obj, current, form, foundations):
        if isinstance(obj, Organization):
            obj.full_clean()
            return
        changed_owner = current is None or obj.owner_id != current.owner_id
        added_scope = isinstance(obj, Chain) and bool(
            {row.pk for row in form.cleaned_data.get("pharmacies", [])}
            - (set(current.pharmacies.values_list("pk", flat=True)) if current else set()))
        reactivating = isinstance(obj, Chain) and obj.is_active and current is not None and not current.is_active
        if obj.owner_id and (changed_owner or added_scope or reactivating):
            owner = obj.owner.user
            if (not can_use_admin_authority(owner) or owner.role != "OWNER"
                    or getattr(getattr(owner, "account_lifecycle", None), "state", "ACTIVE") != "ACTIVE"):
                raise ValidationError("Choose an active Owner account before assigning ownership or adding pharmacy scope.")
        if obj.organization_id:
            if obj.organization_id not in foundations["organizations"]:
                raise AdminRecordChanged("The selected organization changed. Reload before saving.")
            obj.organization = Organization.objects.get(pk=obj.organization_id)
        if isinstance(obj, Pharmacy):
            if current is not None:
                membership_operations().validate_foundation_owner_change(current, obj)
                if changed_owner and would_activate_conflicting_owner_chains(current.pk, obj.owner_id):
                    raise ValidationError(OWNER_CHAIN_LIMIT)
                if obj.organization_id != current.organization_id and PharmacyClaim.objects.filter(
                        pharmacy=current, status__in=[PharmacyClaim.Status.PENDING, PharmacyClaim.Status.ACCEPTED]).exists():
                    raise ValidationError("Resolve the pending or accepted organization claim through claim review before changing this pharmacy's organization.")
            rereview = form.cleaned_data.get("confirm_marketplace_rereview")
            if rereview:
                if (current is None or not current.marketplace_rereview_required_at
                        or obj.marketplace_review_status != "APPROVED"):
                    raise ValidationError("Only an approved pharmacy awaiting marketplace re-review can be re-approved here.")
            review_decision = rereview or "marketplace_review_status" in form.changed_data
            if (review_decision and current is not None and current.marketplace_rereview_required_at
                    and obj.marketplace_review_status == "APPROVED"):
                if changed_owner or marketplace_review_inputs_changed(current, form.cleaned_data):
                    raise ValidationError("Save the changed business details before reviewing them.")
            if review_decision or (changed_owner and obj.marketplace_review_status == "APPROVED"):
                validate_marketplace_review(current or obj, form.cleaned_data)
        else:
            desired_ids = {row.pk for row in form.cleaned_data.get("pharmacies", [])}
            desired = list(Pharmacy.objects.filter(pk__in=desired_ids))
            if len(desired) != len(desired_ids) or not desired_ids.issubset(foundations["pharmacies"]):
                raise AdminRecordChanged("The selected pharmacies changed. Reload before saving.")
            for pharmacy in desired:
                if obj.owner_id and pharmacy.owner_id == obj.owner_id:
                    continue
                if obj.owner_id is None and obj.organization_id and pharmacy.organization_id == obj.organization_id:
                    continue
                raise ValidationError("Every selected pharmacy must belong to this chain's current owner or, for an organization-owned chain, its organization.")
            # Admin holds the same pharmacy rows before taking the Chain lock.
            # A change of owner or reactivation can grant authority without a new M2M row.
            existing_ids = set(current.pharmacies.values_list("pk", flat=True)) if current else set()
            newly_authoritative = desired_ids if changed_owner or reactivating else desired_ids - existing_ids
            if has_other_active_owner_chain(obj, newly_authoritative):
                raise ValidationError(OWNER_CHAIN_LIMIT)
        obj.full_clean()

    def save_model(self, request, obj, form, change):
        reason = validated_reason(form.cleaned_data.get("history_reason"))
        actor, current, using, foundations = self._lock_change(request, obj, form, change)
        self._validate_foundation(obj, current, form, foundations)
        before = self.history_snapshot(current) if current is not None else {}
        subjects = set(self.history_subjects(current)) if current is not None else set()
        changes = [name for name in form.changed_data if not name.startswith("history_")
                   and name != "confirm_marketplace_rereview"]
        if isinstance(obj, Pharmacy):
            if current is not None:
                pharmacy_features().preserve_pharmacy_bookings(current, form.cleaned_data)
                if normalized_business_number(current.abn) != normalized_business_number(obj.abn):
                    reset_business_number_verification(obj)
            if "marketplace_review_status" in form.changed_data or form.cleaned_data.get("confirm_marketplace_rereview"):
                record_marketplace_review(obj, actor)
            elif current is not None and marketplace_review_inputs_changed(current, form.cleaned_data):
                if mark_marketplace_rereview_required(obj):
                    changes.append("marketplace_rereview_required_at")
            if (current is not None and current.marketplace_rereview_required_at != obj.marketplace_rereview_required_at
                    and "marketplace_rereview_required_at" not in changes):
                changes.append("marketplace_rereview_required_at")
        admin.ModelAdmin.save_model(self, request, obj, form, change)
        request._foundation_history_pending = {
            "model": self.model, "pk": obj.pk, "actor": actor, "using": using, "reason": reason,
            "before": before, "subjects": subjects, "change": change,
            "changed_fields": changes,
        }

    def save_related(self, request, form, formsets, change):
        pending = getattr(request, "_foundation_history_pending", None)
        if (pending is None or pending["model"] is not self.model or pending["pk"] != form.instance.pk
                or not connections[pending["using"]].in_atomic_block):
            raise RuntimeError("The foundation history transaction is unavailable.")
        admin.ModelAdmin.save_related(self, request, form, formsets, change)
        obj = self.model._default_manager.using(pending["using"]).get(pk=pending["pk"])
        record_domain_action(actor=pending["actor"], category="foundation", operation="admin_change" if change else "admin_add",
            reason_code=pending["reason"], target_type=obj._meta.label, target_reference=obj.pk,
            subject_references=pending["subjects"] | set(self.history_subjects(obj)),
            before=pending["before"], after=self.history_snapshot(obj), changed_fields=pending["changed_fields"], using=pending["using"])
        del request._foundation_history_pending

    def history_subjects(self, obj):
        return foundation_subjects(obj)

    def history_snapshot(self, obj):
        return foundation_snapshot(obj)
