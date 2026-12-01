"""Recruitment vacancy reads and selection checks shared by billing workflows.

These checks do not orchestrate posting operations, checkout, or confirmation;
those callers keep the existing Shift transaction and payment authority.
"""
from django.db import connection

from .models import PostingPurchase
from .posting_purchase_errors import PostingPurchaseConflict
from .recruitment_policy import approved_purchase


def _purchase(shift, *, locked=False):
    rows = PostingPurchase.objects.filter(original_published_shift_id=shift.pk)
    if locked:
        if not connection.in_atomic_block:
            raise RuntimeError('Recruitment consumption requires the canonical Shift transaction.')
        rows = rows.select_for_update()
    return rows.first()


def _covered_candidate(purchase, shift, user_id):
    if not purchase.advertising_expires_at:
        return False
    return (shift.interests.filter(user_id=user_id, expressed_at__lt=purchase.advertising_expires_at).exists()
            or shift.offers.filter(user_id=user_id, created_at__lt=purchase.advertising_expires_at).exists())


def _counted_workers(purchase, shift):
    from shifts.models import ShiftOffer
    claimed = set(purchase.vacancy_claims.values_list('original_worker_id', flat=True))
    # Preserve a canonical hire even if its receipt predates this additional
    # safeguard. Never synthesize retrospective claim rows or free capacity by
    # cancelling a later offer.
    claimed.update(shift.offers.filter(status=ShiftOffer.Status.ACCEPTED).values_list('user_id', flat=True))
    return claimed


def validate_purchased_vacancies(purchase, shift, offer_ids, *, locked=False):
    from shifts.models import ShiftOffer
    if (not approved_purchase(purchase) or purchase.original_published_shift_id != shift.pk
            or not purchase.advertised_vacancies
            or purchase.advertised_vacancies != purchase.policy['entitlement'].get('vacancy_count')
            or shift.pharmacy_id != purchase.original_pharmacy_id
            or shift.employment_type != purchase.posting_payload.get('employment_type')
            or shift.role_needed != purchase.posting_payload.get('role_needed')):
        raise PostingPurchaseConflict('The purchased vacancy identity needs review before confirmation.')
    if (not isinstance(offer_ids, list) or not offer_ids or len(offer_ids) > 1000
            or any(type(value) is not int or value < 1 for value in offer_ids)
            or len(offer_ids) != len(set(offer_ids))):
        raise PostingPurchaseConflict('Select the exact accepted candidate offers.', 'RECRUITMENT_SELECTION_REQUIRED')
    offers = ShiftOffer.objects.filter(shift=shift, pk__in=offer_ids).order_by('pk')
    if locked:
        if not connection.in_atomic_block:
            raise RuntimeError('Recruitment selection requires the canonical Shift transaction.')
        offers = offers.select_for_update()
    offers = list(offers)
    if len(offers) != len(offer_ids) or any(row.status not in (
            ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT, ShiftOffer.Status.ACCEPTED) for row in offers):
        raise PostingPurchaseConflict('One or more accepted candidates changed. Refresh the selection.',
                                      'RECRUITMENT_SELECTION_CHANGED')
    for offer in offers:
        if not _covered_candidate(purchase, shift, offer.user_id):
            raise PostingPurchaseConflict('This candidate was not admitted during the advertisement validity.',
                                          'RECRUITMENT_ADVERTISEMENT_EXPIRED')
        claim = purchase.vacancy_claims.filter(original_worker_id=offer.user_id).first()
        if claim and offer.pk not in claim.offer_ids:
            raise PostingPurchaseConflict('This candidate already filled a purchased vacancy. Use the original hire record.',
                                          'RECRUITMENT_CANDIDATE_ALREADY_CONFIRMED')
    if len(_counted_workers(purchase, shift) | {row.user_id for row in offers}) > purchase.advertised_vacancies:
        raise PostingPurchaseConflict('All purchased vacancies have been filled. Buy another advertisement for additional vacancies.',
                                      'RECRUITMENT_VACANCIES_FILLED')
    return offers


def has_unfilled_recruitment_vacancy(shift):
    purchase = _purchase(shift)
    if not approved_purchase(purchase):
        return False
    return bool(purchase.advertised_vacancies
                and len(_counted_workers(purchase, shift)) < purchase.advertised_vacancies)
