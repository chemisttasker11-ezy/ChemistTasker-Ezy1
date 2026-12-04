"""Fixed public messages for stored offline-attendance rejection evidence.

Historical evidence can contain database diagnostics. Project only canonical
authored messages; retain the original signed record without rewriting it.
"""

OFFLINE_RECORDING_FAILURE = "Attendance could not be recorded. Contact the pharmacy manager."

# protocol.py's persisted outcomes and the verified-kiosk branches of
# transitions.py. The eligibility suffixes are the finite codes returned by
# resolve_attendance_eligibility; online QR/PIN/provider diagnostics are excluded.
_PUBLIC_REJECTION_REASONS = {
    message: message
    for message in (
        OFFLINE_RECORDING_FAILURE,
        "Device was revoked; signed attendance evidence was retained for manager review.",
        "Employee could not be resolved.",
        "Employee is inactive.",
        "Shift must resolve to exactly one assignment for this worker and event time.",
        "Unsupported attendance event type.",
        "Both user and pharmacy are required to clock in.",
        "Kiosk device is inactive or revoked.",
        "Kiosk device does not belong to the target pharmacy.",
        "Kiosk device does not belong to session pharmacy.",
        "Kiosk device does not belong to the active session pharmacy.",
        "No active open attendance session found for worker.",
        "Choose PAID or UNPAID for this break.",
        "Cannot start break: Worker is already on break.",
        "Cannot end break: Worker is not currently on break.",
        "Attendance eligibility rejected: MISSING_USER_OR_PHARMACY",
        "Attendance eligibility rejected: LOCAL_MEMBERSHIP_INACTIVE",
        "Attendance eligibility rejected: LOCAL_MEMBERSHIP_PENDING",
        "Attendance eligibility rejected: LOCAL_MEMBERSHIP_REJECTED",
        "Attendance eligibility rejected: LOCAL_MEMBERSHIP_LEFT",
        "Attendance eligibility rejected: FAVORITE_CONTACT_WITHOUT_ASSIGNMENT",
        "Attendance eligibility rejected: LOCAL_MEMBERSHIP_INELIGIBLE",
        "Attendance eligibility rejected: REMOTE_MEMBERSHIP_NO_CHAIN_OR_ORG_MATCH",
        "Attendance eligibility rejected: NO_ASSIGNMENT_OR_MEMBERSHIP",
    )
}


def public_offline_rejection_reason(reason: str | None) -> str | None:
    if not reason:
        return None
    # Return the canonical mapping value, never the supplied historical bytes.
    return _PUBLIC_REJECTION_REASONS.get(reason, OFFLINE_RECORDING_FAILURE)
