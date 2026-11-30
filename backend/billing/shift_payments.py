"""Authorized shift fulfillment and cancellation checkout workflows."""
from datetime import datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
import logging

from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from shifts.assignment import check_shift_offer_credentials
from shifts.finalize import offer_occurrence_key
from shifts.models import Shift, ShiftOffer, ShiftSlotAssignment

from .checkout_context import _shift_checkout_return_urls
from .fulfillment import _finalize_pending_offers_for_shift, _normalize_offer_ids, _normalize_slot_ids
from .stripe_support import stripe
from .models import OwnerSubscription
from .subscriptions import get_subscription_for_account as _get_subscription_for_account, subscription_lookup_from_account
from .utils import BILLING_STATE_FREE_TRIAL, BILLING_STATE_PRE_LIVE, user_can_pay_shift_charge_for_pharmacy
from .checkout_reservations import prepare_checkout, open_checkout, validate_full_booking_selection
from .posted_trial import claim_free_confirmation, posted_confirmation_method
from .subscription_grace import subscription_is_active
from .release_guards import assert_can_create_shift_charge
from .checkout_prices import fulfillment_amount_cents, fulfillment_line_items
from rest_framework.exceptions import APIException, ValidationError


logger = logging.getLogger(__name__)


def charge_shift_fulfillment(user, shift, shift_id, account, billing_state, data, *, preview_only=False):
    platform = data.get('platform', 'web')

    candidate_id = data.get('candidate_id')
    occurrence_ids = data.get('occurrence_ids')
    confirmation_method = data.get('confirmation_method')
    if confirmation_method not in (None, 'trial', 'own_staff', 'pre_live', 'suspension_repost'):
        raise ValidationError({'confirmation_method': 'Choose a valid confirmation method.'})
    selected_offers = []
    slot_id = data.get('slot_id')
    slot_ids = _normalize_slot_ids(data.get('slot_ids') or data.get('slotIds'), slot_id)
    offer_ids = _normalize_offer_ids(data.get('offer_ids') or data.get('offerIds'), data.get('offer_id') or data.get('offerId'))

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
    method = posted_confirmation_method(shift, selected_offers)
    if method == 'mixed':
        raise ValidationError({'detail': 'Confirm fee-waived dates separately from other dates.'})
    if not shift.is_roster_container and (method or confirmation_method) and not offer_ids:
        raise ValidationError({'detail': 'Select accepted offers before confirming a booking.'})
    from shifts.occurrences import uses_posted_booking_policy

    modern_flags = [uses_posted_booking_policy(offer) for offer in selected_offers]
    modern = any(modern_flags)
    if modern and not all(modern_flags):
        raise ValidationError({'detail': 'Confirm legacy reserved work separately from new posted bookings.'})
    if preview_only:
        if not selected_offers:
            raise ValidationError({'detail': 'Select accepted offers to review their booking fee.'})
        from shifts.booking import ensure_worker_booking_available, validate_posted_booking_credentials
        from .checkout_reservations import assert_occurrences_open, CheckoutConflict

        validate_full_booking_selection(selected_offers, occurrence_ids)
        if any(offer.pay_by_at and offer.pay_by_at <= timezone.now() for offer in selected_offers):
            raise CheckoutConflict('The payment deadline has passed. Refresh the shift.')
        if modern:
            for offer in selected_offers:
                validate_posted_booking_credentials(offer)
                ensure_worker_booking_available(offer)
                assert_occurrences_open(shift, offer)
        free = bool(method or (not modern and billing_state in (BILLING_STATE_PRE_LIVE, BILLING_STATE_FREE_TRIAL)))
        lines = [] if free else fulfillment_line_items(shift, selected_offers,
            is_subscriber=subscription_is_active(_get_subscription_for_account(account)))
        return Response({'free': free, 'confirmation_method': method, 'currency': 'AUD',
            'amount_cents': fulfillment_amount_cents(lines)})
    if modern and method and confirmation_method is None:
        raise ValidationError({
            'code': 'explicit_booking_confirmation_required',
            'detail': 'Choose the fee-free confirmation for these dates.',
        })
    if method or confirmation_method or (not modern and billing_state in (BILLING_STATE_PRE_LIVE, BILLING_STATE_FREE_TRIAL)):
        with transaction.atomic():
            shift = Shift.objects.select_for_update().get(pk=shift.pk)
            if not user_can_pay_shift_charge_for_pharmacy(user, shift.pharmacy):
                raise ValidationError({'detail': 'You no longer have permission to confirm this booking.'})
            if modern:
                from shifts.booking import lock_booking_offers, lock_booking_workers

                locked_offers = [
                    offer for offer in lock_booking_offers(shift, offer_ids=offer_ids)
                    if offer.pk in offer_ids and offer.status == ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT
                ]
                if not locked_offers or len(locked_offers) != len(offer_ids):
                    raise ValidationError({'detail': 'One or more selected offers are unavailable.'})
                lock_booking_workers({offer.user_id for offer in locked_offers})
                validate_full_booking_selection(locked_offers, occurrence_ids)
                method = claim_free_confirmation(shift, locked_offers, confirmation_method)
            finalized_count, finalized_offers = _finalize_pending_offers_for_shift(
                shift,
                candidate_id=candidate_id,
                slot_ids=slot_ids,
                offer_ids=offer_ids,
                return_offers=True,
            )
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
        )
        return Response({'url': open_checkout(attempt), 'checkout_id': str(attempt.pk)})
    except APIException:
        raise
    except Exception:
        logger.exception('Billing request failed')
        return Response({'error': 'Unable to complete the billing request.'}, status=status.HTTP_400_BAD_REQUEST)


def charge_penalty(user, shift, shift_id, account, sub, data):
    platform = data.get('platform', 'web')

    # Calculate expected wage
    assignments = ShiftSlotAssignment.objects.filter(shift=shift, cover_released_at__isnull=True)
    total_wage = Decimal('0')

    now = timezone.now()
    earliest_start = None

    for assignment in assignments:
        slot = assignment.slot
        slot_date = assignment.slot_date or slot.date

        # Combine date and time
        start_dt = timezone.make_aware(datetime.combine(slot_date, slot.start_time))
        end_dt = timezone.make_aware(datetime.combine(slot_date, slot.end_time))
        if slot.end_time <= slot.start_time:
            end_dt += timedelta(days=1)

        if not earliest_start or start_dt < earliest_start:
            earliest_start = start_dt

        hours = Decimal(str((end_dt - start_dt).total_seconds())) / Decimal('3600')
        rate = assignment.unit_rate or Decimal('0')
        total_wage += (hours * rate)

    if not earliest_start or total_wage <= 0:
        return Response({'message': 'No penalty required, shift had no value or assignments.'})

    # Calculate Penalty Percentage
    hours_until_shift = (earliest_start - now).total_seconds() / 3600.0

    penalty_percentage = Decimal('0')
    if hours_until_shift <= 24:
        penalty_percentage = Decimal('0.20')
    elif hours_until_shift <= 72:
        penalty_percentage = Decimal('0.10')

    if penalty_percentage == 0:
        return Response({'message': 'No penalty required, cancelled > 72 hours in advance.'})

    assert_can_create_shift_charge("cancellation")

    penalty_amount_aud = total_wage * penalty_percentage
    # Round once at the Stripe boundary so half cents are not truncated.
    penalty_amount_cents = int((penalty_amount_aud * 100).quantize(Decimal('1'), rounding=ROUND_HALF_UP))
    success_url, cancel_url = _shift_checkout_return_urls(
        shift,
        acting_user=user,
        platform=platform,
        query_key='penalty',
    )

    try:
        session_kwargs = {
            'payment_method_types': ['card'],
            'line_items': [{
                'price_data': {
                    'currency': 'aud',
                    'product_data': {
                        'name': f'Cancellation Penalty for Shift #{shift.id}',
                    },
                    'unit_amount': penalty_amount_cents,
                },
                'quantity': 1,
            }],
            'mode': 'payment',
            'success_url': success_url,
            'cancel_url': cancel_url,
            'metadata': {
                'shift_id': shift.id,
                'actor_user_id': user.id,
                'owner_user_id': account['owner_user'].id if account.get('owner_user') else '',
                'organization_id': account['organization'].id if account.get('organization') else '',
                'billing_contact_user_id': account['billing_contact'].id if account.get('billing_contact') else '',
                'billing_scope': account['scope'],
                'type': 'cancellation',
            }
        }
        if sub and sub.stripe_customer_id:
            session_kwargs['customer'] = sub.stripe_customer_id
        else:
            billing_contact = account.get('billing_contact') or user
            session_kwargs['customer_email'] = getattr(billing_contact, 'email', None) or user.email
        checkout_session = stripe.checkout.Session.create(**session_kwargs)
        return Response({'url': checkout_session.url})
    except Exception:
        logger.exception('Billing request failed')
        return Response({'error': 'Unable to complete the billing request.'}, status=status.HTTP_400_BAD_REQUEST)
