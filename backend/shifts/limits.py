"""Limits on public shift posting."""
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from shifts.models import Shift


MAX_PUBLIC_SHIFTS_PER_DAY = 10


def enforce_public_shift_daily_limit(pharmacy, *, max_per_day: int = MAX_PUBLIC_SHIFTS_PER_DAY, on_date=None, pending_shift_id=None):
    """Check actual publication day, using the old estimate for unknown history."""
    target_date = on_date or timezone.localdate()

    recorded = Q(public_published_pharmacy_id=pharmacy.pk, public_published_at__date=target_date)
    # Retain the established estimate for legacy and not-yet-classified rows.
    legacy = Shift.objects.filter(
        pharmacy=pharmacy,
        visibility='PLATFORM',
        public_published_at__isnull=True,
    ).filter(
        Q(escalate_to_platform__date=target_date) |
        Q(escalate_to_platform__isnull=True, created_at__date=target_date)
    ).values('pk')

    if pending_shift_id is not None:
        legacy = legacy.exclude(pk=pending_shift_id)
    if Shift.objects.filter(recorded | Q(pk__in=legacy)).count() >= max_per_day:
        raise ValidationError({
            'detail': f'Maximum of {max_per_day} public shifts per day reached for {pharmacy.name}.'
        })


def first_publication_values(locked_pharmacy, *, pending_shift_id=None):
    """After the publication mutex, check quota and capture the same actual instant."""
    if not transaction.get_connection().in_atomic_block:
        raise RuntimeError('Public shift quota requires the publication transaction.')
    published_at = timezone.now()
    enforce_public_shift_daily_limit(
        locked_pharmacy, on_date=timezone.localdate(published_at), pending_shift_id=pending_shift_id,
    )
    return {
        'public_published_at': published_at,
        'public_published_pharmacy_id': locked_pharmacy.pk,
    }
