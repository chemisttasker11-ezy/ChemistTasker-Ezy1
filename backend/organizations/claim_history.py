"""Permanent, finite facts for the canonical owner's claim response only.

This does not relax the platform-staff gate on generic administration history.
Claim policy and the foundation/account locks remain owned by claims.py.
"""
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import connection

from access_control.admin_roles import can_use_admin_authority
from organizations.foundation_facts import foundation_snapshot, foundation_subjects
from organizations.models import PharmacyClaim
from support.domain_history import safe_snapshot
from support.models import DomainAction


def record_claim_foundation_change(claim, actor, before):
    if not connection.in_atomic_block:
        raise RuntimeError('Claim foundation evidence requires its domain transaction.')
    pharmacy = claim.pharmacy
    if (not can_use_admin_authority(actor) or not pharmacy.owner_id
            or pharmacy.owner.user_id != actor.pk or claim.responded_by_id != actor.pk
            or claim.status not in {PharmacyClaim.Status.ACCEPTED, PharmacyClaim.Status.REJECTED}
            or not PharmacyClaim.objects.filter(pk=claim.pk, pharmacy_id=pharmacy.pk,
                organization_id=claim.organization_id, responded_by_id=actor.pk, status=claim.status).exists()):
        raise PermissionDenied('Only the current owner response can record this foundation action.')
    before, after = safe_snapshot(before), safe_snapshot(foundation_snapshot(pharmacy))
    if before == after:
        return None
    # No arbitrary operation, target, subject, reason, payload or historical
    # timestamp can enter through this owner-specific adapter.
    operation = 'claim_accept' if claim.status == PharmacyClaim.Status.ACCEPTED else 'claim_reject'
    facts = {
        'actor_reference': str(actor.pk), 'category': 'foundation', 'operation': operation,
        'reason_code': 'USER_REQUEST', 'target_type': pharmacy._meta.label,
        'target_reference': str(pharmacy.pk),
        'subject_references': [str(pk) for pk in foundation_subjects(pharmacy)],
        'before': before, 'after': after, 'changed_fields': ['organization'],
    }
    row, created = DomainAction.objects.get_or_create(
        event_key=f'foundation:claim:{claim.pk}:{operation}', defaults=facts)
    if not created and any(getattr(row, field) != value for field, value in facts.items()):
        raise ValidationError('This claim action already has different foundation evidence.')
    return row
