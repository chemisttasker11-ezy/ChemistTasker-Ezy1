"""Current recruitment admission and durable consumption of paid vacancies."""
from django.db import transaction
from django.db.models import F, Q
from django.utils import timezone

from .models import RecruitmentVacancyClaim
from .posting_purchase_errors import PostingPurchaseConflict
from .recruitment_vacancies import (
    _counted_workers, _covered_candidate, _purchase, has_unfilled_recruitment_vacancy,
    validate_purchased_vacancies,
)
from .recruitment_policy import (
    RECRUITMENT_POLICY_VERSION, advertising_is_current, approved_purchase, is_purchased_slotless_recruitment,
)


def filter_current_recruitment_advertisements(queryset, *, retained=None):
    """Apply only to new discovery; callers retain their explicit history paths."""
    now = timezone.now()
    managed = Q(posting_purchase__policy_version=RECRUITMENT_POLICY_VERSION)
    current = Q(posting_purchase__published_at__lte=now,
        posting_purchase__advertising_expires_at__gt=now,
        posting_purchase__payment__status='paid',
        posting_purchase__payment__refunded_amount_aud=0,
        posting_purchase__payment__reconciliation_required=False,
        posting_purchase__reconciliation_reason='')
    return queryset.filter(~managed | current | (retained if retained is not None else Q(pk__in=[])))


def existing_recruitment_candidate_q(user):
    """Retain only the original applicant's expired-advertisement journey.

    Callers must not use this to override proprietor, regional, private-block or
    withdrawal rules. It is solely an exception to the paid advertising clock.
    """
    return (Q(posting_purchase__policy_version=RECRUITMENT_POLICY_VERSION,
              posting_purchase__payment__status='paid',
              posting_purchase__payment__refunded_amount_aud=0,
              posting_purchase__payment__reconciliation_required=False,
              posting_purchase__reconciliation_reason='')
            & (Q(interests__user=user, interests__expressed_at__lt=F('posting_purchase__advertising_expires_at'))
               | Q(offers__user=user, offers__created_at__lt=F('posting_purchase__advertising_expires_at'))))


def require_recruitment_admission(shift, user=None):
    purchase = _purchase(shift)
    if not approved_purchase(purchase):
        return
    from .posting_purchase_operations import require_one_eligible_payment
    require_one_eligible_payment(purchase, locked=False)
    if advertising_is_current(purchase):
        return
    if user is not None and _covered_candidate(purchase, shift, getattr(user, 'pk', user)):
        return  # Existing candidates may finish their original recruitment journey.
    raise PostingPurchaseConflict('This advertisement has expired. Existing applications and hiring history remain available.',
                                  'RECRUITMENT_ADVERTISEMENT_EXPIRED')


def claim_purchased_vacancies(*, shift, actor, offer_ids):
    """Called after canonical finalization, inside the same Shift transaction."""
    from shifts.models import ShiftOffer
    from .posting_purchase_operations import require_posting_operation
    decision = require_posting_operation(shift, 'booking_confirmation', actor=actor,
                                         changes={'offer_ids': offer_ids}, locked=True)
    if not decision or decision.get('fee_mode') != 'purchased_vacancy':
        raise PostingPurchaseConflict('A verified purchased vacancy is required for this confirmation.')
    purchase = _purchase(shift, locked=True)
    offers = validate_purchased_vacancies(purchase, shift, offer_ids, locked=True)
    if any(offer.status != ShiftOffer.Status.ACCEPTED for offer in offers):
        raise PostingPurchaseConflict('Confirm the canonical candidate selection before recording its vacancy.')
    grouped = {}
    for offer in offers:
        grouped.setdefault(offer.user_id, []).append(offer.pk)
    receipts = []
    for worker_id, selected_ids in sorted(grouped.items()):
        receipt, _ = RecruitmentVacancyClaim.objects.get_or_create(purchase=purchase,
            original_worker_id=worker_id, defaults={
                'original_shift_id': shift.pk, 'worker_id': worker_id, 'recorded_by': actor,
                'original_actor_id': actor.pk, 'offer_ids': sorted(selected_ids), 'policy_hash': purchase.policy_hash,
            })
        receipts.append(str(receipt.pk))
    return receipts


def _validate_replay_selection(offers, *, candidate_id=None, slot_ids=None, occurrence_ids=None):
    """An outcome lookup must still describe the exact confirmed selection."""
    from rest_framework.exceptions import ValidationError
    from .checkout_reservations import validate_full_booking_selection
    if candidate_id and any(str(offer.user_id) != str(candidate_id) for offer in offers):
        raise ValidationError({'detail': 'The confirmation selection differs from the saved hire.'})
    if slot_ids and set(slot_ids) != {offer.slot_id for offer in offers}:
        raise ValidationError({'detail': 'The confirmation selection differs from the saved hire.'})
    validate_full_booking_selection(offers, occurrence_ids)


@transaction.atomic
def replay_purchased_vacancies(*, shift, actor, offer_ids, candidate_id=None, slot_ids=None, occurrence_ids=None):
    """Recover a lost confirmation response without repeating its side effects."""
    from shifts.models import Shift, ShiftOffer
    from shifts.booking import lock_booking_offers, lock_booking_participants, require_current_booking_manager
    from .posting_purchase_operations import require_posting_operation
    from .utils import user_can_pay_shift_charge_for_pharmacy
    from rest_framework.exceptions import PermissionDenied
    if (not isinstance(offer_ids, list) or not offer_ids or len(offer_ids) > 1000
            or any(type(value) is not int or value < 1 for value in offer_ids)
            or len(offer_ids) != len(set(offer_ids))):
        return None
    shift = Shift.objects.select_for_update().get(pk=shift.pk)
    lock_booking_offers(shift, offer_ids=offer_ids)
    offers = list(shift.offers.filter(pk__in=offer_ids).order_by('pk'))
    lock_booking_participants(shift, [actor.pk, *[row.user_id for row in offers]])
    actor = require_current_booking_manager(shift, actor)
    if not user_can_pay_shift_charge_for_pharmacy(actor, shift.pharmacy):
        raise PermissionDenied('You no longer have permission to confirm this recruitment.')
    if len(offers) != len(offer_ids) or any(row.status != ShiftOffer.Status.ACCEPTED for row in offers):
        return None
    decision = require_posting_operation(shift, 'booking_confirmation', actor=actor,
                                         changes={'offer_ids': offer_ids}, locked=True)
    if not decision or decision.get('fee_mode') != 'purchased_vacancy':
        return None
    purchase = _purchase(shift, locked=True)
    claims = {row.original_worker_id: row for row in purchase.vacancy_claims.filter(
        original_worker_id__in=[offer.user_id for offer in offers])}
    if any(offer.user_id not in claims or offer.pk not in claims[offer.user_id].offer_ids for offer in offers):
        return None
    _validate_replay_selection(offers, candidate_id=candidate_id, slot_ids=slot_ids, occurrence_ids=occurrence_ids)
    return {'confirmed_count': len(offers), 'offer_ids': sorted(offer_ids),
            'vacancy_receipt_ids': [str(row.pk) for _, row in sorted(claims.items())]}


@transaction.atomic
def replay_internal_recruitment(*, shift, actor, offer_ids, candidate_id=None, slot_ids=None, occurrence_ids=None):
    """Read an already confirmed internal hire after an interrupted response.

    The accepted offers remain the canonical outcome. No purchase, benefit,
    assignment, notification or separate financial receipt is created here.
    """
    from shifts.models import Shift, ShiftOffer
    from shifts.booking import lock_booking_offers, lock_booking_participants, require_current_booking_manager
    from .posting_purchase_operations import require_posting_operation
    from .utils import user_can_pay_shift_charge_for_pharmacy
    from rest_framework.exceptions import PermissionDenied
    if (not isinstance(offer_ids, list) or not offer_ids or len(offer_ids) > 1000
            or any(type(value) is not int or value < 1 for value in offer_ids)
            or len(offer_ids) != len(set(offer_ids))):
        return None
    shift = Shift.objects.select_for_update().get(pk=shift.pk)
    if shift.is_roster_container:
        return None
    lock_booking_offers(shift, offer_ids=offer_ids)
    offers = list(shift.offers.filter(pk__in=offer_ids).order_by('pk'))
    lock_booking_participants(shift, [actor.pk, *[row.user_id for row in offers]])
    actor = require_current_booking_manager(shift, actor)
    if not user_can_pay_shift_charge_for_pharmacy(actor, shift.pharmacy):
        raise PermissionDenied('You no longer have permission to confirm this recruitment.')
    if len(offers) != len(offer_ids) or any(row.status != ShiftOffer.Status.ACCEPTED for row in offers):
        return None
    decision = require_posting_operation(shift, 'booking_confirmation', actor=actor,
                                         changes={'offer_ids': offer_ids}, locked=True) or {}
    if (decision.get('fee_mode') != 'internal_recruitment'
            or decision.get('benefit_mode') != 'no_booking_benefits'
            or decision.get('confirmation_method') != 'internal_recruitment'):
        return None
    _validate_replay_selection(offers, candidate_id=candidate_id, slot_ids=slot_ids, occurrence_ids=occurrence_ids)
    return {'confirmed_count': len(offers), 'offer_ids': sorted(offer_ids)}


def require_slotless_recruitment_capacity(shift, offer):
    """Extend the existing slotless hire path without adding worker assignments."""
    purchase = _purchase(shift, locked=True)
    if not approved_purchase(purchase):
        return None
    from .posting_purchase_operations import require_one_eligible_payment
    require_one_eligible_payment(purchase, locked=True)
    validate_purchased_vacancies(purchase, shift, [offer.pk], locked=True)
    return purchase.advertised_vacancies


def recruitment_entitlement_projection(shift):
    purchase = _purchase(shift)
    if not approved_purchase(purchase):
        return None
    return {
        'vacancy_count': purchase.advertised_vacancies,
        'filled_vacancies': len(_counted_workers(purchase, shift)),
        'published_at': purchase.published_at.isoformat() if purchase.published_at else None,
        'advertising_expires_at': purchase.advertising_expires_at.isoformat() if purchase.advertising_expires_at else None,
        'advertisement_expired': not advertising_is_current(purchase),
    }
