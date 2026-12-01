"""Existing published fulfillment fee contract, in Australian cents per offer."""
FULFILLMENT_PRICES = {
    'price_1T52jFBQXaySV5ukezd5JmzS': 3000,
    'price_1T52jFBQXaySV5ukkXOKPHSV': 1500,
    'price_1T52ilBQXaySV5uksvQy2RTk': 8000,
    'price_1T52imBQXaySV5ukuwLH3ikI': 4000,
}


def locum_booking_fee_cents(day_count):
    """Approved fee per worker on one post, in integer Australian cents."""
    if type(day_count) is not int or day_count < 1:
        raise ValueError('A locum booking must include at least one booked day.')
    return 3000 + 2000 * (day_count - 1)


def locum_fulfillment_line_item(day_count):
    return {
        'price_data': {
            'currency': 'aud',
            'unit_amount': locum_booking_fee_cents(day_count),
            'product_data': {'name': 'Locum shift booking'},
        },
        'quantity': 1,
    }


def fulfillment_fixed_price_id(employment_type, *, is_subscriber):
    return (
        ('price_1T52jFBQXaySV5ukkXOKPHSV' if is_subscriber else 'price_1T52jFBQXaySV5ukezd5JmzS')
        if employment_type == 'LOCUM' else
        ('price_1T52imBQXaySV5ukuwLH3ikI' if is_subscriber else 'price_1T52ilBQXaySV5uksvQy2RTk')
    )


def fulfillment_line_items(shift, offers, *, is_subscriber):
    """One fee computation for the review and the locked checkout preparation.

    Keep the existing subscriber prices until an owner decision defines their
    interaction with the newer per-worker day schedule.
    """
    from shifts.occurrences import accepted_occurrences, uses_posted_booking_policy
    from shifts.pricing import expand_shift_slots
    from .posting_purchase_operations import require_posting_operation
    require_posting_operation(shift, 'booking_confirmation')

    is_locum = shift.employment_type == 'LOCUM'
    if is_locum and not is_subscriber and not shift.is_roster_container and all(
            uses_posted_booking_policy(offer) for offer in offers):
        dates = {}
        for offer in offers:
            dates.setdefault(offer.user_id, set()).update(
                row['date'] for row in accepted_occurrences(offer, expand_shift_slots(shift)))
        if any(dates.values()):
            return [locum_fulfillment_line_item(len(days)) for _, days in sorted(dates.items()) if days]
    price_id = fulfillment_fixed_price_id(shift.employment_type, is_subscriber=is_subscriber)
    return [{'price': price_id, 'quantity': len(offers)}]


def fulfillment_amount_cents(lines):
    return sum(
        (row['price_data']['unit_amount'] if 'price_data' in row else FULFILLMENT_PRICES[row['price']])
        * row['quantity'] for row in lines
    )
