"""Explicit scoped balance facts for the original pay-classification controls.

These quantities are synthetic. The classification suite makes no entitlement
calculation claim; the standalone suite covers the legal catalog/ordinary time.
"""
from datetime import timedelta

from django.db.models import Q
from django.test import override_settings
from django.utils import timezone

from workforce.models import EmploymentEngagement
from workforce.leave_balance_ledger import configure_policy
from workforce.leave_balance_imports import import_openings, preview_openings
from workforce.leave_balance_models import LeaveBalanceScope


def classification_work_source(*, leave, policy):
    rows = list(EmploymentEngagement.objects.filter(membership_id=leave.membership_id).order_by('effective_from'))
    boundaries = {leave.start_at, leave.end_at}
    from datetime import datetime, time
    from organizations.timezone import get_pharmacy_timezone
    zone = get_pharmacy_timezone(leave.pharmacy)
    for row in rows:
        for day in (row.effective_from, row.effective_to + timedelta(days=1) if row.effective_to else None):
            if day is not None:
                at = datetime.combine(day, time.min, zone)
                if leave.start_at < at < leave.end_at:
                    boundaries.add(at)
    points = sorted(boundaries)
    segments = []
    for start, end in zip(points, points[1:]):
        day = start.astimezone(zone).date()
        matching = [row for row in rows if row.effective_from <= day and (row.effective_to is None or row.effective_to >= day)]
        # The canonical engine itself rejects ambiguity; the fixture never
        # hides a second engagement or manufactures employment authority.
        row = matching[0] if matching else None
        segments.append({'start_at': start.isoformat(), 'end_at': end.isoformat(),
            'basis_quantity': '0' if row and row.employment_type == 'CASUAL' else '1',
            'engagement_id': row.pk if row else None})
    return {'source': 'SYNTHETIC_CLASSIFICATION_WORK_EVIDENCE', 'revision': 'classification-fixture-v1',
            'work_unit': 'classification-fixture-hours', 'segments': segments}


def prepare_classification_balance(fixture):
    if getattr(fixture, '_classification_balance_ready', False):
        return
    fixture._classification_balance_ready = True
    fixture.enterContext(override_settings(LEAVE_BALANCE_WORK_EVIDENCE_ADAPTER=
        'workforce.tests.leave_classification_support.classification_work_source'))
    if LeaveBalanceScope.objects.filter(pharmacy=fixture.pharmacy).exists():
        return
    at = timezone.now() - timedelta(days=1)
    policy = configure_policy(fixture.owner, fixture.pharmacy, 'CLASSIFICATION_FIXTURE', expected_version=0,
        effective_from=at.date(), effective_to=None, inputs={
            'source': 'synthetic://classification-scope/v1', 'unit': 'classification-fixture-hours',
            'leave_types': ['ANNUAL', 'SICK', 'CARER'], 'employment_types': ['FULL_TIME', 'PART_TIME', 'CASUAL'],
            'membership_statuses': ['ACCEPTED'], 'require_active_membership': True,
            'approval_basis': 'POSTED_AS_OF_APPROVAL', 'work_unit': 'classification-fixture-hours',
            'charge_factor': '1', 'accrual_numerator': '0', 'accrual_denominator': '1', 'rounding': 'HALF_EVEN'})
    rows = [{'membership_id': fixture.member.pk, 'account_code': 'CLASSIFICATION_FIXTURE', 'policy_version': policy.version,
             'expected_revision': 0, 'quantity': '1000', 'unit': 'classification-fixture-hours', 'as_of': at.isoformat()}]
    preview = preview_openings(fixture.owner, fixture.pharmacy, rows,
        source_reference='Synthetic classification-only certified opening', cutover_policy='Synthetic fixture; no accrual claim')
    import_openings(fixture.owner, fixture.pharmacy, 'classification-opening', rows,
        source_reference='Synthetic classification-only certified opening', cutover_policy='Synthetic fixture; no accrual claim',
        preview_hash=preview['preview_hash'])


def classification_balance_token(fixture, leave):
    prepare_classification_balance(fixture)
    from workforce.leave_balance_estimates import leave_balance_projection
    return leave_balance_projection(leave)['approval_token']
