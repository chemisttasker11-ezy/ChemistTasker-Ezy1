"""One certified ordinary-time source for leave charging and eligible accrual."""
from datetime import datetime, time, timedelta, timezone as datetime_timezone
from decimal import Decimal, ROUND_HALF_EVEN, localcontext
from fractions import Fraction

from django.db.models import Q

from organizations.timezone import get_pharmacy_timezone
from shifts.holidays import holiday_boundaries, resolve_public_holiday
from shifts.pricing_data import PricingDataError
from .models import EmploymentEngagement, WorkforceLeaveRequest
from .leave_balance_policy import LeaveBalanceConflict, decimal_text, fingerprint
from .leave_entitlement_catalog import CATALOG_VERSION, minute
from .leave_entitlement_models import LeaveEmploymentCertification, LeaveServiceException, LeaveDatedHoursCertification


UTC = datetime_timezone.utc


def rational(value):
    return {'numerator': str(value.numerator), 'denominator': str(value.denominator)}


def fraction(value):
    return Fraction(int(value['numerator']), int(value['denominator']))


def rounded(value):
    with localcontext() as context:
        context.prec = 60
        return (Decimal(value.numerator) / Decimal(value.denominator)).quantize(Decimal('0.000001'), rounding=ROUND_HALF_EVEN)


def exact_hours(start, end):
    elapsed = end.astimezone(UTC) - start.astimezone(UTC)
    micros = (elapsed.days * 86400 + elapsed.seconds) * 1000000 + elapsed.microseconds
    return Fraction(micros, 3600000000)


def terms_for_day(member, day, certifications=None, engagements=None):
    certifications = certifications if certifications is not None else list(
        LeaveEmploymentCertification.objects.filter(membership=member).select_related('engagement').order_by('-version'))
    row = next((term for term in certifications if term.effective_from <= day), None)
    if row is None or (row.effective_to and day > row.effective_to):
        raise LeaveBalanceConflict('Certified employment-law scope and ordinary hours do not cover this date.', 'LEAVE_ORDINARY_HOURS_REQUIRED')
    engagement = row.engagement
    if (day < engagement.effective_from or (engagement.effective_to and day > engagement.effective_to)
            or engagement.employment_type != row.employment_snapshot['employment_type']
            or engagement.ordinary_hours_pattern != row.employment_snapshot['ordinary_hours_pattern']):
        raise LeaveBalanceConflict('The authoritative employment terms changed. Review the dated leave certification.')
    engagements = engagements if engagements is not None else list(EmploymentEngagement.objects.filter(membership=member))
    if any(other.pk != engagement.pk and other.effective_from <= day
           and (other.effective_to is None or other.effective_to >= day) for other in engagements):
        raise LeaveBalanceConflict('Overlapping employment engagements require review before leave calculations.')
    return row


def _latest_exceptions(member, start, end):
    latest = {}
    # Select current revisions before applying the date filter: a revision may
    # move or withdraw an old period and must not resurrect the prior evidence.
    for row in LeaveServiceException.objects.filter(membership=member).order_by('source_key', '-version'):
        latest.setdefault(row.source_key, row)
    return [row for row in latest.values() if row.treatment != 'VOID' and row.start_at < end and start < row.end_at]


def _eligible(start, end, leaves, exceptions):
    matches = [row for row in exceptions if row.start_at < end and start < row.end_at]
    if matches:
        treatments = {row.treatment for row in matches}
        if len(treatments) != 1:
            raise LeaveBalanceConflict('Conflicting service-period evidence needs correction before accrual.')
        return next(iter(treatments)) not in {'UNPAID_ABSENCE', 'UNAUTHORIZED_ABSENCE'}
    absent = [row for row in leaves if row.start_at < end and start < row.end_at]
    for row in absent:
        if row.leave_type == 'UNPAID':
            return False
        if row.leave_type in {'OTHER', 'STUDY'}:
            raise LeaveBalanceConflict('This agreed or protected absence needs explicit paid/unpaid or statutory service evidence.', 'LEAVE_SERVICE_EVIDENCE_REQUIRED')
    return True


def _dated_intervals(rows, day, term, zone):
    row = next((item for item in rows if item.start_date <= day <= item.end_date), None)
    if row is None:
        return None, None
    evidence = next((item for item in row.employment_evidence['days'] if item['date'] == str(day)), None)
    if (row.employment_evidence['timezone'] != zone.key or not evidence
            or evidence['certification_id'] != term.pk or evidence['certification_hash'] != term.request_hash):
        raise LeaveBalanceConflict('Dated ordinary hours no longer match the current employment certification. Review and recertify this period.')
    pairs = next(item['intervals'] for item in row.days if item['date'] == str(day))
    # The immutable certification service stored normalized explicit UTC instants.
    return [(datetime.fromisoformat(pair[0]), datetime.fromisoformat(pair[1])) for pair in pairs], row


def _recurring_instant(day, minutes, zone):
    naive = datetime.combine(day, time.min) + timedelta(minutes=minutes)
    candidates = set()
    for fold in (0, 1):
        at = naive.replace(tzinfo=zone, fold=fold).astimezone(UTC)
        if at.astimezone(zone).replace(tzinfo=None) == naive:
            candidates.add(at)
    if len(candidates) != 1:
        raise LeaveBalanceConflict('This daylight-saving transition needs dated ordinary-time evidence rather than a recurring clock pattern.')
    return candidates.pop()


def ordinary_segments(member, pharmacy, start, end, *, charge=False):
    """Exact paid ordinary intervals, split by legal/certified boundaries.

    Unlisted cycle days and meal gaps are zero only because the complete cycle
    was expressly certified. Request duration, wages and attendance are not
    substituted for ordinary-hours evidence.
    """
    start, end = start.astimezone(UTC), end.astimezone(UTC)
    if end <= start or end - start > timedelta(days=3660):
        raise LeaveBalanceConflict('Calculate a bounded period of at most ten years.')
    zone = get_pharmacy_timezone(pharmacy)
    terms = list(LeaveEmploymentCertification.objects.filter(membership=member).select_related('engagement').order_by('-version'))
    engagements = list(EmploymentEngagement.objects.filter(membership=member))
    leaves = [] if charge else list(WorkforceLeaveRequest.objects.filter(membership=member, status='APPROVED', start_at__lt=end, end_at__gt=start))
    exceptions = [] if charge else _latest_exceptions(member, start, end)
    segments, daily, term_ids = [], [], set()
    day = start.astimezone(zone).date()
    last_day = (end - timedelta(microseconds=1)).astimezone(zone).date()
    dated = list(LeaveDatedHoursCertification.objects.filter(membership=member,
        start_date__lte=last_day, end_date__gte=day).order_by('-version'))
    dated_ids = set()
    while day <= last_day:
        term = terms_for_day(member, day, terms, engagements)
        if term.employment_snapshot.get('timezone') != zone.key:
            raise LeaveBalanceConflict('The pharmacy time zone changed after ordinary hours were certified. Review the dated hours and employment-site evidence.', 'LEAVE_ORDINARY_HOURS_REQUIRED')
        term_ids.add(term.pk)
        day_start = max(start, datetime.combine(day, time.min, zone))
        day_end = min(end, datetime.combine(day + timedelta(days=1), time.min, zone))
        intervals, dated_row = _dated_intervals(dated, day, term, zone)
        if dated_row:
            dated_ids.add(dated_row.pk)
        else:
            cycle = term.ordinary_schedule
            if cycle.get('mode') == 'DATED_ONLY':
                raise LeaveBalanceConflict('Certified dated ordinary hours do not cover this date. No recurring work or zero-hours day is assumed.', 'LEAVE_ORDINARY_HOURS_REQUIRED')
            anchor = datetime.strptime(cycle['anchor_date'], '%Y-%m-%d').date()
            index = (day - anchor).days % cycle['cycle_days']
            schedule_day = next((item for item in cycle['days'] if item['day'] == index), None)
            intervals = []
            for pair in (schedule_day['intervals'] if schedule_day else []):
                low, high = minute(pair[0]), minute(pair[1])
                work_start = _recurring_instant(day, low, zone)
                work_end = _recurring_instant(day, high, zone)
                if exact_hours(work_start, work_end) != Fraction(high - low, 60):
                    raise LeaveBalanceConflict('This daylight-saving transition needs dated ordinary-time evidence rather than a recurring clock pattern.')
                intervals.append((work_start.astimezone(UTC), work_end.astimezone(UTC)))
        total = Fraction(0)
        for work_start, work_end in intervals:
            a, b = max(work_start, start), min(work_end, end)
            if b <= a:
                continue
            points = {a, b}
            if charge:
                try:
                    points.update(datetime.combine(day, value, zone) for value in holiday_boundaries(day, pharmacy.state, pharmacy.public_holiday_region)
                                  if a < datetime.combine(day, value, zone) < b)
                except PricingDataError as exc:
                    raise LeaveBalanceConflict('The registered pharmacy holiday scope needs review.', 'LEAVE_HOLIDAY_SCOPE_REQUIRED') from exc
            else:
                points.update(boundary for row in [*leaves, *exceptions] for boundary in (row.start_at, row.end_at) if a < boundary < b)
            points = sorted(points)
            for left, right in zip(points, points[1:]):
                eligible = True
                if charge:
                    try:
                        holiday = resolve_public_holiday(day, pharmacy.state, pharmacy.public_holiday_region, at_time=left.astimezone(zone).time())
                    except PricingDataError as exc:
                        raise LeaveBalanceConflict('The registered pharmacy holiday scope needs review.', 'LEAVE_HOLIDAY_SCOPE_REQUIRED') from exc
                    if holiday.needs_review:
                        raise LeaveBalanceConflict('Verify the pharmacy public-holiday calendar for the requested period.', 'LEAVE_HOLIDAY_SCOPE_REQUIRED')
                    eligible = not holiday.is_public_holiday
                else:
                    eligible = _eligible(left, right, leaves, exceptions)
                hours = exact_hours(left, right) if eligible else Fraction(0)
                total += hours
                segments.append({'start_at': left.isoformat(), 'end_at': right.isoformat(),
                    'ordinary_hours_exact': rational(hours), 'certification_id': term.pk,
                    'annual_weeks': term.coverage['annual_weeks'], 'personal_weeks': term.coverage['personal_weeks'],
                    'eligible': eligible})
        daily.append({'start_at': day_start.isoformat(), 'end_at': day_end.isoformat(),
                      'basis_quantity': decimal_text(rounded(total)), 'engagement_id': term.engagement_id})
        day += timedelta(days=1)
    trace = {'catalog': CATALOG_VERSION, 'certification_ids': sorted(term_ids),
             'dated_hours_certification_ids': sorted(dated_ids),
             'service_revisions': [[row.pk, row.request_hash] for row in exceptions],
             'approved_leave': [[row.pk, row.leave_type, row.start_at.isoformat(), row.end_at.isoformat(), row.updated_at.isoformat()] for row in leaves],
             'pharmacy_holiday_scope': [pharmacy.state, pharmacy.public_holiday_region],
             'segments': segments}
    return daily, trace


def standalone_work_evidence(*, leave, policy):
    daily, trace = ordinary_segments(leave.membership, leave.pharmacy, leave.start_at, leave.end_at, charge=True)
    return {'source': CATALOG_VERSION + ':CERTIFIED_ORDINARY_TIME', 'revision': fingerprint(trace),
            'work_unit': 'ordinary_hours', 'segments': daily, 'calculation': trace}


def accrual_evidence(account, start, end):
    _, trace = ordinary_segments(account.membership, account.scope.pharmacy, start, end)
    exact = Fraction(0)
    for segment in trace['segments']:
        rate = Fraction(segment['annual_weeks'] if account.scope.account_code == 'ANNUAL' else segment['personal_weeks']) / 52
        credit = fraction(segment['ordinary_hours_exact']) * rate
        segment['entitlement_exact'] = rational(credit)
        exact += credit
    trace['entitlement_exact'] = rational(exact)
    return exact, trace
