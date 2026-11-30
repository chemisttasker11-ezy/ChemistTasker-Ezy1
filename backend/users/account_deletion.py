"""Deleting an account: anonymising the user, revoking sessions and tokens and removing identity
documents.

Logs go to the historical "users.views" channel that operators filter on."""
from users.feature_port import user_features
import logging
from django.utils import timezone
from django.contrib.sessions.models import Session
from django.db import transaction
from users.device_sessions import sign_out_everywhere


def _delete_storage_path(storage, name, *, field_name, user_id):
    try:
        storage.delete(name)
    except Exception as exc:
        logging.getLogger("users.views").warning(
            "Failed deleting verification storage object field=%s user_id=%s error_type=%s",
            field_name,
            user_id,
            type(exc).__name__,
        )


def _delete_verification_docs_for_user(user):
    from onboarding.models import ExplorerOnboarding, OtherStaffOnboarding, OwnerOnboarding, PharmacistOnboarding

    onboarding_configs = [
        (PharmacistOnboarding, ["government_id", "identity_secondary_file"]),
        (OtherStaffOnboarding, ["government_id", "identity_secondary_file"]),
        (ExplorerOnboarding, ["government_id", "identity_secondary_file"]),
        (OwnerOnboarding, ["government_id", "identity_secondary_file"]),
    ]

    for model, file_fields in onboarding_configs:
        instance = model.objects.filter(user=user).first()
        if not instance:
            continue

        updated_fields = []
        storage_cleanup = []
        for field_name in file_fields:
            file_field = getattr(instance, field_name, None)
            name = getattr(file_field, "name", None)
            storage = getattr(file_field, "storage", None)
            if name:
                setattr(instance, field_name, None)
                updated_fields.append(field_name)
                if storage:
                    storage_cleanup.append((storage, name, field_name))

        if hasattr(instance, "government_id_type"):
            instance.government_id_type = None
            updated_fields.append("government_id_type")
        if hasattr(instance, "identity_meta"):
            instance.identity_meta = {}
            updated_fields.append("identity_meta")

        if not updated_fields:
            continue

        instance.save(update_fields=sorted(set(updated_fields)))
        for storage, name, field_name in storage_cleanup:
            transaction.on_commit(
                lambda storage=storage, name=name, field_name=field_name: _delete_storage_path(
                    storage,
                    name,
                    field_name=field_name,
                    user_id=user.id,
                )
            )


def _revoke_user_sessions(user):
    # A failed security revocation rolls the lifecycle transition back. Never
    # acknowledge a pause/deletion while a known session could remain usable.
    for session in Session.objects.filter(expire_date__gte=timezone.now()).iterator():
        if str(session.get_decoded().get('_auth_user_id')) == str(user.id):
            session.delete()


_revoke_user_tokens = sign_out_everywhere


@transaction.atomic
def _anonymize_user(user):
    user = type(user).objects.select_for_update().get(pk=user.pk)
    user_features().delete_talent_posts(user)
    user_features().delete_private_shift_evidence(user)
    original_email = (user.email or "").strip()
    update_fields = ["is_active", "deleted_at"]

    user.is_active = False
    user.deleted_at = timezone.now()
    user.set_unusable_password()
    update_fields.append("password")

    if original_email:
        user.email = f"deleted+{user.id}@chemisttasker.invalid"
        update_fields.append("email")

    user.username = None
    user.first_name = ""
    user.last_name = ""
    update_fields.extend(["username", "first_name", "last_name"])

    user.mobile_number = None
    user.mobile_otp_code = None
    user.mobile_otp_created_at = None
    user.is_mobile_verified = False
    update_fields.extend(
        ["mobile_number", "mobile_otp_code", "mobile_otp_created_at", "is_mobile_verified"]
    )

    for field in ('otp_code', 'otp_created_at', 'otp_locked_until', 'pending_mobile_number', 'mobile_otp_locked_until', 'last_login'):
        setattr(user, field, None)
        update_fields.append(field)
    for field in ('otp_failed_attempts', 'mobile_otp_failed_attempts'):
        setattr(user, field, 0)
        update_fields.append(field)
    for field in ('is_otp_verified', 'mobile_check_skipped', 'is_staff', 'is_superuser'):
        setattr(user, field, False)
        update_fields.append(field)
    from django_otp.plugins.otp_static.models import StaticDevice
    from django_otp.plugins.otp_totp.models import TOTPDevice
    from users.models import UserTwoFactor
    UserTwoFactor.objects.filter(user=user).delete()
    StaticDevice.objects.filter(user=user).delete()
    TOTPDevice.objects.filter(user=user).delete()
    user.groups.clear()
    user.user_permissions.clear()

    user.save(update_fields=sorted(set(update_fields)))
    return original_email
