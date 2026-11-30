"""Verification writes serialize with final personal-data erasure on the profile.

The eraser owns the User lock and acquires profile/check rows without waiting.
Provider responses hold only the profile lock and read fresh account state, so
they either finish before erasure or cannot restore personal data afterwards.
Paused and pending accounts may finish verification for existing obligations.
"""
from contextlib import contextmanager

from django.db import transaction
from users.models import User


def profile_accepts_verification(profile):
    user_id = getattr(profile, 'user_id', None)
    if user_id is None:
        # Pharmacy proprietor nominations and synthetic operator lookups are
        # pharmacy/operator records, not a worker's personal onboarding row.
        return True
    return User.objects.filter(pk=user_id, is_active=True, deleted_at__isnull=True).exists()


@contextmanager
def locked_verification_profile(model, pk):
    with transaction.atomic():
        profile = model.objects.select_for_update().filter(pk=pk).first()
        yield profile if profile is not None and profile_accepts_verification(profile) else None
