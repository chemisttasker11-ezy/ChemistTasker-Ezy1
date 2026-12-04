"""Read-only draft disclosure using the unchanged canonical platform fee schedule."""
from datetime import date

from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .checkout_prices import FULFILLMENT_PRICES, fulfillment_fixed_price_id, locum_booking_fee_cents
from .models import PostedTrialUsage
from .posted_trial import TRIAL_SHIFT_DAYS, posted_trial_cutoff, qualifies_by_publication
from .subscriptions import get_subscription_for_account
from .subscription_grace import subscription_is_active
from .utils import is_billing_active, resolve_billing_account


def _money(cents):
    return f'AUD ${cents // 100}.{cents % 100:02d}'


def preview_posting_fee(*, user, pharmacy, data):
    if not isinstance(data, dict):
        raise ValidationError({'detail': 'Send the draft details as an object.'})
    employment_type = data.get('employment_type')
    if employment_type not in ('LOCUM', 'CASUAL', 'FULL_TIME', 'PART_TIME'):
        raise ValidationError({'employment_type': 'Choose the type of work before reviewing fees.'})
    selected = data.get('dates', [])
    if (not isinstance(selected, list) or len(selected) > 1000
            or any(not isinstance(item, str) or len(item) != 10 for item in selected)):
        raise ValidationError({'dates': 'Choose valid dates for the fee estimate.'})
    try:
        dates = {date.fromisoformat(item) for item in selected}
    except ValueError as exc:
        raise ValidationError({'dates': 'Choose valid dates for the fee estimate.'}) from exc
    if {day.isoformat() for day in dates} != set(selected):
        raise ValidationError({'dates': 'Choose valid dates for the fee estimate.'})
    if employment_type == 'LOCUM' and not dates:
        raise ValidationError({'dates': 'Add dates to review the locum booking fee.'})
    from shifts.models import Shift

    existing = None
    if data.get('editing_shift_id') is not None:
        raw_id = data['editing_shift_id']
        if (isinstance(raw_id, bool) or not isinstance(raw_id, (int, str)) or not str(raw_id).isascii() or len(str(raw_id)) > 19
                or not str(raw_id).isdigit() or not 1 <= int(raw_id) <= 9223372036854775807):
            raise ValidationError({'editing_shift_id': 'Choose a valid shift to review.'})
        existing = get_object_or_404(Shift, pk=int(raw_id), pharmacy=pharmacy)
    account = resolve_billing_account(pharmacy, acting_user=user)
    if not account.get('organization') and not account.get('owner_user'):
        raise ValidationError({'detail': 'This pharmacy needs a billing account before its fees can be reviewed.'})
    subscriber = subscription_is_active(get_subscription_for_account(account))
    lines = []
    if not is_billing_active():
        basis, amount = 'waived', 0
        lines.append('No ChemistTasker platform fee currently applies.')
    elif employment_type == 'LOCUM' and not (existing and existing.is_roster_container):
        basis, amount = 'per_worker_days', locum_booking_fee_cents(len(dates), is_subscriber=subscriber)
        first = locum_booking_fee_cents(1, is_subscriber=subscriber)
        extra = locum_booking_fee_cents(2, is_subscriber=subscriber) - first
        lines.append(f'One worker across all {len(dates)} selected days: {_money(amount)}.')
        lines.append(f'Each worker on this post is a separate booking: {_money(first)} for the first day and {_money(extra)} for each additional unique day booked.')
        if subscriber:
            lines.append('Subscriber pricing is 50% of the standard per-worker booked-day schedule.')
        lines.append('Split offers for the same worker are combined. Later bookings charge only the additional days at the then-current standard or subscriber rate; earlier purchases are unchanged.')
    else:
        basis = 'per_accepted_offer'
        amount = FULFILLMENT_PRICES[fulfillment_fixed_price_id(employment_type, is_subscriber=subscriber)]
        lines.append(f'Current {"subscriber " if subscriber else ""}platform fee: {_money(amount)} per accepted offer.')
        lines.append('The total depends on how many offers you confirm; one offer may cover more than one date.')
    cutoff = posted_trial_cutoff(pharmacy)
    trial_eligible = bool(qualifies_by_publication(existing) if existing else cutoff and timezone.now() < cutoff)
    ledger = PostedTrialUsage.objects.filter(pharmacy=pharmacy)
    trial_remaining = max(0, TRIAL_SHIFT_DAYS - ledger.count()) if trial_eligible else 0
    trial_covered = ledger.filter(original_shift_id=existing.pk, work_date__in=dates).count() if existing and trial_eligible else 0
    if basis != 'waived' and trial_eligible:
        lines.append(f'Your trial has {trial_remaining} shift-days remaining. Eligible confirmations can waive the platform fee; the allowance is checked again when you book.')
        if trial_covered:
            lines.append(f'{trial_covered} selected days have already counted toward this post\'s trial allowance.')
    lines.append('Own-staff bookings may be fee-free. Worker pay is separate. The final fee depends on the accepted workers, offers and dates and is reviewed before payment.')
    return {'currency': 'AUD', 'price_basis': basis, 'amount_cents': amount, 'selected_day_count': len(dates),
        'trial_days_remaining': trial_remaining, 'trial_covered_days': trial_covered, 'lines': lines}
