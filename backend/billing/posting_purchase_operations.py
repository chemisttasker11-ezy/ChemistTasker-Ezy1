"""Commercial boundaries for a published purchase; historical facts stay durable."""
from django.conf import settings
from django.db import connection

from .models import PostingPurchase, PostingPurchaseAttempt, ShiftPayment
from .posting_purchase_policy import authorize_policy_operation
from .posting_purchase_validation import account_identity, purchase_account_identity, same_account
from .posting_purchase_errors import PostingPurchaseConflict
from .utils import resolve_billing_account


def require_one_eligible_payment(purchase, *, locked):
    attempts = PostingPurchaseAttempt.objects.filter(purchase=purchase).order_by('pk')
    if locked:
        attempts = attempts.select_for_update()
    paid_ids = [row.payment_id for row in attempts if row.payment_id is not None]
    if (len(paid_ids) != 1 or paid_ids[0] != purchase.payment_id
            or purchase.reconciliation_reason not in ('', 'PUBLICATION_REVIEW_REQUIRED')):
        raise PostingPurchaseConflict('This posting payment requires reconciliation before another action.')
    payments = ShiftPayment.objects.filter(pk__in=paid_ids).order_by('pk')
    if locked:
        payments = payments.select_for_update()
    payment = payments.get()
    if (payment.status != 'paid' or payment.refunded_amount_aud or payment.reconciliation_required
            or payment.payment_type != 'posting' or payment.amount_aud * 100 != purchase.amount_cents):
        raise PostingPurchaseConflict('This posting payment requires reconciliation before another action.')
    return payment


def require_posting_operation(shift, operation, *, actor=None, changes=None, locked=False):
    """Shared preview/service/mutation gate, independent of collection enablement."""
    if getattr(shift, 'pk', None) is None or getattr(getattr(shift, '_state', None), 'adding', True):
        return None
    rows = PostingPurchase.objects.filter(original_published_shift_id=shift.pk)
    if locked:
        if not connection.in_atomic_block:
            raise RuntimeError('A locked posting operation requires its existing Shift transaction.')
        rows = rows.select_for_update()
    purchase = rows.first()
    if purchase is None:
        if (getattr(settings, 'BILLING_POSTING_PURCHASE_ENABLED', False) is True
                and shift.employment_type in ('FULL_TIME', 'PART_TIME')):
            from .recruitment_policy import internal_recruitment_shift
            internal = internal_recruitment_shift(shift, changes=changes)
            if operation == 'booking_confirmation' and internal:
                return {'allowed': True, 'operation': operation, 'fee_mode': 'internal_recruitment',
                        'benefit_mode': 'no_booking_benefits', 'confirmation_method': 'internal_recruitment'}
            if operation == 'audience' and not internal:
                raise PostingPurchaseConflict('Review an upfront recruitment purchase before external advertising.',
                                              'POSTING_PURCHASE_REQUIRED')
        return None
    if not same_account(account_identity(resolve_billing_account(shift.pharmacy, acting_user=actor)),
                        purchase_account_identity(purchase)):
        raise PostingPurchaseConflict('This posting belongs to a different billing account and needs review.')
    require_one_eligible_payment(purchase, locked=locked)
    decision = authorize_policy_operation(purchase.policy, operation, actor=actor, pharmacy=shift.pharmacy,
        posting_payload=purchase.posting_payload, purchase=purchase, shift=shift, changes=changes)
    if decision.get('fee_mode') == 'purchased_vacancy' and changes is not None:
        from .recruitment_vacancies import validate_purchased_vacancies
        validate_purchased_vacancies(purchase, shift, changes.get('offer_ids'), locked=locked)
    return decision


def require_posting_edit(shift, values, *, actor=None, slots_payload=None):
    result_type = values.get('employment_type', shift.employment_type)
    if (getattr(settings, 'BILLING_POSTING_PURCHASE_ENABLED', False) is True
            and result_type in ('FULL_TIME', 'PART_TIME')
            and shift.employment_type not in ('FULL_TIME', 'PART_TIME')):
        raise PostingPurchaseConflict('Use an upfront posting purchase to create this full-time or part-time vacancy.',
                                      'POSTING_PURCHASE_REQUIRED')
    changes = {key: getattr(value, 'pk', value) for key, value in values.items()
               if getattr(shift, key, None) != value}
    if slots_payload is not None:
        changes['slots'] = slots_payload
    if (getattr(settings, 'BILLING_POSTING_PURCHASE_ENABLED', False) is True
            and result_type in ('FULL_TIME', 'PART_TIME')
            and not PostingPurchase.objects.filter(original_published_shift_id=shift.pk).exists()):
        from .recruitment_policy import internal_recruitment_shift
        if internal_recruitment_shift(shift) and not internal_recruitment_shift(shift, changes=values):
            raise PostingPurchaseConflict('Use an upfront recruitment purchase before changing this internal post to external advertising.',
                                          'POSTING_PURCHASE_REQUIRED')
    if changes:
        require_posting_operation(shift, 'edit', actor=actor, changes=changes, locked=True)
