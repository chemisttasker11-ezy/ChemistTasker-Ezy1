"""Pure, Decimal-only invoice calculations. No database or UI dependencies.

Super is a contribution payable to a fund, never automatically worker revenue.
The GST worksheet intentionally does not calculate or lodge a complete BAS.
"""
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

CENT = Decimal('0.01')
ZERO = Decimal('0.00')
MAX_MONEY = Decimal('99999999.99')
TAX_CODES = ('GST', 'GST_FREE', 'INPUT_TAXED', 'OUT_OF_SCOPE')
SUPER_CATEGORY = 'Superannuation'


class CalculationError(ValueError):
    """Calculator failure whose diagnostic arguments are not client messages."""

    public_detail = 'The calculation could not be completed. Review the entered values and try again.'


class _InputCalculationError(CalculationError):
    """Only this module's authored input-validation messages are public."""

    def __init__(self, message):
        super().__init__(message)
        self.public_detail = message


def decimal_value(value, name, *, minimum=ZERO, maximum=MAX_MONEY):
    if isinstance(value, (bool, float)):
        raise _InputCalculationError(f'{name} must be a decimal string, not a float or boolean.')
    try:
        result = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        raise _InputCalculationError(f'{name} must be a valid decimal.') from None
    if not result.is_finite() or not minimum <= result <= maximum:
        raise _InputCalculationError(f'{name} must be between {minimum} and {maximum}.')
    return result


def money(value):
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def normalise_abn(value):
    digits = ''.join(str(value or '').split())
    if len(digits) != 11 or not digits.isascii() or not digits.isdigit():
        raise _InputCalculationError('Enter an 11-digit ABN.')
    numbers = [int(d) for d in digits]
    numbers[0] -= 1
    weights = (10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19)
    if sum(n * w for n, w in zip(numbers, weights)) % 89:
        raise _InputCalculationError('ABN checksum is invalid.')
    return digits


def default_super_rate(payment_date):
    """A default for an anticipated payment date, not an eligibility decision."""
    if payment_date >= date(2025, 7, 1):
        return Decimal('12.00')
    if payment_date >= date(2024, 7, 1):
        return Decimal('11.50')
    if payment_date >= date(2023, 7, 1):
        return Decimal('11.00')
    raise _InputCalculationError('For payments before July 2023, enter a reviewed super rate.')


def shift_hours(start, end, break_minutes=0):
    """Use timezone-aware instants so overnight and DST shifts are unambiguous."""
    if not isinstance(start, datetime) or not isinstance(end, datetime):
        raise _InputCalculationError('Shift start and end must be datetimes.')
    if start.utcoffset() is None or end.utcoffset() is None:
        raise _InputCalculationError('Shift times must include a timezone offset.')
    seconds = Decimal(str((end.astimezone(timezone.utc) - start.astimezone(timezone.utc)).total_seconds()))
    breaks = decimal_value(break_minutes, 'Unpaid break', maximum=Decimal('1440'))
    if breaks != breaks.to_integral_value():
        raise _InputCalculationError('Unpaid break must be whole minutes.')
    if not ZERO < seconds <= Decimal('86400') or breaks * 60 >= seconds:
        raise _InputCalculationError('Shift must be 0-24 hours with a shorter unpaid break.')
    return money((seconds - breaks * 60) / Decimal('3600'))


def calculate_invoice(lines, *, gst_registered, price_mode='exclusive',
                      super_mode='none', super_rate='12.00'):
    if type(gst_registered) is not bool:
        raise _InputCalculationError('GST registration must be true or false.')
    if price_mode not in ('exclusive', 'inclusive'):
        raise _InputCalculationError('Choose GST-inclusive or GST-exclusive prices.')
    if super_mode not in ('none', 'summary', 'separate'):
        raise _InputCalculationError('Choose no super, summary or separate super.')
    if not isinstance(lines, list) or not 1 <= len(lines) <= 100:
        raise _InputCalculationError('An invoice needs between 1 and 100 saved items.')
    rate = decimal_value(super_rate, 'Super rate', maximum=Decimal('100'))
    calculated = []
    subtotal = gst = sales_gross = super_base = manual_super = ZERO
    has_manual_super = False
    for source in lines:
        if not isinstance(source, dict):
            raise _InputCalculationError('Every invoice line must be an object.')
        if not source.get('item_id') and not str(source.get('description') or '').strip():
            raise _InputCalculationError('Every line needs a description or a saved item.')
        quantity = decimal_value(source.get('quantity'), 'Quantity', minimum=CENT, maximum=Decimal('9999.99'))
        price = decimal_value(source.get('unit_price'), 'Unit price')
        discount = decimal_value(source.get('discount', '0'), 'Discount', maximum=Decimal('100'))
        if any(value != money(value) for value in (quantity, price, discount)):
            raise _InputCalculationError('Quantity, unit price and discount support two decimal places.')
        code = source.get('tax_code')
        if code not in TAX_CODES:
            raise _InputCalculationError('Select a recognised tax treatment for every item.')
        if code == 'GST' and not gst_registered:
            raise _InputCalculationError('GST cannot be charged by an unregistered issuer.')
        contribution = source.get('category_code') == SUPER_CATEGORY
        eligible = source.get('super_eligible', False)
        if type(eligible) is not bool:
            raise _InputCalculationError('Super eligibility must be true or false.')
        if contribution and (code != 'OUT_OF_SCOPE' or eligible or super_mode == 'none'):
            raise _InputCalculationError('Super items require a super mode, no GST and no super-on-super.')
        amount = money(quantity * price * (1 - discount / 100))
        if amount > MAX_MONEY:
            raise _InputCalculationError('Line amount exceeds the supported invoice limit.')
        tax = money(amount / 11) if code == 'GST' and price_mode == 'inclusive' else (
            money(amount / 10) if code == 'GST' else ZERO)
        net = amount - tax if code == 'GST' and price_mode == 'inclusive' else amount
        gross = net + tax
        if contribution:
            has_manual_super = True
            manual_super += gross
        else:
            subtotal += net
            gst += tax
            if code != 'OUT_OF_SCOPE':
                sales_gross += gross
            if eligible:
                super_base += net
        calculated.append({**source, 'quantity': str(quantity), 'unit_price': str(price),
                           'discount': str(discount), 'net': str(net), 'gst': str(tax),
                           'gross': str(gross)})
    automatic_super = money(super_base * rate / 100) if super_mode != 'none' and not has_manual_super else ZERO
    super_total = manual_super + automatic_super
    payable = subtotal + gst
    if max(payable, super_total) > MAX_MONEY:
        raise _InputCalculationError('Invoice exceeds the supported amount limit.')
    return {'lines': calculated, 'subtotal': str(subtotal), 'gst': str(gst),
            'payable': str(payable), 'sales_gross': str(sales_gross),
            'super': str(super_total), 'automatic_super': str(automatic_super)}


def allocate_payment(*, amount, previously_paid, total, component):
    """Cumulative pro-rata allocation makes the final receipt absorb rounding."""
    amount = decimal_value(amount, 'Payment', minimum=CENT)
    paid = decimal_value(previously_paid, 'Previously paid')
    total = decimal_value(total, 'Invoice total', minimum=CENT)
    component = decimal_value(component, 'Component', maximum=total)
    if paid + amount > total:
        raise _InputCalculationError('Payment exceeds the outstanding balance.')
    return money(component * (paid + amount) / total) - money(component * paid / total)


def expense_gst_credit(*, amount, gst_amount, business_use_percent,
                       tax_code, evidence_confirmed, gst_registered):
    amount = decimal_value(amount, 'Expense amount', minimum=CENT)
    gst = decimal_value(gst_amount, 'GST amount', maximum=amount)
    use = decimal_value(business_use_percent, 'Business use', maximum=Decimal('100'))
    if tax_code not in TAX_CODES:
        raise _InputCalculationError('Select a recognised tax treatment.')
    if tax_code != 'GST' and gst:
        raise _InputCalculationError('Only GST-coded purchases may contain a GST amount.')
    if gst > money(amount / 11):
        raise _InputCalculationError('GST exceeds one-eleventh of the tax-inclusive expense.')
    if not gst_registered or tax_code != 'GST' or (amount > Decimal('82.50') and not evidence_confirmed):
        return ZERO
    return money(gst * use / 100)
