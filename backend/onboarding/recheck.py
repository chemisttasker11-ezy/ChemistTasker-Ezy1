"""Explicit current-number rechecks share the selected provider's check queue."""
import math
from datetime import timedelta

from django.core.cache import caches
from django.db import transaction
from django.utils import timezone
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from onboarding.verification.ahpra_numbers import full_registration_number
from onboarding.verification.desktop import enqueue_check
from onboarding.verification.state import ahpra_profile, ahpra_state, recent_rechecks, recheck_key


class AhpraRecheckView(APIView):
    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request):
        from onboarding.verification.configuration import configured_ahpra_source
        from onboarding.verification.server import enqueue_server_check, eligible_profile
        source = configured_ahpra_source()
        enqueue = enqueue_check if source == 'desktop' else enqueue_server_check
        profile = ahpra_profile(request.user)
        number = full_registration_number(getattr(profile, 'ahpra_number', None))
        if not number:
            return Response({'detail': 'Enter a valid AHPRA registration number.'}, status=400)
        if source != 'desktop' and not eligible_profile(profile):
            return Response({'detail': 'This role does not use public-register verification.'}, status=400)
        profile = type(profile).objects.select_for_update().get(pk=profile.pk)
        number = full_registration_number(profile.ahpra_number)
        if not number:
            return Response({'detail': 'Enter a valid AHPRA registration number.'}, status=400)
        if ahpra_state(profile)['state'] == 'unreadable':
            retries = list(recent_rechecks(profile))
            if len(retries) >= 3:
                retry = max(1, math.ceil((retries[0].created_at + timedelta(hours=24) - timezone.now()).total_seconds()))
                return Response({'code': 'ahpra_recheck_cooldown', 'retry_after': retry}, status=429,
                                headers={'Retry-After': str(retry)})
            enqueue(profile, number, 'recheck')
            return Response({'queued': True}, status=202)
        cache = caches['ahpra']
        key, now = recheck_key(request.user.pk), timezone.now()
        if not cache.add(key, now, timeout=3600):
            requested = cache.get(key) or now
            retry = max(1, math.ceil((requested + timedelta(hours=1) - now).total_seconds()))
            return Response({'code': 'ahpra_recheck_cooldown', 'retry_after': retry}, status=429,
                            headers={'Retry-After': str(retry)})
        try:
            enqueue(profile, number, 'recheck')
        except Exception:
            cache.delete(key)
            raise
        return Response({'queued': True}, status=202)
