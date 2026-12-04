"""Discard expired replay content and professional feed ordering markers."""
from django.utils import timezone
from talent.models import PitchCreateRequest, ProfessionalTalentRank


def cleanup_pitch_receipts():
    now = timezone.now()
    # Reuse the existing daily cleanup without changing replay key retention.
    ProfessionalTalentRank.objects.filter(expires_at__lte=now).delete()
    return PitchCreateRequest.objects.filter(replay_expires_at__lte=now).exclude(
        response_body__isnull=True,
    ).update(response_body=None, response_headers={})
