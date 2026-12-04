"""Owner-approved, exact integer-cent locum schedule; no account or provider effects."""

def locum_booking_fee_cents(day_count, *, is_subscriber=False):
    """Approved fee per worker on one post, in integer Australian cents."""
    if type(day_count) is not int or day_count < 1:
        raise ValueError('A locum booking must include at least one booked day.')
    standard = 3000 + 2000 * (day_count - 1)
    return standard // 2 if is_subscriber else standard


def locum_fulfillment_line_item(day_count, *, is_subscriber=False, prior_day_count=0):
    amount = locum_booking_fee_cents(day_count, is_subscriber=is_subscriber)
    if type(prior_day_count) is not int or prior_day_count < 0 or prior_day_count >= day_count:
        raise ValueError('A paid locum booking must add a new day.')
    if prior_day_count:
        amount -= locum_booking_fee_cents(prior_day_count, is_subscriber=is_subscriber)
    return {
        'price_data': {
            'currency': 'aud',
            'unit_amount': amount,
            'product_data': {'name': 'Locum shift booking'},
        },
        'quantity': 1,
    }

