"""Organization-owned selectors for identity payloads and form validation."""
from django.core.exceptions import ValidationError
from django.db import connection

from access_control.admin_roles import can_use_admin_authority
from organizations.access import admin_assignments_for  # canonical permission-filtered selector
from organizations.models import Organization, Pharmacy, PharmacyAdmin
from organizations.feature_port import pharmacy_features
from users.org_roles import membership_has_org_wide_scope


def all_organizations():
    return Organization.objects.all()


def all_pharmacies():
    return Pharmacy.objects.all()


def organization_pharmacy_summaries(org_admin_ids):
    return Pharmacy.objects.filter(organization_id__in=org_admin_ids).values('id', 'name', 'organization_id')


def pharmacies_in_organization(unique_ids, org_id):
    return Pharmacy.objects.filter(id__in=unique_ids, organization_id=org_id)


def owned_pharmacies(user):
    return Pharmacy.objects.filter(owner__user=user)


def visible_pharmacies_for_membership(membership):
    if not membership or not can_use_admin_authority(membership.user):
        return Pharmacy.objects.none()

    if membership_has_org_wide_scope(membership):
        return Pharmacy.objects.filter(organization=membership.organization)

    if membership.role == 'REGION_ADMIN':
        return membership.pharmacies.filter(organization_id=membership.organization_id)

    return Pharmacy.objects.none()


def manager_dashboard_pharmacy_id(user):
    """Navigation keeps its original active-assignment ordering, independent of action authority."""
    if not can_use_admin_authority(user):
        return None
    return (
        PharmacyAdmin.objects.filter(user=user, is_active=True)
        .order_by("id")
        .values_list("pharmacy_id", flat=True)
        .first()
    )


def lock_admin_foundations(organization_ids, pharmacy_ids, *, strong_pharmacies=False):
    """Hold parent scope in canonical Organization -> Shift -> Pharmacy order.

    User/grant locks follow in the caller. The default NO KEY UPDATE permits
    existing concurrent grant FK checks. Actual foundation mutations request
    strong pharmacy locks to fence new descendants through their history write.
    No grant, booking, membership or financial state is changed here.
    """
    if not connection.in_atomic_block:
        raise RuntimeError("Administration scope locks require the grant transaction.")
    pharmacies = sorted({int(value) for value in pharmacy_ids if value is not None})
    parent_orgs = dict(Pharmacy.objects.filter(pk__in=pharmacies).values_list("pk", "organization_id"))
    if sorted(parent_orgs) != pharmacies:
        raise ValidationError("The pharmacy scope changed. Reload the grant.")
    organizations = sorted(
        {int(value) for value in organization_ids if value is not None}
        | {value for value in parent_orgs.values() if value is not None}
    )
    found = list(Organization.objects.select_for_update(no_key=True).filter(
        pk__in=organizations).order_by("pk").values_list("pk", flat=True))
    if found != organizations:
        raise ValidationError("The organization scope changed. Reload the grant.")
    # Actual foundation mutations also fence new pharmacy FK references while
    # waiting on Users. Grant-only callers keep their existing NO KEY locks.
    if strong_pharmacies:
        pharmacy_features().lock_pharmacy_booking_scope(pharmacies, deleting=True)
    else:
        pharmacy_features().lock_pharmacy_booking_scope(pharmacies)
    current_orgs = dict(Pharmacy.objects.filter(pk__in=pharmacies).values_list("pk", "organization_id"))
    if current_orgs != parent_orgs:
        raise ValidationError("The pharmacy scope changed. Reload the grant.")
    return {"organizations": frozenset(organizations), "pharmacies": frozenset(pharmacies)}
