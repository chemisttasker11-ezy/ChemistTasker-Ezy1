"""Read-only age evidence for two recorded payment fact types.

The owner's seven-year creation rule is a product policy input, not a
determination of any record's legal retention or disposal eligibility. Reports
omit account identity archives, other finance categories and legal hold status.
"""
from datetime import datetime, timezone as datetime_timezone

from django.utils import timezone

from .models import ShiftPayment, SubscriptionPaymentReceipt


OWNER_SELECTED_YEARS = 7
_RECORDED_PAYMENT_STATUSES = ('paid', 'partially_refunded', 'refunded')


def _utc_instant(value):
    if not isinstance(value, datetime) or not timezone.is_aware(value):
        return None
    try:
        return value.astimezone(datetime_timezone.utc)
    except (OverflowError, ValueError):
        return None


def nominal_creation_anniversary(created_at):
    """Calculate the nominal seven-calendar-year UTC anniversary only.

    Unknown/naive dates and a leap-day anniversary with no matching calendar
    date are unresolved, rather than guessed. This is not a disposal date.
    """
    created = _utc_instant(created_at)
    if created is None:
        return None
    try:
        return created.replace(year=created.year + OWNER_SELECTED_YEARS)
    except ValueError:
        return None


def _age_counts(rows, as_of):
    counts = {'before_nominal_anniversary': 0, 'at_or_after_nominal_anniversary': 0,
              'unknown_or_ambiguous': 0}
    for value in rows:
        created = _utc_instant(value)
        anniversary = nominal_creation_anniversary(created)
        if created is None or created > as_of or anniversary is None:
            counts['unknown_or_ambiguous'] += 1
        elif as_of < anniversary:
            counts['before_nominal_anniversary'] += 1
        else:
            counts['at_or_after_nominal_anniversary'] += 1
    return counts


def recorded_payment_creation_age_report(*, as_of):
    """Aggregate stored creation instants without reading identifiers or changing records."""
    as_of = _utc_instant(as_of)
    if as_of is None:
        raise ValueError('The report requires an explicit offset-aware observation time.')
    return {
        'as_of_utc': as_of.isoformat(),
        'basis': 'stored_record_creation_utc',
        'owner_selected_years': OWNER_SELECTED_YEARS,
        'disposal_eligibility': 'not_assessed',
        'legal_holds': 'not_assessed_and_unchanged',
        'other_record_categories': 'not_assessed',
        'records': {
            'paid_or_refunded_shift_payment': _age_counts(
                ShiftPayment.objects.filter(status__in=_RECORDED_PAYMENT_STATUSES)
                .order_by().values_list('created_at', flat=True).iterator(), as_of,
            ),
            'subscription_payment_receipt': _age_counts(
                SubscriptionPaymentReceipt.objects.order_by()
                .values_list('created_at', flat=True).iterator(), as_of,
            ),
        },
    }
