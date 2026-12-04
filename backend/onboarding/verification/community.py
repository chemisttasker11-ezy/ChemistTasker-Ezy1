"""GM20-Q16: public authorship uses the current profile verification policy.

This is deliberately separate from email-only interaction permission and from
pharmacy/team membership. Never manufacture or promote a profile on a read.
"""


def can_read_pharmacist_hub(user):
    """ON-Q02: professional evidence permits reads before unrelated onboarding is done.

    The existing AHPRA flag remains valid without a new provider call; current-number
    adverse or review evidence overrides it. A failed provider request is ignored by
    the canonical state reader and does not revoke an earlier verification. Team and
    organisation hubs have their own membership authority and do not call this gate.
    """
    if not (getattr(user, "is_authenticated", False) and user.is_active
            and getattr(user, "is_otp_verified", False)
            and str(getattr(user, "role", "") or "").upper() == "PHARMACIST"):
        return False
    from onboarding.services.work_profile import current_worker_profile
    from onboarding.verification.ahpra_numbers import full_registration_number
    from onboarding.verification.state import ahpra_state

    profile = current_worker_profile(user)
    return bool(profile and profile.ahpra_verified
                and full_registration_number(profile.ahpra_number)
                and ahpra_state(profile)["state"] in ("ok", "pending"))


def can_publish_community(user):
    if not (getattr(user, "is_authenticated", False) and user.is_active
            and getattr(user, "is_otp_verified", False)):
        return False
    # Public readers must not load onboarding models or the qualification
    # registry merely to learn that they cannot publish. Authenticated authors
    # still use the canonical current-profile verification policy below.
    from onboarding.models import ExplorerOnboarding, OwnerOnboarding
    from onboarding.services.work_profile import current_worker_profile
    from onboarding.verification.policy import evaluate

    role = (getattr(user, "role", "") or "").upper()
    if role == "OWNER":
        return OwnerOnboarding.objects.filter(user=user, verified=True).exists()
    profile = (ExplorerOnboarding.objects.filter(user=user).first()
               if role == "EXPLORER" else current_worker_profile(user))
    return bool(profile and profile.verified and evaluate(profile)["verified"])
