"""Eligibility and durable shift-day usage for posted-work platform fees."""
from calendar import monthrange

from django.utils import timezone
from rest_framework.exceptions import ValidationError

from organizations.models import Pharmacy
from organizations.timezone import get_pharmacy_timezone
from shifts.engagement import direct_pharmacy_staff_membership, KIND_STAFF_EMPLOYMENT
from shifts.reduced_dates import booking_occurrences
from shifts.occurrences import uses_posted_booking_policy
from shifts.models import SuspensionRepostCredit
from .models import PostedTrialUsage
from .utils import is_billing_active, resolve_billing_account

TRIAL_SHIFT_DAYS = 10


def posted_trial_cutoff(pharmacy):
    account = resolve_billing_account(pharmacy)
    contact = account.get('owner_user') or account.get('billing_contact')
    if not contact or not contact.date_joined:
        return None
    joined = contact.date_joined.astimezone(get_pharmacy_timezone(pharmacy))
    year, month = divmod(joined.year * 12 + joined.month - 1 + 2, 12)
    month += 1
    return joined.replace(year=year, month=month, day=min(joined.day, monthrange(year, month)[1]))


def qualifies_by_publication(shift):
    cutoff = posted_trial_cutoff(shift.pharmacy)
    posted_at = shift.marketplace_posted_at or shift.created_at
    return bool(not shift.is_roster_container and cutoff and posted_at and posted_at < cutoff)


def uses_own_staff_fee_waiver(offer):
    return (
        offer.shift.visibility == 'PLATFORM'
        and offer.engagement_kind == KIND_STAFF_EMPLOYMENT
        and direct_pharmacy_staff_membership(user=offer.user, pharmacy=offer.shift.pharmacy) is not None
    )


def _work_dates(offers):
    return {row['date'] for offer in offers for row in booking_occurrences(offer)}


def _replacement_credits(shift, offers):
    from shifts.cancellation_models import CancellationOccurrence
    from billing.cancellation_eligibility import credit_matches_replacement
    wanted = {(row['slot'].pk, row['date']) for offer in offers for row in booking_occurrences(offer)}
    if not wanted:
        return [], wanted
    credits = [
        credit for credit in SuspensionRepostCredit.objects.filter(
            pharmacy_id=shift.pharmacy_id, shift_id=shift.pk, used_at__isnull=True,
            slot_id__in={slot_id for slot_id, _ in wanted}, work_date__in={day for _, day in wanted},
        ).exclude(cancelled_assignment_id__in=CancellationOccurrence.objects.filter(
            case__platform_remedy__in=('refund_pending', 'refund_submitted', 'refund_confirmed',
                                      'refund_review', 'repost_review', 'pills_returned', 'pills_review', 'repost_pills'),
        ).values('original_assignment_id'))
        if (credit.slot_id, credit.work_date) in wanted and credit_matches_replacement(credit, offers)
    ]
    return credits, wanted


def posted_confirmation_method(shift, offers):
    if not offers or not all(uses_posted_booking_policy(offer) for offer in offers):
        return None
    credits, wanted = _replacement_credits(shift, offers)
    if credits:
        return 'suspension_repost' if {(credit.slot_id, credit.work_date) for credit in credits} == wanted else 'mixed'
    own_staff = [uses_own_staff_fee_waiver(offer) for offer in offers]
    if all(own_staff):
        return 'own_staff'
    if any(own_staff):
        return 'mixed'
    if not is_billing_active():
        return 'pre_live'
    if qualifies_by_publication(shift):
        dates = _work_dates(offers)
        if dates:
            ledger = PostedTrialUsage.objects.filter(pharmacy_id=shift.pharmacy_id)
            consumed = set(ledger.filter(original_shift_id=shift.pk).values_list('work_date', flat=True))
            if ledger.count() + len(dates - consumed) <= TRIAL_SHIFT_DAYS:
                return 'trial'
    return None


def claim_free_confirmation(shift, offers, expected_method):
    """Check under the common shift lock and serialize quota across pharmacy posts."""
    Pharmacy.objects.select_for_update(no_key=True).only('pk').get(pk=shift.pharmacy_id)
    from .posting_purchase_operations import require_posting_operation
    require_posting_operation(shift, 'booking_confirmation', locked=True)
    method = posted_confirmation_method(shift, offers)
    if method not in ('trial', 'own_staff', 'pre_live', 'suspension_repost') or (expected_method and expected_method != method):
        raise ValidationError({'code': 'booking_payment_required', 'detail': 'The free confirmation is unavailable. Refresh the booking.'})
    if method == 'suspension_repost':
        SuspensionRepostCredit.objects.filter(pk__in=[
            credit.pk for credit in _replacement_credits(shift, offers)[0]
        ]).update(used_at=timezone.now())
    if method == 'trial':
        PostedTrialUsage.objects.bulk_create([
            PostedTrialUsage(pharmacy_id=shift.pharmacy_id, original_shift_id=shift.pk, work_date=day)
            for day in sorted(_work_dates(offers))
            if not PostedTrialUsage.objects.filter(pharmacy_id=shift.pharmacy_id, original_shift_id=shift.pk, work_date=day).exists()
        ])
    return method
