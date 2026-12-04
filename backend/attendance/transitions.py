"""Attendance transitions engine for clock-in, in-app breaks, and clock-out.

Enforces transactional integrity, server-authoritative timestamps, and immutable
event tracking:
1. Clock-in:
   - Evaluates eligibility via `resolve_attendance_eligibility`.
   - Validates presence via signed QR, kiosk PIN, or a server-verified optional location proof.
   - Enforces the one-open-session-per-worker database invariant with 30s duplicate idempotency.
   - Spawns `ProvisionalAttendance` records for unrostered local or cross-site cover.
2. In-app Breaks:
   - Validates sequential break flow (`BREAK_START` -> `BREAK_END`).
   - Prevents starting a break while already on break or when clocked out.
3. Clock-out:
   - Resolves the open session established at clock-in regardless of subsequent
     roster or membership changes.
   - Auto-ends active breaks before recording `CLOCK_OUT`.
   - Closes session by stamping `ended_at = now`.
"""

from datetime import timedelta
from typing import Optional, Tuple

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from attendance.credentials import verify_kiosk_worker_pin, verify_signed_pharmacy_qr
from attendance.eligibility import resolve_attendance_eligibility
from attendance.location_presence import VerifiedLocationPresence
from organizations.models import Pharmacy
from attendance.models import AttendanceEvent, AttendanceSession, KioskDevice, ProvisionalAttendance
from django.contrib.auth import get_user_model

User = get_user_model()


class ConfirmOppositeActionRequired(Exception):
    def __init__(self, *, last_action: str, pending_action: str, last_action_at, message: str,
                 observed_session_id=None):
        self.code = "CONFIRM_OPPOSITE_ACTION"
        # The session the prompt was computed from; a confirmation must echo it (stale-intent check).
        self.observed_session_id = observed_session_id
        self.last_action = last_action
        self.pending_action = pending_action
        self.last_action_at = last_action_at
        self.message = message
        super().__init__(message)

    def to_dict(self):
        last_action_at_str = (
            self.last_action_at.isoformat()
            if hasattr(self.last_action_at, "isoformat")
            else str(self.last_action_at)
        )
        return {
            "code": self.code,
            "last_action": self.last_action,
            "last_action_at": last_action_at_str,
            "pending_action": self.pending_action,
            "observed_session_id": self.observed_session_id,
            "message": self.message,
        }


def _last_closed_id(user, pharmacy):
    return (AttendanceSession.objects.filter(user=user, pharmacy=pharmacy, ended_at__isnull=False)
            .order_by("-ended_at").values_list("id", flat=True).first())


class StaleConfirmation(Exception):
    """The confirmed session is no longer the worker's open session (e.g. verified sync changed it)."""


class ClockOutNoteConflict(Exception):
    """A completed clock-out cannot be replayed with different explanatory evidence."""


def _lock_online_worker(user):
    """Serialize a worker's online clock actions; always the first lock, before any session.

    NO KEY UPDATE so verified sync/review (device -> session -> KEY SHARE on User via FKs) never wait on it.
    """
    User.objects.select_for_update(no_key=True).get(pk=user.pk)


def check_clock_in_double_guard(
    user,
    pharmacy: Pharmacy,
    occurred_at=None,
    confirm_opposite: bool = False,
):
    if confirm_opposite is True:
        return
    now = occurred_at or timezone.now()
    last_closed_session = (
        AttendanceSession.objects.filter(
            user=user,
            pharmacy=pharmacy,
            ended_at__isnull=False,
        )
        .order_by("-ended_at")
        .first()
    )
    if (
        last_closed_session is not None
        and last_closed_session.ended_at is not None
        and timedelta(0) <= (now - last_closed_session.ended_at) <= timedelta(seconds=60)
    ):
        raise ConfirmOppositeActionRequired(
            last_action="CLOCK_OUT",
            pending_action="CLOCK_IN",
            last_action_at=last_closed_session.ended_at,
            message="You just clocked out. Clock in now?",
            observed_session_id=last_closed_session.id,
        )


def clock_in(
    user,
    pharmacy: Pharmacy,
    *,
    signed_qr_token: Optional[str] = None,
    kiosk_device: Optional[KioskDevice] = None,
    raw_pin: Optional[str] = None,
    user_identifier: Optional[str] = None,
    ip_address: Optional[str] = None,
    verified_kiosk_event: bool = False,
    occurred_at=None,
    assignment_id: Optional[int] = None,
    request_id=None,
    confirm_opposite: bool = False,
    expected_closed_session_id=None,
    location_presence: Optional[VerifiedLocationPresence] = None,
) -> Tuple[AttendanceSession, AttendanceEvent]:
    """
    Clock in a worker at a pharmacy transactionally.
    Returns (AttendanceSession, AttendanceEvent).
    """
    if user is None or pharmacy is None:
        raise ValidationError("Both user and pharmacy are required to clock in.")

    now = occurred_at or timezone.now()

    with transaction.atomic():
        if not verified_kiosk_event:
            _lock_online_worker(user)

        # Check existing open session across all pharmacies
        existing_session = (
            AttendanceSession.objects.select_for_update()
            .filter(user=user, ended_at__isnull=True)
            .first()
        )

        if expected_closed_session_id is not None and (
                existing_session is not None or _last_closed_id(user, pharmacy) != expected_closed_session_id):
            # Re-checked after the locked open-session read: verified sync does not take the worker lock.
            raise StaleConfirmation()

        if existing_session is not None:
            # Idempotent retry: if exact same pharmacy clocked in within 30 seconds, return existing
            if (
                existing_session.pharmacy_id == pharmacy.id
                and timedelta(0) <= (now - existing_session.started_at) <= timedelta(seconds=30)
            ):
                initial_event = existing_session.events.filter(
                    event_type=AttendanceEvent.EventType.CLOCK_IN
                ).first()
                return existing_session, initial_event

            raise ValidationError(
                f"Worker already has an open attendance session at {existing_session.pharmacy.name}."
            )

        if not verified_kiosk_event:
            check_clock_in_double_guard(
                user=user,
                pharmacy=pharmacy,
                occurred_at=now,
                confirm_opposite=confirm_opposite,
            )

        # Validate presence credentials
        qr_session = None
        device = None
        source = None

        if location_presence is not None:
            if not isinstance(location_presence, VerifiedLocationPresence):
                raise ValidationError("A server-verified location proof is required.")
            location_presence.require_match(user=user, pharmacy_id=pharmacy.pk, action="CLOCK_IN", now=now)
            source = AttendanceEvent.Source.MOBILE_GPS
        elif signed_qr_token:
            valid, qr_sess, reason = verify_signed_pharmacy_qr(
                signed_qr_token, expected_pharmacy_id=pharmacy.id
            )
            if not valid:
                raise ValidationError(f"QR validation failed: {reason}")
            qr_session = qr_sess
            source = AttendanceEvent.Source.MOBILE_QR
        elif kiosk_device and verified_kiosk_event:
            if not kiosk_device.is_active:
                raise ValidationError("Kiosk device is inactive or revoked.")
            if kiosk_device.pharmacy_id != pharmacy.id:
                raise ValidationError("Kiosk device does not belong to the target pharmacy.")
            device = kiosk_device
            source = AttendanceEvent.Source.OFFLINE_KIOSK
        elif kiosk_device and raw_pin:
            if not kiosk_device.is_active:
                raise ValidationError("Kiosk device is inactive or revoked.")
            if kiosk_device.pharmacy_id != pharmacy.id:
                raise ValidationError("Kiosk device does not belong to the target pharmacy.")

            ident = user_identifier or getattr(user, "email", None) or str(user.id)
            valid, _, reason = verify_kiosk_worker_pin(kiosk_device, ident, raw_pin)
            if not valid:
                raise ValidationError(f"PIN verification failed: {reason}")
            device = kiosk_device
            source = AttendanceEvent.Source.KIOSK_PIN
        else:
            raise ValidationError("A valid signed QR token or kiosk PIN credentials must be provided.")

        # Resolve attendance eligibility
        eligibility = location_presence.eligibility() if location_presence else resolve_attendance_eligibility(
            user,
            pharmacy,
            target_time=now,
            assignment_id=assignment_id,
            allow_unbooked_cover=bool(signed_qr_token),
        )
        if not eligibility.is_eligible:
            raise ValidationError(
                f"Attendance eligibility rejected: {eligibility.rejection_reason}"
            )

        # Create AttendanceSession
        session = AttendanceSession.objects.create(
            pharmacy=pharmacy,
            user=user,
            assignment=eligibility.assignment,
            source_membership=eligibility.source_membership,
            started_at=now,
            ended_at=None,
            is_provisional=eligibility.is_provisional,
        )
        if expected_closed_session_id is not None and _last_closed_id(user, pharmacy) != expected_closed_session_id:
            # Sync can open and close a session with no row for us to lock; re-check after our insert, roll back.
            raise StaleConfirmation()

        # Create immutable CLOCK_IN event
        event = AttendanceEvent.objects.create(
            session=session,
            event_type=AttendanceEvent.EventType.CLOCK_IN,
            occurred_at=now,
            source=source,
            qr_session=qr_session,
            device=device,
            ip_address=ip_address,
            request_id=request_id,
        )

        # If provisional, create ProvisionalAttendance record
        if eligibility.is_provisional:
            ProvisionalAttendance.objects.create(
                session=session,
                cover_type=eligibility.cover_type,
                status=ProvisionalAttendance.Status.PENDING,
            )

        return session, event


def start_break(
    user,
    *,
    source: str = AttendanceEvent.Source.IN_APP,
    device: Optional[KioskDevice] = None,
    ip_address: Optional[str] = None,
    occurred_at=None,
    break_kind="",
) -> AttendanceEvent:
    """Start a break for the worker's active open session."""
    if break_kind not in ("", AttendanceEvent.BreakKind.PAID, AttendanceEvent.BreakKind.UNPAID):
        raise ValidationError({"break_kind": "Choose PAID or UNPAID for this break."})
    with transaction.atomic():
        session = (
            AttendanceSession.objects.select_for_update()
            .filter(user=user, ended_at__isnull=True)
            .first()
        )
        if session is None:
            raise ValidationError("No active open attendance session found for worker.")
        if device is not None and session.pharmacy_id != device.pharmacy_id:
            raise ValidationError("Kiosk device does not belong to the active session pharmacy.")

        last_event = session.events.order_by("-occurred_at", "-id").first()
        if last_event and last_event.event_type == AttendanceEvent.EventType.BREAK_START:
            raise ValidationError("Cannot start break: Worker is already on break.")

        now = occurred_at or timezone.now()
        break_event = AttendanceEvent.objects.create(
            session=session,
            event_type=AttendanceEvent.EventType.BREAK_START,
            occurred_at=now,
            source=source,
            device=device,
            ip_address=ip_address,
            break_kind=break_kind,
        )
        return break_event


def end_break(
    user,
    *,
    source: str = AttendanceEvent.Source.IN_APP,
    device: Optional[KioskDevice] = None,
    ip_address: Optional[str] = None,
    occurred_at=None,
) -> AttendanceEvent:
    """End a break for the worker's active open session."""
    with transaction.atomic():
        session = (
            AttendanceSession.objects.select_for_update()
            .filter(user=user, ended_at__isnull=True)
            .first()
        )
        if session is None:
            raise ValidationError("No active open attendance session found for worker.")
        if device is not None and session.pharmacy_id != device.pharmacy_id:
            raise ValidationError("Kiosk device does not belong to the active session pharmacy.")

        last_event = session.events.order_by("-occurred_at", "-id").first()
        if not last_event or last_event.event_type != AttendanceEvent.EventType.BREAK_START:
            raise ValidationError("Cannot end break: Worker is not currently on break.")

        now = occurred_at or timezone.now()
        end_event = AttendanceEvent.objects.create(
            session=session,
            event_type=AttendanceEvent.EventType.BREAK_END,
            occurred_at=now,
            source=source,
            device=device,
            ip_address=ip_address,
        )
        return end_event


def clock_out(
    user,
    *,
    signed_qr_token: Optional[str] = None,
    kiosk_device: Optional[KioskDevice] = None,
    raw_pin: Optional[str] = None,
    user_identifier: Optional[str] = None,
    ip_address: Optional[str] = None,
    verified_kiosk_event: bool = False,
    occurred_at=None,
    request_id=None,
    confirm_opposite: bool = False,
    expected_session_id=None,
    note=None,
    location_presence: Optional[VerifiedLocationPresence] = None,
) -> Tuple[AttendanceSession, AttendanceEvent]:
    """
    Clock out a worker from their active attendance session.
    Auto-closes active breaks before recording CLOCK_OUT.
    Returns (AttendanceSession, AttendanceEvent).
    """
    now = occurred_at or timezone.now()
    if note is not None and (not isinstance(note, str) or len(note) > 1000):
        raise ValidationError("The clock-out note must be text of at most 1000 characters.")
    note = note.strip() if note is not None else None
    if note and expected_session_id is None:
        raise ValidationError("Refresh attendance before adding a clock-out note.")

    with transaction.atomic():
        if not verified_kiosk_event:
            _lock_online_worker(user)
        # A session-bound retry is safe even after a lost response, time passing,
        # or a later shift starting. It must never close that later session.
        if expected_session_id is not None and note is not None:
            completed = AttendanceEvent.objects.select_related("session", "session__pharmacy").filter(
                session_id=expected_session_id, session__user=user,
                session__ended_at__isnull=False,
                event_type=AttendanceEvent.EventType.CLOCK_OUT,
            ).first()
            if completed is not None:
                if note is not None and completed.clock_out_note != note:
                    raise ClockOutNoteConflict()
                return completed.session, completed
        session = (
            AttendanceSession.objects.select_for_update(of=("self",))
            .select_related("pharmacy")
            .filter(user=user, ended_at__isnull=True)
            .first()
        )
        # Re-checked under the session lock: verified sync does not take the worker lock.
        if expected_session_id is not None and (session is None or session.pk != expected_session_id):
            raise StaleConfirmation()

        if session is None:
            # Idempotent retry check: recently closed within 30s
            recent_closed = (
                AttendanceSession.objects.filter(
                    user=user,
                    ended_at__gte=now - timedelta(seconds=30),
                    ended_at__lte=now,
                )
                .order_by("-ended_at")
                .first()
            )
            if recent_closed is not None:
                last_event = recent_closed.events.filter(
                    event_type=AttendanceEvent.EventType.CLOCK_OUT
                ).first()
                if note is not None and last_event and last_event.clock_out_note != note:
                    raise ClockOutNoteConflict()
                return recent_closed, last_event

            raise ValidationError("No active open attendance session found for worker.")

        # Validate credentials at the session's pharmacy
        qr_session = None
        device = None
        source = None

        if location_presence is not None:
            if not isinstance(location_presence, VerifiedLocationPresence):
                raise ValidationError("A server-verified location proof is required.")
            location_presence.require_match(user=user, pharmacy_id=session.pharmacy_id, action="CLOCK_OUT",
                now=now, session_id=session.pk)
            source = AttendanceEvent.Source.MOBILE_GPS
        elif signed_qr_token:
            valid, qr_sess, reason = verify_signed_pharmacy_qr(
                signed_qr_token, expected_pharmacy_id=session.pharmacy_id
            )
            if not valid:
                raise ValidationError(f"QR validation failed: {reason}")
            qr_session = qr_sess
            source = AttendanceEvent.Source.MOBILE_QR
        elif kiosk_device and verified_kiosk_event:
            if not kiosk_device.is_active:
                raise ValidationError("Kiosk device is inactive or revoked.")
            if kiosk_device.pharmacy_id != session.pharmacy_id:
                raise ValidationError("Kiosk device does not belong to session pharmacy.")
            device = kiosk_device
            source = AttendanceEvent.Source.OFFLINE_KIOSK
        elif kiosk_device and raw_pin:
            if not kiosk_device.is_active:
                raise ValidationError("Kiosk device is inactive or revoked.")
            if kiosk_device.pharmacy_id != session.pharmacy_id:
                raise ValidationError("Kiosk device does not belong to session pharmacy.")

            ident = user_identifier or getattr(user, "email", None) or str(user.id)
            valid, _, reason = verify_kiosk_worker_pin(kiosk_device, ident, raw_pin)
            if not valid:
                raise ValidationError(f"PIN verification failed: {reason}")
            device = kiosk_device
            source = AttendanceEvent.Source.KIOSK_PIN
        else:
            raise ValidationError("A valid signed QR token or kiosk PIN credentials must be provided.")

        if not verified_kiosk_event and confirm_opposite is not True:
            if (
                session.started_at is not None
                and timedelta(0) <= (now - session.started_at) <= timedelta(seconds=60)
            ):
                raise ConfirmOppositeActionRequired(
                    last_action="CLOCK_IN",
                    pending_action="CLOCK_OUT",
                    last_action_at=session.started_at,
                    message="You just clocked in. Clock out now?",
                    observed_session_id=session.id,
                )

        # If currently on break, auto-close the break with BREAK_END first
        last_event = session.events.order_by("-occurred_at", "-id").first()
        if last_event and last_event.event_type == AttendanceEvent.EventType.BREAK_START:
            AttendanceEvent.objects.create(
                session=session,
                event_type=AttendanceEvent.EventType.BREAK_END,
                occurred_at=now,
                source=source,
                device=device,
                qr_session=qr_session,
                ip_address=ip_address,
            )

        # Record immutable CLOCK_OUT event
        clock_out_event = AttendanceEvent.objects.create(
            session=session,
            event_type=AttendanceEvent.EventType.CLOCK_OUT,
            occurred_at=now,
            source=source,
            device=device,
            qr_session=qr_session,
            ip_address=ip_address,
            request_id=request_id,
            clock_out_note=note or "",
        )

        # Close session
        session.ended_at = now
        session.save(update_fields=["ended_at", "updated_at"])

        return session, clock_out_event


def get_active_session_status(user) -> Optional[dict]:
    """Retrieve summary of worker's active open session, if any."""
    session = (
        AttendanceSession.objects.filter(user=user, ended_at__isnull=True)
        .select_related("pharmacy", "assignment", "provisional_review")
        .first()
    )
    if not session:
        return None

    provisional = getattr(session, "provisional_review", None) if session.is_provisional else None
    last_event = session.events.order_by("-occurred_at", "-id").first()
    is_on_break = (
        last_event.event_type == AttendanceEvent.EventType.BREAK_START
        if last_event
        else False
    )

    return {
        "session_id": session.id,
        "pharmacy_id": session.pharmacy_id,
        "pharmacy_name": session.pharmacy.name,
        "started_at": session.started_at,
        "is_provisional": session.is_provisional,
        "cover_type": provisional.cover_type if provisional else None,
        "is_on_break": is_on_break,
        "last_event_type": last_event.event_type if last_event else None,
    }
