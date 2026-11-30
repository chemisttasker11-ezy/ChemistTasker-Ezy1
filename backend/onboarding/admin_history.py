"""Safe support evidence for canonical onboarding admin corrections."""
from support.admin_history import AdminRecordChanged, ReasonedHistoryAdminMixin, require_admin_permission
from django.core.exceptions import PermissionDenied
from django.db import transaction
from users.authority_lock import lock_authority_users


def verification_snapshot(profile):
    flags = ("verified", "gov_id_verified", "ahpra_verified", "submitted_for_verification",
             "referee1_confirmed", "referee2_confirmed", "abn_verified", "ahpra_proof_verified",
             "hours_proof_verified", "certificate_verified", "university_id_verified", "cpr_certificate_verified",
             "s8_certificate_verified", "dispensary_qualification_verified")
    return {**{field: bool(getattr(profile, field)) for field in flags if hasattr(profile, field)},
            "evidence_present": bool(getattr(profile, "government_id", None) or getattr(profile, "identity_secondary_file", None)),
            "verification_method": getattr(profile, "gov_id_check_method", "") or None}


class VerificationHistoryAdminMixin(ReasonedHistoryAdminMixin):
    history_category = "verification"

    def history_snapshot(self, obj):
        return verification_snapshot(obj)

    def has_change_permission(self, request, obj=None):
        if obj is not None and obj.user.deleted_at is not None:
            return False
        return super().has_change_permission(request, obj)

    def save_model(self, request, obj, form, change):
        using = obj._state.db or 'default'
        with transaction.atomic(using=using):
            previous_id = (type(obj).objects.using(using).filter(pk=obj.pk)
                           .values_list('user_id', flat=True).first()) if change else None
            # Erasure takes User before profile. Both the previous and proposed
            # holder belong to this set; never follow a newly discovered holder
            # by acquiring another User lock after the profile row.
            locked = lock_authority_users([request.user.pk, previous_id, obj.user_id])
            require_admin_permission(request, f'{self.opts.app_label}.{"change" if change else "add"}_{self.opts.model_name}')
            current = (type(obj).objects.using(using).select_for_update().filter(pk=obj.pk).first()
                       if change else None)
            if change and (current is None or current.user_id != previous_id):
                raise AdminRecordChanged('The profile holder changed. Reload it before saving.')
            for user_id in {previous_id, obj.user_id} - {None}:
                user = locked.get(user_id)
                if (user is None or user.deleted_at is not None
                        or getattr(getattr(user, 'account_lifecycle', None), 'state', 'ACTIVE') == 'DELETED'):
                    raise PermissionDenied('An erased account cannot receive new identity evidence.')
            obj.user = locked[obj.user_id]
            super().save_model(request, obj, form, change)


def check_snapshot(check, profile):
    return {**verification_snapshot(profile), "check_status": check.status,
            "check_outcome": check.outcome or None, "needs_attention": check.needs_attention,
            "reviewed": check.reviewed_at is not None}
