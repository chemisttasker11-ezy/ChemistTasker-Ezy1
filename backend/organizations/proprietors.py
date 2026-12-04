"""Pharmacy-owned proprietor consent and registration checks.

This is setup evidence for the named reviewer. It does not replace the owner's
ABN posting decision, grant a user role, or cancel existing work.
"""
from datetime import timedelta
import logging

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied

from infrastructure.integrations.sms import send_sms
from onboarding.verification.ahpra import ahpra_name_match
from onboarding.verification.ahpra_numbers import full_registration_number
from organizations.access import user_can_edit_pharmacy_record
from organizations.models import Pharmacy, PharmacyProprietor
from onboarding.models import OwnerOnboarding, PharmacistOnboarding
from users.models import User
from users.otp import generate_otp, hash_otp, normalize_au_mobile, otp_matches, valid_otp_format

logger = logging.getLogger(__name__)
IDENTITY_FIELDS = ('first_name', 'last_name', 'mobile_number', 'ahpra_number', 'self_nominated')
THROTTLE_FIELDS = ('sms_sent_at', 'sms_window_started_at', 'sms_send_count', 'otp_failed_attempts', 'otp_locked_until')


def _account_profiles(account):
    # Read the current records, not a potentially cached reverse relationship
    # from an earlier setup step on the authenticated User instance.
    return [model.objects.filter(user_id=account.pk).first() for model in (OwnerOnboarding, PharmacistOnboarding)]


class ProprietorInput(serializers.Serializer):
    self_nominated = serializers.BooleanField(default=False)
    expected_nomination_id = serializers.IntegerField(min_value=1, allow_null=True, required=False)
    first_name = serializers.CharField(max_length=150, required=False)
    last_name = serializers.CharField(max_length=150, required=False)
    mobile_number = serializers.CharField(max_length=30, required=False)
    ahpra_number = serializers.CharField(max_length=20, required=False)

    def validate(self, data):
        actor = self.context['request'].user
        if data['self_nominated']:
            profiles = _account_profiles(actor)
            profile = next((item for item in profiles if item and getattr(item, 'ahpra_number', None)), None)
            if not profile or not actor.is_mobile_verified or not actor.first_name or not actor.last_name:
                raise serializers.ValidationError('Complete your own pharmacist registration details and verified mobile first, or name another proprietor pharmacist.')
            data.update(first_name=actor.first_name, last_name=actor.last_name,
                        mobile_number=actor.mobile_number, ahpra_number=profile.ahpra_number)
        for field in ('first_name', 'last_name', 'mobile_number', 'ahpra_number'):
            if not data.get(field):
                raise serializers.ValidationError({field: 'This proprietor detail is required.'})
        number = full_registration_number(data['ahpra_number'])
        if not number:
            raise serializers.ValidationError({'ahpra_number': 'Enter the pharmacist registration number, beginning PHA.'})
        mobile = normalize_au_mobile(data['mobile_number'])
        if len(mobile) != 11 or not mobile.startswith('614') or not mobile.isascii() or not mobile.isdigit():
            raise serializers.ValidationError({'mobile_number': 'Enter an Australian mobile number for the proprietor confirmation SMS.'})
        data.update(ahpra_number=number, mobile_number=mobile)
        # Existing verified phone ownership is corroboration, never a new grant
        # of account or pharmacy membership authority.
        account = User.objects.filter(is_active=True, is_mobile_verified=True, mobile_number=mobile).first()
        if account and not ahpra_name_match(f'{account.first_name} {account.last_name}', data['first_name'], data['last_name']):
            raise serializers.ValidationError('These proprietor details need review. Check the name and mobile number, or contact support.')
        if account:
            profiles = _account_profiles(account)
            known = {full_registration_number(item.ahpra_number) for item in profiles if item and item.ahpra_number}
            if known and number not in known:
                raise serializers.ValidationError('These proprietor details need review. Check the registration number, or contact support.')
        data['matched_user'] = account
        return data


def _authorize(actor, pharmacy):
    if not actor.is_active or not user_can_edit_pharmacy_record(actor, pharmacy):
        raise PermissionDenied('You cannot change this pharmacy’s proprietor details.')


def status_payload(record):
    if record is None:
        return None
    now = timezone.now()
    current_ahpra = record.has_current_registration
    from organizations.proprietor_publication import publication_status
    return {
        'id': record.pk,
        **{field: getattr(record, field) for field in IDENTITY_FIELDS},
        'verified': record.is_verified,
        'public_pharmacist_advertising': publication_status(record),
        'confirmed_at': record.confirmed_at,
        'ahpra_status': 'verified' if current_ahpra else ('needs_review' if record.ahpra_verification_note else 'pending'),
        'ahpra_note': record.ahpra_verification_note,
        'ahpra_expiry_date': record.ahpra_expiry_date,
        'sms_status': 'confirmed' if record.confirmed_at else record.sms_status,
        'code_expires_at': record.otp_created_at + timedelta(minutes=10) if record.otp_created_at else None,
        'retry_after_seconds': max(0, int(((record.sms_sent_at + timedelta(seconds=60)) - now).total_seconds())) if record.sms_sent_at else 0,
        'locked_until': record.otp_locked_until if record.otp_locked_until and record.otp_locked_until > now else None,
    }


def save_nomination(pharmacy, actor, data):
    """Caller holds the pharmacy lock; replacement invalidates all old jobs/codes."""
    _authorize(actor, pharmacy)
    previous = PharmacyProprietor.objects.filter(pharmacy=pharmacy).first()
    data = dict(data)
    expected_id = data.pop('expected_nomination_id', None)
    if previous and expected_id != previous.pk:
        raise serializers.ValidationError('The proprietor details changed. Refresh and review them before saving.')
    if not previous and expected_id is not None:
        raise serializers.ValidationError('The proprietor details changed. Refresh and review them before saving.')
    if previous and all(getattr(previous, field) == data[field] for field in IDENTITY_FIELDS):
        return previous
    preserved = {field: getattr(previous, field) for field in THROTTLE_FIELDS} if previous else {}
    if previous:
        previous.delete()
    record = PharmacyProprietor.objects.create(
        pharmacy=pharmacy, nominated_by=actor, **data, **preserved,
        confirmed_at=timezone.now() if data['self_nominated'] else None,
        sms_status='confirmed' if data['self_nominated'] else 'pending',
    )
    record_id = record.pk
    transaction.on_commit(lambda: request_ahpra(record_id, actor.pk), robust=True)
    if not record.self_nominated:
        transaction.on_commit(lambda: send_confirmation(record_id, actor.pk, automatic=True), robust=True)
    return record


def _current_locked(record_id, actor_id):
    pharmacy_id = PharmacyProprietor.objects.filter(pk=record_id).values_list('pharmacy_id', flat=True).first()
    if pharmacy_id is None:
        raise serializers.ValidationError('The proprietor details changed. Refresh before continuing.')
    pharmacy = Pharmacy.objects.select_for_update().get(pk=pharmacy_id)
    actor = User.objects.get(pk=actor_id)
    _authorize(actor, pharmacy)
    record = PharmacyProprietor.objects.select_for_update().filter(pk=record_id, pharmacy=pharmacy).first()
    if record is None:
        raise serializers.ValidationError('The proprietor details changed. Refresh before continuing.')
    return pharmacy, record


def send_confirmation(record_id, actor_id, *, automatic=False):
    with transaction.atomic():
        pharmacy, record = _current_locked(record_id, actor_id)
        now = timezone.now()
        if record.confirmed_at:
            return status_payload(record)
        if record.otp_locked_until and record.otp_locked_until > now:
            raise serializers.ValidationError('Too many incorrect codes. Try again after the displayed lock expires.')
        if record.sms_sent_at and now - record.sms_sent_at < timedelta(seconds=60):
            return status_payload(record)  # A lost response/retry never sends another SMS.
        if not record.sms_window_started_at or now - record.sms_window_started_at >= timedelta(hours=1):
            record.sms_window_started_at, record.sms_send_count = now, 0
        if record.sms_send_count >= 5:
            raise serializers.ValidationError('The SMS limit for this pharmacy was reached. Try again in an hour.')
        code = generate_otp()
        name = ' '.join(pharmacy.name.split())[:80]
        sent = send_sms(
            mobile_number=record.mobile_number,
            message=f'ChemistTasker: {code} confirms you are the proprietor pharmacist for {name}. Give this confirmation code to the pharmacy manager only if correct. Expires in 10 minutes.',
            event='pharmacy_proprietor', subject_id=record.pk,
        )
        record.sms_send_count += 1
        record.sms_sent_at = now
        record.sms_status = 'sent' if sent else 'failed'
        # A failed replacement must not make an old SMS code valid again.
        record.otp_digest = hash_otp(code) if sent else ''
        record.otp_created_at = now if sent else None
        record.save(update_fields=['sms_window_started_at', 'sms_send_count', 'sms_sent_at', 'sms_status', 'otp_digest', 'otp_created_at'])
        return status_payload(record)


def confirm_code(record_id, actor_id, code):
    error = None
    with transaction.atomic():
        _pharmacy, record = _current_locked(record_id, actor_id)
        now = timezone.now()
        if record.confirmed_at:
            return status_payload(record)
        if record.otp_locked_until and record.otp_locked_until > now:
            error = 'Too many incorrect codes. Try again after the displayed lock expires.'
        elif not record.otp_created_at or now - record.otp_created_at >= timedelta(minutes=10):
            error = 'This confirmation code expired or was not sent. Request a new SMS.'
        elif not valid_otp_format(code) or not otp_matches(code, record.otp_digest):
            record.otp_failed_attempts += 1
            if record.otp_failed_attempts >= 5:
                record.otp_locked_until = now + timedelta(minutes=15)
            record.save(update_fields=['otp_failed_attempts', 'otp_locked_until'])
            error = 'The proprietor confirmation code is incorrect.'
        else:
            record.confirmed_at, record.otp_digest, record.otp_created_at = now, '', None
            record.otp_failed_attempts, record.otp_locked_until = 0, None
            record.save(update_fields=['confirmed_at', 'otp_digest', 'otp_created_at', 'otp_failed_attempts', 'otp_locked_until'])
        result = status_payload(record)
    # Raise after commit so failed-attempt lockout cannot be rolled back.
    if error:
        raise serializers.ValidationError(error)
    return result


def request_ahpra(record_id, actor_id):
    with transaction.atomic():
        _pharmacy, record = _current_locked(record_id, actor_id)
        now = timezone.now()
        if record.ahpra_requested_at and now - record.ahpra_requested_at < timedelta(minutes=5):
            return status_payload(record)
        record.ahpra_requested_at = now
        record.ahpra_verified, record.ahpra_verification_note = False, ''
        record.save(update_fields=['ahpra_requested_at', 'ahpra_verified', 'ahpra_verification_note'])
        if settings.AHPRA_SOURCE == 'desktop':
            from onboarding.verification.desktop import enqueue_check
            enqueue_check(record, record.ahpra_number, 'recheck')
        else:
            from users.task_dispatch import async_task
            def dispatch():
                try:
                    async_task('client_profile.tasks.verify_ahpra_task', 'PharmacyProprietor', record.pk,
                               record.ahpra_number, record.first_name, record.last_name, '', role='pharmacist',
                               expected_requested_at=record.ahpra_requested_at.isoformat())
                except Exception:
                    logger.exception('Could not queue proprietor registration check for %s', record.pk)
                    PharmacyProprietor.objects.filter(pk=record.pk).update(
                        ahpra_verification_note='The registration check could not start. Please retry.',
                    )
            transaction.on_commit(dispatch)
        return status_payload(record)
