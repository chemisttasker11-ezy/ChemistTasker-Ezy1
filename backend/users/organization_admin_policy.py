"""Organization-owned identity invariant shared by HTTP and support adapters."""
from django.core.exceptions import ValidationError

from users.models import OrganizationMembership


def ensure_org_admin_retained(current, *, replacement_role=None, replacement_organization_id=None):
    """Preserve the existing last-Org-Admin rule; callers own authorization/mutexes."""
    if current is None or current.role != "ORG_ADMIN":
        return
    if replacement_role == "ORG_ADMIN" and replacement_organization_id == current.organization_id:
        return
    remaining = OrganizationMembership.objects.filter(
        organization_id=current.organization_id, role="ORG_ADMIN",
    ).exclude(pk=current.pk).count()
    if remaining == 0:
        raise ValidationError("Each organization must retain at least one Org Admin.")
