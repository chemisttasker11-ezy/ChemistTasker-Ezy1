"""Existing published fulfillment fee contract, in Australian cents per offer."""
FULFILLMENT_PRICES = {
    'price_1T52jFBQXaySV5ukezd5JmzS': 3000,
    'price_1T52jFBQXaySV5ukkXOKPHSV': 1500,
    'price_1T52ilBQXaySV5uksvQy2RTk': 8000,
    'price_1T52imBQXaySV5ukuwLH3ikI': 4000,
}


def locum_fulfillment_line_item(day_count):
    return {
        'price_data': {
            'currency': 'aud',
            'unit_amount': 3000 + 2000 * (day_count - 1),
            'product_data': {'name': 'Locum shift booking'},
        },
        'quantity': 1,
    }
