"""Record government ID decisions and remove the documents those decisions cover."""
import hashlib
import logging
from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from onboarding.models import ExplorerOnboarding, GovIdCheckMethod, GovIdDeletionJob, OtherStaffOnboarding, OwnerOnboarding, PharmacistOnboarding

logger = logging.getLogger(__name__)

ID_MODELS = (OwnerOnboarding, PharmacistOnboarding, OtherStaffOnboarding, ExplorerOnboarding)
ID_FILES = ("government_id", "identity_secondary_file")
ID_EVIDENCE = (*ID_FILES, "government_id_type", "identity_meta")
RESULT_FIELDS = (
    "gov_id_verified", "gov_id_verification_note", "gov_id_checked_at", "gov_id_check_method", "gov_id_checked_by_id",
)
# Before timestamps, the OCR task wrote a nonblank note on rejection and a true flag on approval.
RECORDED = Q(gov_id_checked_at__isnull=False) | Q(gov_id_verified=True) | Q(gov_id_verification_note__regex=r"\S")


def has_gov_id_result(profile):
    return bool(
        getattr(profile, "gov_id_checked_at", None)
        or getattr(profile, "gov_id_verified", False)
        or (getattr(profile, "gov_id_verification_note", "") or "").strip()
    )


def reset_gov_id_result(profile):
    for field, value in zip(RESULT_FIELDS, (False, "", None, "", None)):
        setattr(profile, field, value)
    return RESULT_FIELDS


def _id_files(profile):
    files = []
    for field in ID_FILES:
        file = getattr(profile, field)
        if file:
            files.append((field, file.storage, file.name))
    return files


def _purge_id_files(profile, files, using):
    deleted = failed = 0
    for field, storage, name in files:
        # Legacy role upgrades can share a storage key across two profiles.
        references = [model.objects.using(using).filter(**{field: name}) for model in ID_MODELS]
        if not any(rows.exclude(RECORDED).exists() for rows in references):
            try:
                storage.delete(name)
            except Exception:
                logger.warning("Could not delete a stored government ID document.")
                failed += 1
                continue
            deleted += 1
        for rows in references:
            rows.filter(RECORDED).update(**{field: None})
        if getattr(profile, field).name == name:
            setattr(profile, field, None)
    return deleted, failed


def _queue_deletion_jobs(profile, files, using):
    jobs = []
    for field, _storage, name in files:
        key_digest = hashlib.sha256(name.encode("utf-8")).hexdigest()
        job, _created = GovIdDeletionJob.objects.using(using).get_or_create(
            key_digest=key_digest,
            defaults={"source_model": profile._meta.model_name, "field_name": field, "storage_name": name},
        )
        jobs.append(job.pk)
    return jobs


def process_gov_id_deletion_job(job_id, *, using="default"):
    """Delete only a recorded evidence key, preserving any still-pending references."""
    with transaction.atomic(using=using):
        job = GovIdDeletionJob.objects.using(using).select_for_update().filter(pk=job_id).first()
        if job is None:
            return True
        name = job.storage_name
        source = next((model for model in ID_MODELS if model._meta.model_name == job.source_model), None)
        # Encrypted-field corruption/secret rotation must never result in a deletion of a different object.
        valid_key = bool(name and hashlib.sha256(name.encode("utf-8")).hexdigest() == job.key_digest)
        if source is None or job.field_name not in ID_FILES or not valid_key:
            logger.warning("Government ID deletion intent requires operator review.")
            job.next_attempt_at = timezone.now() + timedelta(days=1)
            job.save(update_fields=["next_attempt_at"])
            return False
        storage = source._meta.get_field(job.field_name).storage
        references = []
        pending = False
        # Lock existing references for the duration of this decision, including
        # cross-role and primary/secondary aliases of the same storage key.
        for model in ID_MODELS:
            for field in ID_FILES:
                if model._meta.get_field(field).storage is not storage:
                    continue
                rows = model.objects.using(using).filter(**{field: name})
                locked_ids = list(rows.select_for_update(nowait=True).values_list("pk", flat=True))
                rows = rows.filter(pk__in=locked_ids)
                pending = pending or rows.exclude(RECORDED).exists()
                references.append((rows, field))
        if pending:
            for rows, field in references:
                rows.filter(RECORDED).update(**{field: None})
            job.next_attempt_at = timezone.now() + timedelta(hours=1)
            job.save(update_fields=["next_attempt_at"])
            return False
        try:
            storage.delete(name)
        except Exception:
            logger.warning("Could not delete a stored government ID document.")
            job.attempts += 1
            job.next_attempt_at = timezone.now() + timedelta(minutes=min(2 ** min(job.attempts, 10), 720))
            job.save(update_fields=["attempts", "next_attempt_at"])
            return False
        for rows, field in references:
            rows.filter(RECORDED).update(**{field: None})
        job.delete()
        return True


def _try_process_gov_id_deletion_job(job_id, *, using="default"):
    # The intent is durable; a lock conflict, storage outage or transient
    # database failure must not leak a document key in an exception log.
    try:
        return process_gov_id_deletion_job(job_id, using=using)
    except Exception:
        logger.warning("Government ID deletion retry could not be completed.")
        return False


def retry_due_gov_id_deletions(*, limit=100):
    """Bounded retry of explicit deletion intents; never scans legacy evidence."""
    job_ids = list(GovIdDeletionJob.objects.filter(next_attempt_at__lte=timezone.now())
                   .order_by("next_attempt_at", "pk").values_list("pk", flat=True)[:limit])
    deleted = 0
    for job_id in job_ids:
        deleted += int(_try_process_gov_id_deletion_job(job_id))
    return deleted


@transaction.atomic
def queue_account_identity_erasure(user):
    """An explicit account-erasure request uses the existing durable ID queue.

    No verification outcome is invented. Removing this account's references does
    not remove another account's pending evidence, including cross-role aliases.
    """
    using = user._state.db or 'default'
    jobs = []
    for model in ID_MODELS:
        for profile in model.objects.using(using).select_for_update().filter(user=user):
            jobs.extend(_queue_deletion_jobs(profile, _id_files(profile), using))
            model.objects.using(using).filter(pk=profile.pk).update(
                government_id=None, identity_secondary_file=None, government_id_type=None,
                identity_meta={}, gov_id_verification_note=None,
            )
    for job_id in set(jobs):
        transaction.on_commit(lambda job_id=job_id: _try_process_gov_id_deletion_job(job_id, using=using),
                              using=using, robust=True)
    return len(set(jobs))


def record_gov_id_result(profile, verified, method, checked_by=None, note="", *, only_if_pending=False):
    """A null checker with the automatic OCR method represents the system."""
    using = profile._state.db
    files = _id_files(profile)
    if method == GovIdCheckMethod.ADMIN_REVIEW and not verified and not (note or "").strip():
        note = "Government ID rejected during admin review."
    result = {
        "gov_id_verified": verified,
        "gov_id_verification_note": (note or "")[:255],
        "gov_id_checked_at": timezone.now(),
        "gov_id_check_method": method,
        "gov_id_checked_by_id": checked_by.pk if checked_by is not None else None,
    }
    rows = type(profile).objects.using(using).filter(pk=profile.pk)
    # A decision is about the evidence that was actually reviewed. A
    # replacement upload invalidates either an OCR or a manual decision.
    evidence = {field: getattr(profile, field).name for field in ID_FILES}
    evidence.update(government_id_type=profile.government_id_type, identity_meta=profile.identity_meta)
    rows = rows.filter(**evidence)
    if only_if_pending:
        rows = rows.exclude(RECORDED)
    with transaction.atomic(using=using):
        from onboarding.services.account_access import profile_accepts_verification
        current = rows.select_for_update().first()
        if current is None or not profile_accepts_verification(current):
            return
        if rows.update(**result):
            # The durable intent and decision commit together, before external I/O.
            job_ids = _queue_deletion_jobs(profile, files, using)
            for field, value in result.items():
                setattr(profile, field, value)
            for job_id in job_ids:
                transaction.on_commit(
                    lambda job_id=job_id: _try_process_gov_id_deletion_job(job_id, using=using),
                    using=using, robust=True,
                )


def purge_recorded_gov_id_files(*, apply=False):
    candidates = deleted = failed = 0
    for model in ID_MODELS:
        with_files = Q()
        for field in ID_FILES:
            with_files |= Q(**{f"{field}__isnull": False}) & ~Q(**{field: ""})
        rows = model.objects.filter(RECORDED, with_files)
        for pk in rows.values_list("pk", flat=True).iterator():
            profile = rows.filter(pk=pk).first()
            if profile is not None:
                files = _id_files(profile)
                candidates += len(files)
                if apply:
                    removed, errors = _purge_id_files(profile, files, rows.db)
                    deleted += removed
                    failed += errors
    return candidates, deleted, failed
