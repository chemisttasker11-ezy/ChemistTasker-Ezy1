"""Authorized case-scoped sharing of minimal domain evidence (GM26-Q38)."""
from django.apps import apps
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import connections, transaction
from django.db.models import Q
from django.http import Http404

from support.admin_history import require_admin_permission
from support.domain_history import (MAX_SUBJECT_REFERENCES, REFERENCE, public_action,
                                    record_domain_action, safe_snapshot)
from support.models import DomainAction


def _view_permission(model_label):
    # Moved domain models keep their deployed content-type/permission identity.
    # Read that identity from Django instead of coupling support to a literal
    # compatibility-kernel permission namespace.
    meta = apps.get_model(model_label)._meta
    return f'{meta.app_label}.view_{meta.model_name}'


_SOURCES = {label: (_view_permission(label), None) for label in (
    "users.User", "client_profile.OwnerOnboarding", "client_profile.PharmacistOnboarding",
    "client_profile.OtherStaffOnboarding", "client_profile.ExplorerOnboarding", "client_profile.AhpraCheck",
    "billing.FulfillmentCheckout", "billing.ShiftPayment", "billing.OwnerSubscription", "users.LegalAgreement",
    "users.OrganizationMembership", "client_profile.PharmacyAdmin",
    "client_profile.Organization", "client_profile.Pharmacy", "client_profile.Chain",
)}


_REVIEWER_CHECKS = {}
_HIDDEN_CASES = {}


def register_case_history(target_type, permission, projection, reviewer_check=None):
    """Composition binds a domain-owned, already privacy-scoped read projection.

    projection(target_reference, subject_reference, limit) must select only the
    affected account's records. It returns public action dictionaries, never
    model dictionaries or raw provider/history payloads.
    reviewer_check(actor, target_reference) raises PermissionDenied when the
    reviewer is a party to that case.
    """
    if not callable(projection) or not isinstance(permission, str) or ".view_" not in permission:
        raise ValueError("A case projection and its domain view permission are required.")
    _SOURCES[target_type] = (permission, projection)
    if reviewer_check is not None:
        _REVIEWER_CHECKS[target_type] = reviewer_check


def register_hidden_cases(target_type, references):
    """Composition binds references(actor): this type's cases that concern the
    reviewer although their history rows name no subject (e.g. their own booking's payment)."""
    _HIDDEN_CASES[target_type] = references


def cases_naming(actor):
    """DomainAction filter for history a reviewer, superuser included, never reads or exports."""
    rows = Q(pk__in=naming_subject(DomainAction.objects.all(), str(actor.pk)).values("pk"))
    for target_type, references in _HIDDEN_CASES.items():
        rows |= Q(target_type=target_type, target_reference__in=[str(value) for value in references(actor)])
    return rows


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
    if (value.get("actor") not in {"platform_support", "account_holder", "pharmacy_owner", "system"}
            or not IDENTIFIER.fullmatch(str(value.get("operation", "")))
            or value.get("reason_code") not in REASON_CODES | {"SELF_REQUEST", "WAITING_PERIOD_COMPLETE"}
            or not isinstance(value.get("changed_fields", []), list)
            or any(not isinstance(field, str) or not FIELD.fullmatch(field) for field in value.get("changed_fields", []))):
        raise ValidationError("A case history description is unavailable.")
    if any(isinstance(snapshot, dict) and any(
            key in snapshot for key in ("grant_holder_reference", "owner_reference", "region_scope_sha256"))
           for snapshot in (value.get("before", {}), value.get("after", {}))):
        raise ValidationError("Scoped authority facts require an affected-account-scoped authority record.")
    return {"reference": str(value["reference"]), "occurred_at": when.isoformat(),
            "actor": value["actor"], "operation": value["operation"], "reason_code": value["reason_code"],
            "before": safe_snapshot(value.get("before", {})), "after": safe_snapshot(value.get("after", {})),
            "changed_fields": value.get("changed_fields", [])}


def naming_subject(rows, subject):
    """DomainAction rows whose subject references include this account reference."""
    if connections[rows.db].features.supports_json_field_contains:
        return rows.filter(subject_references__contains=[subject])
    # SQLite supports exact JSON array-index lookups, but not containment.
    # The canonical writer permits at most this many subject references.
    # Keep subject filtering in SQL, before the existing bounded slice;
    # neither unrelated rows nor substring-matching IDs may enter export.
    subject_filter = Q(subject_references__0=subject)
    for index in range(1, MAX_SUBJECT_REFERENCES):
        subject_filter |= Q(**{f"subject_references__{index}": subject})
    return rows.filter(subject_filter)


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
    case_rows = DomainAction.objects.filter(target_type=target_type, target_reference=reference)
    if case_rows.filter(cases_naming(actor)).exists():
        raise PermissionDenied("An independent reviewer must export a case that names you.")
    if target_type in _REVIEWER_CHECKS:
        _REVIEWER_CHECKS[target_type](actor, reference)
    scoped_rows = naming_subject(case_rows.exclude(category="export"), subject)
    rows = list(scoped_rows.order_by("occurred_at", "id")[:1001])
    output = [public_action(row, subject_reference=subject) for row in rows]
    if projection:
        from itertools import islice
        projected = {}
        for value in islice(projection(reference, subject, 1001), 1001):
            item = _projected_action(value)
            projected.setdefault(item["reference"], item)
        # Keep recorded decision metadata with the affected account's projected view.
        known = {row["reference"] for row in output}
        for index, row in enumerate(output):
            item = projected.get(row["reference"])
            if item is not None:
                output[index] = dict(item, actor=row["actor"], reason_code=row["reason_code"])
        output.extend(item for key, item in projected.items() if key not in known)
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
