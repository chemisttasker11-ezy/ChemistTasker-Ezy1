"""Pharmacy profile validation and attributed marketplace review."""
import re

from rest_framework import serializers
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from infrastructure.serializer_values import json_list
from onboarding.services.skill_identity import canonical_skill, normalize_skills, registry


def public_pharmacy_context(detail):
    """Registry-backed work context for an anonymous pharmacy, never legacy free text."""
    context = {}
    if 'services' in detail:
        allowed = set(registry().get('pharmacy_profile', {}).get('service_codes', []))
        services = []
        for value in _public_context_values(detail['services']):
            code = canonical_skill(value)
            if code in allowed and code not in services:
                services.append(code)
        context['services'] = services
    if 'software' in detail:
        context['software'] = normalize_skills(
            _public_context_values(detail['software']), matchable_only=True, software_only=True,
        )
    return context


def _public_context_values(value):
    # Older rows may contain JSON-encoded arrays, free text or mixed JSON values.
    # A read must keep recognized codes without publishing or echoing those values.
    try:
        values = json_list(value, 'Pharmacy context')
    except serializers.ValidationError:
        return []
    return [item for item in values if isinstance(item, str)]


def normalized_business_number(value):
    return "".join(character for character in (value or "") if character.isdigit())


def normalized_state(value):
    aliases = {
        "NEW SOUTH WALES": "NSW", "QUEENSLAND": "QLD", "VICTORIA": "VIC", "TASMANIA": "TAS",
        "SOUTH AUSTRALIA": "SA", "WESTERN AUSTRALIA": "WA", "NORTHERN TERRITORY": "NT",
        "AUSTRALIAN CAPITAL TERRITORY": "ACT",
    }
    state = " ".join((value or "").split()).upper()
    return aliases.get(state, state)


def reset_business_number_verification(pharmacy):
    values = {
        "abn_verified": False, "abn_entity_confirmed": False, "abn_entity_name": None,
        "abn_entity_type": None, "abn_status": None, "abn_gst_registered": None,
        "abn_gst_from": None, "abn_gst_to": None, "abn_last_checked": None,
        "abn_verification_note": "",
    }
    for field, value in values.items():
        setattr(pharmacy, field, value)
    return tuple(values)


def _reviewed_value(field, value):
    value = (value or "").strip()
    if field == "abn":
        return normalized_business_number(value)
    if field == "state":
        return normalized_state(value)
    if field == "email":
        local, separator, domain = value.rpartition("@")
        return f"{local}{separator}{domain.casefold()}" if separator else value
    if field == "marketplace_business_phone":
        number = re.sub(r"[\s().-]", "", value.casefold())
        # A domestic trunk zero and the Australian international prefix
        # are alternatives, not a different contact.
        if re.fullmatch(r"\+61[2-478]\d{8}", number):
            return "0" + number[3:]
        return number
    return " ".join(value.split()).casefold()


def marketplace_review_inputs_changed(pharmacy, data):
    # No fuzzy address matching: changing a suite or street number can be a
    # different premises. Ignore only formatting that retains the same data.
    fields = ("abn", "name", "street_address", "suburb", "state", "postcode",
              "email", "marketplace_business_phone", "marketplace_approval_number")
    return any(_reviewed_value(field, data[field]) != _reviewed_value(field, getattr(pharmacy, field))
               for field in fields if field in data)


def mark_marketplace_rereview_required(pharmacy):
    """Called under the Pharmacy lock before saving an approved site's change."""
    if not pharmacy.verified or pharmacy.marketplace_rereview_required_at:
        return False
    pharmacy.marketplace_rereview_required_at = timezone.now()
    if pharmacy.owner_id:
        from notifications.services import notify_users

        recipient = pharmacy.owner.user_id
        transaction.on_commit(
            lambda: notify_users([recipient], title="Marketplace review required",
                body="Your pharmacy details changed. New marketplace trading is paused until a reviewer checks them."),
            robust=True,
        )
    return True


def validate_marketplace_review(pharmacy, data):
    status = data.get("marketplace_review_status")
    if status in {"REJECTED", "REVOKED"} and not (data.get("marketplace_review_note") or "").strip():
        raise ValidationError("Enter the reason the pharmacy's marketplace access was refused or withdrawn.")
    if status != "APPROVED":
        return
    owner = data.get("owner", pharmacy.owner)
    required = {
        "confirmed business number": pharmacy.abn_verified and len(normalized_business_number(pharmacy.abn)) == 11
            and normalized_business_number(data.get("abn", pharmacy.abn)) == normalized_business_number(pharmacy.abn),
        "verified owner identity": owner and owner.gov_id_verified,
        "trading name": (data.get("name", pharmacy.name) or "").strip(),
        "pharmacy approval number": (data.get("marketplace_approval_number") or "").strip(),
        "business phone": (data.get("marketplace_business_phone") or "").strip(),
        "business email": data.get("email", pharmacy.email),
        "pharmacy address": all((data.get(field, getattr(pharmacy, field)) or "").strip()
                                for field in ("street_address", "suburb", "state", "postcode")),
    }
    missing = [label for label, found in required.items() if not found]
    if missing:
        raise ValidationError(f"Check these details before approving marketplace access: {', '.join(missing)}.")


def record_marketplace_review(pharmacy, reviewer):
    pharmacy.verified = pharmacy.marketplace_review_status == "APPROVED"
    pharmacy.marketplace_rereview_required_at = None
    pharmacy.marketplace_reviewed_by = reviewer
    pharmacy.marketplace_reviewed_at = timezone.now()
    if not pharmacy.owner_id:
        return

    from notifications.services import notify_users

    decision = pharmacy.get_marketplace_review_status_display().lower()
    name = reviewer.get_full_name().strip() or "A marketplace reviewer"
    note = pharmacy.marketplace_review_note.strip()
    body = f"{name} marked marketplace trading for {pharmacy.name} as {decision}."
    if note:
        body = f"{body} {note}"
    transaction.on_commit(
        lambda: notify_users([pharmacy.owner.user_id], title="Marketplace review decision", body=body),
        robust=True,
    )


def validate_services(value):
    allowed = set(registry().get("pharmacy_profile", {}).get("service_codes", []))
    result = []
    for raw in json_list(value, "Services"):
        code = canonical_skill(raw) if isinstance(raw, str) else None
        if code not in allowed:
            raise serializers.ValidationError(f"Unknown pharmacy service: {raw}.")
        if code not in result:
            result.append(code)
    return result


def validate_script_band(value):
    if value in (None, ""):
        return ""
    if value not in {band["code"] for band in registry().get("pharmacy_profile", {}).get("script_volume_bands", [])}:
        raise serializers.ValidationError("Choose a listed script volume.")
    return value


def validate_software(value):
    """Known software IDs, at most one product per pharmacy category."""
    value = json_list(value, "Software")
    codes = normalize_skills(value, strict=True, matchable_only=True, software_only=True)
    subgroup = {skill["code"]: skill.get("subgroup") for skill in registry()["skills"]}
    seen = {}
    for code in codes:
        category = subgroup.get(code)
        if category in seen:
            raise serializers.ValidationError(f"Choose one {category.lower()} option, not {seen[category]} and {code}.")
        seen[category] = code
    return codes
