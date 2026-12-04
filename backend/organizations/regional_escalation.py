"""Opt-in regional audiences derived from current organization admin scopes.

Region Admin assignments already own regional pharmacy grouping. This policy
does not create another membership graph or grant administrators worker access.
"""
from django.db import transaction
from django.db.models import Exists, F, OuterRef, Q
from django.db.models.functions import Lower, Trim
from rest_framework.exceptions import NotFound, ValidationError

from access_control.admin_roles import can_use_admin_authority
from organizations.models import Organization, Pharmacy
from organizations.publication_scope import PublicationScopeChanged, current_publication_pharmacy, lock_publication_rows
from users.authority_lock import current_authority_actor, lock_authority_users
from users.models import OrganizationMembership, User
from users.org_roles import ORG_WIDE_ADMIN_ROLES


def region_assignments():
    return OrganizationMembership.objects.filter(
        role='REGION_ADMIN', user__is_active=True, user__deleted_at__isnull=True,
    ).exclude(user__role='EXPLORER').annotate(region_key=Lower(Trim('region'))).exclude(region_key='')


def available_regions(pharmacy):
    if not pharmacy.organization_id or not Organization.objects.filter(
        pk=pharmacy.organization_id, regional_escalation_enabled=True,
    ).exists():
        return []
    return sorted(set(region_assignments().filter(organization_id=pharmacy.organization_id,
        pharmacies=pharmacy.pk).values_list('region_key', flat=True)) - {None})


def pharmacy_region_policy(pharmacy):
    organization = Organization.objects.filter(pk=pharmacy.organization_id).first()
    return {'enabled': bool(organization and organization.regional_escalation_enabled),
            'revision': organization.regional_escalation_revision if organization else 0,
            'regions': available_regions(pharmacy)}


def validate_region_selection(pharmacy, values, *, instance=None):
    """An explicit, currently assigned region is required only when using it."""
    region = values.get('escalation_region', getattr(instance, 'escalation_region', '')) or ''
    if not isinstance(region, str) or len(region) > 255:
        raise ValidationError({'escalation_region': 'Choose a current organization region.'})
    region = region.strip().lower()
    visibility = values.get('visibility', getattr(instance, 'visibility', None))
    scheduled = values.get('escalate_to_region', getattr(instance, 'escalate_to_region', None))
    hierarchy = ['FULL_PART_TIME', 'LOCUM_CASUAL', 'OWNER_CHAIN', 'REGION', 'ORG_CHAIN', 'PLATFORM']
    current_index = hierarchy.index(visibility) if visibility in hierarchy else -1
    region_index = hierarchy.index('REGION')
    scheduled_region = scheduled is not None and current_index < region_index
    uses_region = visibility == 'REGION' or scheduled_region
    if uses_region and (not region or region not in available_regions(pharmacy)):
        raise ValidationError({'escalation_region': 'Regional escalation is unavailable or this pharmacy moved. Refresh and choose a current region.'})
    if 'escalation_region' in values or uses_region:
        values['escalation_region'] = region
    if scheduled_region:
        for tier, field in [('LOCUM_CASUAL', 'escalate_to_locum_casual'),
                            ('OWNER_CHAIN', 'escalate_to_owner_chain'),
                            ('ORG_CHAIN', 'escalate_to_org_chain'), ('PLATFORM', 'escalate_to_platform')]:
            target_index = hierarchy.index(tier)
            moment = values.get(field, getattr(instance, field, None))
            if moment is None or target_index <= current_index:
                continue
            if ((target_index < region_index and moment >= scheduled)
                    or (target_index > region_index and moment <= scheduled)):
                raise ValidationError({'escalate_to_region': 'Schedule regional escalation after earlier audiences and before organization or public escalation.'})


def require_current_region(shift, target_visibility):
    if target_visibility != 'REGION':
        return
    shift.pharmacy = current_publication_pharmacy(shift.pharmacy)
    lock_region_authorities(shift.pharmacy)
    validate_region_selection(shift.pharmacy, {'visibility': 'REGION'}, instance=shift)


def lock_region_authorities(pharmacy):
    """Org scope holds membership writers; user mutexes also fence account revocation."""
    user_ids = OrganizationMembership.objects.filter(organization_id=pharmacy.organization_id,
        role='REGION_ADMIN').values('user_id') if pharmacy.organization_id else []
    lock_publication_rows(User.objects.select_for_update(nowait=True, no_key=True)
                          .filter(pk__in=user_ids).order_by('pk'))


def regional_member_q(staff_pharmacy_ids):
    """Correlated Shift predicate; both ends must still belong to the same region/org."""
    common = region_assignments().filter(
        organization_id=OuterRef('pharmacy__organization_id'), region_key=OuterRef('escalation_region'),
    )
    origin = common.filter(pharmacies=OuterRef('pharmacy_id'))
    peers = common.filter(pharmacies__in=staff_pharmacy_ids,
                          pharmacies__organization_id=F('organization_id'))
    return (Q(pharmacy__organization__regional_escalation_enabled=True)
            & Q(Exists(origin)) & Q(Exists(peers)))


def region_pharmacy_ids(shift):
    if shift.escalation_region not in available_regions(shift.pharmacy):
        return []
    assignments = region_assignments().filter(organization_id=shift.pharmacy.organization_id,
                                               region_key=shift.escalation_region)
    return list(Pharmacy.objects.filter(organization_id=shift.pharmacy.organization_id,
        organization_scoped_memberships__in=assignments).values_list('pk', flat=True).distinct())


def _require_admin(organization_id, actor):
    if not can_use_admin_authority(actor) or not OrganizationMembership.objects.filter(
        organization_id=organization_id, user=actor, role__in=ORG_WIDE_ADMIN_ROLES,
    ).exists():
        raise NotFound()


def organization_policy(organization, actor):
    _require_admin(organization.pk, actor)
    return {'organization_id': organization.pk, 'enabled': organization.regional_escalation_enabled,
            'revision': organization.regional_escalation_revision,
            'regions': sorted(set(region_assignments().filter(organization=organization)
                                 .values_list('region_key', flat=True)) - {None})}


@transaction.atomic
def set_organization_policy(organization_id, actor, *, enabled, expected_revision):
    if type(enabled) is not bool or type(expected_revision) is not int or expected_revision < 0:
        raise ValidationError('A boolean enabled value and the current revision are required.')
    organization = Organization.objects.select_for_update(no_key=True).filter(pk=organization_id).first()
    if organization is None:
        raise NotFound()
    actor = current_authority_actor(lock_authority_users([actor.pk]), actor)
    _require_admin(organization.pk, actor)
    if organization.regional_escalation_revision != expected_revision:
        raise PublicationScopeChanged('Regional escalation changed. Refresh before deciding.')
    if organization.regional_escalation_enabled != enabled:
        organization.regional_escalation_enabled = enabled
        organization.regional_escalation_revision += 1
        organization.save(update_fields=['regional_escalation_enabled', 'regional_escalation_revision'])
    return organization_policy(organization, actor)
