"""Synchronous desktop-verifier persistence; no applicant identity leaves the server."""
from datetime import date, timedelta
import logging

from redis.exceptions import RedisError

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.apps import apps
from django.conf import settings
from django.core.cache import caches
from django.core.mail import mail_admins
from django.db import transaction
from django.db.models import Exists, OuterRef, Q
from django.utils import timezone
from django.urls import reverse
from rest_framework import serializers

from onboarding.models import AhpraCheck
from onboarding.services.account_access import profile_accepts_verification
from onboarding.verification.ahpra import _update_ahpra_fields, evaluate_ahpra_record
from onboarding.verification.ahpra_numbers import full_registration_number

logger = logging.getLogger(__name__)

PROFILE_MODELS = ('PharmacistOnboarding', 'OwnerOnboarding', 'OtherStaffOnboarding')
# Pharmacy nominations use the same register decision, without worker/account
# transitions. Their immutable row identity fences a replaced nomination.
VERIFICATION_MODELS = PROFILE_MODELS + ('PharmacyProprietor',)


def verifier_seen(kind):
    try:
        caches['verifier_presence'].set(f'ahpra_verifier_presence_{kind}', True, timeout=120)
    except RedisError:
        logger.warning('Verifier presence heartbeat unavailable; presence will expire normally.')


def extension_verifier_present():
    try:
        return bool(caches['verifier_presence'].get('ahpra_verifier_presence_extension'))
    except RedisError:
        # Presence is a hint; never apply this fallback to security or AHPRA limits.
        logger.warning('Verifier presence unavailable; using bridge routing.')
        return False


class RegisterSerializer(serializers.Serializer):
    name = serializers.CharField(allow_blank=True, max_length=500)
    profession = serializers.CharField(allow_blank=True, max_length=500)
    registration_status = serializers.CharField(allow_blank=True, max_length=100)
    registration_type = serializers.CharField(allow_blank=True, max_length=100)
    expiry_date = serializers.RegexField(r'^\d{4}-\d{2}-\d{2}$', allow_null=True)
    conditions = serializers.BooleanField()
    undertakings = serializers.BooleanField()
    reprimands = serializers.BooleanField()
    registration_requirements = serializers.CharField(allow_blank=True, required=False, default='')
    supervised_practice = serializers.BooleanField(required=False, default=False)


def valid_result(payload):
    if not isinstance(payload, dict) or set(payload) != {'type', 'check_id', 'outcome', 'checked_at', 'register', 'error'}:
        return False
    if payload['type'] != 'result' or type(payload['check_id']) is not int or payload['check_id'] <= 0:
        return False
    if payload['outcome'] not in ('found', 'not_found', 'blocked', 'error') or not isinstance(payload['error'], str):
        return False
    try:
        serializers.DateTimeField().run_validation(payload['checked_at'])
    except serializers.ValidationError:
        return False
    record = payload['register']
    if record is None:
        return payload['outcome'] != 'found'
    fields = RegisterSerializer().fields
    if (not isinstance(record, dict) or not set(record) <= set(fields)
            or not {key for key, field in fields.items() if field.required} <= set(record)):
        return False
    if any(type(record.get(k, False)) is not bool for k in ('conditions', 'undertakings', 'reprimands', 'supervised_practice')):
        return False
    if any(not isinstance(record.get(k, ''), str) for k in ('name', 'profession', 'registration_status', 'registration_type', 'registration_requirements')):
        return False
    if not RegisterSerializer(data=record).is_valid():
        return False
    try:
        if record['expiry_date'] is not None:
            date.fromisoformat(record['expiry_date'])
    except (TypeError, ValueError):
        return False
    return True


def enqueue_check(profile, number, reason, *, register_data=None):
    if settings.AHPRA_SOURCE != 'desktop' and profile._meta.object_name != 'AhpraTestLookup':
        return None
    if not profile_accepts_verification(profile):
        return None
    check, created = AhpraCheck.objects.get_or_create(
        model_name=profile._meta.object_name, object_pk=profile.pk, registration_number=number,
        status__in=['pending', 'sent'], defaults={
            'reason': reason, 'status': 'pending',
            'register_data': register_data or {},
            'stage': 'extension' if extension_verifier_present() else 'bridge',
        },
    )
    if check.stage not in ('extension', 'bridge'):
        # Requests may already hold User/Profile while the old server worker
        # owns Check. Transfer only after commit, in the worker's lock order.
        from onboarding.verification.server import _handover_selected_check
        transaction.on_commit(lambda: _handover_selected_check(check.pk, 'desktop', reason), robust=True)
        return check
    # A user's Re-check takes over a queued automatic one, lifting its failure hold.
    if not created and reason == 'recheck' and check.reason == 'public_recheck':
        check.reason = reason
        check.save(update_fields=['reason'])
        created = True
    if created:
        def notify_verifier():
            try:
                async_to_sync(get_channel_layer().group_send)(
                    f'ahpra_verifiers_{check.stage}', {'type': 'ahpra.check', 'check_id': check.pk},
                )
            except RedisError:
                # The row is already committed; verifier heartbeat polling recovers dispatch.
                logger.warning('Verifier notification unavailable; persisted check awaits polling.')
        transaction.on_commit(notify_verifier)
    return check


def claim_checks(check_id=None, stage='extension', limit=None):
    now = timezone.now()
    stale = Q(status='sent', sent_at__lt=now - timedelta(minutes=5))
    eligible = Q(status='pending') | stale
    if stage == 'bridge':
        fallback = Q(pk__in=[]) if extension_verifier_present() else Q(status__in=['pending', 'sent'])
        abandoned = AhpraCheck.objects.filter(fallback, stage='extension')
        if settings.AHPRA_SOURCE != 'desktop':
            abandoned = abandoned.filter(model_name='AhpraTestLookup')
        if check_id is not None:
            abandoned = abandoned.filter(pk=check_id)
        abandoned.update(stage='bridge', status='pending', sent_at=None)
    checks = AhpraCheck.objects.filter(eligible, stage=stage).order_by('created_at')
    if settings.AHPRA_SOURCE != 'desktop':
        checks = checks.filter(model_name='AhpraTestLookup')
    # Failed verifier attempts do not suppress automatic expiry retries, but those cool down before dispatch.
    failures = AhpraCheck.objects.filter(
        model_name=OuterRef('model_name'), object_pk=OuterRef('object_pk'),
        registration_number=OuterRef('registration_number'), status='done', outcome__in=['error', 'blocked'],
        completed_at__gt=now - timedelta(hours=24),
    )
    checks = checks.alias(recent_failure=Exists(failures)).exclude(reason='public_recheck', recent_failure=True)
    if check_id is not None:
        checks = checks.filter(pk=check_id)
    messages = []
    for check in checks:
        with transaction.atomic():
            check = AhpraCheck.objects.select_for_update().filter(eligible, pk=check.pk, stage=stage).first()
            if check is None:
                continue
            profile = check_profile(check)
            if check.model_name in PROFILE_MODELS and (profile is None or not profile_accepts_verification(profile)):
                _close_account_check(check)
                continue
            AhpraCheck.objects.filter(pk=check.pk).update(status='sent', sent_at=now)
            messages.append({'type': 'check', 'check_id': check.pk, 'registration_number': check.registration_number})
            if limit is not None and len(messages) >= limit:
                break
    return messages


def check_profile(check):
    if check.model_name not in VERIFICATION_MODELS:
        return None
    query = apps.get_model('client_profile', check.model_name).objects.select_for_update(of=('self',))
    if check.model_name in PROFILE_MODELS:
        query = query.select_related('user')
    return query.filter(pk=check.object_pk).first()


def _close_account_check(check):
    """An erased account cannot receive a late provider/repair payload."""
    check.status, check.completed_at, check.needs_attention = 'done', timezone.now(), False
    check.register_data = {}
    check.note = check.extension_error = check.repair_summary = check.repair_branch = ''
    check.save(update_fields=['status', 'completed_at', 'needs_attention', 'register_data', 'note',
                              'extension_error', 'repair_summary', 'repair_branch'])


def renew_lease(check_id, stage):
    checks = AhpraCheck.objects.filter(pk=check_id, stage=stage, status='sent')
    if settings.AHPRA_SOURCE != 'desktop':
        checks = checks.filter(model_name='AhpraTestLookup')
    return bool(checks.update(sent_at=timezone.now()))


@transaction.atomic
def apply_ahpra_result(check, payload, *, provider='desktop'):
    if not valid_result(payload):
        return False
    check = AhpraCheck.objects.select_for_update().filter(pk=check.pk).exclude(status='done').first()
    if check is None:
        return False
    if provider == 'desktop':
        if settings.AHPRA_SOURCE != 'desktop' and check.model_name != 'AhpraTestLookup':
            return False
        if check.stage not in ('extension', 'bridge'):
            return False
    elif (provider not in ('scrapingbee', 'scrapling') or settings.AHPRA_SOURCE != provider
            or check.stage != provider or check.model_name not in PROFILE_MODELS):
        return False
    # Non-profile checks are diagnostic only, including after the lookup page is removed.
    if check.model_name not in VERIFICATION_MODELS:
        inputs = check.register_data.get('_test_input', {})
        record = payload['register'] or {}
        outcome, note = payload['outcome'], payload['error']
        # Same pre-checks as the profile path below, so the would-be decision matches.
        if outcome == 'found' and not record['name'].strip():
            outcome, note = 'error', 'AHPRA practitioner record incomplete. Please try again later.'
        elif outcome == 'found' and not record['registration_status'].strip():
            outcome, note = 'review', 'Needs review: AHPRA registration status is unreadable.'
        elif outcome == 'found':
            outcome, note = evaluate_ahpra_record(
                {**record, 'practitioner_name': record['name'],
                 'expiry_date': date.fromisoformat(record['expiry_date']) if record['expiry_date'] else None},
                first_name=inputs.get('first_name', ''), last_name=inputs.get('last_name', ''), role=inputs.get('role', ''),
            )
        check.register_data = {**record, '_test_input': inputs, '_test_outcome': payload['outcome']}
        check.status, check.outcome, check.note = 'done', outcome, note
        check.completed_at = timezone.now()
        check.save(update_fields=['register_data', 'status', 'outcome', 'note', 'completed_at'])
        return True
    profile = check_profile(check)
    if check.model_name in PROFILE_MODELS and (profile is None or not profile_accepts_verification(profile)):
        _close_account_check(check)
        return False
    from onboarding.verification.state import ahpra_state, apply_state_transition
    previous = ahpra_state(profile) if check.model_name in PROFILE_MODELS else None
    outcome = payload['outcome']
    record = payload['register']
    note = payload['error']
    if profile is None or full_registration_number(profile.ahpra_number) != check.registration_number:
        outcome, note = 'error', 'Profile missing or registration number changed; manual review required.'
    elif outcome == 'found' and not record['name'].strip():
        outcome, note = 'error', 'AHPRA practitioner record incomplete. Please try again later.'
    elif outcome == 'found' and not record['registration_status'].strip():
        # A found record with no status is "unreadable" (state.py), not a verifier error.
        outcome, note = 'review', 'Needs review: AHPRA registration status is unreadable.'
    elif outcome == 'found':
        from onboarding.tasks import _resolve_ahpra_role
        outcome, note = evaluate_ahpra_record(
            {**record, 'practitioner_name': record['name'],
             'expiry_date': date.fromisoformat(record['expiry_date']) if record['expiry_date'] else None},
            first_name=(profile.user if check.model_name in PROFILE_MODELS else profile).first_name,
            last_name=(profile.user if check.model_name in PROFILE_MODELS else profile).last_name,
            # An owner AHPRA switched to MANAGER is still checked as the pharmacist they were.
            role=_resolve_ahpra_role(profile, model_name=check.model_name,
                                     role_override='pharmacist' if getattr(profile, 'ahpra_switched_to_manager', False) else None),
        )
        if outcome in ('review', 'rejected'):
            note = ('Rejected: ' if outcome == 'rejected' else 'Needs review: ') + note
        if check.model_name in PROFILE_MODELS:
            _update_ahpra_fields(check.model_name, check.object_pk, outcome == 'verified', note,
                                 reg_type=record['registration_type'], reg_status=record['registration_status'],
                                 expiry_date=date.fromisoformat(record['expiry_date']) if record['expiry_date'] else None)
    elif outcome == 'not_found':
        note = 'Registration number not found on the AHPRA register'
        if check.model_name in PROFILE_MODELS:
            _update_ahpra_fields(check.model_name, check.object_pk, False, note)
    check.status, check.outcome, check.note = 'done', outcome, note
    check.register_data = record or {}
    check.completed_at = timezone.now()
    check.save()
    if check.model_name == 'PharmacyProprietor' and profile is not None and full_registration_number(profile.ahpra_number) == check.registration_number:
        _update_ahpra_fields(check.model_name, check.object_pk, outcome == 'verified',
                             note or ('Registration check unavailable. Please retry.' if outcome in ('error', 'blocked') else ''),
                             reg_type=(record or {}).get('registration_type'), reg_status=(record or {}).get('registration_status'),
                             expiry_date=date.fromisoformat(record['expiry_date']) if record and record.get('expiry_date') else None)
    if (check.model_name in PROFILE_MODELS and outcome not in ('error', 'blocked') and profile is not None
            and full_registration_number(profile.ahpra_number) == check.registration_number):
        apply_state_transition(profile, previous)
    return True


def admin_review_url(check):
    return settings.BACKEND_BASE_URL.rstrip('/') + reverse('admin:client_profile_ahpracheck_change', args=[check.pk])


@transaction.atomic
def handle_verifier_result(payload, kind):
    if not valid_result(payload):
        return False
    check = AhpraCheck.objects.select_for_update().filter(pk=payload['check_id']).first()
    if check is None:
        return False
    if settings.AHPRA_SOURCE != 'desktop' and check.model_name != 'AhpraTestLookup':
        return False
    # ACK a lost terminal ACK or extension hand-off ACK without applying it again.
    if check.status == 'done' or (kind == 'extension' and check.stage == 'bridge'):
        return True
    if check.stage != kind:
        return False
    # Extension failures also write provider detail and enqueue fallback work.
    # Fence them before any write, not only the final bridge result path.
    if check.model_name in PROFILE_MODELS:
        profile = check_profile(check)
        if profile is None or not profile_accepts_verification(profile):
            _close_account_check(check)
            return False
    if payload['outcome'] == 'error' and kind == 'extension':
        check.stage, check.status = 'bridge', 'pending'
        check.extension_error = payload['error']
        check.sent_at = None
        check.save(update_fields=['stage', 'status', 'extension_error', 'sent_at'])
        transaction.on_commit(lambda: async_to_sync(get_channel_layer().group_send)(
            'ahpra_verifiers_bridge', {'type': 'ahpra.check', 'check_id': check.pk},
        ), robust=True)
        return True
    if not apply_ahpra_result(check, payload):
        return False
    if payload['outcome'] == 'error' and check.model_name in PROFILE_MODELS:
        check.refresh_from_db()
        check.needs_attention, check.alerted_at = True, None
        check.save(update_fields=['needs_attention', 'alerted_at'])
        message = {
            'type': 'repair', 'check_id': check.pk, 'registration_number': check.registration_number,
            'errors': [check.extension_error, payload['error']],
        }
        transaction.on_commit(lambda: async_to_sync(get_channel_layer().group_send)(
            'ahpra_verifiers_bridge', {'type': 'ahpra.repair', 'message': message},
        ), robust=True)
        transaction.on_commit(lambda: mail_admins('AHPRA check needs your input',
                    f'Check {check.pk} ({check.registration_number})\n'
                    f'Extension error: {check.extension_error}\nBridge error: {payload["error"]}\n'
                    f'Claude repair has started\nAdmin review: {admin_review_url(check)}', fail_silently=True))
    return True


@transaction.atomic
def store_repair_report(payload):
    if (type(payload.get('check_id')) is not int or payload['check_id'] <= 0
            or not isinstance(payload.get('summary'), str) or not payload['summary'].strip()
            or not isinstance(payload.get('branch'), str)):
        return False
    check = AhpraCheck.objects.select_for_update().filter(
        pk=payload['check_id'], model_name__in=PROFILE_MODELS, needs_attention=True, reviewed_at__isnull=True,
    ).first()
    if check is None:
        return False
    profile = check_profile(check)
    if profile is None or not profile_accepts_verification(profile):
        _close_account_check(check)
        return False
    if check.repair_reported_at is not None:
        return True
    check.repair_summary = payload['summary'][:4000]
    check.repair_branch = payload['branch'][:255]
    check.repair_reported_at = timezone.now()
    check.save(update_fields=['repair_summary', 'repair_branch', 'repair_reported_at'])
    transaction.on_commit(lambda: mail_admins('AHPRA repair report: your decision needed',
                f'Check {check.pk} ({check.registration_number})\n{check.repair_summary}\n'
                f'Branch: {check.repair_branch}\nPlease decide whether to approve or reject this check.\n'
                f'Admin review: {admin_review_url(check)}', fail_silently=True))
    return True
