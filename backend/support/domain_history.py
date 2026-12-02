"""Privacy-bounded administration evidence; domain services own all decisions."""
import re
import uuid
from datetime import datetime

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import connections

from support.models import DomainAction


REASONS = (
    ("SUPPORT_CORRECTION", "Correction after a verified support request"),
    ("EVIDENCE_REVIEW", "Review of the current verification evidence"),
    ("PROVIDER_RECONCILIATION", "Provider reconciliation completed"),
    ("POLICY_ENFORCEMENT", "Enforcement of the approved policy"),
    ("APPEAL_UPHELD", "Appeal upheld"),
    ("APPEAL_OVERTURNED", "Appeal changed the earlier decision"),
    ("USER_REQUEST", "Affected account requested this action or export"),
)
REASON_CODES = frozenset(code for code, _ in REASONS)
MAX_SUBJECT_REFERENCES = 50
REFERENCE = re.compile(r"^(?:[0-9]{1,20}|[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})$")
IDENTIFIER = re.compile(r"^[A-Za-z][A-Za-z0-9_.:-]{0,159}$")
STATE = re.compile(r"^[A-Za-z][A-Za-z0-9_-]{0,63}$")
FIELD = re.compile(r"^[a-z][a-z0-9_]{0,79}$")

# Values, not merely field names, are constrained. No generic model serialization
# is permitted: an added secret/ID field cannot silently enter permanent history.
BOOL_FIELDS = frozenset({
    "is_active", "is_staff", "is_superuser", "deleted", "verified",
    "gov_id_verified", "ahpra_verified", "submitted_for_verification",
    "referee1_confirmed", "referee2_confirmed", "abn_verified",
    "needs_attention", "reviewed", "evidence_present", "reconciliation_required",
    "provider_confirmed", "warning_active", "restriction_active", "permanent",
    "accepted", "session_revoked", "membership_linked",
    "ahpra_proof_verified", "hours_proof_verified", "certificate_verified",
    "university_id_verified", "cpr_certificate_verified", "s8_certificate_verified",
    "dispensary_qualification_verified",
})
INTEGER_FIELDS = frozenset({
    "amount_cents", "refunded_cents", "credit_cents", "reservation_count",
    "qualifying_incidents", "record_count", "pending_booking_count",
    "closed_interests", "closed_offers",
})
STATE_FIELDS = frozenset({"state", "status", "role", "check_status", "check_outcome",
                          "verification_method", "ahpra_state", "decision", "document", "currency"})
AUTHORITY_REFERENCE_FIELDS = frozenset({"grant_holder_reference", "organization_reference"})
FOUNDATION_REFERENCE_FIELDS = frozenset({"owner_reference"})
MAX_AUTHORITY_PHARMACIES = 1000

ENUM_FIELDS = {
    "foundation_kind": frozenset({"ORGANIZATION", "PHARMACY", "CHAIN"}),
    "marketplace_review_state": frozenset({"UNREVIEWED", "APPROVED", "REJECTED", "REVOKED"}),
    "grant_kind": frozenset({"ORGANIZATION_MEMBERSHIP", "PHARMACY_ADMIN"}),
    "scope_kind": frozenset({"ORGANIZATION", "SELECTED_PHARMACIES", "PHARMACY"}),
    "admin_level": frozenset({"OWNER", "MANAGER", "ROSTER_MANAGER", "COMMUNICATION_MANAGER"}),
    "staff_role": frozenset({"UNSPECIFIED", "OTHER", "PHARMACIST", "INTERN", "TECHNICIAN", "ASSISTANT", "STUDENT"}),
    "fee_state": frozenset({"assessed", "waived", "review"}),
    "incident_state": frozenset({"none", "pending", "counted", "waived"}),
    "platform_remedy": frozenset({"not_requested", "choice_required", "repost_credit", "refund_pending",
                                  "refund_review", "refund_confirmed", "refund_submitted", "no_show_pending",
                                  "no_show_repost", "no_show_review", "pills_review", "pills_returned",
                                  "repost_pills", "repost_completed", "repost_review"}),
}
DATE_FIELDS = frozenset({"expires_at", "scheduled_for", "cancelled_at", "response_due_at",
                         "appeal_until", "support_due_at", "resolved_at",
                         "support_first_review_opened_at", "support_first_review_due_at", "support_first_reviewed_at",
                         "appeal_response_due_at", "appeal_responded_at"})
CATEGORIES = frozenset({"account", "verification", "payment", "sanction", "terms", "export", "authority", "foundation"})


def validated_reason(value):
    if value not in REASON_CODES:
        raise ValidationError("Choose the reason for this administration action.")
    return value


def safe_snapshot(value):
    if not isinstance(value, dict):
        raise ValidationError("Administration facts must be a bounded object.")
    result = {}
    for key, item in value.items():
        valid = (
            key in BOOL_FIELDS and type(item) is bool
            or key in INTEGER_FIELDS and type(item) is int and 0 <= item <= 10**15
            or key in STATE_FIELDS and (item is None or isinstance(item, str) and STATE.fullmatch(item))
            or key in ENUM_FIELDS and isinstance(item, str) and item in ENUM_FIELDS[key]
            or key == "version" and isinstance(item, str) and re.fullmatch(r"[0-9][0-9A-Za-z_.-]{0,63}", item)
            or key in {"content_sha256", "region_scope_sha256"} and isinstance(item, str) and re.fullmatch(r"[0-9a-f]{64}", item)
        )
        if key in AUTHORITY_REFERENCE_FIELDS:
            valid = isinstance(item, str) and item.isascii() and item.isdecimal() and 0 < len(item) <= 20 and int(item) > 0
        elif key in FOUNDATION_REFERENCE_FIELDS:
            valid = item is None or isinstance(item, str) and item.isascii() and item.isdecimal() and 0 < len(item) <= 20 and int(item) > 0
        elif key == "pharmacy_references":
            valid = (isinstance(item, list) and len(item) <= MAX_AUTHORITY_PHARMACIES
                     and all(isinstance(ref, str) and ref.isascii() and ref.isdecimal()
                             and 0 < len(ref) <= 20 and int(ref) > 0 for ref in item)
                     and item == sorted(set(item), key=int))
        if key in DATE_FIELDS:
            if item is None:
                valid = True
            elif isinstance(item, str):
                try:
                    parsed = datetime.fromisoformat(item.replace("Z", "+00:00"))
                    valid = parsed.utcoffset() is not None and len(item) <= 40
                except ValueError:
                    valid = False
        if not valid:
            raise ValidationError("An administration fact is not approved for permanent history.")
        result[key] = item
    return result


def record_domain_action(*, actor, category, operation, reason_code, target_type,
                         target_reference, subject_references, before, after,
                         changed_fields=(), event_key=None, using="default"):
    """Call inside the same DB transaction as the authorized canonical action.

    This is an evidence writer only. It cannot authorize or execute a refund,
    sanction, identity change or deletion. The caller retains domain permission
    and lock ordering. A repeated event key must describe exactly the same event.
    """
    if not connections[using].in_atomic_block:
        raise RuntimeError("Administration evidence must commit with its domain action.")
    if not actor or not actor.is_active or not actor.is_staff:
        raise PermissionDenied("An active platform administrator is required.")
    actor_reference = str(actor.pk)
    target_reference = str(target_reference)
    subjects = sorted(set(str(value) for value in subject_references))
    fields = sorted(set(changed_fields))
    key = event_key or "admin:" + uuid.uuid4().hex
    if (category not in CATEGORIES or not IDENTIFIER.fullmatch(operation) or len(operation) > 80
            or not IDENTIFIER.fullmatch(target_type) or len(target_type) > 100
            or not REFERENCE.fullmatch(target_reference) or not REFERENCE.fullmatch(actor_reference)
            or len(subjects) > MAX_SUBJECT_REFERENCES or any(not value.isdecimal() or len(value) > 20 for value in subjects)
            or len(fields) > 100 or any(not isinstance(name, str) or not FIELD.fullmatch(name) for name in fields)
            or not (IDENTIFIER.fullmatch(key) or REFERENCE.fullmatch(key))):
        raise ValidationError("Administration identifiers are invalid.")
    before, after = safe_snapshot(before), safe_snapshot(after)
    if category not in {"authority", "foundation"} and any(
            key in snapshot for snapshot in (before, after)
            for key in (*AUTHORITY_REFERENCE_FIELDS, *FOUNDATION_REFERENCE_FIELDS, "pharmacy_references", "region_scope_sha256")):
        raise ValidationError("Ownership and authority references require a scoped event.")
    if category != "foundation" and any(key in snapshot for snapshot in (before, after)
            for key in ("foundation_kind", "owner_reference", "marketplace_review_state")):
        raise ValidationError("Foundation facts require a scoped foundation event.")
    if category == "foundation" and any(key in snapshot for snapshot in (before, after)
            for key in ("grant_kind", "grant_holder_reference", "region_scope_sha256")):
        raise ValidationError("Foundation facts cannot represent an administration grant.")
    facts = dict(actor_reference=actor_reference, category=category, operation=operation,
                 reason_code=validated_reason(reason_code), target_type=target_type,
                 target_reference=target_reference, subject_references=subjects,
                 before=before, after=after, changed_fields=fields)
    row, created = DomainAction.objects.using(using).get_or_create(event_key=key, defaults=facts)
    if not created and any(getattr(row, field) != value for field, value in facts.items()):
        raise ValidationError("This administration event has already been recorded with different facts.")
    return row


def public_action(row, *, subject_reference=None):
    """Affected-account export excludes internal actor and other subject IDs."""
    before, after = row.before, row.after
    if row.category == "authority":
        # A reassigned grant concerns both holders. Each account may receive
        # only its own former/new scope, never the other holder's identity or
        # private pharmacy scope. Missing recipient context must fail closed.
        subject = str(subject_reference) if subject_reference is not None else None
        if subject is None or subject not in row.subject_references:
            raise ValidationError("Choose an affected account for this authority history.")
        def own_scope(snapshot):
            if snapshot.get("grant_holder_reference") != subject:
                return {}
            return {key: value for key, value in snapshot.items() if key != "grant_holder_reference"}
        before, after = own_scope(before), own_scope(after)
    elif row.category == "foundation":
        subject = str(subject_reference) if subject_reference is not None else None
        if subject is None or subject not in row.subject_references:
            raise ValidationError("Choose an affected owner for this foundation history.")
        def own_foundation(snapshot):
            if snapshot.get("owner_reference") != subject:
                return {}
            return {key: value for key, value in snapshot.items() if key != "owner_reference"}
        before, after = own_foundation(before), own_foundation(after)
    reference = row.event_key if REFERENCE.fullmatch(row.event_key) else str(row.pk)
    actor = ("pharmacy_owner" if row.category == "foundation" and row.operation in {"claim_accept", "claim_reject"}
             else "platform_support")
    return {"reference": reference, "occurred_at": row.occurred_at.isoformat(),
            "actor": actor, "operation": row.operation,
            "reason_code": row.reason_code, "before": before, "after": after,
            "changed_fields": row.changed_fields}
