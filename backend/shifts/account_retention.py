"""Preserve identity only for legacy accepted assignments lacking a name snapshot."""
from shifts.models import ShiftSlotAssignment


def financial_identity_requirements(user):
    for snapshot in ShiftSlotAssignment.objects.filter(user_id=user.pk).values_list(
            'engagement_terms_snapshot', flat=True).iterator():
        if not isinstance(snapshot, dict) or not str(snapshot.get('worker_name') or '').strip():
            return ['client_profile.ShiftSlotAssignment']
    return []
