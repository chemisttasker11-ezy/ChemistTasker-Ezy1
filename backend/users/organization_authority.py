"""Parent scope held before the existing sorted User authority mutex.

The admin and organization HTTP adapters use the same nondeleting foundation
port. This module owns no grant decision: callers still recheck current
permissions, delegation, role/scope validation and the retained-admin policy.
"""
from dataclasses import dataclass

from django.core.exceptions import ValidationError as DomainValidationError
from rest_framework.exceptions import APIException

from users.organization_port import organization_reads


class OrganizationAuthorityChanged(APIException):
    status_code = 409
    default_detail = "Organization access changed. Refresh and review the current membership before retrying."
    default_code = "organization_authority_changed"


@dataclass(frozen=True)
class LockedOrganizationMembershipScope:
    organization_id: int
    membership_id: int | None
    user_id: int | None
    pharmacy_ids: frozenset[int]

    def require_pharmacy_ids(self, pharmacy_ids):
        if not set(pharmacy_ids) <= self.pharmacy_ids:
            raise OrganizationAuthorityChanged()

    def require_current(self, membership):
        if membership is None:
            if self.membership_id is not None:
                raise OrganizationAuthorityChanged()
            return
        if (membership.pk != self.membership_id
                or membership.organization_id != self.organization_id
                or membership.user_id != self.user_id
                or not set(membership.pharmacies.values_list("pk", flat=True)) <= self.pharmacy_ids):
            # Never acquire a newly discovered parent or subject after Users.
            raise OrganizationAuthorityChanged()


def lock_organization_membership_scope(*, organization_id, membership=None, pharmacy_ids=()):
    """Call inside the writer transaction and before any existing User lock."""
    if membership is not None and membership.organization_id != organization_id:
        raise OrganizationAuthorityChanged()
    previous_ids = list(membership.pharmacies.values_list("pk", flat=True)) if membership else []
    try:
        scope = organization_reads().lock_admin_foundations(
            [organization_id], [*previous_ids, *pharmacy_ids],
        )
    except DomainValidationError as exc:
        raise OrganizationAuthorityChanged() from exc
    return LockedOrganizationMembershipScope(
        organization_id=organization_id,
        membership_id=membership.pk if membership else None,
        user_id=membership.user_id if membership else None,
        pharmacy_ids=scope["pharmacies"],
    )


def existing_requested_pharmacies(organization_id, requested_ids):
    """Lock valid requested parents; the original serializer rejects bad input.

    In update(), raw IDs have not yet passed the existing serializer. Missing,
    foreign or out-of-range IDs must retain that validator's 400 response, not
    become a new lookup or permission path before the actor mutex.
    """
    bounded = {pk for pk in requested_ids if type(pk) is int and 0 < pk <= 9223372036854775807}
    return list(organization_reads().pharmacies_in_organization(
        bounded, organization_id,
    ).values_list("pk", flat=True))
