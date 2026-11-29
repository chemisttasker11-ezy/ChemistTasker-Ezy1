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
