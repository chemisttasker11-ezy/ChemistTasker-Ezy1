"""Opt-in issuer for a second, fixed native offline authorization window."""
from datetime import timedelta

from django.conf import settings

# Hard limit from successful online verification, not extra hours after the
# normal lease. Setting and pharmacy opt-in still control whether any grant is issued.
MAX_EXTENDED_OFFLINE_HOURS = 72


def extended_offline_hours(device, standard_hours):
    """No setting, invalid setting or non-approved site means no extra lease."""
    configured = getattr(settings, 'KIOSK_EXTENDED_OFFLINE_HOURS', None)
    pharmacies = getattr(settings, 'KIOSK_EXTENDED_OFFLINE_PHARMACY_IDS', ())
    if (
        type(configured) is not int or not 0 < standard_hours < configured <= MAX_EXTENDED_OFFLINE_HOURS
        or not isinstance(pharmacies, (tuple, list, set, frozenset))
        or any(type(item) is not int or item <= 0 for item in pharmacies)
        or device.pharmacy_id not in pharmacies
        or device.client_kind != 'NATIVE_OFFLINE' or not device.is_active or device.revoked_at
    ):
        return None
    return configured


def optional_extension_policy(device, standard_hours):
    return {'offline_extension_enabled': True} if extended_offline_hours(device, standard_hours) else {}


def optional_worker_extension(device, verified_at, standard_hours):
    hours = extended_offline_hours(device, standard_hours)
    if hours is None:
        return {}
    # This is an immutable expiry from this successful online verification;
    # unauthenticated/offline operations do not issue or extend it.
    return {'extended_offline_valid_until': (verified_at + timedelta(hours=hours)).isoformat()}
