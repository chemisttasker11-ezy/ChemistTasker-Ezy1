"""Account retention for accepted assignments and private posting drafts."""
from django.db.models.functions import Coalesce
from django.utils import timezone

from shifts.models import ShiftPostingDraft, ShiftSlotAssignment


def financial_identity_requirements(user):
    for snapshot in ShiftSlotAssignment.objects.filter(user_id=user.pk).values_list(
            'engagement_terms_snapshot', flat=True).iterator():
        if not isinstance(snapshot, dict) or not str(snapshot.get('worker_name') or '').strip():
            return ['client_profile.ShiftSlotAssignment']
    return []


def erase_private_posting_drafts(user):
    now = timezone.now()
    ShiftPostingDraft.objects.filter(user_id=user.pk).update(
        payload={}, deleted_at=Coalesce('deleted_at', now), updated_at=now,
    )
