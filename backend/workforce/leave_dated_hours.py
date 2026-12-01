"""Explicit complete dated ordinary hours, including offset-specific DST evidence."""
from datetime import datetime, time, timedelta, timezone as datetime_timezone
from fractions import Fraction
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError
from django.db import transaction

from organizations.timezone import get_pharmacy_timezone
from .leave_balance_ledger import aware_time, policy_date
from .leave_balance_policy import LeaveBalanceConflict, fingerprint, required_text
from .leave_certification import lock_certification_member, recheck_certified_accounts
from .leave_entitlement_models import LeaveDatedHoursCertification
from .leave_ordinary_time import exact_hours, terms_for_day
from .models import WorkforceLeaveRequest


def normalise_dated_days(days, start, end, zone):
    """Every date is explicit, including nonworking days; gaps are unpaid breaks."""
    if not isinstance(days, list) or len(days) != (end - start).days + 1:
        raise ValidationError('Certify every date in the complete period, using an empty interval list for a nonworking day.')
    result = []
    for offset, value in enumerate(days):
        day = start + timedelta(days=offset)
        if not isinstance(value, dict) or set(value) != {'date', 'intervals'} or value['date'] != str(day):
            raise ValidationError('Dated ordinary hours must contain each ordered date exactly once.')
        pairs = value['intervals']
        if not isinstance(pairs, list) or len(pairs) > 16:
            raise ValidationError('Use at most sixteen paid ordinary intervals per date.')
        lower = datetime.combine(day, time.min, zone).astimezone(datetime_timezone.utc)
        upper = datetime.combine(day + timedelta(days=1), time.min, zone).astimezone(datetime_timezone.utc)
        intervals, previous = [], lower
        for pair in pairs:
            if not isinstance(pair, list) or len(pair) != 2 or any(not isinstance(at, str) for at in pair):
                raise ValidationError('Dated ordinary intervals require two explicit offset-bearing instants.')
            low, high = aware_time(pair[0], 'Ordinary interval start'), aware_time(pair[1], 'Ordinary interval end')
            # Validate each supplied wall clock and offset against the actual site
            # zone. An impossible spring clock time cannot normalize into validity.
            for supplied, parsed in zip(pair, (low, high)):
                try:
                    original = datetime.fromisoformat(supplied.replace('Z', '+00:00'))
                except ValueError as exc:
                    raise ValidationError('Use complete ISO local dates and clock times with their explicit offsets.') from exc
                local = parsed.astimezone(zone)
                if original.utcoffset() != local.utcoffset() or original.replace(tzinfo=None) != local.replace(tzinfo=None):
                    raise ValidationError('Each dated clock time and offset must exist in the certified pharmacy time zone.')
            if low < previous or low < lower or high > upper or high <= low:
                raise ValidationError('Use ordered nonoverlapping intervals within each local date; split overnight work at midnight.')
            previous = high
            intervals.append([low.isoformat(), high.isoformat()])
        result.append({'date': str(day), 'intervals': intervals})
    return result


@transaction.atomic
def certify_dated_hours(actor, pharmacy, *, membership_id, expected_version, start_date, end_date,
                        days, source_reference, agreement_reference, request_key):
    if type(expected_version) is not int or expected_version < 0:
        raise ValidationError('Review the exact current dated-hours certification revision.')
    start, end = policy_date(start_date, 'First ordinary date'), policy_date(end_date, 'Last ordinary date')
    length = (end - start).days + 1
    if length not in {7, 14, 28}:
        raise ValidationError('Certify a complete seven, fourteen or twenty-eight day ordinary-hours period.')
    source_reference = required_text(source_reference, 'Dated ordinary-hours source', 1000)
    agreement_reference = required_text(agreement_reference, 'Accepted ordinary-hours agreement or dated variation', 1000)
    request_key = required_text(request_key, 'Dated-hours request identity', 255)
    actor, authority, member, accounts = lock_certification_member(actor, pharmacy, membership_id, 'MANAGE_WORK_EVIDENCE')
    old = LeaveDatedHoursCertification.objects.filter(membership=member, request_key=request_key).first()
    # Recover an already-authorized result using its retained site zone, even
    # if the current site has since changed. Current actor authority is still
    # checked above; new commands always use today's pharmacy scope.
    zone = ZoneInfo(old.employment_evidence['timezone']) if old else get_pharmacy_timezone(pharmacy)
    normalized = normalise_dated_days(days, start, end, zone)
    request = {'membership_id': member.pk, 'expected_version': expected_version, 'start_date': str(start),
        'end_date': str(end), 'days': normalized, 'source_reference': source_reference,
        'agreement_reference': agreement_reference, 'actor_id': actor.pk, 'timezone': zone.key}
    digest = fingerprint(request)
    if old:
        if old.request_hash != digest:
            raise LeaveBalanceConflict('This dated-hours identity has already certified different evidence.')
        return old
    previous = LeaveDatedHoursCertification.objects.filter(membership=member).order_by('-version').first()
    if (previous.version if previous else 0) != expected_version:
        raise LeaveBalanceConflict('Dated ordinary evidence changed. Refresh its current revision.')
    term_ids, evidence, total = set(), [], Fraction(0)
    for value in normalized:
        term = terms_for_day(member, policy_date(value['date'], 'Ordinary date'))
        if term.employment_snapshot.get('timezone') != zone.key:
            raise LeaveBalanceConflict('Review employment-site coverage before certifying dated ordinary hours.')
        term_ids.add(term.pk)
        evidence.append({'date': value['date'], 'certification_id': term.pk,
                         'certification_hash': term.request_hash, 'engagement_id': term.engagement_id})
        total += sum((exact_hours(aware_time(pair[0], 'Start'), aware_time(pair[1], 'End'))
                      for pair in value['intervals']), Fraction(0))
    if len(term_ids) != 1:
        raise ValidationError('A complete dated hours period must stay within one certified employment basis.')
    term = terms_for_day(member, start)
    limit = Fraction(38 * length, 7)
    if total > limit or (term.coverage['instrument'] == 'PHARMACY_AWARD_MA000012'
            and term.employment_snapshot['employment_type'] == 'FULL_TIME' and total != limit):
        raise ValidationError('Dated ordinary hours must respect the certified 38-hour averaging period; exclude overtime and record absences separately.')
    low, high = datetime.combine(start, time.min, zone), datetime.combine(end + timedelta(days=1), time.min, zone)
    # A different charge basis cannot silently revise an already approved debit.
    if WorkforceLeaveRequest.objects.filter(membership=member, status='APPROVED', start_at__lt=high,
            end_at__gt=low, leave_type__in=['ANNUAL', 'SICK', 'CARER']).exists():
        raise LeaveBalanceConflict('Withdraw or correct affected approved leave before changing its dated ordinary-hours basis.')
    for account in accounts:
        for entry in account.entries.filter(kind='ACCRUAL', reversal__isnull=True):
            prior_start, prior_end = entry.evidence.get('period_start'), entry.evidence.get('period_end')
            if prior_start and prior_end and aware_time(prior_start, 'Accrued start') < high and low < aware_time(prior_end, 'Accrued end'):
                raise LeaveBalanceConflict('Posted service overlaps these dated hours. Record its linked reversal before certifying changed evidence.')
    row = LeaveDatedHoursCertification.objects.create(membership=member, version=expected_version + 1,
        start_date=start, end_date=end, days=normalized, employment_evidence={'timezone': zone.key, 'days': evidence},
        source_reference=source_reference, agreement_reference=agreement_reference, request_key=request_key,
        request_hash=digest, recorded_by=actor, authority_reference=authority)
    recheck_certified_accounts(accounts)
    return row
