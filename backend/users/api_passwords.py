"""Password reset API: request, check and confirm password links."""
from collections.abc import Mapping

from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.views import PasswordResetConfirmView
from django.db import transaction
from django.urls import reverse_lazy
from rest_framework import permissions
from django.contrib.auth.tokens import PasswordResetTokenGenerator, default_token_generator
from django.utils.http import base36_to_int, urlsafe_base64_encode, urlsafe_base64_decode
from django.utils.encoding import force_bytes, force_str
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from django.conf import settings
from rest_framework.views import APIView
from users.tasks import send_async_email
from users.delivery import deliver_email_best_effort
from users.membership_port import membership_services
from django.core.exceptions import ValidationError as DjangoValidationError
from users.login_security import _reset_login_lockout_state
from users.account_deletion import _revoke_user_sessions, _revoke_user_tokens
from django.contrib.auth import get_user_model

User = get_user_model()


def _may_set_password(user):
    # Invited accounts have no password yet: the emailed link is their email verification.
    return user.is_active and (user.is_otp_verified or _sets_first_password(user))


def _sets_first_password(user):
    return not user.has_usable_password() and not user.is_otp_verified


class PasswordLinkTokenGenerator(PasswordResetTokenGenerator):
    """Reset links expire after PASSWORD_RESET_LINK_SECONDS. Invitation links last PASSWORD_RESET_TIMEOUT."""

    def check_token(self, user, token):
        if not super().check_token(user, token):
            return False
        sent = base36_to_int(token.split("-")[0])
        return _sets_first_password(user) or self._num_seconds(self._now()) - sent <= settings.PASSWORD_RESET_LINK_SECONDS


password_link_tokens = PasswordLinkTokenGenerator()


def _password_link_user(uid, token, *, lock=False):
    if not isinstance(uid, str) or not 1 <= len(uid) <= 128:
        return None, "Invalid link."
    if not isinstance(token, str) or not 1 <= len(token) <= 256:
        return None, "Invalid link."
    try:
        user_pk = int(force_str(urlsafe_base64_decode(uid)))
        if not 1 <= user_pk <= (1 << 63) - 1:
            return None, "Invalid link."
        users = User.objects.select_for_update() if lock else User.objects
        user = users.get(pk=user_pk, is_active=True)
    except (TypeError, ValueError, User.DoesNotExist):
        return None, "Invalid link."
    if not _may_set_password(user):
        return None, "Invalid link."
    if not password_link_tokens.check_token(user, token):
        return None, "Invalid or expired token."
    return user, None


@method_decorator(never_cache, name="dispatch")
class PasswordResetLinkCheckAPIView(APIView):
    """Check only this link; never verify an account or consume the link."""

    authentication_classes = []
    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_reset_link_check"

    def post(self, request):
        payload = request.data if isinstance(request.data, Mapping) else {}
        user, _ = _password_link_user(payload.get("uid"), payload.get("token"))
        return Response({"valid": user is not None})


class RevokingPasswordResetConfirmView(PasswordResetConfirmView):
    success_url = reverse_lazy("api_v1:password_reset_complete")
    token_generator = password_link_tokens

    def get_user(self, uidb64):
        user = super().get_user(uidb64)
        return user if user and _may_set_password(user) else None

    @transaction.atomic
    def form_valid(self, form):
        user = User.objects.select_for_update().get(pk=self.user.pk)
        if user.password != self.user.password:
            return self.form_invalid(form)
        first_password = _sets_first_password(user)
        if first_password:
            user.is_otp_verified = True
        self.user = form.user = user
        response = super().form_valid(form)
        _reset_login_lockout_state(self.user)
        if first_password:
            membership_services().activate_first_password_invites(user)
        _revoke_user_tokens(self.user)
        _revoke_user_sessions(self.user)
        return response


class PasswordResetConfirmAPIView(APIView):
    """
    Accepts JSON: { uid, token, new_password1, new_password2 }
    """
    permission_classes = [permissions.AllowAny]

    @transaction.atomic
    def post(self, request):
        uid    = request.data.get('uid')
        token  = request.data.get('token')
        pw1    = request.data.get('new_password1')
        pw2    = request.data.get('new_password2')

        if not all([uid, token, pw1, pw2]):
            return Response({'detail':'Missing fields.'}, status=400)
        if pw1 != pw2:
            return Response({'detail':'Passwords do not match.'}, status=400)

        user, invalid_reason = _password_link_user(uid, token, lock=True)
        if user is None:
            return Response({'detail': invalid_reason}, status=400)

        # all good—set the password
        try:
            validate_password(pw1, user=user)
        except DjangoValidationError as exc:
            return Response({'new_password1': list(exc.messages)}, status=400)

        first_password = _sets_first_password(user)
        user.set_password(pw1)
        if first_password:
            user.is_otp_verified = True
        user.save(update_fields=["password", "is_otp_verified"])
        if first_password:
            membership_services().activate_first_password_invites(user)
        _reset_login_lockout_state(user)
        _revoke_user_tokens(user)
        _revoke_user_sessions(user)
        return Response({'detail':'Password has been reset.'})


class PasswordResetRequestAPIView(APIView):
    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_reset"

    def post(self, request):
        email = request.data.get('email', '').strip().lower()
        user = User.objects.filter(email__iexact=email, is_active=True, is_otp_verified=True).first()
        if user:
            uid = urlsafe_base64_encode(force_bytes(user.pk))
            token = default_token_generator.make_token(user)
            reset_url = f"{settings.FRONTEND_BASE_URL}/reset-password/{uid}/{token}/"
            # send email
            deliver_email_best_effort(
                send_async_email,
                subject="Reset your password",
                recipient_list=[user.email],
                template_name="emails/password_reset_email.html",
                context={
                    'reset_url': reset_url,
                    'first_name': user.first_name,
                },
                text_template="emails/password_reset_email.txt",
                event="password_reset",
                user_id=user.id,
            )
        # Always succeed (do not reveal which emails are registered)
        return Response({'detail': 'If this email exists, a reset link has been sent.'})
