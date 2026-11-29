"""Accepted occurrence selection shared by booking, checkout and payroll.

Callers keep their expansion lookup and their own empty-selection/history policy.
Historical whole-shift snapshots may record only first dates of recurring slots.
"""


def accepted_occurrence_pairs(offer):
    snapshot = offer.engagement_terms_snapshot or {}
    if 'booking_occurrence_ids' in snapshot:
        return {tuple(value.split(':', 1)) for value in snapshot['booking_occurrence_ids']}
    rows = (snapshot.get('occurrences') or []) if offer.slot_id else []
    return {(str(row.get('slot_id')), str(row.get('date'))) for row in rows}


def accepted_occurrences(offer, expanded):
    accepted = accepted_occurrence_pairs(offer)
    explicitly_selected = 'booking_occurrence_ids' in (offer.engagement_terms_snapshot or {})
    for row in expanded:
        slot_id, work_date = row['slot'].pk, row['date']
        if offer.slot_id and slot_id != offer.slot_id:
            continue
        if (explicitly_selected or accepted) and (str(slot_id), str(work_date)) not in accepted:
            continue
        if offer.slot_id and offer.offered_slot_date and work_date != offer.offered_slot_date:
            continue
        yield row


def booking_occurrence_id(row):
    return f"{row['slot'].pk}:{row['date']}"


def uses_posted_booking_policy(offer):
    return not offer.shift.is_roster_container and 'booking_occurrence_ids' in (offer.engagement_terms_snapshot or {})
