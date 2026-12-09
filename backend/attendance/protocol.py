"""Versioned canonical protocol for signed, offline kiosk attendance events."""

import base64
import hashlib
import json
import uuid
from datetime import timedelta

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from attendance.credentials import find_kiosk_pin_membership, worker_pin_generation
from attendance.transitions import clock_in, clock_out, end_break, start_break
from attendance.eligibility import _find_matching_assignment
from attendance.models import AttendanceEvent, KioskAttendanceEvent, KioskDevice
from attendance.public_rejections import OFFLINE_RECORDING_FAILURE, public_offline_rejection_reason


PROTOCOL_VERSION = 1
SIGNED_EVENT_FIELDS = (
    "protocol_version",
    "event_id",
    "device_id",
    "device_seq",
    "employee_id",
    "shift_id",
    "event_type",
    "device_timestamp",
    "trusted_time_estimate",
    "monotonic_elapsed_ms",
    "boot_session_id",
    "previous_event_hash",
)


def canonical_event_payload(event):
    """Return the exact object hashed and signed by every kiosk client."""
    payload = {field: event.get(field) for field in SIGNED_EVENT_FIELDS}
    # Optional v1 extension: omitted on old events, preserving their exact hash.
    for field in ("break_kind", "credential_generation"):
        if field in event:
            payload[field] = event[field]
    return payload


def canonical_json_bytes(payload):
    return json.dumps(
        payload,
        ensure_ascii=False,
        allow_nan=False,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")


def calculate_event_hash(payload):
    return hashlib.sha256(canonical_json_bytes(payload)).hexdigest()


def _decode_public_key(encoded_key):
    try:
        key_bytes = base64.b64decode(encoded_key, validate=True)
        if len(key_bytes) != 32:
            raise ValueError
        return Ed25519PublicKey.from_public_bytes(key_bytes)
    except (TypeError, ValueError) as exc:
        raise ValidationError("Kiosk signing public key is invalid.") from exc


def _verify_signature(device, event_hash, encoded_signature):
    if not device.public_signing_key:
        raise ValidationError("Kiosk has no registered signing key.")
    try:
        signature = base64.b64decode(encoded_signature, validate=True)
        _decode_public_key(device.public_signing_key).verify(
            signature,
            event_hash.encode("ascii"),
        )
    except (TypeError, ValueError, InvalidSignature) as exc:
        raise ValidationError("Event signature is invalid.") from exc


def _parse_aware_datetime(value, field_name, *, required=True):
    if value in (None, "") and not required:
        return None
    parsed = parse_datetime(str(value)) if value else None
    if parsed is None or timezone.is_naive(parsed):
        raise ValidationError(f"{field_name} must be an ISO-8601 timestamp with an offset.")
    return parsed


def _integrity_flags(device, sequence, event_hash, previous_hash, device_time, trusted_time, monotonic_ms, boot_id):
    flags = []
    previous = KioskAttendanceEvent.objects.filter(
        device=device,
        device_sequence=sequence - 1,
    ).first()

    if sequence > 1 and previous is None:
        flags.append("SEQUENCE_GAP")
    elif previous and previous.event_hash != previous_hash:
        flags.append("HASH_CHAIN_MISMATCH")
    elif sequence == 1 and previous_hash:
        flags.append("UNEXPECTED_INITIAL_HASH")

    if previous:
        if device_time < previous.device_timestamp:
            flags.append("CLOCK_MOVED_BACKWARDS")
        if previous.boot_session_id == boot_id and monotonic_ms <= previous.monotonic_elapsed_ms:
            flags.append("MONOTONIC_ROLLBACK")

    if trusted_time is None:
        flags.append("MISSING_TRUSTED_TIME")
    elif abs(device_time - trusted_time) > timedelta(minutes=5):
        flags.append("CLOCK_ANCHOR_DRIFT")

    if abs(timezone.now() - device_time) > timedelta(days=7):
        flags.append("SERVER_TIME_DRIFT")

    return flags


def _apply_business_event(device, employee, event_type, occurred_at, shift_id, *, break_kind=""):
    if event_type == AttendanceEvent.EventType.CLOCK_IN:
        assignment_id = None
        if shift_id is not None:
            assignment = _find_matching_assignment(
                employee,
                device.pharmacy,
                occurred_at,
                shift_id=shift_id,
            )
            if assignment is None:
                raise ValidationError(
                    "Shift must resolve to exactly one assignment for this worker and event time."
                )
            assignment_id = assignment.id
        _, event = clock_in(
            employee,
            device.pharmacy,
            kiosk_device=device,
            verified_kiosk_event=True,
            occurred_at=occurred_at,
            assignment_id=assignment_id,
        )
        return event
    if event_type == AttendanceEvent.EventType.CLOCK_OUT:
        _, event = clock_out(
            employee,
            kiosk_device=device,
            verified_kiosk_event=True,
            occurred_at=occurred_at,
        )
        return event
    if event_type == AttendanceEvent.EventType.BREAK_START:
        return start_break(
            employee,
            source=AttendanceEvent.Source.OFFLINE_KIOSK,
            device=device,
            occurred_at=occurred_at,
            break_kind=break_kind,
        )
    if event_type == AttendanceEvent.EventType.BREAK_END:
        return end_break(
            employee,
            source=AttendanceEvent.Source.OFFLINE_KIOSK,
            device=device,
            occurred_at=occurred_at,
        )
    raise ValidationError("Unsupported attendance event type.")


def _advance_contiguous_ack(device):
    next_sequence = device.last_contiguous_sequence + 1
    previous_hash = device.last_event_hash
    while True:
        event = KioskAttendanceEvent.objects.filter(
            device=device,
            device_sequence=next_sequence,
        ).first()
        if event is None or event.previous_event_hash != previous_hash:
            break
        previous_hash = event.event_hash
        device.last_contiguous_sequence = next_sequence
        next_sequence += 1
    device.last_event_hash = previous_hash


def ingest_offline_event(device, raw_event):
    """Verify, retain and apply one device event. Safe to call repeatedly."""
    if not isinstance(raw_event, dict):
        raise ValidationError("Each event must be an object.")
    payload = canonical_event_payload(raw_event)
    try:
        event_uuid = uuid.UUID(str(payload["event_id"]))
        sequence = int(payload["device_seq"])
        employee_id = int(payload["employee_id"])
        monotonic_ms = int(payload["monotonic_elapsed_ms"])
    except (TypeError, ValueError, KeyError) as exc:
        raise ValidationError("Event identifiers and sequence values are invalid.") from exc

    if payload["protocol_version"] != PROTOCOL_VERSION or sequence < 1 or monotonic_ms < 0:
        raise ValidationError("Unsupported protocol version or invalid device sequence.")
    if str(payload["device_id"]).lower() != str(device.installation_id).lower():
        raise ValidationError("Event was signed for a different kiosk device.")

    event_hash = calculate_event_hash(payload)
    if raw_event.get("event_hash") != event_hash:
        raise ValidationError("Event hash does not match its canonical payload.")
    _verify_signature(device, event_hash, raw_event.get("signature", ""))
    if "break_kind" in payload and (payload["event_type"] != "BREAK_START"
            or payload["break_kind"] not in ("PAID", "UNPAID")):
        raise ValidationError("A signed break kind must be PAID or UNPAID on BREAK_START.")

    existing = KioskAttendanceEvent.objects.filter(event_id=event_uuid).first()
    if existing:
        if existing.device_id != device.id:
            raise ValidationError("Event identifier is already owned by another kiosk.")
        if (
            existing.device_sequence != sequence
            or existing.event_hash != event_hash
            or existing.canonical_payload != payload
        ):
            raise ValidationError("Event identifier conflicts with different signed content.")
        return existing, "already_received"

    sequence_event = KioskAttendanceEvent.objects.filter(device=device, device_sequence=sequence).first()
    if sequence_event:
        raise ValidationError("Device sequence is already occupied by another event.")

    device_time = _parse_aware_datetime(payload["device_timestamp"], "device_timestamp")
    trusted_time = _parse_aware_datetime(
        payload["trusted_time_estimate"],
        "trusted_time_estimate",
        required=False,
    )
    event_type = payload["event_type"]
    if event_type not in AttendanceEvent.EventType.values:
        raise ValidationError("Unsupported attendance event type.")

    User = get_user_model()
    employee = User.objects.filter(pk=employee_id).first()

    flags = _integrity_flags(
        device,
        sequence,
        event_hash,
        str(payload["previous_event_hash"] or ""),
        device_time,
        trusted_time,
        monotonic_ms,
        str(payload["boot_session_id"] or ""),
    )
    if device.revoked_at or not device.is_active:
        flags.append("DEVICE_REVOKED_DRAIN")
    stale_at_punch = False
    if employee is not None:
        pin_membership = find_kiosk_pin_membership(device, Q(user=employee))
        if pin_membership is None and find_kiosk_pin_membership(device, Q(user=employee), require_pin=False) is None:
            flags.append("PIN_MEMBERSHIP_INELIGIBLE")
        elif "credential_generation" not in payload:
            flags.append("PIN_GENERATION_MISSING")
        else:
            pin = pin_membership.worker_pin if pin_membership else None
            if (pin is None or not pin.is_enabled or not pin.has_usable_pin
                    or payload["credential_generation"] != worker_pin_generation(pin)):
                flags.append("PIN_GENERATION_STALE")
                # Older captures need review: the row tracks its latest write, not every reset.
                stale_at_punch = pin is None or device_time >= pin.updated_at
    attendance_event = None
    rejection_reason = (
        "Device was revoked; signed attendance evidence was retained for manager review."
        if "DEVICE_REVOKED_DRAIN" in flags
        else ""
    )
    processing_status = (
        KioskAttendanceEvent.ProcessingStatus.NEEDS_REVIEW
        if flags
        else KioskAttendanceEvent.ProcessingStatus.ACCEPTED
    )

    if employee is None:
        processing_status = KioskAttendanceEvent.ProcessingStatus.REJECTED
        rejection_reason = "Employee could not be resolved."
    elif not employee.is_active:
        processing_status = KioskAttendanceEvent.ProcessingStatus.REJECTED
        rejection_reason = "Employee is inactive."
    elif stale_at_punch and "DEVICE_REVOKED_DRAIN" not in flags:
        processing_status = KioskAttendanceEvent.ProcessingStatus.REJECTED
        rejection_reason = OFFLINE_RECORDING_FAILURE

    # Every integrity flag requires a manager decision.  Never apply a live
    # event while the signed evidence is marked NEEDS_REVIEW, including a
    # missing trusted clock or monotonic rollback.
    if employee is not None and employee.is_active and processing_status == KioskAttendanceEvent.ProcessingStatus.ACCEPTED:
        try:
            with transaction.atomic():
                attendance_event = _apply_business_event(
                    device,
                    employee,
                    event_type,
                    device_time,
                    payload["shift_id"],
                    **({"break_kind": payload["break_kind"]} if "break_kind" in payload else {}),
                )
        except ValidationError as exc:
            processing_status = KioskAttendanceEvent.ProcessingStatus.REJECTED
            rejection_reason = "; ".join(getattr(exc, "messages", [])) or str(exc)
        except IntegrityError:
            processing_status = KioskAttendanceEvent.ProcessingStatus.REJECTED
            rejection_reason = OFFLINE_RECORDING_FAILURE

    stored = KioskAttendanceEvent.objects.create(
        event_id=event_uuid,
        device=device,
        device_sequence=sequence,
        employee=employee,
        submitted_employee_id=employee_id,
        shift_id=payload["shift_id"],
        event_type=event_type,
        device_timestamp=device_time,
        trusted_time_estimate=trusted_time,
        monotonic_elapsed_ms=monotonic_ms,
        boot_session_id=str(payload["boot_session_id"] or ""),
        previous_event_hash=str(payload["previous_event_hash"] or ""),
        event_hash=event_hash,
        device_signature=raw_event["signature"],
        canonical_payload=payload,
        integrity_flags=flags,
        processing_status=processing_status,
        rejection_reason=rejection_reason,
        attendance_event=attendance_event,
    )
    return stored, (
        "accepted"
        if processing_status == KioskAttendanceEvent.ProcessingStatus.ACCEPTED
        else "needs_review"
        if processing_status == KioskAttendanceEvent.ProcessingStatus.NEEDS_REVIEW
        else "rejected"
    )


@transaction.atomic
def sync_offline_batch(device, events, *, app_version=""):
    if not isinstance(events, list) or not events:
        raise ValidationError("events must be a non-empty list.")
    if len(events) > 100:
        raise ValidationError("A sync batch may contain at most 100 events.")

    # NO KEY UPDATE of the device row only: online kiosk events (FK KEY SHARE on device) and the
    # joined pharmacy (FK KEY SHARE from new sessions) must not wait on a sync batch.
    device = (
        KioskDevice.objects.select_for_update(no_key=True, of=("self",))
        .select_related("pharmacy").get(pk=device.pk)
    )
    if device.client_kind != "NATIVE_OFFLINE":
        raise ValidationError("This device is not authorized for offline attendance sync.")

    results = []
    for raw_event in events:
        try:
            stored, result = ingest_offline_event(device, raw_event)
            results.append({
                "event_id": str(stored.event_id),
                "device_seq": stored.device_sequence,
                "event_hash": stored.event_hash,
                "result": result,
                "integrity_flags": stored.integrity_flags,
                "reason": public_offline_rejection_reason(stored.rejection_reason),
            })
        except ValidationError as exc:
            raw_summary = raw_event if isinstance(raw_event, dict) else {}
            results.append({
                "event_id": str(raw_summary.get("event_id", "")),
                "device_seq": raw_summary.get("device_seq"),
                "event_hash": raw_summary.get("event_hash"),
                "result": "rejected",
                "integrity_flags": [],
                "reason": "; ".join(exc.messages),
            })

    _advance_contiguous_ack(device)
    now = timezone.now()
    device.last_seen_at = now
    device.last_sync_at = now
    if app_version:
        device.app_version = str(app_version)[:40]
    device.save(update_fields=[
        "last_contiguous_sequence",
        "last_event_hash",
        "last_seen_at",
        "last_sync_at",
        "app_version",
    ])
    return {
        "device_id": str(device.installation_id),
        "acknowledged_through": device.last_contiguous_sequence,
        "results": results,
        "server_time": now.isoformat(),
    }
