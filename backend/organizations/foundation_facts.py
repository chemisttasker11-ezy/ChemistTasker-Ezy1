"""Bounded foundation facts shared by canonical, already authorized writers.

Callers hold their foundation and affected account locks. These selectors do
not authorize mutations or write history, and retain no names or contacts.
"""
from organizations.models import Organization, Pharmacy


def foundation_subjects(obj):
    return [obj.owner.user_id] if getattr(obj, "owner_id", None) else []


def foundation_snapshot(obj):
    facts = {"foundation_kind": obj._meta.model_name.upper()}
    if isinstance(obj, Organization):
        return {**facts, "organization_reference": str(obj.pk)}
    facts["owner_reference"] = str(obj.owner.user_id) if obj.owner_id else None
    if obj.organization_id:
        facts["organization_reference"] = str(obj.organization_id)
    if isinstance(obj, Pharmacy):
        return {**facts, "pharmacy_references": [str(obj.pk)], "verified": obj.verified,
                "abn_verified": obj.abn_verified, "marketplace_review_state": obj.marketplace_review_status or "UNREVIEWED"}
    return {**facts, "is_active": obj.is_active,
            "pharmacy_references": [str(pk) for pk in obj.pharmacies.order_by("pk").values_list("pk", flat=True)]}
