"""Dated, explicitly selected national-system leave rules; no geographic inference.

Sources reviewed 2026-12-01: Fair Work Act compilation 73 (2026-07-07),
ss 22, 86-89, 95-98; Pharmacy Industry Award MA000012 cl 23.2 and 23.4.
Four/five weeks over 52 and two weeks over 52 are exact ordinary-hours ratios.
They do not supply a worker's ordinary hours or establish legal coverage.
"""
from datetime import date, datetime
from decimal import Decimal

from django.core.exceptions import ValidationError

from .leave_balance_policy import decimal_text, quantity, required_text


CATALOG_VERSION = 'AU_NES_2026_07_07_REVIEW_2026_12_01'
ACT_SOURCE = 'https://www.legislation.gov.au/C2009A00028/2026-07-07/2026-07-07/text/original/epub/OEBPS/document_1/document_1.html'
AWARD_SOURCE = 'https://awards.fairwork.gov.au/MA000012.html'
PERSONAL_SOURCE = 'https://www.fairwork.gov.au/leave/sick-and-carers-leave/paid-sick-and-carers-leave'
ACCOUNT_TYPES = {'ANNUAL': ['ANNUAL'], 'PERSONAL': ['SICK', 'CARER']}


def national_policy(account_code):
    if account_code not in ACCOUNT_TYPES:
        raise ValidationError('Select ANNUAL or the shared PERSONAL account.')
    return {'source': CATALOG_VERSION, 'unit': 'hours', 'leave_types': ACCOUNT_TYPES[account_code],
            'employment_types': ['FULL_TIME', 'PART_TIME'], 'membership_statuses': ['ACCEPTED'],
            'require_active_membership': True, 'approval_basis': 'ELIGIBLE_PROJECTED_AT_LEAVE_DATE',
            'work_unit': 'ordinary_hours', 'charge_factor': '1.000000',
            'accrual_numerator': '4.000000' if account_code == 'ANNUAL' else '2.000000',
            'accrual_denominator': '52.000000', 'rounding': 'HALF_EVEN'}


def exact_date(value, label):
    try:
        return date.fromisoformat(str(value))
    except (ValueError, TypeError) as exc:
        raise ValidationError(f'{label} must be an ISO date.') from exc


def minute(value):
    if not isinstance(value, str) or len(value) != 5:
        raise ValidationError('Ordinary-hours times must be HH:MM.')
    if value == '24:00':
        return 1440
    try:
        parsed = datetime.strptime(value, '%H:%M')
    except ValueError as exc:
        raise ValidationError('Ordinary-hours times must be HH:MM.') from exc
    return parsed.hour * 60 + parsed.minute


def normalise_schedule(raw):
    """Complete recurring ordinary-time cycle, including its declared nonwork days.

    Intervals are paid ordinary work. Meal breaks must be represented as gaps;
    overtime is never an accrual input. A date alone never becomes work time.
    """
    if raw == {'mode': 'DATED_ONLY'}:
        # This is an explicit absence of recurring hours, not a zero-work cycle.
        # Actual complete dated periods must be certified before any calculation.
        return {'mode': 'DATED_ONLY'}
    if not isinstance(raw, dict) or set(raw) != {'cycle_days', 'anchor_date', 'days'}:
        raise ValidationError('Supply a complete ordinary-hours cycle, anchor date and paid intervals.')
    cycle = raw['cycle_days']
    if type(cycle) is not int or cycle not in {7, 14, 28}:
        raise ValidationError('An ordinary-hours cycle must cover 7, 14 or 28 days.')
    anchor = exact_date(raw['anchor_date'], 'Cycle anchor')
    if not isinstance(raw['days'], list) or not raw['days'] or len(raw['days']) > cycle:
        raise ValidationError('A complete cycle needs explicit ordinary working days.')
    days, seen, total = [], set(), 0
    for item in raw['days']:
        if not isinstance(item, dict) or set(item) != {'day', 'intervals'}:
            raise ValidationError('Each ordinary day requires its cycle index and paid intervals.')
        index = item['day']
        if type(index) is not int or index < 0 or index >= cycle or index in seen:
            raise ValidationError('Ordinary cycle days must be unique and within the selected cycle.')
        seen.add(index)
        intervals, previous = [], -1
        if not isinstance(item['intervals'], list) or not item['intervals'] or len(item['intervals']) > 8:
            raise ValidationError('Each working day requires paid ordinary intervals.')
        for pair in item['intervals']:
            if not isinstance(pair, list) or len(pair) != 2:
                raise ValidationError('Each paid interval needs start and end times.')
            start, end = minute(pair[0]), minute(pair[1])
            if start >= end or start < previous:
                raise ValidationError('Paid ordinary intervals cannot overlap or reverse.')
            previous = end
            total += end - start
            intervals.append(pair)
        days.append({'day': index, 'intervals': intervals})
    if total <= 0 or total > 38 * 60 * cycle // 7:
        raise ValidationError('Certify ordinary time only, no more than an average of 38 hours each week.')
    return {'cycle_days': cycle, 'anchor_date': str(anchor), 'days': sorted(days, key=lambda d: d['day'])}


def normalise_coverage(raw):
    required = {'employment_system', 'jurisdiction_reference', 'instrument', 'instrument_reference',
                'scope_reference', 'shiftworker', 'shiftworker_reference', 'annual_weeks',
                'personal_weeks', 'higher_terms_reference'}
    if not isinstance(raw, dict) or set(raw) != required:
        raise ValidationError('Explicit employment-system, instrument and entitlement certification is required.')
    if raw['employment_system'] != 'NATIONAL_SYSTEM':
        raise ValidationError('This catalog supports verified national-system employment only. State-system terms need an applicable source catalog.')
    if not isinstance(raw['instrument'], str) or raw['instrument'] not in {'PHARMACY_AWARD_MA000012', 'ENTERPRISE_AGREEMENT', 'AWARD_AGREEMENT_FREE'}:
        raise ValidationError('Identify the applicable verified Award, agreement or Award/agreement-free scope.')
    if type(raw['shiftworker']) is not bool:
        raise ValidationError('Explicitly certify whether the applicable NES shiftworker definition is met.')
    result = dict(raw)
    for name in ('jurisdiction_reference', 'instrument_reference', 'scope_reference'):
        result[name] = required_text(raw[name], name.replace('_', ' '), 1000)
    if raw['shiftworker']:
        result['shiftworker_reference'] = required_text(raw['shiftworker_reference'], 'Applicable shiftworker evidence', 1000)
    elif raw['shiftworker_reference'] not in ('', None):
        raise ValidationError('Only a qualifying shiftworker certification may include shiftworker evidence.')
    annual, personal = quantity(raw['annual_weeks']), quantity(raw['personal_weeks'])
    minimum = Decimal('5') if raw['shiftworker'] else Decimal('4')
    if annual < minimum or personal < 2 or annual > 52 or personal > 52:
        raise ValidationError('Verified terms cannot fall below the applicable NES floor or exceed a year of ordinary time.')
    if annual > minimum or personal > 2:
        result['higher_terms_reference'] = required_text(raw['higher_terms_reference'], 'Verified higher contractual entitlement', 1000)
    elif raw['higher_terms_reference'] not in ('', None):
        result['higher_terms_reference'] = required_text(raw['higher_terms_reference'], 'Terms reference', 1000)
    result.update(annual_weeks=decimal_text(annual), personal_weeks=decimal_text(personal),
                  shiftworker_reference=result.get('shiftworker_reference') or '',
                  higher_terms_reference=result.get('higher_terms_reference') or '')
    return result
