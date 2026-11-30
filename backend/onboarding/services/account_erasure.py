"""Personal profile erasure, separate from retained verification/financial proof.

Final plan decision 59 deletes personal data after 30 days. Decision 60 preserves
non-ID verification documents for seven years. A required financial snapshot is
preserved by its owning domain before this service clears editable profile data.
"""
import hashlib
import logging
from datetime import timedelta

from django.contrib.contenttypes.models import ContentType
from django.db import models, transaction
from django.utils import timezone

from infrastructure.serializer_lifecycle import _known_file_references
from onboarding.models import AhpraCheck, ProfileFileErasureJob, RefereeResponse
from onboarding.services.gov_id import ID_MODELS, queue_account_identity_erasure

logger = logging.getLogger(__name__)
PERSONAL_FILES = ('profile_photo', 'resume')
PERSONAL_FIELDS = (
    'phone_number', 'date_of_birth', 'gender', 'work_rights', 'emergency_contact_number',
    'emergency_contact_relation', 'short_bio', 'street_address', 'suburb', 'state', 'postcode',
    'google_place_id', 'latitude', 'longitude', 'open_to_travel', 'travel_states', 'coverage_radius_km',
    'interests', 'last_talent_post_at', 'rate_preference', 'years_experience',
    'payment_preference', 'tfn_number', 'super_fund_name', 'super_usi', 'super_member_number',
    'abn', 'abn_entity_name', 'abn_entity_type', 'abn_status', 'abn_gst_registered', 'abn_gst_from',
    'abn_gst_to', 'abn_last_checked', 'abn_details_for', 'abn_entity_confirmed', 'gst_registered',
    *(f'referee{i}_{field}' for i in (1, 2) for field in ('name', 'email', 'relation', 'workplace', 'last_sent')),
)


def _empty(field):
    if field.null:
        return None
    if field.has_default():
        return field.get_default()
    if isinstance(field, models.BooleanField):
        return False
    return ''


@transaction.atomic
def erase_profile_personal_data(user):
    # Providers can hold check -> profile; enqueueing holds profile -> check.
    # Never wait for either here: a contested provider operation completes first
    # and the durable erasure request retries, without a lock-order cycle.
    profiles = [(model, list(model.objects.filter(user=user).values_list('pk', flat=True))) for model in ID_MODELS]
    for model, ids in profiles:
        list(model.objects.select_for_update(nowait=True).filter(pk__in=ids).values_list('pk', flat=True))
    for model, ids in profiles:
        checks = AhpraCheck.objects.filter(model_name=model.__name__, object_pk__in=ids)
        list(checks.select_for_update(nowait=True).values_list('pk', flat=True))
        checks.update(register_data={}, extension_error='', repair_summary='', repair_branch='', note='', needs_attention=False)
        checks.exclude(status='done').update(status='done', completed_at=timezone.now())
    queue_account_identity_erasure(user)
    jobs = []
    for model, ids in profiles:
        for profile in model.objects.select_for_update().filter(pk__in=ids):
            updates = {}
            fields = {field.name: field for field in model._meta.fields}
            for name in PERSONAL_FILES:
                if name not in fields:
                    continue
                file = getattr(profile, name)
                if file and file.name:
                    job, _ = ProfileFileErasureJob.objects.get_or_create(
                        key_digest=hashlib.sha256(file.name.encode()).hexdigest(),
                        defaults={'subject_reference': user.pk, 'source_model': model._meta.model_name,
                                  'field_name': name, 'storage_name': file.name},
                    )
                    jobs.append(job.pk)
                updates[name] = None
            for name in PERSONAL_FIELDS:
                if name in fields:
                    updates[name] = _empty(fields[name])
            # Free-text verification notes may contain personal document details;
            # the boolean, timestamp, method and retained proof remain unchanged.
            for name, field in fields.items():
                if name.endswith('_verification_note'):
                    updates[name] = _empty(field)
            if 'skill_certificates' in fields:
                updates['skill_certificates'] = {
                    key: {**value, 'note': ''} if isinstance(value, dict) else value
                    for key, value in (profile.skill_certificates or {}).items()
                }
            model.objects.filter(pk=profile.pk).update(**updates)
            # Retain minimal reference outcomes, remove names/contact/free text.
            response_fields = {field.name: '' for field in RefereeResponse._meta.fields
                               if isinstance(field, models.TextField) or field.name in (
                                   'referee_name', 'referee_position', 'contact_details', 'relationship_to_candidate', 'association_period')}
            RefereeResponse.objects.filter(content_type=ContentType.objects.get_for_model(model), object_id=profile.pk).update(**response_fields)
    for job_id in set(jobs):
        transaction.on_commit(lambda job_id=job_id: try_process_profile_file_erasure(job_id), robust=True)
    return len(set(jobs))


def process_profile_file_erasure(job_id):
    with transaction.atomic():
        job = ProfileFileErasureJob.objects.select_for_update().filter(pk=job_id).first()
        if job is None:
            return True
        source = next((model for model in ID_MODELS if model._meta.model_name == job.source_model), None)
        name = job.storage_name
        if (source is None or job.field_name not in PERSONAL_FILES or not name
                or not any(field.name == job.field_name for field in source._meta.fields)
                or hashlib.sha256(name.encode()).hexdigest() != job.key_digest):
            job.next_attempt_at = timezone.now() + timedelta(days=1)
            job.save(update_fields=['next_attempt_at'])
            logger.warning('Personal-file erasure intent needs operator review.')
            return False
        storage = source._meta.get_field(job.field_name).storage
        for model, field in _known_file_references():
            if model._meta.get_field(field).storage is storage:
                if list(model.objects.filter(**{field: name}).select_for_update(nowait=True).values_list('pk', flat=True)):
                    job.next_attempt_at = timezone.now() + timedelta(hours=1)
                    job.save(update_fields=['next_attempt_at'])
                    return False
        try:
            storage.delete(name)
        except Exception:
            job.attempts += 1
            job.next_attempt_at = timezone.now() + timedelta(minutes=min(2 ** min(job.attempts, 10), 720))
            job.save(update_fields=['attempts', 'next_attempt_at'])
            logger.warning('Personal-file erasure will retry.')
            return False
        job.delete()
        return True


def try_process_profile_file_erasure(job_id):
    try:
        return process_profile_file_erasure(job_id)
    except Exception:
        logger.warning('Personal-file erasure retry could not complete.')
        return False


def retry_profile_file_erasures(*, limit=100):
    ids = ProfileFileErasureJob.objects.filter(next_attempt_at__lte=timezone.now()).order_by('next_attempt_at', 'pk').values_list('pk', flat=True)[:limit]
    return sum(int(try_process_profile_file_erasure(pk)) for pk in list(ids))
