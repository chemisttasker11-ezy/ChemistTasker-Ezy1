"""Owner FEES + GM15-04: pharmacy cancellation pay, never worker penalties.

GM15-04 asks about hour cutoffs, not commencement. The separately explicit
FEES phrase 'at or after the start' therefore governs zero notice. Time
comparisons use UTC instants while frozen work duration follows booked wall
times, matching the existing invoice contract across daylight-saving changes.
PR184 NOPEN remains explicit: later FEES changed the owner-side percentages,
not the party who owes cancellation pay (GM16-Q14 and GM17-Q05).
"""
from datetime import datetime, time, timedelta, timezone as utc
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from zoneinfo import ZoneInfo

from rest_framework.exceptions import ValidationError
from shifts.occurrences import assignment_occurrence

POLICY_VERSION = 'grill-cancellation-20261130-nopen-r04d'
OUTSIDE_SOURCES = ('FAVOURITE', 'CHAIN', 'ORGANISATION', 'PUBLIC')
NOTICE_BANDS = ((72, 0), (48, 5), (24, 10))
BEFORE_START_PERCENT = 15
AT_OR_AFTER_START_PERCENT = 20


def fee_percent(start_at, cancelled_at):
    if start_at.tzinfo is None or cancelled_at.tzinfo is None:
        raise ValueError('Cancellation instants must include a timezone.')
    notice = start_at.astimezone(utc.utc) - cancelled_at.astimezone(utc.utc)
    for hours, percent in NOTICE_BANDS:
        if notice >= timedelta(hours=hours):
            return percent
    return BEFORE_START_PERCENT if notice > timedelta(0) else AT_OR_AFTER_START_PERCENT


def worker_offer_compensation_review(terms, employment_type):
    """Display the existing worker pay rule, not a quote or a consent record."""
    if (employment_type not in ('LOCUM', 'CASUAL') or terms.get('booking_source') not in OUTSIDE_SOURCES
            or not terms.get('acceptance_required') or not terms.get('occurrences')):
        return None
    return compensation_review_policy()


def compensation_review_policy():
    """The approved cancellation table, separate from proof of eligibility."""
    return {
        'policy_version': POLICY_VERSION,
        'notice_bands': [{'minimum_notice_hours': hours, 'percent': percent} for hours, percent in NOTICE_BANDS],
        'before_start_percent': BEFORE_START_PERCENT,
        'at_or_after_start_percent': AT_OR_AFTER_START_PERCENT,
    }


def confirmed_outside_assignment(assignment):
    terms = assignment.engagement_terms_snapshot or {}
    offer = assignment.source_offer
    return bool(not assignment.shift.is_roster_container and
                terms.get('booking_source') in OUTSIDE_SOURCES and
                ((offer and offer.status == 'ACCEPTED' and offer.user_id == assignment.user_id
                  and offer.shift_id == assignment.shift_id) or
                 (not offer and assignment.engagement_terms_accepted_at)))


def own_team_post_assignment(assignment):
    """Final plan 1b: an own-team post is internal, even with an offer FK."""
    terms, offer = assignment.engagement_terms_snapshot or {}, assignment.source_offer
    return bool(not assignment.shift.is_roster_container and terms.get('booking_source') == 'STAFF'
                and offer and offer.status == 'ACCEPTED' and offer.user_id == assignment.user_id
                and offer.shift_id == assignment.shift_id)


def cancellable_posted_assignment(assignment):
    return confirmed_outside_assignment(assignment) or own_team_post_assignment(assignment)


def occurrence_time_facts(assignment):
    """Accepted occurrence times, including accepted amendments, without pay."""
    row = assignment_occurrence(assignment)
    terms = assignment.engagement_terms_snapshot or {}
    amendments = terms.get('agreed_booking_changes') or {}
    start = time.fromisoformat(amendments.get('start_time') or row['start_time'])
    end = time.fromisoformat(amendments.get('end_time') or row['end_time'])
    day = datetime.fromisoformat(row['date']).date()
    zone = ZoneInfo(row['timezone'])
    start_at = datetime.combine(day, start, zone)
    end_at = datetime.combine(day + (timedelta(days=1) if end <= start else timedelta()), end, zone)
    return {**row, 'start_time': start.isoformat(), 'end_time': end.isoformat(),
            'start_at': start_at.isoformat(), 'end_at': end_at.isoformat()}


def occurrence_financial_facts(assignment, now, *, fee_applies=True):
    """Read accepted amounts only; never reprice an agreed shift from live rates."""
    row = occurrence_time_facts(assignment)
    terms = assignment.engagement_terms_snapshot or {}
    amendments = terms.get('agreed_booking_changes') or {}
    start_at, end_at = datetime.fromisoformat(row['start_at']), datetime.fromisoformat(row['end_at'])
    source = {**row, 'shift_id': assignment.shift_id, 'source_offer_id': assignment.source_offer_id,
              'source_visibility': terms.get('source_visibility'), 'booking_source': terms.get('booking_source'),
              # GM15-26: 'inside 72h'; the boundary itself is not a reliability incident.
              'within_72_hours': start_at.astimezone(utc.utc) - now.astimezone(utc.utc) < timedelta(hours=72),
              'terms_accepted_at': assignment.engagement_terms_accepted_at.isoformat()
                  if assignment.engagement_terms_accepted_at else None}
    own_team = own_team_post_assignment(assignment)
    if own_team or not fee_applies:
        # Internal payroll remains with the pharmacy. No wage estimate is
        # required to release an own-team posting without cancellation pay.
        return {**source, 'booking_kind': 'OWN_TEAM_POSTING' if own_team else 'BOOKING', 'rate': None, 'agreed_pay': None,
                'fee_percent': 0, 'fee_amount': '0.00'}
    occurrence = next((item for item in terms.get('occurrences') or []
                       if str(item.get('slot_id')) == str(assignment.slot_id)
                       and str(item.get('date')) == row['date']), {})
    try:
        rate = Decimal(str(occurrence.get('agreed_rate') or assignment.unit_rate))
        if not rate.is_finite() or rate <= 0:
            raise ValueError()
    except (InvalidOperation, ValueError, TypeError):
        raise ValidationError({'detail': 'The agreed rate needs support review before cancellation can be priced.'})
    # Accepted break minutes are the only deduction. Never invent a break from a
    # current roster template after a booking has been confirmed.
    # Accepted amendments use break_minutes. Explicit zero overrides the
    # original break; old snapshots without a break keep their recorded basis.
    break_minutes = amendments.get('break_minutes',
        amendments.get('unpaid_break_minutes', occurrence.get('unpaid_break_minutes', 0)))
    try:
        break_seconds = Decimal(str(break_minutes)) * 60
        seconds = Decimal(str((end_at.replace(tzinfo=None) - start_at.replace(tzinfo=None)).total_seconds()))
        if not break_seconds.is_finite() or break_seconds < 0 or break_seconds >= seconds:
            raise ValueError()
    except (InvalidOperation, TypeError, ValueError):
        raise ValidationError({'detail': 'The accepted break duration needs support review.'})
    wages = ((seconds - break_seconds) / 3600 * rate).quantize(Decimal('.01'), rounding=ROUND_HALF_UP)
    percent = fee_percent(start_at, now)
    return {**source, 'booking_kind': 'BOOKING',
            'rate': str(rate), 'agreed_pay': str(wages), 'fee_percent': percent,
            'fee_amount': str((wages * percent / 100).quantize(Decimal('.01'), rounding=ROUND_HALF_UP))}
