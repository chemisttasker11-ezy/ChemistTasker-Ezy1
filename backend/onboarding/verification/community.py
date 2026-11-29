"""GM20-Q16: public authorship uses the current profile verification policy.

This is deliberately separate from email-only interaction permission and from
pharmacy/team membership. Never manufacture or promote a profile on a read.
"""
from onboarding.models import ExplorerOnboarding, OwnerOnboarding
from onboarding.services.work_profile import current_worker_profile
from onboarding.verification.policy import evaluate


def can_publish_community(user):
    if not (getattr(user, "is_authenticated", False) and user.is_active
            and getattr(user, "is_otp_verified", False)):
        return False
    role = (getattr(user, "role", "") or "").upper()
    if role == "OWNER":
        return OwnerOnboarding.objects.filter(user=user, verified=True).exists()
    profile = (ExplorerOnboarding.objects.filter(user=user).first()
               if role == "EXPLORER" else current_worker_profile(user))
    return bool(profile and profile.verified and evaluate(profile)["verified"])
