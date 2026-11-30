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


def assignment_occurrence(assignment, pharmacy=None):
    """The booked wall times, shared by the worker projection and arrival evidence.

    This is a read projection of accepted terms, not a new scheduling decision.
    An agreed assignment snapshot takes precedence over an offer and its template.
    Callers remain responsible for current assignment ownership/eligibility.
    """
    from organizations.timezone import get_booking_timezone

    slot = assignment.slot
    work_date = assignment.slot_date or slot.date
    start, end = slot.start_time, slot.end_time
    offer = assignment.source_offer
    if offer and offer.slot_id == slot.id and (
        offer.offered_slot_date is None or offer.offered_slot_date == work_date
    ):
        start = offer.offered_start_time or start
        end = offer.offered_end_time or end
    snapshot = assignment.engagement_terms_snapshot or {}
    occurrences = snapshot.get('occurrences', []) if isinstance(snapshot, dict) else []
    for occurrence in occurrences if isinstance(occurrences, list) else []:
        if not isinstance(occurrence, dict):
            continue
        if str(occurrence.get('slot_id')) != str(slot.pk) or str(occurrence.get('date')) != str(work_date):
            continue
        start = occurrence.get('start_time') or start
        end = occurrence.get('end_time') or end
        break
    return {
        'assignment_id': assignment.pk, 'slot_id': slot.id, 'date': str(work_date),
        'start_time': str(start), 'end_time': str(end),
        'timezone': get_booking_timezone(pharmacy or assignment.shift.pharmacy, snapshot).key,
    }
