"""Versioned legal documents and explicit, account-bound agreement evidence.

The shared manifest contains the existing published wording. New wording must
be added as a new version; historical versions and agreement snapshots remain.
"""
import hashlib
import json
import os
from pathlib import Path

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from rest_framework.exceptions import ValidationError

from users.models import LegalAgreement


def legal_manifest():
    path = Path(os.environ.get("LEGAL_DOCUMENTS_PATH") or (
        Path(settings.BASE_DIR).parent / "shared-core/src/domains/auth/legalDocuments.json"
    ))
    return json.loads(path.read_text(encoding="utf-8"))


def current_legal_versions():
    return {key: item["current"] for key, item in legal_manifest().items()}


def document_digest(document):
    content = json.dumps(document, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


def validate_legal_versions(value):
    if not isinstance(value, dict) or value != current_legal_versions():
        raise ValidationError({"legal_versions": [
            "The legal documents have changed or their versions are missing. "
            "Reload and review the Terms of Service and Privacy Policy before agreeing."
        ]})
    return value


@transaction.atomic
def record_legal_agreements(*, user, versions, source):
    # Serialize explicit acceptance and retries for this authenticated account.
    user = get_user_model().objects.select_for_update().get(pk=user.pk)
    validate_legal_versions(versions)
    manifest = legal_manifest()
    records = []
    for key, version in versions.items():
        document = manifest[key]["versions"][version]
        digest = document_digest(document)
        record, _ = LegalAgreement.objects.get_or_create(
            user=user, document=key, version=version,
            defaults={"content_sha256": digest, "document_snapshot": document, "source": source},
        )
        if record.content_sha256 != digest:
            raise ValidationError({"legal_versions": [
                "This legal document version is unavailable. Please contact support."
            ]})
        records.append(record)
    # Keep the legacy fields for existing account/OTP contracts. They are not
    # used to manufacture version evidence for accounts created before this flow.
    if not user.accepted_terms:
        user.accepted_terms = True
        user.accepted_terms_at = records[0].accepted_at
        user.save(update_fields=["accepted_terms", "accepted_terms_at"])
    return records


def agreement_status(user):
    manifest = legal_manifest()
    current = {key: item["current"] for key, item in manifest.items()}
    records = list(LegalAgreement.objects.filter(user=user).order_by("accepted_at", "id"))
    for row in records:
        if current.get(row.document) == row.version and row.content_sha256 != document_digest(
            manifest[row.document]["versions"][row.version]
        ):
            raise ValidationError({"legal_versions": [
                "This legal document version is unavailable. Please contact support."
            ]})
    accepted = {(row.document, row.version) for row in records}
    return {
        "current_versions": current,
        "requires_acceptance": any((key, version) not in accepted for key, version in current.items()),
        "agreements": [{
            "document": row.document, "version": row.version,
            "content_sha256": row.content_sha256, "accepted_at": row.accepted_at,
        } for row in records],
    }
