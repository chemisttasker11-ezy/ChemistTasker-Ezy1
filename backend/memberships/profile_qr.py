"""Current authorization and privacy projection for opt-in professional profile codes.

A code identifies a profile. It is never a membership grant, an authentication
credential, or an alternative to an invitation/application decision.
"""
from uuid import uuid4

from django.db import transaction
from django.db.models import Q
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from memberships.access import user_can_invite_members_to_pharmacy
from memberships.profile_qr_models import ProfileQRCode, ProfileQRActionReceipt
from memberships.role_resolution import personal_pharmacy_role
from onboarding.models import OtherStaffOnboarding, PharmacistOnboarding
from onboarding.verification.policy import under_18
from organizations.models import Pharmacy
from users.authority_lock import current_authority_actor, lock_authority_users
from users.lifecycle_policy import current_account_can_participate, require_current_account_participation
from users.models import User


UNAVAILABLE = {"code": "profile_qr_unavailable", "detail": "This profile code is no longer available."}


def current_participant(user):
    current = User.objects.filter(pk=user.pk).first()
    if not current:
        raise PermissionDenied(UNAVAILABLE)
    require_current_account_participation(current)
    if current.role == "EXPLORER":
        raise PermissionDenied({"code": "profile_qr_ineligible", "detail": "Profile networking is available to pharmacy workers and authorized pharmacy representatives."})
    return current


def eligible_pharmacies(user):
    """Narrow candidates using relationships, then apply canonical invite authority."""
    if not current_account_can_participate(user.pk) or user.role == "EXPLORER":
        return []
    rows = Pharmacy.objects.select_related("owner__user")
    if not (user.is_staff or user.is_superuser):
        rows = rows.filter(
            Q(owner__user=user)
            | Q(admin_assignments__user=user, admin_assignments__is_active=True)
            | Q(organization__memberships__user=user)
        ).distinct()
    return [row for row in rows.order_by("name", "pk") if user_can_invite_members_to_pharmacy(user, row)]


def pharmacy_summary(pharmacy):
    return {"id": pharmacy.pk, "name": pharmacy.name, "suburb": pharmacy.suburb or "", "state": pharmacy.state or ""}


def worker_profile(user):
    if user.role == "PHARMACIST":
        return PharmacistOnboarding.objects.filter(user=user).first()
    if user.role == "OTHER_STAFF":
        return OtherStaffOnboarding.objects.filter(user=user).first()
    return None


def professional_summary(user, kind):
    profile = worker_profile(user)
    first = (user.first_name or "").strip()
    name = first if under_18(profile) else f"{first} {user.last_name or ''}".strip()
    # Never use the usual username/email fallback on this discovery surface.
    if not name or name.casefold() == user.email.casefold():
        name = "Pharmacy professional"
    return {"display_name": name, "role": personal_pharmacy_role(user) if kind == "worker" else "PHARMACY_REPRESENTATIVE"}


def own_state(user, kind=None):
    user = current_participant(user)
    pharmacies = eligible_pharmacies(user)
    available = (["worker"] if personal_pharmacy_role(user) else []) + (["pharmacy"] if pharmacies else [])
    kind = kind or (available[0] if available else ProfileQRCode.objects.filter(
        user=user).order_by("kind").values_list("kind", flat=True).first())
    if kind not in ("worker", "pharmacy"):
        raise PermissionDenied({"code": "profile_qr_ineligible", "detail": "Complete your worker profile or obtain pharmacy staff-management access first."})
    # An existing pharmacy code remains visible to its owner so it can be disabled
    # even when authority was revoked. Resolution always rechecks current scope.
    code = ProfileQRCode.objects.filter(user=user, kind=kind).first()
    if kind not in available and not code:
        raise PermissionDenied({"code": "profile_qr_ineligible", "detail": "This profile cannot share that kind of networking code."})
    permitted_ids = {row.pk for row in pharmacies}
    selected = list(code.pharmacies.filter(pk__in=permitted_ids).order_by("pk").values_list("pk", flat=True)) if code else []
    return {
        "kind": kind, "token": str(code.token) if code else None,
        "enabled": bool(code and code.enabled and kind in available),
        "pharmacy_ids": selected, "eligible_pharmacies": [pharmacy_summary(row) for row in pharmacies],
        "available_kinds": available,
    }


@transaction.atomic
def create_own_code(user, kind):
    user = current_authority_actor(lock_authority_users([user.pk]), user)
    state = own_state(user, kind)
    if kind not in state["available_kinds"]:
        raise PermissionDenied(UNAVAILABLE)
    ProfileQRCode.objects.get_or_create(user=user, kind=kind)
    return own_state(user, kind)


@transaction.atomic
def update_own_code(user, values, *, rotate=False):
    # Inserting a through-row takes a pharmacy FK key lock. Take the same
    # pharmacy -> User order as connection actions before acquiring the User
    # mutex, otherwise adding a selection can deadlock against an invitation.
    if "pharmacy_ids" in values:
        list(Pharmacy.objects.select_for_update(of=("self",)).filter(
            pk__in=values["pharmacy_ids"]).order_by("pk").values_list("pk", flat=True))
    user = current_authority_actor(lock_authority_users([user.pk]), user)
    kind = values["kind"]
    state = own_state(user, kind)
    code = ProfileQRCode.objects.select_for_update().filter(user=user, kind=kind).first()
    if not code:
        raise NotFound(UNAVAILABLE)
    if values.get("enabled") is True and kind not in state["available_kinds"]:
        raise PermissionDenied(UNAVAILABLE)
    if "pharmacy_ids" in values:
        selected = set(values["pharmacy_ids"])
        permitted = {row["id"] for row in state["eligible_pharmacies"]}
        if kind != "pharmacy" or selected - permitted:
            raise ValidationError({"pharmacy_ids": "Choose only pharmacies you can currently manage."})
        code.pharmacies.set(sorted(selected))
    if "enabled" in values:
        code.enabled = values["enabled"]
    if rotate:
        code.token = uuid4()
    code.save(update_fields=["enabled", "token", "updated_at"])
    return own_state(user, kind)


def resolve_code(token, viewer):
    viewer = current_participant(viewer)
    code = ProfileQRCode.objects.select_related("user").filter(token=token, enabled=True).first()
    if not code or not current_account_can_participate(code.user_id) or code.user.role == "EXPLORER":
        raise NotFound(UNAVAILABLE)
    if code.user_id == viewer.pk:
        raise ValidationError({"code": "profile_qr_self", "detail": "Scan another person's profile code."})
    if code.kind == "worker":
        if not personal_pharmacy_role(code.user):
            raise NotFound(UNAVAILABLE)
        pharmacies = eligible_pharmacies(viewer)
    else:
        if not personal_pharmacy_role(viewer):
            raise PermissionDenied({"code": "profile_qr_worker_required", "detail": "Use your pharmacy worker account to apply."})
        selected = set(code.pharmacies.values_list("pk", flat=True))
        pharmacies = [row for row in eligible_pharmacies(code.user) if row.pk in selected]
    if not pharmacies:
        raise PermissionDenied({"code": "profile_qr_no_pharmacies", "detail": "No eligible pharmacy is currently available for this connection."})
    return {"kind": code.kind, "profile": professional_summary(code.user, code.kind),
            "pharmacies": [pharmacy_summary(row) for row in pharmacies]}


def erase_profile_qr_data(user):
    """Run at the existing account-erasure boundary, not on reversible pause."""
    ProfileQRCode.objects.filter(user=user).delete()
    ProfileQRActionReceipt.objects.filter(actor=user).delete()
