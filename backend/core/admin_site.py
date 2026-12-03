from functools import wraps

from django.contrib import admin
from django.db import transaction
from django.core.exceptions import PermissionDenied
from django.http import Http404
from django_otp.admin import OTPAdminAuthenticationForm, OTPAdminSite

from support.audit import prepare_admin_action, record_admin_request
from users.two_factor import API_DEVICE_NAMES


class AdminOTPAuthenticationForm(OTPAdminAuthenticationForm):
    def _chosen_device(self, user):
        device = super()._chosen_device(user)
        if device and device.name not in API_DEVICE_NAMES:
            return device
        return None


class ChemistTaskerOTPAdminSite(OTPAdminSite):
    site_header = "ChemistTasker Admin"
    site_title = "ChemistTasker Admin"
    index_title = "ChemistTasker Administration"
    login_form = AdminOTPAuthenticationForm

    def has_permission(self, request):
        if not super().has_permission(request):
            return False
        from users.lifecycle_policy import current_account_can_participate
        from django.contrib.auth import get_user_model
        from access_control.admin_roles import can_use_admin_authority
        # A pause keeps sign-in available for explicit recovery; it must not
        # preserve a privileged administration session or stale staff object.
        actor = get_user_model().objects.filter(pk=request.user.pk, is_staff=True).first()
        return (can_use_admin_authority(actor)
                and current_account_can_participate(actor.pk))

    def admin_view(self, view, cacheable=False):
        protected_view = super().admin_view(view, cacheable=cacheable)

        @wraps(protected_view)
        def audited_view(request, *args, **kwargs):
            # Existing OTP/admin authorization still protects the entire action.
            # Read-only browsing never creates a mutation record.
            if request.method in ("GET", "HEAD", "OPTIONS") or not self.has_permission(request):
                return protected_view(request, *args, **kwargs)
            metadata = prepare_admin_action(request, view=view)
            try:
                with transaction.atomic():
                    response = protected_view(request, *args, **kwargs)
                    record_admin_request(metadata=metadata, status=response.status_code)
                    return response
            except (PermissionDenied, Http404) as exc:
                # Django converts these exceptions into responses outside this
                # wrapper. The inner mutation has rolled back; retain the denial.
                record_admin_request(metadata=metadata, status=403 if isinstance(exc, PermissionDenied) else 404)
                raise

        return audited_view

    def get_urls(self):
        # Sharing the registry alone leaves ModelAdmin.admin_site pointing at
        # Django's ordinary site. Its model URLs (and custom actions) would then
        # construct their wrappers without OTP or our transaction audit. Bind
        # each registered instance before asking it for any URL. Inlines are
        # constructed from this same site by ModelAdmin.get_inline_instances.
        for model_admin in self._registry.values():
            model_admin.admin_site = self
        from billing.payment_reconciliation_admin import reconciliation_urls
        from onboarding.ahpra_test_lookup import lookup_urls
        return reconciliation_urls(self) + lookup_urls(self) + super().get_urls()


otp_admin_site = ChemistTaskerOTPAdminSite(name="otpadmin")
otp_admin_site._registry = admin.site._registry
