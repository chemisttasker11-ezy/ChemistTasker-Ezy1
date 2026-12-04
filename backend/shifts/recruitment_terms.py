"""Employment recruitment disclosures, without creating payroll or a roster.

The caller admits only approved purchased slotless permanent advertisements.
The existing offer consent, fingerprint and frozen snapshot own acceptance.
"""
from copy import deepcopy
from decimal import Decimal


def _money(value):
    return f'{Decimal(str(value)):.2f}' if value is not None else None


def build_purchased_recruitment_terms(*, shift, user, offer, conditions, booking_source, pharmacy_abn):
    if offer and offer.engagement_terms_accepted_at and offer.engagement_terms_snapshot:
        # Accepted recruitment and pre-existing agreements retain their exact
        # historical wording/rates; an advertisement edit is not new consent.
        return deepcopy(offer.engagement_terms_snapshot)

    pharmacy = shift.pharmacy
    pay = {field: _money(getattr(shift, field, None)) for field in (
        'min_hourly_rate', 'max_hourly_rate', 'min_annual_salary', 'max_annual_salary', 'super_percent',
    )}
    hourly, annual = pay['min_hourly_rate'] is not None, pay['min_annual_salary'] is not None
    pay_basis = 'HOURLY_AND_ANNUAL' if hourly and annual else ('ANNUAL' if annual else 'HOURLY')
    label = 'Full-time' if shift.employment_type == 'FULL_TIME' else 'Part-time'
    statements = [f'{label} employment vacancy.']
    if hourly:
        statements.append(f"Advertised hourly pay: AUD{pay['min_hourly_rate']}–AUD{pay['max_hourly_rate']}/hour.")
    if annual:
        statements.append(f"Advertised annual salary: AUD{pay['min_annual_salary']}–AUD{pay['max_annual_salary']}/year.")
    if pay['super_percent'] is not None:
        statements.append(f"Advertised superannuation: {pay['super_percent']}%.")
    statements.extend([
        'No additional successful-hire platform fee applies to this purchased vacancy.',
        'Acceptance records these recruitment terms. The pharmacy and worker must separately finalize employment and payroll arrangements.',
    ])
    return {
        'version': 1, **conditions, 'acceptance_required': True,
        'engagement_kind': 'SHIFT_EMPLOYMENT', 'settlement_channel': 'TIMESHEET_ONLY',
        'payment_preference': 'TFN', 'employment_type': shift.employment_type,
        'pharmacy_id': pharmacy.pk, 'pharmacy_name': pharmacy.name, 'pharmacy_abn': pharmacy_abn,
        'worker_id': user.pk, 'worker_name': user.get_full_name() or user.email,
        'role': shift.role_needed, 'shift_id': shift.pk, 'source_visibility': shift.visibility,
        'booking_source': booking_source, 'occurrences': [], 'pay_basis': pay_basis,
        'recruitment_terms': {'version': 1, 'currency': 'AUD', **pay, 'later_hire_fee_cents': 0},
        'payroll_enabled': bool(getattr(pharmacy, 'use_chemisttasker_payroll', False)),
        'payroll_requested': False, 'payroll_setup_status': 'NOT_USED',
        'payroll_target_settlement_channel': None, 'payroll_missing_fields': [],
        'payroll_activation_required': False,
        'facilitator_notice': 'ChemistTasker records the recruitment offer and acceptance. The proposed employment is between the pharmacy/employer and the worker.',
        'relationship_notice': ' '.join(statements),
        'legal_review_notice': 'Applicable employment entitlements remain subject to the final employment arrangements and relevant law. This recruitment record does not calculate or certify employee payroll.',
        'accepted_at': None, 'accepted_by_user_id': None,
    }
