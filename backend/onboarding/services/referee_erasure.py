"""Erase nominee contact data without acquiring blocking reverse identity locks."""
from functools import partial

from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.db import OperationalError, connection, transaction
from django.db.models import Q
from django.utils import timezone

from onboarding.models import ExplorerOnboarding, OtherStaffOnboarding, PharmacistOnboarding, RefereeResponse
from onboarding.referee_models import RefereeRequest
from onboarding.referee_requests import contact_fingerprint
from onboarding.verification.reminders import cancel_referee_reminder
from users.normalization import normalize_email

PROFILE_MODELS = (ExplorerOnboarding, OtherStaffOnboarding, PharmacistOnboarding)
CONTACT_FIELDS = ('name', 'email', 'relation', 'workplace', 'last_sent')


def erase_account_reference_requests(user):
    if not connection.in_atomic_block:
        raise RuntimeError('Reference erasure requires the account-erasure transaction.')
    email = normalize_email(user.email)
    request_scope = Q(candidate_id=user.pk) | Q(referee_id=user.pk)
    if email:
        request_scope |= Q(recipient_email__iexact=email)
    observed_requests = list(RefereeRequest.objects.filter(request_scope).values('candidate_id'))
    nominee_scope = (Q(referee1_email__iexact=email) | Q(referee2_email__iexact=email)) if email else Q(pk__in=[])
    observed_profiles = {model: list(model.objects.filter(nominee_scope).values('pk', 'user_id'))
                         for model in PROFILE_MODELS}
    candidate_ids = {user.pk, *(row['candidate_id'] for row in observed_requests),
                     *(row['user_id'] for rows in observed_profiles.values() for row in rows)}
    # The finalizer already holds the eraser User. Other candidate identities
    # cannot be acquired in ordinary sorted blocking order here. NOWAIT defers
    # the whole durable deletion request instead of constructing a lock cycle.
    locked_users = set(get_user_model().objects.select_for_update(no_key=True, nowait=True)
                       .filter(pk__in=candidate_ids).order_by('pk').values_list('pk', flat=True))
    profiles = {}
    for model in PROFILE_MODELS:
        scope = (Q(user_id__in=candidate_ids) | nominee_scope
                 | Q(pk__in=[row['pk'] for row in observed_profiles[model]]))
        profiles[model] = list(model.objects.select_for_update(nowait=True).filter(scope).order_by('pk'))
        if any(profile.user_id not in locked_users for profile in profiles[model]):
            raise OperationalError('Reference identity scope changed; account erasure must retry.')
    requests = list(RefereeRequest.objects.select_for_update(nowait=True).filter(request_scope).order_by('pk'))
    if any(row.candidate_id not in locked_users for row in requests):
        raise OperationalError('Reference request scope changed; account erasure must retry.')
    received = [row for row in requests if row.candidate_id != user.pk]
    for model, rows in profiles.items():
        content_type = ContentType.objects.get_for_model(model)
        for profile in rows:
            if profile.user_id == user.pk:
                RefereeResponse.objects.filter(content_type=content_type, object_id=profile.pk).delete()
                for index in (1, 2):
                    transaction.on_commit(partial(cancel_referee_reminder, model._meta.model_name, profile.pk, index), robust=True)
                continue
            for index in (1, 2):
                contact_email = normalize_email(getattr(profile, f'referee{index}_email', ''))
                matches = bool(contact_email and contact_email == email) or any(
                    row.candidate_id == profile.user_id and row.referee_index == index
                    and row.referee_id == user.pk and row.recipient_email == contact_email
                    and row.contact_fingerprint == contact_fingerprint(profile, index)
                    for row in received)
                if not matches:
                    continue
                updates = {f'referee{index}_{name}': None if model._meta.get_field(
                    f'referee{index}_{name}').null else '' for name in CONTACT_FIELDS}
                updates[f'referee{index}_confirmed'] = False
                model.objects.filter(pk=profile.pk).update(**updates)
                RefereeResponse.objects.filter(content_type=content_type,
                    object_id=profile.pk, referee_index=index).delete()
                transaction.on_commit(partial(cancel_referee_reminder, model._meta.model_name, profile.pk, index), robust=True)
    RefereeRequest.objects.filter(candidate_id=user.pk).delete()
    RefereeRequest.objects.filter(pk__in=[row.pk for row in received]).update(
        state='REVOKED', recipient_email='', contact_fingerprint='', referee=None, completed_at=timezone.now())
