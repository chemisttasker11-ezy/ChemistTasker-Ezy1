"""Authorized case-scoped sharing of minimal domain evidence (GM26-Q38)."""
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.http import Http404

from support.admin_history import require_admin_permission
from support.domain_history import REFERENCE, public_action, record_domain_action, safe_snapshot
from support.models import DomainAction


_SOURCES = {
    "users.User": ("users.view_user", None),
    "client_profile.OwnerOnboarding": ("client_profile.view_owneronboarding", None),
    "client_profile.PharmacistOnboarding": ("client_profile.view_pharmacistonboarding", None),
    "client_profile.OtherStaffOnboarding": ("client_profile.view_otherstaffonboarding", None),
    "client_profile.ExplorerOnboarding": ("client_profile.view_exploreronboarding", None),
    "client_profile.AhpraCheck": ("client_profile.view_ahpracheck", None),
    "billing.FulfillmentCheckout": ("billing.view_fulfillmentcheckout", None),
    "billing.ShiftPayment": ("billing.view_shiftpayment", None),
    "billing.OwnerSubscription": ("billing.view_ownersubscription", None),
    "users.LegalAgreement": ("users.view_legalagreement", None),
}


def register_case_history(target_type, permission, projection):
    """Composition binds a domain-owned, already privacy-scoped read projection.

    projection(target_reference, subject_reference, limit) must select only the
    affected account's records. It returns public action dictionaries, never
    model dictionaries or raw provider/history payloads.
    """
    if not callable(projection) or not isinstance(permission, str) or ".view_" not in permission:
        raise ValueError("A case projection and its domain view permission are required.")
    _SOURCES[target_type] = (permission, projection)


def case_choices():
    return [(key, key) for key in sorted(_SOURCES)]


def visible_case_types(actor):
    return [key for key, (permission, _) in _SOURCES.items() if actor.has_perm(permission)]


def _projected_action(value):
    # Revalidate a provider adapter at this privacy boundary; never return extra
    # arbitrary keys or staff/user IDs supplied by a future domain projection.
    if not isinstance(value, dict) or not REFERENCE.fullmatch(str(value.get("reference", ""))):
        raise ValidationError("A case history record is unavailable.")
    from datetime import datetime
    try:
        when = datetime.fromisoformat(value["occurred_at"].replace("Z", "+00:00"))
        if when.utcoffset() is None:
            raise ValueError
    except (ValueError, TypeError, KeyError):
        raise ValidationError("A case history time is unavailable.")
    from support.domain_history import FIELD, IDENTIFIER, REASON_CODES
    if (value.get("actor") not in {"platform_support", "account_holder", "system"}
            or not IDENTIFIER.fullmatch(str(value.get("operation", "")))
            or value.get("reason_code") not in REASON_CODES | {"SELF_REQUEST", "WAITING_PERIOD_COMPLETE"}
            or not isinstance(value.get("changed_fields", []), list)
            or any(not isinstance(field, str) or not FIELD.fullmatch(field) for field in value.get("changed_fields", []))):
        raise ValidationError("A case history description is unavailable.")
    return {"reference": str(value["reference"]), "occurred_at": when.isoformat(),
            "actor": value["actor"], "operation": value["operation"], "reason_code": value["reason_code"],
            "before": safe_snapshot(value.get("before", {})), "after": safe_snapshot(value.get("after", {})),
            "changed_fields": value.get("changed_fields", [])}


@transaction.atomic
def export_case_history(*, request, target_type, target_reference, subject_reference):
    actor = require_admin_permission(request, "support.export_domainaction")
    if not actor.has_perm("support.view_domainaction"):
        raise PermissionDenied("Viewing domain history is required before exporting it.")
    if target_type not in _SOURCES or not REFERENCE.fullmatch(str(target_reference)) or not str(subject_reference).isdecimal():
        raise ValidationError("Choose a valid case and affected account reference.")
    permission, projection = _SOURCES[target_type]
    if not actor.has_perm(permission):
        raise PermissionDenied("The current domain permission is required for this case.")
    reference, subject = str(target_reference), str(subject_reference)
    rows = list(DomainAction.objects.filter(target_type=target_type, target_reference=reference,
                subject_references__contains=[subject]).exclude(category="export").order_by("occurred_at", "id")[:1001])
    output = [public_action(row) for row in rows]
    if projection:
        from itertools import islice
        known = {row["reference"] for row in output}
        for value in islice(projection(reference, subject, 1001), 1001):
            item = _projected_action(value)
            if item["reference"] not in known:
                output.append(item)
                known.add(item["reference"])
    if len(output) > 1000:
        raise ValidationError("This case exceeds the 1000-record export limit; use a reviewed support export.")
    if not output:
        raise Http404("No shareable history exists for this case and affected account.")
    output.sort(key=lambda row: (row["occurred_at"], row["reference"]))
    record_domain_action(actor=actor, category="export", operation="case_history_export",
                         reason_code="USER_REQUEST", target_type=target_type, target_reference=reference,
                         subject_references=[subject], before={}, after={"record_count": len(output)})
    return {"case_type": target_type, "case_reference": reference, "affected_account_reference": subject,
            "records": output}
