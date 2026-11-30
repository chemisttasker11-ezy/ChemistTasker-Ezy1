"""Selected server providers share the canonical AHPRA check and decision path.

Workers hold Check -> Profile only around claim/result persistence, never around
provider I/O. Existing request transactions may hold User/Profile first, so the
enqueue path never waits for or changes an existing Check. Erasure uses NOWAIT
for both rows and retries its durable request if a provider is finishing.
"""
from datetime import timedelta
import logging
import os
import tempfile

from django.db import transaction
from django.utils import timezone

from onboarding.models import AhpraCheck
from onboarding.services.account_access import profile_accepts_verification
from onboarding.verification.ahpra import ahpra_lookup
from onboarding.verification.ahpra_numbers import full_registration_number
from onboarding.verification.configuration import configured_ahpra_source
from onboarding.verification.desktop import PROFILE_MODELS, _close_account_check, apply_ahpra_result, check_profile
from onboarding.verification.server_html import AhpraLookupBlocked, register_from_html
from users.task_dispatch import async_task

SERVER_PROVIDERS = frozenset({'scrapingbee', 'scrapling'})
logger = logging.getLogger(__name__)


def eligible_profile(profile):
    kind = profile._meta.object_name
    return (kind == 'PharmacistOnboarding'
            or (kind == 'OwnerOnboarding' and (profile.role == 'PHARMACIST' or profile.ahpra_switched_to_manager))
            or (kind == 'OtherStaffOnboarding' and profile.role_type == 'INTERN'))


def _payload(check_id, *, record=None, blocked=False):
    return {'type': 'result', 'check_id': check_id, 'checked_at': timezone.now().isoformat(),
            'outcome': 'found' if record else ('blocked' if blocked else 'error'), 'register': record,
            'error': '' if record else 'AHPRA lookup could not complete. Please try again later.'}


def _dispatch(check):
    try:
        # Identity is read from the locked current profile when applying the
        # result; no applicant name/email is needed in this broker message.
        async_task('client_profile.tasks.verify_ahpra_task', check.model_name, check.object_pk,
                   check.registration_number, '', '', '', check_id=check.pk)
    except Exception as exc:
        logger.warning('AHPRA check dispatch unavailable check_id=%s error_type=%s', check.pk, type(exc).__name__)
        apply_ahpra_result(check, _payload(check.pk), provider=check.stage)


@transaction.atomic
def enqueue_server_check(profile, number, reason):
    source = configured_ahpra_source()
    number = full_registration_number(number)
    if (source not in SERVER_PROVIDERS or not eligible_profile(profile)
            or number is None or not profile_accepts_verification(profile)
            or full_registration_number(profile.ahpra_number) != number):
        return None
    check, created = AhpraCheck.objects.get_or_create(model_name=profile._meta.object_name,
        object_pk=profile.pk, registration_number=number, status__in=['pending', 'sent'],
        defaults={'reason': reason, 'status': 'pending', 'stage': source})
    if check.stage != source:
        # An explicit deployment selection may replace a pending old-provider
        # request. Do that only after the request releases User/Profile locks.
        transaction.on_commit(lambda: _handover_selected_check(check.pk, source, reason), robust=True)
    elif created or check.status == 'pending' or (check.sent_at and check.sent_at < timezone.now() - timedelta(minutes=5)):
        transaction.on_commit(lambda: _dispatch(check), robust=True)
    return check


@transaction.atomic
def _handover_selected_check(check_id, source, reason):
    if configured_ahpra_source() != source or source not in SERVER_PROVIDERS | {'desktop'}:
        return
    stages = {'extension', 'bridge'} if source == 'desktop' else {source}
    old = AhpraCheck.objects.select_for_update().filter(pk=check_id).first()
    if old is None or old.stage in stages:
        return
    profile = check_profile(old)
    if profile is None or not profile_accepts_verification(profile):
        _close_account_check(old)
        return
    if full_registration_number(profile.ahpra_number) != old.registration_number:
        return
    if old.status != 'done':
        old.status, old.outcome, old.completed_at = 'done', 'error', timezone.now()
        old.note = 'The configured verification provider changed before this check completed.'
        old.register_data = {}
        old.save(update_fields=['status', 'outcome', 'completed_at', 'note', 'register_data'])
    # No provider failure triggers this path: only an explicit source change.
    if source == 'desktop':
        from onboarding.verification.desktop import enqueue_check
        enqueue_check(profile, old.registration_number, reason)
    else:
        enqueue_server_check(profile, old.registration_number, reason)


def run_server_check(check_id, *, model_name, object_pk, number):
    source = configured_ahpra_source()
    if source not in SERVER_PROVIDERS:
        return False
    with transaction.atomic():
        check = AhpraCheck.objects.select_for_update().filter(pk=check_id, stage=source,
            model_name=model_name, object_pk=object_pk, registration_number=full_registration_number(number)).first()
        if check is None or check.status == 'done':
            return False
        if check.status == 'sent' and check.sent_at and check.sent_at >= timezone.now() - timedelta(minutes=5):
            return False
        profile = check_profile(check)
        if profile is None or not profile_accepts_verification(profile):
            _close_account_check(check)
            return False
        if not eligible_profile(profile) or full_registration_number(profile.ahpra_number) != check.registration_number:
            apply_ahpra_result(check, _payload(check.pk), provider=source)
            return False
        check.status, check.sent_at = 'sent', timezone.now()
        check.save(update_fields=['status', 'sent_at'])
        lease = check.sent_at
    handle, path = tempfile.mkstemp(prefix='ahpra_server_', suffix='.html')
    os.close(handle)
    try:
        if source == 'scrapling':
            from onboarding.verification.scrapling import scrapling_lookup
            scrapling_lookup(check.registration_number, path)
        else:
            ahpra_lookup(check.registration_number, path)
        payload = _payload(check.pk, record=register_from_html(path, check.registration_number))
    except AhpraLookupBlocked:
        payload = _payload(check.pk, blocked=True)
    except Exception as exc:
        logger.warning('AHPRA provider unavailable check_id=%s error_type=%s', check.pk, type(exc).__name__)
        payload = _payload(check.pk)
    finally:
        if os.path.exists(path):
            os.remove(path)
    with transaction.atomic():
        check = AhpraCheck.objects.select_for_update().filter(pk=check_id, stage=source,
            status='sent', sent_at=lease).first()
        if check is None or configured_ahpra_source() != source:
            return False
        return apply_ahpra_result(check, payload, provider=source)
