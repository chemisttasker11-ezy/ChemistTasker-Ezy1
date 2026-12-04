"""Read-only scheduled pay estimates; not terms, payroll or invoice amounts."""
from datetime import date, datetime, time, timedelta
from decimal import Decimal, DecimalException, ROUND_HALF_UP


from organizations.timezone import unambiguous_wall_time_utc


def _scheduled_base_cents(row, zone):
    day = date.fromisoformat(row['date'])
    start, end = time.fromisoformat(row['start_time']), time.fromisoformat(row['end_time'])
    if start.tzinfo is not None or end.tzinfo is not None or start == end:
        raise ValueError('Unresolved scheduled duration')
    start_at = unambiguous_wall_time_utc(datetime.combine(day, start), zone)
    end_day = day + timedelta(days=1) if end < start else day
    end_at = unambiguous_wall_time_utc(datetime.combine(end_day, end), zone)
    elapsed = end_at - start_at
    unpaid = row['unpaid_break_minutes']
    rate = Decimal(row['agreed_rate'])
    if type(unpaid) is not int or unpaid < 0 or not rate.is_finite() or rate <= 0:
        raise ValueError('Invalid scheduled pay inputs')
    seconds = (
        Decimal(elapsed.days * 86400 + elapsed.seconds - unpaid * 60)
        + Decimal(elapsed.microseconds) / 1_000_000
    )
    if seconds <= 0:
        raise ValueError('Break exceeds scheduled duration')
    cents = rate * seconds * 100 / 3600
    return int(cents.quantize(Decimal('1'), rounding=ROUND_HALF_UP))


def estimate_offer_pay(terms, zone, *, employment_type):
    recruitment = terms.get('recruitment_terms')
    payment = terms.get('payment_preference')
    if terms.get('engagement_kind') == 'STAFF_EMPLOYMENT' or payment not in ('ABN', 'TFN'):
        return None
    estimate = {
        'currency': 'AUD',
        'scheduled_base_cents': None,
        'gst_status': 'NOT_APPLICABLE' if payment == 'TFN' else 'UNCONFIRMED',
        'super_status': 'UNCONFIRMED',
        'status': 'UNAVAILABLE',
    }
    if recruitment:
        estimate['status'] = 'NOT_SCHEDULED'
        if recruitment.get('super_percent') is not None:
            estimate['super_status'] = 'ADVERTISED_RATE'
        return estimate
    if employment_type in ('FULL_TIME', 'PART_TIME'):
        # Legacy dated vacancies may have priced slots but no reviewed
        # recruitment terms. Do not turn an example date into a wage quote.
        return estimate
    rows = terms.get('occurrences')
    if zone is None or not rows or terms.get('award_payroll_review_required'):
        return estimate
    try:
        estimate['scheduled_base_cents'] = sum(_scheduled_base_cents(row, zone) for row in rows)
    except (DecimalException, KeyError, TypeError, ValueError, OverflowError):
        # One unknown date makes the whole offer total unavailable, never partial.
        return estimate
    base = estimate['scheduled_base_cents']
    # Registration and invoice-editor defaults are not agreement that this
    # supply is taxable or that the offered rate excludes GST. Until both
    # are established by the engagement contract, do not quote a GST amount
    # or an invoice total. This read-only estimate never blocks acceptance.
    if payment == 'TFN':
        estimate['scheduled_payment_cents'] = base

    if payment == 'ABN' and terms.get('super_payable_confirmed') is True:
        try:
            percent = Decimal(terms['agreed_super_percent'])
            if percent.is_finite() and 0 < percent <= 100:
                super_cents = int((base * percent / 100).quantize(Decimal('1'), rounding=ROUND_HALF_UP))
                estimate.update(super_status='AGREED_ON_TOP', super_cents=super_cents,
                                agreed_super_percent=str(percent))
        except (DecimalException, KeyError, TypeError, ValueError):
            # Legacy terms may flag payable super without a recorded rate.
            pass

    estimate['status'] = 'ESTIMATED'
    return estimate
