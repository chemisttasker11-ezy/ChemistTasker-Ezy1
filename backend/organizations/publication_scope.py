"""Current organization/pharmacy facts at the publication boundary.

Roster commands already hold period, worker and shift locks. Never wait for a
parent held by an authority writer that may itself need one of those rows.
Contention is a reviewable retry, using the same NOWAIT policy as roster locks.
"""
from django.db import OperationalError, transaction
from rest_framework.exceptions import APIException

from organizations.models import Organization, Pharmacy


class PublicationScopeChanged(APIException):
    status_code = 409
    default_code = 'publication_scope_changed'
    default_detail = 'The pharmacy or organization is being updated. Refresh and retry publication.'


def lock_publication_rows(queryset):
    try:
        with transaction.atomic():
            return list(queryset)
    except OperationalError as exc:
        cause = exc.__cause__ or exc
        if (getattr(cause, 'sqlstate', None) or getattr(cause, 'pgcode', None)) != '55P03':
            raise
        raise PublicationScopeChanged() from exc


def current_publication_pharmacy(pharmacy):
    if not transaction.get_connection().in_atomic_block:
        raise RuntimeError('Publication scope requires the publication transaction.')
    observed = Pharmacy.objects.filter(pk=pharmacy.pk).values('organization_id').first()
    if observed is None:
        raise PublicationScopeChanged()
    org_id = observed['organization_id']
    if org_id is not None:
        organizations = lock_publication_rows(Organization.objects.select_for_update(
            nowait=True, no_key=True).filter(pk=org_id))
        if not organizations:
            raise PublicationScopeChanged()
    rows = lock_publication_rows(Pharmacy.objects.select_for_update(
        nowait=True, no_key=True).filter(pk=pharmacy.pk))
    if not rows or rows[0].organization_id != org_id:
        raise PublicationScopeChanged()
    return rows[0]
