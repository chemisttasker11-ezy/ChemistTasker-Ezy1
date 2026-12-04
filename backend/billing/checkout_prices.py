"""Canonical platform booking amounts in integer Australian cents."""
FULFILLMENT_PRICES = {
    'price_1T52jFBQXaySV5ukezd5JmzS': 3000,
    'price_1T52jFBQXaySV5ukkXOKPHSV': 1500,
    'price_1T52ilBQXaySV5uksvQy2RTk': 8000,
    'price_1T52imBQXaySV5ukuwLH3ikI': 4000,
}


from .locum_fee_policy import locum_booking_fee_cents, locum_fulfillment_line_item


def fulfillment_fixed_price_id(employment_type, *, is_subscriber):
    return (
        ('price_1T52jFBQXaySV5ukkXOKPHSV' if is_subscriber else 'price_1T52jFBQXaySV5ukezd5JmzS')
        if employment_type == 'LOCUM' else
        ('price_1T52imBQXaySV5ukuwLH3ikI' if is_subscriber else 'price_1T52ilBQXaySV5uksvQy2RTk')
    )


def fulfillment_line_items(shift, offers, *, is_subscriber):
    """One fee computation for the review and the locked checkout preparation.

    Locum workers aggregate unique dates on one post. Existing permanent and
    historical slotless fee paths keep their separate authority.
    """
    from .locum_fees import quote_locum_fee
    from .posting_purchase_operations import require_posting_operation
    require_posting_operation(shift, 'booking_confirmation')

    quote = quote_locum_fee(shift, offers, is_subscriber=is_subscriber)
    if quote is not None:
        return locum_quote_line_items(quote)
    price_id = fulfillment_fixed_price_id(shift.employment_type, is_subscriber=is_subscriber)
    return [{'price': price_id, 'quantity': len(offers)}]


def locum_quote_line_items(quote):
    return [{'price_data': {'currency': 'aud', 'unit_amount': row['gross_cents'],
             'product_data': {'name': 'Locum shift booking'}}, 'quantity': 1}
            for row in quote['workers'] if row['gross_cents'] > 0]


def fulfillment_amount_cents(lines):
    return sum(
        (row['price_data']['unit_amount'] if 'price_data' in row else FULFILLMENT_PRICES[row['price']])
        * row['quantity'] for row in lines
    )
