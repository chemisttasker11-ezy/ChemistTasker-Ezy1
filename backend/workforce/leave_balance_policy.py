"""Exact mechanics and explicit adapters; this module contains no entitlement rates."""
from decimal import Decimal, InvalidOperation, ROUND_DOWN, ROUND_HALF_EVEN, ROUND_HALF_UP, localcontext
import hashlib
import json

from django.core.exceptions import ValidationError


PRECISION = Decimal('0.000001')
ROUNDING = {'DOWN': ROUND_DOWN, 'HALF_EVEN': ROUND_HALF_EVEN, 'HALF_UP': ROUND_HALF_UP}
LEAVE_TYPES = {'ANNUAL', 'SICK', 'CARER', 'COMPASSIONATE', 'STUDY', 'UNPAID', 'OTHER'}


class LeaveBalanceConflict(ValidationError):
    def __init__(self, message, code='LEAVE_BALANCE_REFRESH_REQUIRED'):
        super().__init__(message, code=code)


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False)


def fingerprint(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def quantity(value, *, signed=False):
    if isinstance(value, bool) or not isinstance(value, (str, int, Decimal)):
        raise ValidationError('Quantities must be exact decimal strings, not floating-point values.')
    try:
        amount = Decimal(value)
        valid = amount.is_finite() and abs(amount) < Decimal('1000000000000')
        valid = valid and amount == amount.quantize(PRECISION)
    except (InvalidOperation, ValueError, TypeError):
        valid = False
    if not valid or (not signed and amount < 0):
        raise ValidationError('Quantity must be finite, in range and exact to at most six decimal places.')
    return amount


def decimal_text(value):
    return format(quantity(value, signed=True), '.6f')


def required_text(value, label, maximum=255):
    if not isinstance(value, str) or not value.strip() or len(value) > maximum:
        raise ValidationError(f'{label} is required and must contain at most {maximum} characters.')
    return value.strip()


def validate_policy(payload):
    """A selected authority supplies these values; none has a deployed default."""
    if not isinstance(payload, dict):
        raise ValidationError('An explicit versioned entitlement policy is required.')
    required = {'source', 'unit', 'leave_types', 'employment_types', 'membership_statuses',
                'require_active_membership', 'approval_basis', 'work_unit', 'charge_factor',
                'accrual_numerator', 'accrual_denominator', 'rounding'}
    if set(payload) != required:
        raise ValidationError('The policy must explicitly supply all supported policy inputs.')
    result = dict(payload)
    for name in ('source', 'unit', 'work_unit'):
        result[name] = required_text(result[name], name, 500 if name == 'source' else 32)
    for name, permitted in (
        ('leave_types', LEAVE_TYPES),
        ('employment_types', {'FULL_TIME', 'PART_TIME', 'CASUAL'}),
        ('membership_statuses', {'PENDING', 'ACCEPTED', 'REJECTED', 'LEFT'}),
    ):
        values = result[name]
        if not isinstance(values, list) or not values or any(not isinstance(v, str) for v in values):
            raise ValidationError(f'{name} must explicitly list covered values.')
        if len(values) != len(set(values)) or not set(values) <= permitted:
            raise ValidationError(f'{name} contains an unsupported or duplicate value.')
        result[name] = sorted(values)
    if not isinstance(result['require_active_membership'], bool):
        raise ValidationError('Membership eligibility must explicitly state its active-status requirement.')
    if result['approval_basis'] not in {'POSTED_AS_OF_APPROVAL', 'ELIGIBLE_PROJECTED_AT_LEAVE_DATE'}:
        raise ValidationError('Select an explicit supported approval basis.')
    if not isinstance(result['rounding'], str) or result['rounding'] not in ROUNDING:
        raise ValidationError('An explicit supported rounding method is required.')
    for name in ('charge_factor', 'accrual_numerator', 'accrual_denominator'):
        result[name] = decimal_text(quantity(result[name]))
    if quantity(result['accrual_denominator']) == 0:
        raise ValidationError('Accrual denominator must be greater than zero.')
    return result


def calculate(policy, basis, *, accrual=False):
    basis = quantity(basis)
    with localcontext() as context:
        context.prec = 60
        if accrual:
            amount = basis * quantity(policy['accrual_numerator']) / quantity(policy['accrual_denominator'])
        else:
            amount = basis * quantity(policy['charge_factor'])
        return quantity(amount.quantize(PRECISION, rounding=ROUNDING[policy['rounding']]))
