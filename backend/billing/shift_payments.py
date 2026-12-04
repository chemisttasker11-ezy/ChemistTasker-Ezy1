"""Authorized shift fulfillment and cancellation checkout workflows."""
import logging

from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from shifts.assignment import check_shift_offer_credentials
from shifts.cancellation_agreement import (
    cancellation_consent_enabled, dated_selection_offer_ids, manager_cancellation_consent,
    manager_cancellation_review, persist_manager_cancellation_consent,
)
from shifts.engagement import shift_engagement_terms_version
from shifts.finalize import offer_occurrence_key
from shifts.models import Shift, ShiftOffer, ShiftSlotAssignment
from shifts.payment_deadlines import applicable_booking_deadline

from .booking_terms_assent import review_booking_terms, synthetic_documents as booking_terms_test_documents
from .checkout_context import _shift_checkout_return_urls
from .fulfillment import _finalize_pending_offers_for_shift, _normalize_offer_ids, _normalize_slot_ids
from .stripe_support import stripe
from .models import OwnerSubscription
from .subscriptions import get_subscription_for_account as _get_subscription_for_account, subscription_lookup_from_account
from .utils import BILLING_STATE_FREE_TRIAL, BILLING_STATE_PRE_LIVE, user_can_pay_shift_charge_for_pharmacy
from .checkout_reservations import prepare_checkout, open_checkout, validate_full_booking_selection, selection_fingerprint
from .posted_trial import claim_free_confirmation
from .subscription_grace import subscription_is_active
from .release_guards import assert_can_create_shift_charge
from .checkout_prices import fulfillment_amount_cents, fulfillment_line_items
from .locum_fees import quote_locum_fee, record_free_locum_confirmation, replay_free_locum_confirmation
from .confirmation_options import fulfillment_confirmation_option
from rest_framework.exceptions import APIException, ValidationError


logger = logging.getLogger(__name__)


def charge_shift_fulfillment(user, shift, shift_id, account, billing_state, data, *, preview_only=False):
    # An explicit fee-free confirmation and its receipt lookup are one operation.
    # Keep the Shift lock until both have completed so simultaneous retries see
    # the first receipt rather than treating its accepted offers as unavailable.
    # Paid requests have no confirmation method and retain the existing durable
    # reservation boundary before contacting the payment provider.
    if not preview_only and data.get('confirmation_method') is not None:
        with transaction.atomic():
            shift = Shift.objects.select_for_update().get(pk=shift.pk)
            return _charge_shift_fulfillment(user, shift, shift_id, account, billing_state, data)
    return _charge_shift_fulfillment(user, shift, shift_id, account, billing_state, data, preview_only=preview_only)


def _charge_shift_fulfillment(user, shift, shift_id, account, billing_state, data, *, preview_only=False):
    from .posting_purchase_operations import require_posting_operation
    initial_decision = require_posting_operation(shift, 'booking_confirmation', actor=user) or {}
    consent_enabled = cancellation_consent_enabled()
    platform = data.get('platform', 'web')

    candidate_id = data.get('candidate_id')
    occurrence_ids = data.get('occurrence_ids')
    confirmation_method = data.get('confirmation_method')
    if confirmation_method not in (None, 'trial', 'own_staff', 'pre_live', 'suspension_repost',
                                    'covered_days', 'posting_purchase', 'internal_recruitment'):
        raise ValidationError({'confirmation_method': 'Choose a valid confirmation method.'})
    selected_offers = []
    slot_id = data.get('slot_id')
    slot_ids = _normalize_slot_ids(data.get('slot_ids') or data.get('slotIds'), slot_id)
    offer_ids = _normalize_offer_ids(data.get('offer_ids') or data.get('offerIds'), data.get('offer_id') or data.get('offerId'))
    if not preview_only:
        if (confirmation_method == 'posting_purchase' and offer_ids
                and initial_decision.get('fee_mode') == 'purchased_vacancy'
                and initial_decision.get('benefit_mode') == 'no_booking_benefits'):
            from .recruitment_entitlements import replay_purchased_vacancies
            replay = replay_purchased_vacancies(shift=shift, actor=user, offer_ids=offer_ids,
                candidate_id=candidate_id, slot_ids=slot_ids, occurrence_ids=occurrence_ids)
            if replay is not None:
                return Response({'free': True, 'currency': 'AUD', 'amount_cents': 0, 'billing_state': billing_state,
                    'confirmation_method': 'posting_purchase', 'finalized_offers': replay['confirmed_count'],
                    'vacancy_receipt_ids': replay['vacancy_receipt_ids'], 'replayed': True,
                    'message': 'This hire was already confirmed against the purchased vacancy.'})
        if (confirmation_method == 'internal_recruitment' and offer_ids
                and initial_decision.get('fee_mode') == 'internal_recruitment'
                and initial_decision.get('benefit_mode') == 'no_booking_benefits'):
            from .recruitment_entitlements import replay_internal_recruitment
            replay = replay_internal_recruitment(shift=shift, actor=user, offer_ids=offer_ids,
                candidate_id=candidate_id, slot_ids=slot_ids, occurrence_ids=occurrence_ids)
            if replay is not None:
                return Response({'free': True, 'currency': 'AUD', 'amount_cents': 0, 'billing_state': billing_state,
                    'confirmation_method': 'internal_recruitment', 'finalized_offers': replay['confirmed_count'],
                    'replayed': True, 'message': 'This internal hire was already confirmed.'})
        receipt = replay_free_locum_confirmation(shift=shift, actor=user, offer_ids=offer_ids,
            method=confirmation_method, candidate_id=candidate_id, slot_ids=slot_ids, occurrence_ids=occurrence_ids)
        if receipt is not None:
            return Response({'free': True, 'billing_state': billing_state, 'confirmation_method': receipt.method,
                'finalized_offers': receipt.snapshot['finalized_offer_count'],
                'confirmation_receipt_id': str(receipt.pk), 'replayed': True,
                'message': 'This confirmation was already recorded. Review current bookings for any later changes.'})

    # No selector is only legitimate for the free PRE_LIVE/FREE_TRIAL whole-shift confirmation below.
    if offer_ids or slot_ids or candidate_id:
        offers = ShiftOffer.objects.filter(shift=shift, status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        if candidate_id:  # match the webhook's finalize filter so we never charge for offers it won't finalize
            offers = offers.filter(user_id=candidate_id)
        if offer_ids:
            offers = offers.filter(id__in=offer_ids)
        if slot_ids:
            offers = offers.filter(slot_id__in=slot_ids)
        selected_offers = list(offers.select_related('user').order_by('id'))
        if not selected_offers:
            return Response({'error': 'No selected offers require payment.'}, status=status.HTTP_400_BAD_REQUEST)
        if offer_ids and len(selected_offers) != len(offer_ids):
            return Response({'error': 'One or more selected offers do not require payment.'}, status=status.HTTP_400_BAD_REQUEST)
        selected_slot_ids = [offer.slot_id for offer in selected_offers if offer.slot_id]
        if slot_ids and set(selected_slot_ids) != set(slot_ids):
            return Response({'error': 'One or more selected slots do not require payment.'}, status=status.HTTP_400_BAD_REQUEST)
        selected_occurrences = [offer_occurrence_key(offer) for offer in selected_offers if offer.slot_id]
        if len(selected_occurrences) != len(set(selected_occurrences)):
            return Response({'error': 'Select only one candidate per slot.'}, status=status.HTTP_400_BAD_REQUEST)
        offer_ids = [offer.id for offer in selected_offers]
        # Re-check each worker just before payment; finalisation checks again under its locks.
        for offer in selected_offers:
            check_shift_offer_credentials(offer.user, shift, manager=True, schedule_recheck=False)
        slot_ids = sorted(set(selected_slot_ids)) if len(selected_slot_ids) == len(selected_offers) else []

    if occurrence_ids is not None:
        validate_full_booking_selection(selected_offers, occurrence_ids)
    option = fulfillment_confirmation_option(shift, selected_offers, actor=user, account=account)
    method, quote = option['method'], option['quote']
    if confirmation_method is not None and confirmation_method != method:
        raise ValidationError({'confirmation_method': 'The selected confirmation is unavailable. Review the current booking fee.'})
    if method == 'mixed':
        raise ValidationError({'detail': 'Confirm fee-waived dates separately from other dates.'})
    consent_candidate = consent_enabled and not shift.is_roster_container and shift.employment_type in ('LOCUM', 'CASUAL')
    if not shift.is_roster_container and (method or confirmation_method or consent_candidate) and not offer_ids:
        raise ValidationError({'detail': 'Select accepted offers before confirming a booking.'})
    from shifts.occurrences import uses_posted_booking_policy

    modern_flags = [uses_posted_booking_policy(offer) for offer in selected_offers]
    modern = any(modern_flags)
    if modern and not all(modern_flags):
        raise ValidationError({'detail': 'Confirm legacy reserved work separately from new posted bookings.'})
    from shifts.engagement import validate_accepted_shift_commercial_rates
    for offer in selected_offers:
        validate_accepted_shift_commercial_rates(offer)
    if preview_only:
        if not selected_offers:
            raise ValidationError({'detail': 'Select accepted offers to review their booking fee.'})
        from shifts.booking import ensure_worker_booking_available, validate_posted_booking_credentials
        from .checkout_reservations import assert_occurrences_open, CheckoutConflict

        validate_full_booking_selection(selected_offers, occurrence_ids)
        free = bool(method or (not modern and billing_state in (BILLING_STATE_PRE_LIVE, BILLING_STATE_FREE_TRIAL)))
        due_at = min(filter(None, (applicable_booking_deadline(offer, paid=not free)
                                  for offer in selected_offers)), default=None)
        if due_at and due_at <= timezone.now():
            raise CheckoutConflict('The payment deadline has passed. Refresh the shift.')
        if modern:
            for offer in selected_offers:
                validate_posted_booking_credentials(offer)
                ensure_worker_booking_available(offer)
                assert_occurrences_open(shift, offer)
        lines = [] if free else fulfillment_line_items(shift, selected_offers,
            is_subscriber=subscription_is_active(_get_subscription_for_account(account)))
        tender = method or (('trial' if billing_state == BILLING_STATE_FREE_TRIAL else 'pre_live') if free else 'card')
        cancellation = manager_cancellation_review(
            shift=shift, actor=user, offers=selected_offers, dated_offer_ids=dated_selection_offer_ids(shift, selected_offers),
            tender=tender,
        ) if consent_candidate else None
        amount = fulfillment_amount_cents(lines)
        booking_agreement = review_booking_terms(
            shift=shift, actor=user, posted=modern, quote=quote, amount_cents=amount,
            selection_hash=selection_fingerprint(selected_offers, freeze_terms=True),
        ) if (modern and not free and booking_terms_test_documents()
              and (cancellation is None or cancellation['status'] == 'ready')) else None
        return Response({'free': free, 'confirmation_method': method, 'currency': 'AUD',
            'amount_cents': amount,
            **({'booking_agreement': booking_agreement} if booking_agreement is not None else {}),
            **({'cancellation_agreement': cancellation} if cancellation is not None else {}),
            **({'due_at': due_at.isoformat()} if due_at and any(offer.payment_due_at for offer in selected_offers) else {})})
    if method and (modern or method in ('covered_days', 'posting_purchase', 'internal_recruitment')) and confirmation_method is None:
        raise ValidationError({
            'code': 'explicit_booking_confirmation_required',
            'detail': 'Choose the fee-free confirmation for these dates.',
        })
    if method or confirmation_method or (not modern and billing_state in (BILLING_STATE_PRE_LIVE, BILLING_STATE_FREE_TRIAL)):
        with transaction.atomic():
            shift = Shift.objects.select_for_update().get(pk=shift.pk)
            if not user_can_pay_shift_charge_for_pharmacy(user, shift.pharmacy):
                raise ValidationError({'detail': 'You no longer have permission to confirm this booking.'})
            from .models import PostingPurchase
            purchased = PostingPurchase.objects.filter(original_published_shift_id=shift.pk).exists()
            if modern or purchased or method in ('covered_days', 'internal_recruitment') or consent_candidate:
                from shifts.booking import lock_booking_offers, lock_booking_participants, require_booking_accounts_active

                all_locked_offers = lock_booking_offers(shift, offer_ids=offer_ids)
                locked_offers = [
                    offer for offer in all_locked_offers
                    if offer.pk in offer_ids and offer.status == ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT
                ]
                if not locked_offers or len(locked_offers) != len(offer_ids):
                    raise ValidationError({'detail': 'One or more selected offers are unavailable.'})
                participants = all_locked_offers if purchased else locked_offers
                lock_booking_participants(shift, {user.pk, *(offer.user_id for offer in participants)})
                user = type(user).objects.get(pk=user.pk)
                require_booking_accounts_active(shift, user)
                if not user_can_pay_shift_charge_for_pharmacy(user, shift.pharmacy):
                    raise ValidationError({'detail': 'You no longer have permission to confirm this booking.'})
            decision = require_posting_operation(shift, 'booking_confirmation', actor=user,
                changes={'offer_ids': offer_ids}, locked=True) or {}
            evidence = None
            if consent_candidate:
                validate_full_booking_selection(locked_offers, occurrence_ids)
                tender = method or ('trial' if billing_state == BILLING_STATE_FREE_TRIAL else 'pre_live')
                evidence = manager_cancellation_consent(
                    shift=shift, actor=user, offers=locked_offers,
                    dated_offer_ids=dated_selection_offer_ids(shift, locked_offers), tender=tender, data=data,
                )
            if method in ('posting_purchase', 'internal_recruitment'):
                expected_fee_mode = 'purchased_vacancy' if method == 'posting_purchase' else 'internal_recruitment'
                if (decision.get('fee_mode') != expected_fee_mode
                        or decision.get('benefit_mode') != 'no_booking_benefits'
                        or decision.get('confirmation_method') != method):
                    raise ValidationError({'detail': 'The purchased vacancy is unavailable. Review the booking.'})
                validate_full_booking_selection(locked_offers, occurrence_ids)
            elif method == 'covered_days':
                validate_full_booking_selection(locked_offers, occurrence_ids)
                from .utils import resolve_billing_account
                subscription = _get_subscription_for_account(resolve_billing_account(shift.pharmacy, acting_user=user))
                as_of = timezone.now()
                quote = quote_locum_fee(shift, locked_offers, is_subscriber=subscription_is_active(subscription, now=as_of),
                                       subscription=subscription, as_of=as_of)
                if quote is None or quote['gross_cents'] != 0:
                    raise ValidationError({'code': 'booking_payment_required',
                        'detail': 'These dates are no longer covered. Review the current booking fee.'})
            elif modern:
                validate_full_booking_selection(locked_offers, occurrence_ids)
                method = claim_free_confirmation(shift, locked_offers, confirmation_method)
            finalized_count, finalized_offers = _finalize_pending_offers_for_shift(
                shift,
                candidate_id=candidate_id,
                slot_ids=slot_ids,
                offer_ids=offer_ids,
                return_offers=True,
                confirming_actor=user,
            )
            receipt = None
            vacancy_receipt_ids = None
            if method == 'posting_purchase':
                from .recruitment_entitlements import claim_purchased_vacancies
                vacancy_receipt_ids = claim_purchased_vacancies(shift=shift, actor=user, offer_ids=offer_ids)
            elif shift.employment_type == 'LOCUM' and method:
                receipt = record_free_locum_confirmation(shift=shift, actor=user, offers=finalized_offers,
                                                        method=method, selection_hash=selection_fingerprint(finalized_offers, freeze_terms=True), snapshot=quote)
            if evidence is not None:
                # This is not the platform fee receipt. Keep CASUAL confirmations
                # tied to exact finalized offer IDs even when no locum receipt exists.
                if {offer.pk for offer in finalized_offers} != {row['offer_id'] for row in evidence['offers']}:
                    raise ValidationError({'detail': 'The confirmed offers changed. Review the booking.'})
                operation = str(receipt.pk) if receipt else shift_engagement_terms_version(
                    {'shift': shift.pk, 'offers': [row['offer_id'] for row in evidence['offers']]})
                persist_manager_cancellation_consent(evidence, operation_key=f'free:{operation}')
            from shifts.emails import send_shift_payment_finalized_notifications
            has_pending_payment = ShiftOffer.objects.filter(
                shift=shift,
                status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
            ).exists()
            shift.payment_status = 'PENDING' if has_pending_payment else 'PAID'
            shift.save(update_fields=['payment_status'])
            transaction.on_commit(lambda: send_shift_payment_finalized_notifications(
                shift=shift,
                offers=finalized_offers,
                paid_by=user,
                payment_method="free",
            ), robust=True)
        return Response({
            'free': True,
            'billing_state': BILLING_STATE_FREE_TRIAL if method == 'trial' else billing_state,
            'confirmation_method': method,
            'finalized_offers': finalized_count,
            **({'confirmation_receipt_id': str(receipt.pk)} if receipt else {}),
            **({'vacancy_receipt_ids': vacancy_receipt_ids} if vacancy_receipt_ids is not None else {}),
            'message': 'Booking confirmed.',
        })

    # The legacy PRE_LIVE/FREE_TRIAL flow legitimately confirms a whole
    # shift without a selector; paid Stripe checkout must have a bounded
    # selection so one charged unit cannot finalize an unselected group.
    if not offer_ids and not slot_ids and not candidate_id:
        return Response(
            {'error': 'Select a pending offer or slot before checkout.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    assert_can_create_shift_charge("fulfillment")

    line_items = fulfillment_line_items(shift, selected_offers,
        is_subscriber=subscription_is_active(_get_subscription_for_account(account)))

    success_url, cancel_url = _shift_checkout_return_urls(
        shift,
        acting_user=user,
        platform=platform,
        query_key='payment',
    )

    try:
        session_kwargs = {
            'payment_method_types': ['card'],
            'line_items': line_items,
            'mode': 'payment',
            'booking_occurrences': occurrence_ids,
            'canonical_fee': True,
            'quoted_amount_cents': data.get('quoted_amount_cents'),
            'success_url': success_url,
            'cancel_url': cancel_url,
            'metadata': {
                'shift_id': shift.id,
                'actor_user_id': user.id,
                'owner_user_id': account['owner_user'].id if account.get('owner_user') else '',
                'organization_id': account['organization'].id if account.get('organization') else '',
                'billing_contact_user_id': account['billing_contact'].id if account.get('billing_contact') else '',
                'billing_scope': account['scope'],
                'type': 'fulfillment',
                'candidate_id': candidate_id,
                'slot_id': slot_ids[0] if len(slot_ids) == 1 else '',
                'slot_ids': ','.join(str(value) for value in slot_ids),
                'offer_ids': ','.join(str(value) for value in offer_ids),
            }
        }
        # An owner's plan can supply the established organization discount, but
        # its private customer/payment methods are not the organization account.
        payer_subscription = OwnerSubscription.objects.filter(**subscription_lookup_from_account(account)).first()
        if payer_subscription and payer_subscription.stripe_customer_id:
            session_kwargs['customer'] = payer_subscription.stripe_customer_id
        else:
            billing_contact = account.get('billing_contact') or user
            session_kwargs['customer_email'] = getattr(billing_contact, 'email', None) or user.email
        billing_contact = account.get('billing_contact') or user
        session_kwargs['payment_intent_data'] = {'receipt_email': getattr(billing_contact, 'email', None) or user.email}
        attempt = prepare_checkout(
            shift_id=shift.pk, actor=user, offer_ids=offer_ids, parameters=session_kwargs,
            consent_data=data,
        )
        return Response({'url': open_checkout(attempt), 'checkout_id': str(attempt.pk)})
    except APIException:
        raise
    except Exception:
        logger.exception('Billing request failed')
        return Response({'error': 'Unable to complete the billing request.'}, status=status.HTTP_400_BAD_REQUEST)


def charge_penalty(user, shift, shift_id, account, sub, data):
    """Compatibility response: owner GM16-Q14/GM17-Q05 prohibit platform penalty collection.

    Keep the existing HTTP payer authorization in views. Historical signed
    provider events remain readable/reconcilable; no new penalty is collected.
    """
    return Response({'code': 'canonical_cancellation_required',
                     'detail': 'Review and record this booking cancellation. Cancellation pay is invoiced directly between the parties.',
                     'cancellation_url': f'/dashboard/booking-cancellations?shift_id={shift.pk}'},
                    status=status.HTTP_409_CONFLICT)
