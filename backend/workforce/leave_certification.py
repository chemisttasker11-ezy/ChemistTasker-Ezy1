"""Owner/designated-administrator certification of authoritative leave inputs."""
from datetime import datetime, time, timedelta

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from organizations.identity_reads import lock_admin_foundations
from organizations.timezone import get_pharmacy_timezone
from .models import EmploymentEngagement
from .leave_balance_authorization import require_write_authority
from .leave_balance_ledger import (aware_time, configure_policy, lock_members, lock_policy_gates,
                                  lock_scoped_accounts, policy_date)
from .leave_balance_models import LeaveBalanceScope
from .leave_balance_policy import LeaveBalanceConflict, fingerprint, required_text
from .leave_balance_budget import require_funded_obligations
from .leave_entitlement_catalog import CATALOG_VERSION, minute, national_policy, normalise_coverage, normalise_schedule
from .leave_entitlement_models import LeaveEmploymentCertification, LeaveServiceException, LeaveSourceRevision


def recheck_certified_accounts(accounts):
    """Setup may precede openings/source selection; existing promises may not."""
    for account in accounts:
        policy = account.scope.current_policy
        if (account.initialized_at is not None and policy is not None
                and policy.inputs.get('source') == CATALOG_VERSION
                and LeaveSourceRevision.objects.filter(account=account).exists()):
            require_funded_obligations(account)


def lock_certification_member(actor, pharmacy, membership_id, operation):
    if type(membership_id) is not int or membership_id < 1:
        raise ValidationError('Choose a valid employee membership.')
    lock_admin_foundations([], [pharmacy.pk])
    member = lock_members([membership_id], participant_ids=[actor.pk])[membership_id]
    if member.pharmacy_id != pharmacy.pk:
        raise ValidationError('The employee is outside this pharmacy.')
    lock_policy_gates([pharmacy.pk])
    pairs = [(membership_id, pk) for pk in LeaveBalanceScope.objects.filter(pharmacy=pharmacy).values_list('pk', flat=True)]
    accounts = lock_scoped_accounts({member.pk: member}, pairs)
    pharmacy.refresh_from_db()
    actor, authority = require_write_authority(actor, pharmacy, operation)
    return actor, authority, member, [row[2] for row in accounts.values() if row[2] is not None]


@transaction.atomic
def configure_national_accounts(actor, pharmacy, *, effective_from, expected_versions):
    if not isinstance(expected_versions, dict) or set(expected_versions) != {'ANNUAL', 'PERSONAL'}:
        raise ValidationError('Review both annual and shared personal/carer policy revisions.')
    return [configure_policy(actor, pharmacy, code, expected_version=expected_versions[code],
        effective_from=effective_from, effective_to=None, inputs=national_policy(code))
        for code in ('ANNUAL', 'PERSONAL')]


def canonical_part_time_schedule(engagement, anchor):
    pattern = engagement.ordinary_hours_pattern
    if not isinstance(pattern, dict) or not pattern.get('days'):
        raise LeaveBalanceConflict('The accepted part-time engagement has no complete written ordinary-hours pattern.')
    days = []
    for row in pattern['days']:
        end = '24:00' if row['end_time'] == '00:00' else row['end_time']
        if row.get('meal_break_minutes'):
            meal_start = row['meal_break_start']
            hours, minutes = map(int, meal_start.split(':'))
            finish = hours * 60 + minutes + row['meal_break_minutes']
            meal_end = f'{finish // 60:02d}:{finish % 60:02d}'
            intervals = [[row['start_time'], meal_start], [meal_end, end]]
        else:
            intervals = [[row['start_time'], end]]
        days.append({'day': (row['weekday'] - anchor.weekday()) % 7, 'intervals': intervals})
    return normalise_schedule({'cycle_days': 7, 'anchor_date': str(anchor), 'days': days})


@transaction.atomic
def certify_employment(actor, pharmacy, *, membership_id, engagement_id, expected_version,
                       effective_from, effective_to, coverage, ordinary_schedule,
                       use_engagement_pattern, source_reference, request_key):
    if type(expected_version) is not int or expected_version < 0 or type(engagement_id) is not int:
        raise ValidationError('Exact employment and certification revisions are required.')
    if type(use_engagement_pattern) is not bool:
        raise ValidationError('Choose an explicit ordinary-hours source.')
    start, end = policy_date(effective_from, 'Certification start'), policy_date(effective_to, 'Certification end') if effective_to else None
    if end and end < start:
        raise ValidationError('Certification dates are reversed.')
    coverage = normalise_coverage(coverage)
    source_reference = required_text(source_reference, 'Ordinary-hours and coverage evidence', 1000)
    request_key = required_text(request_key, 'Certification request identity', 255)
    actor, authority, member, accounts = lock_certification_member(actor, pharmacy, membership_id, 'MANAGE_WORK_EVIDENCE')
    request = {'membership_id': member.pk, 'engagement_id': engagement_id, 'expected_version': expected_version,
               'effective_from': str(start), 'effective_to': str(end) if end else None,
               'coverage': coverage, 'ordinary_schedule': ordinary_schedule,
               'use_engagement_pattern': use_engagement_pattern, 'source_reference': source_reference,
               'actor_id': actor.pk}
    digest = fingerprint(request)
    old = LeaveEmploymentCertification.objects.filter(membership=member, request_key=request_key).first()
    if old:
        if old.request_hash != digest:
            raise LeaveBalanceConflict('This certification identity has already recorded different terms.')
        return old
    previous = LeaveEmploymentCertification.objects.filter(membership=member).order_by('-version').first()
    if (previous.version if previous else 0) != expected_version:
        raise LeaveBalanceConflict('The employee leave certification changed. Refresh before certifying.')
    if previous and start < previous.effective_from:
        raise ValidationError('A successor certification cannot precede its earlier recorded effective date.')
    engagement = EmploymentEngagement.objects.select_for_update().filter(pk=engagement_id, membership=member).first()
    if engagement is None or engagement.employment_type not in {'FULL_TIME', 'PART_TIME'}:
        raise ValidationError('Paid annual and personal/carer accrual requires a dated permanent employee engagement.')
    if start < engagement.effective_from or (engagement.effective_to and (end is None or end > engagement.effective_to)):
        raise ValidationError('The certification must stay inside its authoritative employment period.')
    if use_engagement_pattern:
        if engagement.employment_type != 'PART_TIME' or ordinary_schedule is not None:
            raise ValidationError('Use the canonical written pattern for part-time employment only, without a second schedule.')
        schedule = canonical_part_time_schedule(engagement, start)
    else:
        schedule = normalise_schedule(ordinary_schedule)
        if engagement.employment_type == 'PART_TIME':
            raise ValidationError('Update the canonical written part-time engagement before certifying changed ordinary hours.')
    if (coverage['instrument'] == 'PHARMACY_AWARD_MA000012' and engagement.employment_type == 'FULL_TIME'
            and schedule.get('mode') != 'DATED_ONLY'):
        minutes = sum(minute(pair[1]) - minute(pair[0]) for day in schedule['days'] for pair in day['intervals'])
        if minutes * 7 != 38 * 60 * schedule['cycle_days']:
            raise ValidationError('The certified Pharmacy Award full-time cycle must represent an average 38 ordinary hours each week.')
    zone = get_pharmacy_timezone(pharmacy)
    for account in accounts:
        for entry in account.entries.filter(kind='ACCRUAL', reversal__isnull=True):
            period_end = entry.evidence.get('period_end')
            if period_end and aware_time(period_end, 'Accrued period end') > datetime.combine(start, time.min, zone):
                raise LeaveBalanceConflict('Existing accrued service overlaps these changed terms. Record its linked correction first.')
    snapshot = {'id': engagement.pk, 'public_id': str(engagement.public_id),
                'employment_type': engagement.employment_type, 'ordinary_hours_pattern': engagement.ordinary_hours_pattern,
                'timezone': zone.key}
    row = LeaveEmploymentCertification.objects.create(membership=member, engagement=engagement,
        version=expected_version + 1, effective_from=start, effective_to=end, coverage=coverage,
        ordinary_schedule=schedule, employment_snapshot=snapshot, source_reference=source_reference,
        request_key=request_key, request_hash=digest, recorded_by=actor, authority_reference=authority)
    recheck_certified_accounts(accounts)
    return row


@transaction.atomic
def certify_service_exception(actor, pharmacy, *, membership_id, source_key, expected_version,
                              start_at, end_at, treatment, source_reference):
    if type(expected_version) is not int or expected_version < 0:
        raise ValidationError('Review the exact previous service-evidence revision.')
    source_key = required_text(source_key, 'Service source identity', 255)
    source_reference = required_text(source_reference, 'Applicable service-period authority', 1000)
    start, end = aware_time(start_at, 'Service start'), aware_time(end_at, 'Service end')
    if end <= start or end - start > timedelta(days=3660):
        raise ValidationError('Service evidence needs a valid bounded period.')
    if treatment not in {value for value, _ in LeaveServiceException._meta.get_field('treatment').choices}:
        raise ValidationError('Choose a supported, legally scoped service treatment.')
    actor, authority, member, accounts = lock_certification_member(actor, pharmacy, membership_id, 'MANAGE_WORK_EVIDENCE')
    digest = fingerprint({'membership_id': member.pk, 'source_key': source_key,
        'version': expected_version + 1, 'start_at': start.isoformat(), 'end_at': end.isoformat(),
        'treatment': treatment, 'source_reference': source_reference, 'actor_id': actor.pk})
    existing = LeaveServiceException.objects.filter(membership=member, source_key=source_key).order_by('-version').first()
    if existing and existing.version == expected_version + 1 and existing.request_hash == digest:
        return existing
    if (existing.version if existing else 0) != expected_version:
        raise LeaveBalanceConflict('The service source changed. Refresh its recorded revision.')
    changed_intervals = [(start, end)]
    if existing:
        changed_intervals.append((existing.start_at, existing.end_at))
    for account in accounts:
        for entry in account.entries.filter(kind='ACCRUAL', reversal__isnull=True):
            prior_start, prior_end = entry.evidence.get('period_start'), entry.evidence.get('period_end')
            if prior_start and prior_end and any(
                aware_time(prior_start, 'Accrued start') < high and low < aware_time(prior_end, 'Accrued end')
                for low, high in changed_intervals
            ):
                raise LeaveBalanceConflict('This service period already accrued. Reverse the affected source before correcting its evidence.')
    row = LeaveServiceException.objects.create(membership=member, source_key=source_key,
        version=expected_version + 1, start_at=start, end_at=end, treatment=treatment,
        source_reference=source_reference, request_hash=digest, recorded_by=actor, authority_reference=authority)
    recheck_certified_accounts(accounts)
    return row
