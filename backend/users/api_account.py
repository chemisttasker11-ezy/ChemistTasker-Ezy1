"""Account API: contact messages and account deletion."""
from users.membership_port import membership_services
from rest_framework import permissions, generics, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from users.models import ContactMessage
from users.serializers import ContactMessageCreateSerializer
from django.conf import settings
from rest_framework.views import APIView
from users.tasks import send_async_email
from rest_framework.exceptions import ValidationError
from users.recaptcha import verify_recaptcha
from users.delivery import deliver_email_best_effort


class ContactMessageCreateView(generics.CreateAPIView):
    serializer_class = ContactMessageCreateSerializer
    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "contact_form"
    queryset = ContactMessage.objects.all()

    def create(self, request, *args, **kwargs):
        user = request.user if request.user and request.user.is_authenticated else None
        captcha_token = request.data.get('captcha_token')

        if user is None and (not captcha_token or not verify_recaptcha(captcha_token)):
            raise ValidationError({
                'captcha': ['reCAPTCHA validation failed. Please try again.']
            })

        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        user = self.request.user if self.request.user and self.request.user.is_authenticated else None
        contact = serializer.save(user=user)

        support_email = getattr(settings, 'SUPPORT_EMAIL', settings.DEFAULT_FROM_EMAIL)
        context = {
            'name': contact.name,
            'email': contact.email,
            'phone': contact.phone,
            'subject': contact.subject,
            'message': contact.message,
            'source': contact.source,
            'page_url': contact.page_url,
            'app_version': contact.app_version,
            'submitted_at': contact.created_at,
        }

        deliver_email_best_effort(
            send_async_email,
            subject=f"Contact Us: {contact.subject}",
            recipient_list=[support_email],
            template_name="emails/contact_us.html",
            context=context,
            text_template="emails/contact_us.txt",
            event="contact_support",
            user_id=getattr(user, "id", None),
        )


class DeleteAccountView(APIView):
    """Own-account pause and delayed deletion; all policies live in users.lifecycle."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        from users.lifecycle import account_status
        return Response(account_status(request.user))

    def post(self, request):
        from users.lifecycle import change_account_state
        from users.sessions import clear_auth_cookies, clear_trusted_device_cookie
        action = request.data.get('action')
        payload = change_account_state(request.user, action)
        response = Response(payload)
        if action == 'pause':
            clear_auth_cookies(response)
            clear_trusted_device_cookie(response)
        return response

    def delete(self, request):
        from users.lifecycle import request_account_deletion
        from users.sessions import clear_auth_cookies, clear_trusted_device_cookie
        payload = request_account_deletion(request.user, reason=request.data.get('reason'),
                                           pause_offered=request.data.get('pause_offered'))
        response = Response({'success': True, **payload}, status=status.HTTP_202_ACCEPTED)
        clear_auth_cookies(response)
        clear_trusted_device_cookie(response)
        return response


class ChooseAccountTypeView(APIView):
    """Optionally convert an admin-only PHARMACY_MANAGER account into a personal worker account.

    The pharmacy-manager account is a valid permanent admin identity. Conversion is one-time and
    pharmacy-scoped: only the selected organisation-email CONTACT membership is converted to a
    workforce role. Other pharmacies administered by the same account remain CONTACT + MANAGER.
    """

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        from onboarding.models import OtherStaffOnboarding
        from users.models import User
        from users.utils import get_frontend_onboarding_url

        if request.user.role == "EXPLORER":
            # New to pharmacy -> Pharmacist / Pharmacy team: a separate, newcomer-only conversion.
            from onboarding.services.upgrade import upgrade_newcomer

            user, staff_role = upgrade_newcomer(request.user.pk, request.data.get("role"), request.data.get("staff_role"))
            return Response(
                {"role": user.role, "staff_role": staff_role, "pharmacy_id": None, "onboarding_url": get_frontend_onboarding_url(user)},
                status=status.HTTP_200_OK,
            )

        role = str(request.data.get("role") or "").strip().upper()
        if role not in User.CHOOSABLE_ACCOUNT_TYPES:
            raise ValidationError({"role": "Choose PHARMACIST or OTHER_STAFF."})

        staff_role = str(request.data.get("staff_role") or "").strip().upper()
        allowed_other_staff_roles = {"INTERN", "TECHNICIAN", "ASSISTANT", "STUDENT"}
        if role == "OTHER_STAFF" and staff_role not in allowed_other_staff_roles:
            raise ValidationError({
                "staff_role": "Choose INTERN, TECHNICIAN, ASSISTANT or STUDENT for an Other Staff profile."
            })
        if role == "PHARMACIST":
            staff_role = "PHARMACIST"

        raw_pharmacy_id = request.data.get("pharmacy_id")
        try:
            requested_pharmacy_id = int(raw_pharmacy_id) if raw_pharmacy_id not in (None, "") else None
        except (TypeError, ValueError):
            raise ValidationError({"pharmacy_id": "Choose a valid administered pharmacy."})

        def update_staff_profile(user):
            profile, _ = OtherStaffOnboarding.objects.get_or_create(user=user)
            if profile.role_type != staff_role:
                profile.role_type = staff_role
                profile.save(update_fields=["role_type"])

        user, membership = membership_services().convert_manager_account(
            request.user, role, staff_role, requested_pharmacy_id, update_staff_profile,
        )

        return Response(
            {
                "role": user.role,
                "staff_role": staff_role,
                "pharmacy_id": membership.pharmacy_id,
                "onboarding_url": get_frontend_onboarding_url(user),
            },
            status=status.HTTP_200_OK,
        )
