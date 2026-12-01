"""Owner-approved commercial floor for new locum pharmacist work.

This policy is separate from Award, superannuation and GST calculations. It is
validated at new-work boundaries; historical assignment and invoice reads keep
the rate that the parties already confirmed.
"""
from decimal import Decimal, InvalidOperation

from rest_framework.exceptions import ValidationError

LOCUM_PHARMACIST_MINIMUM = Decimal('50.00')
COMMERCIAL_RATE_POLICY = 'locum-pharmacist-aud50-2026-12-01'


def is_locum_pharmacist(shift=None, *, role_needed=None, employment_type=None):
    if shift is not None:
        role_needed = getattr(shift, 'role_needed', None)
        employment_type = getattr(shift, 'employment_type', None)
    return role_needed == 'PHARMACIST' and employment_type == 'LOCUM'


def commercial_rate_policy():
    return {'version': COMMERCIAL_RATE_POLICY, 'currency': 'AUD',
            'minimum_hourly_rate': str(LOCUM_PHARMACIST_MINIMUM),
            'scope': 'LOCUM_PHARMACIST', 'higher_entitlements_preserved': True}


def validate_commercial_rate(rate, *, shift=None, role_needed=None, employment_type=None,
                             field='agreed_rate', required=False, reason=None):
    """Reject a new rate below the commercial floor without changing its value."""
    if not is_locum_pharmacist(shift, role_needed=role_needed, employment_type=employment_type):
        return
    if rate in (None, '') and not required:
        return  # Flexible/provider work can await an explicit worker agreement.
    message = ('Locum pharmacist work requires at least AUD $50.00 per hour for ABN and TFN. '
               'Higher applicable Award or agreed entitlements still apply.')
    try:
        amount = Decimal(str(rate))
        if isinstance(rate, bool) or not amount.is_finite() or amount < LOCUM_PHARMACIST_MINIMUM:
            raise ValueError
        # A weighted average must not conceal a provider time band below the
        # hourly floor. The existing pricing engine owns those segments.
        for segment in (reason or {}).get('segments', []):
            if segment.get('rate') is not None:
                segment_rate = Decimal(str(segment['rate']))
                if not segment_rate.is_finite() or segment_rate < LOCUM_PHARMACIST_MINIMUM:
                    raise ValueError
    except (InvalidOperation, ValueError, TypeError):
        raise ValidationError({field: message}) from None
