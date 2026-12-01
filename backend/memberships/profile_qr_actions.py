"""Profile QR entry points into canonical membership invitations and applications."""
import hashlib
import json

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import APIException, NotFound, PermissionDenied, ValidationError

from memberships.access import user_can_invite_members_to_pharmacy
from memberships.applications import submit_application
from memberships.invites import create_membership_invite, direct_invite_expired
from memberships.models import Membership, MembershipApplication, MembershipInviteLink
from memberships.profile_qr import UNAVAILABLE, current_participant, worker_profile
from memberships.profile_qr_models import ProfileQRCode, ProfileQRActionReceipt
from memberships.role_resolution import personal_pharmacy_role
from organizations.models import Pharmacy
from users.authority_lock import current_authority_actor, lock_authority_users


class ProfileQRConflict(APIException):
    status_code = 409
    default_code = "profile_qr_conflict"


def request_digest(action, values):
    data = {key: value for key, value in values.items() if key != "request_id"}
    return hashlib.sha256(json.dumps({"action": action, "request": data}, sort_keys=True,
                                    separators=(",", ":"), default=str).encode()).hexdigest()


def receipt_response(receipt, *, replayed):
    return {"kind": receipt.result_kind, "id": receipt.result_id, "pharmacy_id": receipt.pharmacy_id,
            "status": receipt.result_status, "replayed": replayed}


def locked_parties(actor, values, expected_kind):
    initial = ProfileQRCode.objects.filter(token=values["token"], enabled=True, kind=expected_kind).first()
    if not initial:
        raise NotFound(UNAVAILABLE)
    pharmacy = Pharmacy.objects.select_for_update(of=("self",)).select_related("owner__user").filter(
        pk=values["pharmacy_id"]).first()
    if not pharmacy:
        raise PermissionDenied(UNAVAILABLE)
    parties = lock_authority_users([actor.pk, initial.user_id])
    actor = current_participant(current_authority_actor(parties, actor))
    subject = parties.get(initial.user_id)
    if not subject:
        raise NotFound(UNAVAILABLE)
    subject = current_participant(subject)
    code = ProfileQRCode.objects.select_for_update().filter(
        pk=initial.pk, token=values["token"], enabled=True, kind=expected_kind).first()
    if not code:
        raise NotFound(UNAVAILABLE)
    if actor.pk == subject.pk:
        raise ValidationError({"code": "profile_qr_self", "detail": "You cannot connect to your own profile code."})
    if expected_kind == "worker":
        if not personal_pharmacy_role(subject) or not user_can_invite_members_to_pharmacy(actor, pharmacy):
            raise PermissionDenied(UNAVAILABLE)
    elif (not personal_pharmacy_role(actor)
          or not code.pharmacies.filter(pk=pharmacy.pk).exists()
          or not user_can_invite_members_to_pharmacy(subject, pharmacy)):
        raise PermissionDenied(UNAVAILABLE)
    # Owners cannot use an additional worker role to add themselves as favourites.
    worker = subject if expected_kind == "worker" else actor
    if getattr(pharmacy.owner, "user_id", None) == worker.pk:
        raise ValidationError({"code": "profile_qr_self", "detail": "You already control this pharmacy."})
    return actor, subject, pharmacy


def existing_receipt(actor, values, digest):
    receipt = ProfileQRActionReceipt.objects.filter(actor=actor, request_id=values["request_id"]).first()
    if receipt and receipt.request_digest != digest:
        raise ProfileQRConflict({"code": "profile_qr_request_changed", "detail": "This request was already used for a different connection. Review the result before starting again."})
    return receipt


def save_receipt(actor, values, digest, result, result_kind, pharmacy):
    return ProfileQRActionReceipt.objects.create(
        actor=actor, request_id=values["request_id"], request_digest=digest,
        result_kind=result_kind, result_id=result.pk, pharmacy=pharmacy, result_status=result.status,
    )


@transaction.atomic
def invite_from_code(actor, values, request):
    actor, worker, pharmacy = locked_parties(actor, values, "worker")
    digest = request_digest("invite", values)
    receipt = existing_receipt(actor, values, digest)
    if receipt:
        return receipt_response(receipt, replayed=True)
    existing = Membership.objects.filter(user=worker, pharmacy=pharmacy).first()
    if existing and existing.status == Membership.Status.PENDING and not direct_invite_expired(existing, timezone.now()):
        if not existing.is_favorite_staff_member:
            raise ProfileQRConflict({"code": "profile_qr_existing_membership", "detail": "This worker already has a staff invitation. Review that invitation in Manage Pharmacy."})
        receipt = save_receipt(actor, values, digest, existing, "invitation", pharmacy)
        return receipt_response(receipt, replayed=True)
    if existing and existing.status == Membership.Status.ACCEPTED and existing.is_active:
        raise ProfileQRConflict({"code": "profile_qr_existing_membership", "detail": "This worker is already a member of this pharmacy."})
    role = personal_pharmacy_role(worker)
    membership, error = create_membership_invite({
        "email": worker.email, "pharmacy": pharmacy.pk, "role": role,
        "employment_type": "LOCUM" if role == "PHARMACIST" else "SHIFT_HERO",
        "invited_name": worker.get_full_name(), "activate_immediately": False,
    }, inviter=actor, request=request, target_user_id=worker.pk)
    if error:
        # The canonical helper may include an email in internal role failures;
        # this discovery entry point must not reveal that private identifier.
        raise ValidationError({"code": "profile_qr_invitation_refused", "detail": "This worker cannot receive another invitation for this pharmacy. Review existing memberships or applications."})
    if membership.user_id != worker.pk or membership.status != Membership.Status.PENDING or membership.is_active:
        raise ProfileQRConflict({"code": "profile_qr_invitation_refused", "detail": "The invitation could not be addressed to this worker."})
    return receipt_response(save_receipt(actor, values, digest, membership, "invitation", pharmacy), replayed=False)


def application_payload(worker, supplied):
    """Fill current own-account identity; the canonical serializer validates all facts."""
    payload = dict(supplied)
    for field in ("first_name", "last_name", "username", "mobile_number"):
        current = (getattr(worker, field, "") or "").strip()
        if current:
            if payload.get(field) and str(payload[field]).strip() != current:
                raise ValidationError({field: "Use the value on your signed-in account."})
            payload[field] = current
    profile = worker_profile(worker)
    born = getattr(profile, "date_of_birth", None)
    if born:
        if payload.get("date_of_birth") and str(payload["date_of_birth"]) != str(born):
            raise ValidationError({"date_of_birth": "Use the date of birth on your own profile."})
        payload["date_of_birth"] = str(born)
    payload["email"] = worker.email
    payload["role"] = personal_pharmacy_role(worker)
    return payload


@transaction.atomic
def apply_from_code(actor, values, request):
    worker, representative, pharmacy = locked_parties(actor, values, "pharmacy")
    digest = request_digest("apply", values)
    receipt = existing_receipt(worker, values, digest)
    if receipt:
        return receipt_response(receipt, replayed=True)
    pending = MembershipApplication.objects.filter(
        pharmacy=pharmacy, email__iexact=worker.email, status="PENDING").first()
    if pending:
        identical = ProfileQRActionReceipt.objects.filter(
            actor=worker, request_digest=digest, result_kind="application", result_id=pending.pk).exists()
        if not identical:
            raise ProfileQRConflict({"code": "profile_qr_application_pending", "detail": "You already have an application awaiting review at this pharmacy. Its submitted details have not changed."})
        receipt = save_receipt(worker, values, digest, pending, "application", pharmacy)
        return receipt_response(receipt, replayed=True)
    payload = application_payload(worker, values.get("application", {}))
    # Reuse the canonical intake link record without creating a publicly usable
    # invitation link. Only this authorized transaction can submit through it.
    link = MembershipInviteLink.objects.create(
        pharmacy=pharmacy, created_by=representative, category="LOCUM_CASUAL",
        is_active=False, expires_at=timezone.now(),
    )
    application = submit_application(request, link, application_data=payload)
    return receipt_response(save_receipt(worker, values, digest, application, "application", pharmacy), replayed=False)
