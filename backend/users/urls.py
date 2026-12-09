from django.urls import path, include
from .views import *
from .browser_session import csrf_token
from .api_passwords import PasswordResetLinkCheckAPIView, RevokingPasswordResetConfirmView
from .api_otp import RegistrationEmailChangeView
from .api_legal import LegalDocumentsView, LegalAgreementsView
from .api_auth import CompleteTwoFactorLoginView, SendTwoFactorLoginCodeView
from .api_session_security import (
    ConfirmAuthenticatorView, ConfirmEmailTwoFactorView, DeviceSessionsView, DisableTwoFactorView,
    RegenerateBackupCodesView, RevokeAllDeviceSessionsView, RevokeDeviceSessionView,
    StartAuthenticatorView, StartEmailTwoFactorView, TwoFactorStatusView,
)
from rest_framework.routers import DefaultRouter
from django.contrib.auth import views as auth_views


router = DefaultRouter()
# since we'll include this at /api/v1/users/, register at the root
router.register('', UserViewSet, basename='user')
router.register('organization-memberships', OrganizationMembershipViewSet, basename='organization-membership')

organization_membership_list = OrganizationMembershipViewSet.as_view({'get': 'list'})
organization_membership_detail = OrganizationMembershipViewSet.as_view({
    'get': 'retrieve',
    'patch': 'partial_update',
    'delete': 'destroy',
})

urlpatterns = [
    path('csrf/', csrf_token, name='browser-csrf'),
    path('register/', RegisterView.as_view()),
    path('legal/documents/', LegalDocumentsView.as_view(), name='legal-documents'),
    path('legal/agreements/', LegalAgreementsView.as_view(), name='legal-agreements'),
    path('login/', CustomLoginView.as_view(), name='custom_token_obtain_pair'),
    path('login/2fa/', CompleteTwoFactorLoginView.as_view(), name='login-two-factor'),
    path('login/2fa/email/', SendTwoFactorLoginCodeView.as_view(), name='login-two-factor-email'),
    path('2fa/', TwoFactorStatusView.as_view(), name='two-factor-status'),
    path('2fa/email/start/', StartEmailTwoFactorView.as_view(), name='two-factor-email-start'),
    path('2fa/email/confirm/', ConfirmEmailTwoFactorView.as_view(), name='two-factor-email-confirm'),
    path('2fa/authenticator/start/', StartAuthenticatorView.as_view(), name='two-factor-authenticator-start'),
    path('2fa/authenticator/confirm/', ConfirmAuthenticatorView.as_view(), name='two-factor-authenticator-confirm'),
    path('2fa/backup-codes/regenerate/', RegenerateBackupCodesView.as_view(), name='two-factor-backup-regenerate'),
    path('2fa/disable/', DisableTwoFactorView.as_view(), name='two-factor-disable'),
    path('sessions/', DeviceSessionsView.as_view(), name='device-sessions'),
    path('sessions/revoke-all/', RevokeAllDeviceSessionsView.as_view(), name='device-sessions-revoke-all'),
    path('sessions/<str:sid>/revoke/', RevokeDeviceSessionView.as_view(), name='device-session-revoke'),
    path('token/refresh/', CustomTokenRefreshView.as_view(), name='token_refresh'),
    path('logout/', LogoutView.as_view(), name='logout'),
    path('mobile/app-config/', MobileAppConfigView.as_view(), name='mobile-app-config'),
    path('me/', CurrentUserView.as_view(), name='me'),
    path('me/account-type/', ChooseAccountTypeView.as_view(), name='me-account-type'),
    path('ws-ticket/', WsTicketView.as_view(), name='ws-ticket'),
    path('password-reset-confirm/',PasswordResetConfirmAPIView.as_view(), name='password_reset_confirm_api'),
    path('password-reset-link-check/', PasswordResetLinkCheckAPIView.as_view(), name='password_reset_link_check'),
    path('password-reset/', PasswordResetRequestAPIView.as_view(), name='password-reset-request'),
    path('contact/', ContactMessageCreateView.as_view(), name='contact-us'),
    path('auth/reset/<uidb64>/<token>/', RevokingPasswordResetConfirmView.as_view(),name='password_reset_confirm'),
    path('auth/reset/done/',           auth_views.PasswordResetCompleteView.as_view(),name='password_reset_complete'),
    path('verify-otp/', VerifyOTPView.as_view(), name='verify-otp'),
    path('resend-otp/', ResendOTPView.as_view(), name='resend-otp'),
    path('change-registration-email/', RegistrationEmailChangeView.as_view(), name='change-registration-email'),

    # Mobile verification
    path('mobile/request-otp/', RequestMobileOTPView.as_view(), name='mobile-request-otp'),
    path('mobile/verify-otp/', VerifyMobileOTPView.as_view(), name='mobile-verify-otp'),
    path('mobile/resend-otp/', ResendMobileOTPView.as_view(), name='mobile-resend-otp'),
    path('mobile/skip-overseas/', SkipMobileOverseasView.as_view(), name='mobile-skip-overseas'),

    # ... other user routes ...
    path('invite-org-user/', InviteOrgUserView.as_view(), name='invite-org-user'),
    path('organization-role-definitions/', OrganizationRoleDefinitionView.as_view(), name='organization-role-definitions'),
    path('organization-memberships/', organization_membership_list, name='organization-membership-list'),
    path('organization-memberships/<int:pk>/', organization_membership_detail, name='organization-membership-detail'),

    path('', include(router.urls)),

]
