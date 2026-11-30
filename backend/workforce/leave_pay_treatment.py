"""GM-06-Q04 approval evidence. Classification is not payable time or a balance."""
from copy import deepcopy
from datetime import date, datetime, time, timedelta

from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from memberships.models import Membership
from organizations.timezone import get_booking_timezone, get_pharmacy_timezone
from workforce.models import EmploymentEngagement


POLICY = 'EMPLOYMENT_LEAVE_CLASSIFICATION_V1'
EMPLOYEE_TYPES = {'FULL_TIME', 'PART_TIME', 'CASUAL'}
PAID_TYPES = {'ANNUAL', 'SICK', 'COMPASSIONATE', 'CARER'}
EXPLANATION = ('Classification only. Leave pay amounts and balances are handled separately; '
               'this record does not add payable time or confirm a remaining entitlement.')


def _classification(leave_type, employment_type):
    if employment_type not in EMPLOYEE_TYPES:
        return 'UNKNOWN'
    return 'PAID' if employment_type in {'FULL_TIME', 'PART_TIME'} and leave_type in PAID_TYPES else 'UNPAID'


def _combined(intervals):
    kinds = {row['classification'] for row in intervals}
    return next(iter(kinds)) if len(kinds) == 1 else 'MIXED' if kinds else 'UNKNOWN'


def _employee_assignment(assignment):
    return (assignment.engagement_kind == 'STAFF_EMPLOYMENT'
            and assignment.settlement_channel in {'PAYROLL', 'TIMESHEET_ONLY'}
            and assignment.payment_preference_snapshot != 'ABN'
            and not assignment.source_offer_id)


def _evidence(row):
    return {'source': 'DATED_EMPLOYMENT_ENGAGEMENT', 'engagement_id': str(row.public_id),
            'membership_id': row.membership_id, 'employment_type': row.employment_type,
            'effective_from': str(row.effective_from),
            'effective_to': str(row.effective_to) if row.effective_to else None,
            'award_code': row.award_code}


def _dated_evidence(terms, day):
    active = [row for row in terms if row.effective_from <= day
              and (row.effective_to is None or day <= row.effective_to)]
    if len(active) != 1 or active[0].employment_type not in EMPLOYEE_TYPES:
        return None
    return _evidence(active[0])


def _frozen_evidence(assignment, day):
    saved = assignment.engagement_terms_snapshot or {}
    if saved.get('engagement_kind') != 'STAFF_EMPLOYMENT' or saved.get('employment_type') not in EMPLOYEE_TYPES:
        return None
    try:
        start = date.fromisoformat(saved['effective_from'])
        end = date.fromisoformat(saved['effective_to']) if saved.get('effective_to') else None
    except (KeyError, TypeError, ValueError):
        return None
    if day < start or (end is not None and day > end):
        return None
    return {'source': 'FROZEN_STAFF_ASSIGNMENT', 'assignment_id': assignment.pk,
            'engagement_id': saved.get('employment_engagement_public_id'),
            'membership_id': saved.get('membership_id'), 'employment_type': saved['employment_type'],
            'effective_from': str(start), 'effective_to': str(end) if end else None,
            'award_code': saved.get('award_code'), 'terms_version': saved.get('version')}


def freeze_leave_pay_treatment(leave, assignments):
    """Called inside approval, after the worker and affected-assignment locks.

    Employment writers use the same worker mutex, then Membership/Engagement.
    Removed membership status never rewrites dated historical employee evidence.
    Frozen assignment terms take precedence for that accepted staff occurrence.
    """
    zone = get_pharmacy_timezone(leave.pharmacy)
    if leave.slot_assignment_id:
        bound = next((row for row, _start, _end in assignments if row.pk == leave.slot_assignment_id), None)
        if bound:
            zone = get_booking_timezone(leave.pharmacy, bound.engagement_terms_snapshot)
    member = None
    if leave.membership_id:
        member = Membership.objects.select_for_update(of=('self',)).filter(pk=leave.membership_id,
            user_id=leave.user_id, pharmacy_id=leave.pharmacy_id).first()
    # Include neighboring local dates where retained booking-site timezones differ.
    first_day = date.fromordinal(max(date.min.toordinal(), leave.start_at.astimezone(zone).date().toordinal() - 2))
    last_day = date.fromordinal(min(date.max.toordinal(), leave.end_at.astimezone(zone).date().toordinal() + 2))
    terms = list(EmploymentEngagement.objects.select_for_update(of=('self',)).filter(
        membership=member, effective_from__lte=last_day).filter(
        Q(effective_to__isnull=True) | Q(effective_to__gte=first_day)).order_by('pk')) if member else []
    boundaries = {leave.start_at, leave.end_at}

    def add_boundary(day, local_zone):
        boundary = datetime.combine(day, time.min, tzinfo=local_zone)
        if leave.start_at < boundary < leave.end_at:
            boundaries.add(boundary)

    for row in terms:
        add_boundary(row.effective_from, zone)
        if row.effective_to and row.effective_to < date.max:
            add_boundary(row.effective_to + timedelta(days=1), zone)
    assignment_evidence = []
    for assignment, start, end in assignments:
        boundaries.update((max(leave.start_at, start), min(leave.end_at, end)))
        assignment_evidence.append({'assignment_id': assignment.pk, 'start_at': start.isoformat(),
            'end_at': end.isoformat(), 'engagement_kind': assignment.engagement_kind,
            'settlement_channel': assignment.settlement_channel,
            'payment_preference': assignment.payment_preference_snapshot})
        frozen = assignment.engagement_terms_snapshot or {}
        local_zone = get_booking_timezone(leave.pharmacy, frozen)
        # Date-range leave can cover an occurrence whose accepted site timezone
        # differs from today's pharmacy timezone. Its dated term change occurs
        # at that occurrence's local midnight too.
        for row in terms:
            add_boundary(row.effective_from, local_zone)
            if row.effective_to and row.effective_to < date.max:
                add_boundary(row.effective_to + timedelta(days=1), local_zone)
        for key in ('effective_from', 'effective_to'):
            try:
                day = date.fromisoformat(frozen[key])
                if key == 'effective_to':
                    if day == date.max:
                        continue
                    day += timedelta(days=1)
                add_boundary(day, local_zone)
            except (KeyError, TypeError, ValueError):
                pass
    intervals = []
    ordered = sorted(boundaries)
    for start, end in zip(ordered, ordered[1:]):
        affected = [row for row, a_start, a_end in assignments if a_start < end and start < a_end]
        evidence, reason = [], 'MISSING_OR_AMBIGUOUS_EMPLOYMENT_TERMS'
        if any(not _employee_assignment(row) for row in affected):
            kind, reason = 'UNKNOWN', 'NON_EMPLOYEE_ASSIGNMENT'
        else:
            candidates = []
            if affected:
                for assignment in affected:
                    local_zone = get_booking_timezone(leave.pharmacy, assignment.engagement_terms_snapshot)
                    day = start.astimezone(local_zone).date()
                    candidates.append(_frozen_evidence(assignment, day) or _dated_evidence(terms, day))
            else:
                candidates.append(_dated_evidence(terms, start.astimezone(zone).date()))
            evidence = [row for row in candidates if row]
            kinds = {_classification(leave.leave_type, row['employment_type']) for row in evidence}
            if any(row is None for row in candidates) or len(kinds) != 1:
                kind = 'UNKNOWN'
            else:
                kind, reason = next(iter(kinds)), 'FROZEN_EMPLOYEE_TERMS'
        intervals.append({'start_at': start.isoformat(), 'end_at': end.isoformat(),
                          'classification': kind, 'reason': reason, 'employment_evidence': evidence})
    return {'version': 1, 'policy': POLICY, 'leave_type': leave.leave_type,
            'start_at': leave.start_at.isoformat(), 'end_at': leave.end_at.isoformat(),
            'timezone': zone.key, 'captured_at': timezone.now().isoformat(),
            'classification': _combined(intervals), 'intervals': intervals,
            'assignment_evidence': assignment_evidence, 'explanation': EXPLANATION}


def leave_pay_treatment(leave):
    saved = leave.pay_treatment_snapshot
    if saved and saved.get('version') == 1 and saved.get('policy') == POLICY:
        return deepcopy(saved)
    return {'version': None, 'classification': 'UNKNOWN', 'intervals': [],
            'reason': 'HISTORICAL_NOT_RECORDED' if leave.status == 'APPROVED' else 'NOT_APPROVED',
            'explanation': EXPLANATION}


def projected_leave_pay_treatment(leave, start, end, *, roster=None):
    """Copy approval evidence into a new revision without changing time totals.

    Callers omit this for old approvals, preserving old source fingerprints.
    A later invoice assignment never gains employee treatment from generic leave.
    """
    saved = leave_pay_treatment(leave)
    intervals = []
    for interval in saved.get('intervals', []):
        a_start, a_end = parse_datetime(interval['start_at']), parse_datetime(interval['end_at'])
        lower, upper = max(start, a_start), min(end, a_end)
        if lower < upper:
            intervals.append({**interval, 'start_at': lower.isoformat(), 'end_at': upper.isoformat()})
    if roster and (roster.get('engagement_kind') != 'STAFF_EMPLOYMENT'
                   or roster.get('settlement_channel') not in {'PAYROLL', 'TIMESHEET_ONLY'}
                   or roster.get('payment_preference') == 'ABN'):
        intervals = [{'start_at': start.isoformat(), 'end_at': end.isoformat(), 'classification': 'UNKNOWN',
                      'reason': 'NON_EMPLOYEE_ASSIGNMENT', 'employment_evidence': []}]
    return {**saved, 'start_at': start.isoformat(), 'end_at': end.isoformat(),
            'classification': _combined(intervals), 'intervals': intervals}
