"""Rating eligibility and frozen public-booking provenance (decisions 7 and 8).

A roster flag is not sufficient: finalised posted bookings also appear on the
roster. Use accepted booking evidence, frozen terms and the actual end instant.
Unknown legacy provenance is not permission to create a new review or incident.
Historical reviews are not deleted or silently reclassified.
"""
from datetime import datetime, time, timedelta, timezone as utc_timezone

from django.db.models import F, Q
from django.utils import timezone

from organizations.timezone import get_booking_timezone
from shifts.models import ShiftOffer, ShiftSlotAssignment


POSTED_VISIBILITIES = ('FULL_PART_TIME', 'LOCUM_CASUAL', 'OWNER_CHAIN', 'ORG_CHAIN', 'PLATFORM')
OUTSIDE_SOURCES = ('FAVOURITE', 'CHAIN', 'ORGANISATION', 'PUBLIC')


def qualifies_public_reliability(terms):
    """M8 consumes this classifier; do not derive incidents from memberships."""
    terms = terms or {}
    return terms.get('source_visibility') == 'PLATFORM' and terms.get('booking_source') in OUTSIDE_SOURCES


def _assignment_end(assignment):
    terms = assignment.engagement_terms_snapshot or {}
    slot = assignment.slot
    offer = assignment.source_offer
    day = assignment.slot_date or slot.date
    occurrence = next((row for row in terms.get('occurrences', [])
                       if str(row.get('slot_id')) == str(slot.pk) and row.get('date') == str(day)), {})
    amended = terms.get('agreed_booking_changes') or {}
    start = amended.get('start_time') or occurrence.get('start_time') or (offer and offer.offered_start_time) or slot.start_time
    end = amended.get('end_time') or occurrence.get('end_time') or (offer and offer.offered_end_time) or slot.end_time
    start = time.fromisoformat(start) if isinstance(start, str) else start
    end = time.fromisoformat(end) if isinstance(end, str) else end
    zone = get_booking_timezone(assignment.shift.pharmacy, terms)
    finished = datetime.combine(day, end, zone)
    if end <= start:
        finished += timedelta(days=1)
    return finished.astimezone(utc_timezone.utc)


def completed_posted_assignments(*, now=None, **scope):
    """Yield only eligible completed posted occurrences for a participant scope.

    A historic assignment with explicit frozen acceptance evidence can qualify
    without a source_offer FK. Unknown provenance fails closed for new reviews.
    Payment-pending offers, own staff and internal roster work do not qualify.
    """
    now = now if now is not None else timezone.now()
    day_ceiling = now.astimezone(utc_timezone.utc).date() + timedelta(days=1)
    candidates = ShiftSlotAssignment.objects.filter(
        shift__is_roster_container=False,
        cover_released_at__isnull=True,
        engagement_terms_snapshot__source_visibility__in=POSTED_VISIBILITIES,
        engagement_terms_snapshot__booking_source__in=OUTSIDE_SOURCES,
        **scope,
    ).filter(
        Q(source_offer__status=ShiftOffer.Status.ACCEPTED,
          source_offer__shift_id=F('shift_id'), source_offer__user_id=F('user_id'))
        | Q(source_offer__isnull=True, engagement_terms_accepted_at__isnull=False)
    ).filter(
        Q(slot_date__lte=day_ceiling) | Q(slot_date__isnull=True, slot__date__lte=day_ceiling)
    ).select_related('slot', 'shift__pharmacy', 'source_offer', 'user')
    for assignment in candidates.iterator():
        try:
            ended = _assignment_end(assignment)
        except (AttributeError, KeyError, TypeError, ValueError, OverflowError):
            continue
        if ended <= now:
            yield assignment


def has_completed_posted_assignment(**scope):
    return next(completed_posted_assignments(**scope), None) is not None


def occurrence_key(assignment):
    return f"{assignment.shift_id}:{assignment.slot_id}:{assignment.slot_date or assignment.slot.date}"


def ordered_completed_occurrences(**scope):
    """Chronological, deduplicated posted occurrences, independent of roster display."""
    ordered = sorted(completed_posted_assignments(**scope), key=lambda row: (_assignment_end(row), row.pk))
    seen = set()
    result = []
    for row in ordered:
        key = occurrence_key(row)
        if key not in seen:
            seen.add(key)
            result.append(row)
    return result
