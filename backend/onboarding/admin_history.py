"""Safe support evidence for canonical onboarding admin corrections."""
from support.admin_history import ReasonedHistoryAdminMixin
from django.core.exceptions import PermissionDenied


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
        if type(obj.user).objects.filter(pk=obj.user_id, deleted_at__isnull=True).exists() is False:
            raise PermissionDenied('An erased account cannot receive new identity evidence.')
        super().save_model(request, obj, form, change)


def check_snapshot(check, profile):
    return {**verification_snapshot(profile), "check_status": check.status,
            "check_outcome": check.outcome or None, "needs_attention": check.needs_attention,
            "reviewed": check.reviewed_at is not None}
