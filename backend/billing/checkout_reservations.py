"""Persisted checkout preparation, recoverable provider calls and confirmed expiry."""
from datetime import datetime, timedelta, timezone as datetime_timezone
from hashlib import sha256
import json
import logging
from urllib.parse import urlencode, urlsplit, urlunsplit
from uuid import uuid4

from django.db import transaction
from django.db.models import Q
from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import APIException, ValidationError

from shifts.assignment import (
    check_shift_offer_credentials, has_group_pharmacist_registration_gate, require_new_group_booking_registration,
)
from shifts.booking import (ensure_worker_booking_available, lock_booking_offers, lock_booking_participants,
                            require_booking_accounts_active, validate_posted_booking_credentials)
from shifts.engagement import shift_engagement_terms_version, validate_accepted_shift_commercial_rates
from shifts.escalation import ESCALATION_FIELD_MAP, allowed_tiers, resolve_current_index
from shifts.models import Shift, ShiftOffer, ShiftSlotAssignment
from shifts.notifications import notify_shift_users, shift_manager_recipients
from shifts.payment_deadlines import applicable_booking_deadline, offer_payment_deadline
from shifts.pricing import expand_shift_slots
from shifts.occurrences import accepted_occurrence_pairs, accepted_occurrences, booking_occurrence_id, uses_posted_booking_policy
from .booking_terms_assent import BOOKING_TERMS_ASSENT, accept_booking_terms
from .models import FulfillmentCheckout, FulfillmentReservation
from .release_guards import assert_can_create_shift_charge
from .stripe_support import stripe, stripe_object_value
from .checkout_prices import fulfillment_amount_cents, fulfillment_line_items, locum_fulfillment_line_item, locum_quote_line_items
from .checkout_release_proof import recorded_release_keys
from .platform_invoices import add_invoice_parameters, verified_invoice_configuration, verify_saved_invoice_configuration
from .utils import user_can_pay_shift_charge_for_pharmacy

BOOKING_POLICY = "posted-v1"
_D02_CUTOFF = 'd02_payment_due_at'
_D02_SEND_CLAIM = 'd02_first_send_claim'
PAID_RELEASE_REVIEW = {
    'code': 'paid_booking_release_review_required',
    'detail': 'This work has an earlier paid booking. Ask support to review its cancellation before booking it again.',
}

log = logging.getLogger(__name__)


class CheckoutConflict(APIException):
    status_code = 409
    default_code = "checkout_in_progress"


class CheckoutUncertain(APIException):
    status_code = 503
    default_code = "checkout_uncertain"


class DatedPaymentWindowClosed(CheckoutConflict):
    """Raised by our own last check, before invoking the provider SDK."""


def occurrence_keys(offer):
    """Use finalization's accepted selection; reservations never change fee quantity."""
    result = set()
    for entry in accepted_occurrences(offer, expand_shift_slots(offer.shift)):
        slot_id, work_date = entry["slot"].pk, entry["date"]
        result.add(f"{offer.shift_id}:{slot_id}:{work_date}")
    # Keep historical no-slot fee records exclusive to their whole shift.
    return result or {f"{offer.shift_id}:whole"}


def selection_fingerprint(offers, *, freeze_terms=False):
    selection = {str(offer.pk): {'worker': offer.user_id, 'shift': offer.shift_id,
                               'occurrences': sorted(occurrence_keys(offer)),
                               **({'terms': shift_engagement_terms_version(offer.engagement_terms_snapshot)}
                                  if freeze_terms else {})} for offer in offers}
    return sha256(json.dumps(selection, sort_keys=True).encode()).hexdigest()


def release_cancelled_paid_work(shift_id):
    """Free only dated paid work with an exact recorded release; caller holds the shift lock."""
    attempts = FulfillmentCheckout.objects.filter(
        original_shift_id=shift_id, state=FulfillmentCheckout.State.COMPLETE,
        shift_id=shift_id, payment__payment_type='fulfillment', reservations__active=True,
    ).select_related('shift').distinct()
    for attempt in attempts:
        if ShiftOffer.objects.filter(pk__in=attempt.offer_ids, status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT).exists():
            continue
        released_keys = recorded_release_keys(shift_id, attempt.shift.pharmacy_id, attempt.offer_ids)
        if not released_keys:
            continue
        booked = {f"{row.shift_id}:{row.slot_id}:{row.slot_date or row.slot.date}" for row in
                  ShiftSlotAssignment.objects.filter(source_offer_id__in=attempt.offer_ids,
                                                     cover_released_at__isnull=True).select_related("slot")}
        # Slotless legacy work has no occurrence evidence; a bare declined
        # offer is not a recorded cancellation of a paid whole-post booking.
        attempt.reservations.filter(active=True, occurrence_key__in=released_keys - booked).update(active=False)


def prepare_checkout(*, shift_id, actor, offer_ids, parameters, consent_data=None):
    assert_can_create_shift_charge("fulfillment")
    parameters = json.loads(json.dumps(parameters))
    quoted_amount = parameters.pop('quoted_amount_cents', None)
    canonical_fee = parameters.pop('canonical_fee', False)
    if quoted_amount is not None and (type(quoted_amount) is not int or quoted_amount < 0):
        raise ValidationError({'quoted_amount_cents': 'Review the booking fee before continuing.'})
    invoice_config = verified_invoice_configuration(parameters.get('line_items', []), customer_id=parameters.get('customer'))
    parameters.setdefault('metadata', {})['platform_invoice_config_hash'] = invoice_config['fingerprint']
    intent_parameters = {key: value for key, value in parameters.items()
                         if not (canonical_fee and key == 'line_items')}
    if canonical_fee:
        # A retry identifies the reviewed selection and caller intent, not a
        # freshly recomputed price after a subscription renewal or cancellation.
        intent_parameters['quoted_amount_cents'] = quoted_amount
    fingerprint = sha256(json.dumps(intent_parameters, sort_keys=True, default=str).encode()).hexdigest()
    with transaction.atomic(durable=True):
        shift = Shift.objects.select_for_update().get(pk=shift_id)
        from .posting_purchase_operations import require_posting_operation
        if not user_can_pay_shift_charge_for_pharmacy(actor, shift.pharmacy):
            raise ValidationError('You no longer have permission to confirm this booking.')
        release_cancelled_paid_work(shift.pk)
        locked = lock_booking_offers(shift, offer_ids=offer_ids)
        offers = [offer for offer in locked if offer.pk in offer_ids
                  and offer.status == ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT]
        lock_booking_participants(shift, {actor.pk, *(offer.user_id for offer in offers)})
        actor = type(actor).objects.get(pk=actor.pk)
        require_booking_accounts_active(shift, actor)
        if not user_can_pay_shift_charge_for_pharmacy(actor, shift.pharmacy):
            raise ValidationError('You no longer have permission to confirm this booking.')
        # Existing participant authority locks precede purchase/payment locks.
        require_posting_operation(shift, 'booking_confirmation', actor=actor,
                                  changes={'offer_ids': sorted(offer_ids)}, locked=True)
        if len(offers) != len(offer_ids):
            raise ValidationError("The selected offers changed. Refresh before checkout.")
        now = timezone.now()
        if any((deadline := applicable_booking_deadline(offer, paid=True)) and deadline <= now
               for offer in offers):
            raise CheckoutConflict("The payment deadline has passed. Refresh the shift.")
        explicit_occurrences = parameters.pop('booking_occurrences', None)
        validate_full_booking_selection(offers, explicit_occurrences)
        modern_flags = [uses_posted_booking_policy(offer) for offer in offers]
        if any(modern_flags) and not all(modern_flags):
            raise ValidationError({'detail': 'Confirm legacy reserved work separately from new posted bookings.'})
        posted = all(modern_flags)
        if posted:
            parameters['metadata']['booking_policy'] = BOOKING_POLICY
        price_locum_days = parameters.pop('price_locum_days', False)
        requested = set()
        work_dates = {}  # One booking per worker on this post (owner decision 14).
        for offer in offers:
            # Historical checkout selections also represent unconfirmed work.
            # Do not knowingly create a charge that finalization must refuse.
            require_booking_accounts_active(shift, offer.user)
            validate_accepted_shift_commercial_rates(offer)
            if posted:
                check_shift_offer_credentials(offer.user, shift, manager=True, schedule_recheck=False)
                validate_posted_booking_credentials(offer)
                ensure_worker_booking_available(offer)
                assert_occurrences_open(shift, offer)
            keys = occurrence_keys(offer)
            if requested & keys:
                raise ValidationError("Select only one payable offer for each occurrence.")
            requested |= keys
            work_dates.setdefault(offer.user_id, set()).update(
                row['date'] for row in accepted_occurrences(offer, expand_shift_slots(shift)))
        selection_hash = selection_fingerprint(offers, freeze_terms=posted)
        active = list(FulfillmentCheckout.objects.filter(original_shift_id=shift.pk)
                      .exclude(state=FulfillmentCheckout.State.EXPIRED).order_by('created_at'))
        if canonical_fee and shift.employment_type == 'LOCUM':
            worker_ids = {offer.user_id for offer in offers}
            for attempt in active:
                old_hash = attempt.parameters.get('metadata', {}).get('fulfillment_selection_hash')
                if (attempt.offer_ids == sorted(offer_ids) and attempt.parameter_hash == fingerprint
                        and old_hash == selection_hash and attempt.state != FulfillmentCheckout.State.COMPLETE):
                    return attempt
                if attempt.state == FulfillmentCheckout.State.COMPLETE:
                    continue
                pending_workers = {row['worker_id'] for row in
                    (attempt.parameters.get('locum_fee_snapshot') or {}).get('workers', [])}
                pending_workers.update(ShiftOffer.objects.filter(pk__in=attempt.offer_ids).values_list('user_id', flat=True))
                if worker_ids & pending_workers:
                    raise CheckoutConflict({'code': 'locum_worker_checkout_in_progress',
                        'detail': 'This worker has a pending checkout on this post. Complete or expire it before selecting more dates.',
                        'checkout_id': str(attempt.pk)})
        quote = None
        if canonical_fee:
            from .subscriptions import get_subscription_for_account
            from .subscription_grace import subscription_is_active
            from .utils import resolve_billing_account

            subscription = get_subscription_for_account(resolve_billing_account(shift.pharmacy, acting_user=actor))
            from .locum_fees import quote_locum_fee
            fee_as_of = timezone.now()
            eligible = subscription_is_active(subscription, now=fee_as_of)
            quote = quote_locum_fee(shift, offers, is_subscriber=eligible,
                                   subscription=subscription, as_of=fee_as_of)
            if quote is not None:
                parameters['locum_fee_snapshot'] = quote
                parameters['line_items'] = locum_quote_line_items(quote)
            else:
                parameters['line_items'] = fulfillment_line_items(shift, offers, is_subscriber=eligible)
        elif posted and price_locum_days and any(work_dates.values()):
            parameters['line_items'] = [
                locum_fulfillment_line_item(len(days)) for _, days in sorted(work_dates.items()) if days
            ]
        amount_cents = fulfillment_amount_cents(parameters['line_items'])
        if canonical_fee and amount_cents == 0:
            raise ValidationError({'code': 'explicit_booking_confirmation_required',
                'detail': 'Review and explicitly confirm these already covered days. No payment is required.'})
        if quoted_amount is not None and amount_cents != quoted_amount:
            raise CheckoutConflict({
                'code': 'booking_fee_changed',
                'detail': 'The booking fee changed. Review the current fee and confirm again.',
            })
        add_invoice_parameters(parameters, invoice_config,
            customer_name=shift.pharmacy.organization.name if shift.pharmacy.organization_id else shift.pharmacy.name,
            customer_abn=getattr(shift.pharmacy, 'abn', ''))
        for attempt in active:
            keys = set(attempt.reservations.filter(active=True).values_list("occurrence_key", flat=True))
            if attempt.state == FulfillmentCheckout.State.COMPLETE and not keys and not set(offer_ids) & set(attempt.offer_ids):
                continue  # Paid work already released by cancellation owns nothing any more.
            whole = f"{shift.pk}:whole"
            overlaps = bool(requested & keys or whole in requested or whole in keys
                            or set(offer_ids) & set(attempt.offer_ids))
            if not overlaps:
                continue
            old_hash = attempt.parameters.get('metadata', {}).get('fulfillment_selection_hash')
            if (attempt.offer_ids == sorted(offer_ids) and attempt.parameter_hash == fingerprint
                    and old_hash == selection_hash):
                return attempt
            if attempt.state == FulfillmentCheckout.State.COMPLETE:
                raise CheckoutConflict(PAID_RELEASE_REVIEW)
            if (posted and attempt.parameters.get('metadata', {}).get('booking_policy') == BOOKING_POLICY
                    and attempt.state != FulfillmentCheckout.State.COMPLETE):
                continue
            raise CheckoutConflict({
                "detail": "An overlapping checkout already exists. Complete or explicitly expire it before changing the selection or platform.",
                "checkout_id": str(attempt.pk),
            })
        # Existing attempts keep their recovery path; only start new checkout for eligible work.
        for offer in offers:
            require_new_group_booking_registration(offer.user, shift, manager=True)
        from shifts.cancellation_agreement import (
            cancellation_consent_enabled, dated_selection_offer_ids, manager_cancellation_consent,
            persist_manager_cancellation_consent,
        )

        cancellation_active = cancellation_consent_enabled()
        evidence = manager_cancellation_consent(
            shift=shift, actor=actor, offers=offers, dated_offer_ids=dated_selection_offer_ids(shift, offers),
            tender='card', data=consent_data or {},
        ) if cancellation_active else None
        terms_assent = accept_booking_terms(
            consent_data, shift=shift, actor=actor, posted=posted, quote=quote,
            amount_cents=amount_cents, selection_hash=selection_hash,
        )
        if terms_assent is not None:
            # New-attempt evidence is persisted with the reservation. Keep it
            # out of both request identity and provider metadata.
            parameters[BOOKING_TERMS_ASSENT] = terms_assent
        if posted and amount_cents > 0 and any(offer.payment_due_at for offer in offers):
            # Application-only: neither the request/selection hashes nor the
            # provider's payload changes. It survives independent offer edits.
            parameters[_D02_CUTOFF] = min(
                deadline for offer in offers
                if (deadline := applicable_booking_deadline(offer, paid=True)) is not None
            ).isoformat()
        attempt = FulfillmentCheckout.objects.create(
            shift=shift, original_shift_id=shift.pk, actor=actor,
            offer_ids=sorted(offer_ids), parameters=parameters, parameter_hash=fingerprint,
            expected_amount_cents=amount_cents,
        )
        # Bind the return UI to this exact server-side attempt, not a provider
        # success query flag. Add after hashing the original request so retries
        # retain the existing checkout identity and provider idempotency key.
        for key in ("success_url", "cancel_url"):
            url = attempt.parameters.get(key)
            if url:
                parts = urlsplit(url)
                suffix = urlencode({"checkout_id": str(attempt.pk), "shift_id": shift.pk})
                query = f"{parts.query}&{suffix}" if parts.query else suffix
                attempt.parameters[key] = urlunsplit(parts._replace(query=query))
        attempt.parameters["metadata"]["fulfillment_checkout_id"] = str(attempt.pk)
        attempt.parameters["metadata"]["fulfillment_selection_hash"] = selection_hash
        attempt.parameters['invoice_creation']['invoice_data']['metadata'].update({
            'fulfillment_checkout_id': str(attempt.pk), 'fulfillment_selection_hash': selection_hash,
        })
        attempt.save(update_fields=["parameters", "updated_at"])
        FulfillmentReservation.objects.bulk_create([
            FulfillmentReservation(checkout=attempt, occurrence_key=key) for key in sorted(requested)
        ])
        persist_manager_cancellation_consent(evidence, operation_key=f'card:{attempt.pk}')
        return attempt


def _dated_checkout_deadline_passed(attempt, now):
    if _D02_CUTOFF not in attempt.parameters:
        return False
    raw = attempt.parameters[_D02_CUTOFF]
    try:
        due = parse_datetime(raw) if isinstance(raw, str) else None
    except (TypeError, ValueError, OverflowError):
        due = None
    if not attempt.expected_amount_cents or due is None or due.utcoffset() is None:
        raise CheckoutUncertain("The recorded payment window needs support review.")
    return due <= now


def _locked_attempt(attempt):
    Shift.objects.select_for_update().filter(pk=attempt.original_shift_id).first()
    return FulfillmentCheckout.objects.select_for_update().get(pk=attempt.pk)


def _has_provider_evidence(attempt):
    return bool(attempt.stripe_session_id or attempt.checkout_url or attempt.provider_expires_at or attempt.payment_id)


def _proven_unsent_prepared(attempt):
    return (_D02_CUTOFF in attempt.parameters and attempt.state == FulfillmentCheckout.State.PREPARED
            and _D02_SEND_CLAIM not in attempt.parameters and not _has_provider_evidence(attempt))


def _retire_unsent_locked(attempt):
    attempt.parameters.pop(_D02_SEND_CLAIM, None)
    attempt.state = FulfillmentCheckout.State.EXPIRED
    attempt.save(update_fields=['state', 'parameters', 'updated_at'])
    attempt.reservations.filter(active=True).update(active=False)


def _retire_due_unclaimed(attempt):
    if _D02_CUTOFF not in attempt.parameters:
        return
    with transaction.atomic(durable=True):
        current = _locked_attempt(attempt)
        if _proven_unsent_prepared(current) and _dated_checkout_deadline_passed(current, timezone.now()):
            _retire_unsent_locked(current)


def _claim_d02_first_send(attempt):
    if _D02_CUTOFF not in attempt.parameters:
        return attempt, None
    # Mark the exact first sender durably before any possible provider I/O.
    # A concurrent retry cannot send while this exclusive claim is present.
    claim = None
    with transaction.atomic(durable=True):
        shift = Shift.objects.select_for_update().filter(pk=attempt.original_shift_id).first()
        group_gate = shift is not None and has_group_pharmacist_registration_gate(shift)
        selected = None
        if group_gate:
            observed = FulfillmentCheckout.objects.get(pk=attempt.pk)
            if (_proven_unsent_prepared(observed)
                    and not _dated_checkout_deadline_passed(observed, timezone.now())):
                # Keep the booking lock order: Shift, credential profiles,
                # offers, then checkout. Recheck durable send proof below.
                ids = set(observed.offer_ids)
                selected = {offer.pk: offer for offer in lock_booking_offers(shift, offer_ids=ids)
                            if offer.pk in ids and offer.status == ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT}
        current = FulfillmentCheckout.objects.select_for_update().get(pk=attempt.pk)
        due = _dated_checkout_deadline_passed(current, timezone.now())
        if due and _proven_unsent_prepared(current):
            _retire_unsent_locked(current)
        if current.state not in (FulfillmentCheckout.State.COMPLETE, FulfillmentCheckout.State.EXPIRED):
            if _D02_SEND_CLAIM in current.parameters and not due:
                raise CheckoutUncertain("Checkout is still pending. Retry this unchanged request later.")
            if not due and _proven_unsent_prepared(current):
                if group_gate:
                    if (not selected or current.shift_id != shift.pk
                            or set(current.offer_ids) != selected.keys()):
                        raise CheckoutConflict("The reserved work is no longer payable. Refresh the shift.")
                    for offer in selected.values():
                        require_new_group_booking_registration(offer.user, shift, manager=True)
                claim = str(uuid4())
                current.parameters[_D02_SEND_CLAIM] = claim
                current.state = FulfillmentCheckout.State.UNKNOWN
                current.save(update_fields=['state', 'parameters', 'updated_at'])
    if due:
        raise DatedPaymentWindowClosed("The payment deadline has passed. Refresh the shift.")
    return current, claim


def _finish_d02_first_send(attempt, claim, *, proven_unsent=False):
    if claim is None:
        return
    with transaction.atomic(durable=True):
        current = _locked_attempt(attempt)
        if (current.parameters.get(_D02_SEND_CLAIM) != claim
                or current.state != FulfillmentCheckout.State.UNKNOWN or _has_provider_evidence(current)):
            return  # A signed callback or authoritative recovery owns the outcome.
        if proven_unsent:
            _retire_unsent_locked(current)
        else:
            # A possibly-sent request stays UNKNOWN. Same-key retries until
            # the stored deadline are permitted once this live claim ends.
            current.parameters.pop(_D02_SEND_CLAIM)
            current.save(update_fields=['parameters', 'updated_at'])


def open_checkout(attempt):
    """Called after preparation commits, so provider uncertainty cannot erase ownership."""
    attempt.refresh_from_db()
    if attempt.state == FulfillmentCheckout.State.COMPLETE:
        raise CheckoutConflict("This checkout has already been paid. Refresh the shift.")
    if attempt.state == FulfillmentCheckout.State.EXPIRED:
        raise CheckoutConflict("This checkout has expired. Refresh before creating another checkout.")
    if _dated_checkout_deadline_passed(attempt, timezone.now()):
        _retire_due_unclaimed(attempt)
        raise DatedPaymentWindowClosed("The payment deadline has passed. Refresh the shift.")
    payable = ShiftOffer.objects.filter(pk__in=attempt.offer_ids, status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
    now = timezone.now()
    if payable.exclude(Q(payment_due_at__lte=now) |
                       Q(payment_due_at__isnull=True, pay_by_at__lte=now)).count() != len(attempt.offer_ids):
        _retire_due_unclaimed(attempt)
        raise CheckoutConflict("The reserved work is no longer payable. Refresh the shift.")
    assert_can_create_shift_charge("fulfillment")
    verify_saved_invoice_configuration(attempt.parameters)
    if attempt.checkout_url:
        if _dated_checkout_deadline_passed(attempt, timezone.now()):
            raise CheckoutConflict("The payment deadline has passed. Refresh the shift.")
        return attempt.checkout_url
    if timezone.now() - attempt.created_at >= timedelta(hours=23):
        raise CheckoutUncertain("The provider outcome requires reconciliation before another checkout can be created.")
    attempt, claim = _claim_d02_first_send(attempt)
    if attempt.state in (FulfillmentCheckout.State.COMPLETE, FulfillmentCheckout.State.EXPIRED):
        raise CheckoutConflict("Checkout state changed. Refresh the shift before continuing.")
    if attempt.checkout_url:
        if _dated_checkout_deadline_passed(attempt, timezone.now()):
            raise DatedPaymentWindowClosed("The payment deadline has passed. Refresh the shift.")
        return attempt.checkout_url
    try:
        session = _create_provider_session(attempt, first_send_claim=claim)
        session_id = stripe_object_value(session, "id")
        url = stripe_object_value(session, "url")
        if not isinstance(session_id, str) or not session_id or not isinstance(url, str) or not url:
            raise ValueError("Checkout response is missing its identity or URL")
        # One locked decision: once the session id is saved here, operator recovery (which needs no id) is refused.
        with transaction.atomic():
            current = FulfillmentCheckout.objects.select_for_update().get(pk=attempt.pk)
            orphaned = current.state == FulfillmentCheckout.State.EXPIRED and current.stripe_session_id != session_id
            refused = current.state in (FulfillmentCheckout.State.COMPLETE, FulfillmentCheckout.State.EXPIRED)
            if not refused:
                if current.stripe_session_id and current.stripe_session_id != session_id:
                    raise ValueError("The provider returned a different session for the same attempt")
                current.stripe_session_id, current.checkout_url = session_id, url
                expires = stripe_object_value(session, "expires_at")
                if isinstance(expires, (int, float)):
                    current.provider_expires_at = datetime.fromtimestamp(expires, tz=datetime_timezone.utc)
                current.state = FulfillmentCheckout.State.OPEN
                update_fields = ["stripe_session_id", "checkout_url", "provider_expires_at", "state", "updated_at"]
                if claim is not None and current.parameters.get(_D02_SEND_CLAIM) == claim:
                    current.parameters.pop(_D02_SEND_CLAIM)
                    update_fields.append('parameters')
                current.save(update_fields=update_fields)
        if orphaned:
            # A delayed request resumed after operator recovery: its new session must never be payable.
            _expire_orphaned_session(attempt.pk, session_id)
        if refused:
            raise CheckoutConflict("Checkout state changed. Refresh the shift before continuing.")
        # A slow gateway response can cross the new D02 boundary. Keep the
        # exact provider receipt for the existing expiry/reconciliation path,
        # but do not hand out a link that is already outside its paid window.
        if _dated_checkout_deadline_passed(attempt, timezone.now()):
            raise CheckoutConflict("The payment deadline has passed. Refresh the shift.")
        return url
    except DatedPaymentWindowClosed:
        _finish_d02_first_send(attempt, claim, proven_unsent=True)
        raise
    except CheckoutConflict:
        raise
    except Exception:
        log.exception("Checkout provider acknowledgment uncertain for attempt %s", attempt.pk)
        FulfillmentCheckout.objects.filter(pk=attempt.pk, state=FulfillmentCheckout.State.PREPARED).update(
            state=FulfillmentCheckout.State.UNKNOWN,
        )
        _finish_d02_first_send(attempt, claim)
        raise CheckoutUncertain("Checkout acceptance is uncertain. Retry this unchanged request; do not create another payment.")


def _create_provider_session(attempt, *, first_send_claim=None):
    provider_parameters = {key: value for key, value in attempt.parameters.items()
                           if key not in ('locum_fee_snapshot', 'locum_fee_confirmed_at', BOOKING_TERMS_ASSENT,
                                          _D02_CUTOFF, _D02_SEND_CLAIM,
                                          'manager_cancellation_acknowledgements')}
    if _D02_CUTOFF in attempt.parameters:
        latest = FulfillmentCheckout.objects.only('state', 'parameters', 'expected_amount_cents').get(pk=attempt.pk)
        if (latest.state != FulfillmentCheckout.State.UNKNOWN
                or latest.parameters.get(_D02_SEND_CLAIM) != first_send_claim):
            raise CheckoutUncertain("Checkout state changed before provider dispatch.")
        if _dated_checkout_deadline_passed(latest, timezone.now()):
            raise DatedPaymentWindowClosed("The payment deadline has passed. Refresh the shift.")
    return stripe.checkout.Session.create(
        **provider_parameters, idempotency_key=f"shift-fulfillment:{attempt.pk}",
    )


def _expire_orphaned_session(attempt_id, session_id):
    try:
        stripe.checkout.Session.expire(session_id)
    except Exception:
        # Keep the orphan on the attempt so expire_checkout can retry it. A payment on it books only the work the
        # attempt reclaims below; work a replacement already holds is ledgered for refund, never booked twice.
        log.exception("Could not expire orphaned provider session %s for recovered attempt %s; reconcile it now",
                      session_id, attempt_id)
        _reclaim_orphaned_attempt(attempt_id, session_id)
        raise CheckoutUncertain("A late provider session could not be expired. Reconcile it before taking payment.")


def _reclaim_orphaned_attempt(attempt_id, session_id):
    """The orphan may still be paid: own its work again unless a replacement already holds it."""
    with transaction.atomic():
        attempt = FulfillmentCheckout.objects.get(pk=attempt_id)
        # Same order as preparation/webhook: shift, then attempt/reservations.
        Shift.objects.select_for_update().filter(pk=attempt.original_shift_id).first()
        attempt = FulfillmentCheckout.objects.select_for_update().get(pk=attempt_id)
        if attempt.stripe_session_id or attempt.state != FulfillmentCheckout.State.EXPIRED:
            return
        held = set(FulfillmentReservation.objects.filter(
            checkout__original_shift_id=attempt.original_shift_id, active=True,
        ).exclude(checkout=attempt).values_list("occurrence_key", flat=True))
        attempt.reservations.exclude(occurrence_key__in=held).update(active=True)
        attempt.stripe_session_id, attempt.state = session_id, FulfillmentCheckout.State.UNKNOWN
        attempt.save(update_fields=["stripe_session_id", "state", "updated_at"])


def expire_checkout(attempt, *, recover=False):
    """Keep reservations until the provider confirms expiry and no payment."""
    with transaction.atomic():
        # Same order as preparation/webhook: shift, then attempt/reservations.
        current = _locked_attempt(attempt)
        if current.state == FulfillmentCheckout.State.COMPLETE or current.payment_id:
            raise CheckoutConflict("This checkout has already been paid.")
        if current.state == FulfillmentCheckout.State.EXPIRED:
            return
        if _D02_CUTOFF in current.parameters:
            _dated_checkout_deadline_passed(current, timezone.now())  # malformed evidence must not release
            if _proven_unsent_prepared(current):
                _retire_unsent_locked(current)
                return
            if _D02_SEND_CLAIM in current.parameters and not current.stripe_session_id:
                raise CheckoutUncertain("Checkout dispatch may already be in progress; reconcile the exact request.")
        session_id = current.stripe_session_id
        if not session_id and recover and timezone.now() - current.created_at < timedelta(hours=23):
            # Replay the original key if a lost acknowledgment left the session ID unknown.
            assert_can_create_shift_charge("fulfillment")
            session_id = stripe_object_value(_create_provider_session(current), "id")
        if not session_id:
            raise CheckoutUncertain("Reconcile the original provider request before expiring this checkout.")
        session = stripe.checkout.Session.retrieve(session_id)
        if (stripe_object_value(session, "id") == session_id
                and stripe_object_value(session, "status") == "open"
                and stripe_object_value(session, "payment_status") in (None, "unpaid")):
            session = stripe.checkout.Session.expire(session_id)
        if (stripe_object_value(session, "id") != session_id
                or stripe_object_value(session, "status") != "expired"
                or stripe_object_value(session, "payment_status") != "unpaid"):
            raise CheckoutConflict("The provider has not confirmed an expired, unpaid checkout. Reconcile its payment first.")
        current.stripe_session_id = session_id
        current.state = FulfillmentCheckout.State.EXPIRED
        current.save(update_fields=["stripe_session_id", "state", "updated_at"])
        current.reservations.filter(active=True).update(active=False)


def release_expired_offer(shift, offer):
    """End an expired reservation and keep its original audience under the shift lock."""
    offer.status = ShiftOffer.Status.EXPIRED
    offer.save(update_fields=['status', 'updated_at'])
    if not uses_posted_booking_policy(offer):
        tiers = allowed_tiers(shift.pharmacy)
        wider_tiers = tiers[resolve_current_index(shift, tiers) + 1:]
        if wider_tiers:
            Shift.objects.filter(pk=shift.pk).update(**{ESCALATION_FIELD_MAP[tier]: None for tier in wider_tiers})
    recipients = {user.pk: user for user in [offer.user, *shift_manager_recipients(shift)]}
    from shifts.events import booking_catalogue_handles_delivery, publish_booking_alert
    if booking_catalogue_handles_delivery():
        from shifts.events import publish_offer_alert
        publish_offer_alert(event_key=f'offer:{offer.pk}:payment-expired', kind='offer_expired', offer=offer)
        return
    notify_shift_users(recipients.values(), shift=shift, title="Shift payment deadline passed",
                       body="The payment deadline passed and the reservation was released.",
                       kind="shift_payment_expired", payload={'offer_id': offer.pk}, deliver_on_commit=True)


def pending_intent_payment_is_clear(shift, offer_ids, *, whole_post=False):
    """Read durable payment ownership under the caller's canonical Shift lock.

    Open/prepared/unknown provider attempts remain owned until the existing
    checkout expiry/reconciliation path records a definite outcome. Do not
    change a paid or ambiguous ledger merely to tidy another worker's inbox.
    """
    selected = set(offer_ids)
    attempts = list(FulfillmentCheckout.objects.filter(original_shift_id=shift.pk))
    # A whole-post action must also retain attempts whose historical offer was
    # deleted. Per-offer inbox cleanup keeps its existing narrower scope.
    if any((whole_post or selected.intersection(attempt.offer_ids)) and (
        attempt.state != FulfillmentCheckout.State.EXPIRED or attempt.payment_id is not None
    ) for attempt in attempts):
        return False
    mapped_payments = {attempt.payment_id for attempt in attempts if attempt.payment_id is not None}
    # Historical invoice/card rows may lack an offer selection. Their scope
    # cannot safely be inferred from the shift's aggregate payment_status.
    return not shift.payments.filter(payment_type='fulfillment').exclude(
        pk__in=mapped_payments,
    ).filter(Q(status__in=('pending', 'paid', 'partially_refunded')) | Q(reconciliation_required=True)).exists()


def expire_payment_reservation(shift_id, offer_id, *, now=None):
    """Release a due or AHPRA-declined offer and any unpaid checkout covering it."""
    now = now or timezone.now()
    with transaction.atomic():
        shift = Shift.objects.select_for_update().filter(pk=shift_id).first()
        if shift is None:
            return
        offer = shift.offers.select_for_update(of=('self',)).filter(pk=offer_id).first()
        if offer is None:
            return
        cancelled = offer.status == ShiftOffer.Status.DECLINED and offer.pay_by_at is not None
        reserved_at = offer.engagement_terms_accepted_at or offer.updated_at
        if not cancelled and offer.status != ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT:
            return
        generic_due = offer.pay_by_at or offer_payment_deadline(offer, reserved_at)
        paid_due = applicable_booking_deadline(offer, paid=True) or generic_due
        if not cancelled and paid_due > now:
            return
        # A card attempt can be retired at D02 without closing an accepted
        # offer that can still be lawfully confirmed without a fee.
        closing_offer = cancelled or generic_due <= now
        for attempt in shift.fulfillment_checkouts.exclude(state=FulfillmentCheckout.State.EXPIRED):
            if offer_id not in attempt.offer_ids or (not closing_offer and not attempt.expected_amount_cents):
                continue
            try:
                # Never replay creation for an unknown new positive attempt
                # after any exact selected offer's D02, even when the whole
                # offer is now due. Known sessions can still be reconciled.
                recover = closing_offer and not _dated_checkout_deadline_passed(attempt, now)
                expire_checkout(attempt, recover=recover)
            except CheckoutConflict:
                return  # Stripe or the ledger still owns the booking.
            except Exception as exc:
                log.warning("Could not confirm expiry for checkout %s (%s); retaining its holds", attempt.pk, type(exc).__name__)
                return

        if not closing_offer:
            return
        if not cancelled:
            release_expired_offer(shift, offer)

        if shift.payment_status == 'PENDING' and not shift.offers.filter(
            status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
        ).exists():
            paid = (shift.offers.filter(status=ShiftOffer.Status.ACCEPTED).exists()
                    or shift.payments.filter(payment_type='fulfillment', status='paid').exists())
            Shift.objects.filter(pk=shift.pk).update(payment_status='PAID' if paid else 'NOT_REQUIRED')


# open_checkout may still reach the provider at 23 h and a session stays payable for 24 h (no expires_at is set).
UNRECONCILED_EXPIRY_AGE = timedelta(hours=48)


def expire_unreconciled_checkout(attempt):
    """Operator expiry for an attempt that never got a provider session id.

    Age alone is a precaution, not proof of provider expiry: the operator must first confirm with the provider that no
    session or payment exists for this attempt and record that evidence as the reason. Callers log it atomically.
    """
    with transaction.atomic():
        # Same order as preparation/webhook: shift, then attempt/reservations.
        Shift.objects.select_for_update().filter(pk=attempt.original_shift_id).first()
        current = FulfillmentCheckout.objects.select_for_update().get(pk=attempt.pk)
        if (current.state not in (FulfillmentCheckout.State.PREPARED, FulfillmentCheckout.State.UNKNOWN)
                or current.stripe_session_id or current.payment_id):
            raise CheckoutConflict("Only an unpaid attempt without a provider session can be expired here.")
        if timezone.now() - current.created_at < UNRECONCILED_EXPIRY_AGE:
            raise CheckoutConflict("Wait until the attempt is 48 hours old; a late provider session may still be open.")
        current.state = FulfillmentCheckout.State.EXPIRED
        current.save(update_fields=["state", "updated_at"])
        current.reservations.update(active=False)


def validate_full_booking_selection(offers, occurrence_ids):
    if occurrence_ids is not None and (
        not isinstance(occurrence_ids, dict) or set(occurrence_ids) != {str(offer.pk) for offer in offers}
    ):
        raise ValidationError({'occurrence_ids': 'Choose exact occurrences for every selected offer.'})
    for offer in offers:
        modern = uses_posted_booking_policy(offer)
        if occurrence_ids is None and not modern:
            continue
        expanded = list(expand_shift_slots(offer.shift))
        accepted = {booking_occurrence_id(row) for row in accepted_occurrences(offer, expanded)}
        if modern:
            frozen = {f'{slot_id}:{day}' for slot_id, day in accepted_occurrence_pairs(offer)}
            if frozen != accepted or (expanded and not frozen):
                raise ValidationError({
                    'code': 'booking_selection_unavailable',
                    'detail': 'The accepted shift occurrences changed. Review the booking before confirming.',
                })
        if occurrence_ids is None:
            continue
        selected = occurrence_ids[str(offer.pk)]
        if (not isinstance(selected, list) or any(not isinstance(value, str) for value in selected)
                or len(selected) != len(set(selected)) or set(selected) != accepted):
            raise ValidationError({
                'code': 'worker_date_consent_required',
                'detail': 'Ask the worker to agree to revised dates before confirming fewer occurrences.',
            })


def assert_occurrences_open(shift, offer):
    wanted = occurrence_keys(offer)
    booked = {
        f'{shift.pk}:{row.slot_id}:{row.slot_date or row.slot.date}'
        for row in shift.slot_assignments.filter(cover_released_at__isnull=True).select_related('slot')
    }
    whole_booked = f'{shift.pk}:whole' in wanted and shift.offers.filter(
        status=ShiftOffer.Status.ACCEPTED,
    ).exists()
    if whole_booked:
        from .recruitment_policy import is_purchased_slotless_recruitment
        from .recruitment_vacancies import has_unfilled_recruitment_vacancy
        # A permanent advertisement consumes purchased vacancies, not one dated
        # whole-shift occurrence. Ordinary whole/slot bookings keep their lock.
        whole_booked = not (is_purchased_slotless_recruitment(shift)
                            and has_unfilled_recruitment_vacancy(shift))
    if wanted & booked or whole_booked:
        raise ValidationError({'code': 'booking_selection_unavailable', 'detail': 'The selection is already booked.'})


def guard_fulfillment(*, offer, checkout_id=None, payment_completed_at=None, paid_with_pills=False):
    """Called under the booking owner's shift lock, including free/pill booking."""
    deadline = applicable_booking_deadline(offer, paid=paid_with_pills or payment_completed_at is not None)
    if (checkout_id is None and offer.status == ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT
            and deadline and deadline <= (payment_completed_at or timezone.now())):
        raise ValidationError({'code': 'payment_deadline_passed', 'detail': 'The payment deadline has passed.'})
    release_cancelled_paid_work(offer.shift_id)
    keys = occurrence_keys(offer)
    whole = f"{offer.shift_id}:whole"
    for attempt in FulfillmentCheckout.objects.filter(original_shift_id=offer.shift_id).exclude(
        state=FulfillmentCheckout.State.EXPIRED,
    ):
        if checkout_id is not None and str(attempt.pk) == str(checkout_id):
            metadata = attempt.parameters.get('metadata', {})
            expected = metadata.get('fulfillment_selection_hash')
            posted = metadata.get('booking_policy') == BOOKING_POLICY
            selected = ShiftOffer.objects.filter(shift_id=offer.shift_id, pk__in=attempt.offer_ids).select_related('shift')
            if (offer.status not in (ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT, ShiftOffer.Status.ACCEPTED)
                    or offer.pk not in attempt.offer_ids or not keys <= set(attempt.reservations.filter(active=True)
                    .values_list('occurrence_key', flat=True)) or (expected and selection_fingerprint(selected, freeze_terms=posted) != expected)):
                raise ValidationError({'code': 'checkout_selection_changed',
                                       'detail': 'The accepted work changed after checkout. Reconcile the original payment.'})
            continue
        if (attempt.parameters.get('metadata', {}).get('booking_policy') == BOOKING_POLICY
                and attempt.state != FulfillmentCheckout.State.COMPLETE):
            continue  # An open payment link does not own the posted work.
        active = set(attempt.reservations.filter(active=True).values_list("occurrence_key", flat=True))
        if (attempt.state == FulfillmentCheckout.State.COMPLETE and offer.pk in attempt.offer_ids
                and keys <= active):
            continue  # Idempotent finalization of this same paid, frozen selection.
        if attempt.state == FulfillmentCheckout.State.COMPLETE and not active and offer.pk not in attempt.offer_ids:
            continue  # Paid work already released by cancellation owns nothing any more.
        if keys & active or whole in keys or whole in active or offer.pk in attempt.offer_ids:
            if attempt.state == FulfillmentCheckout.State.COMPLETE:
                raise ValidationError(PAID_RELEASE_REVIEW)
            raise ValidationError({
                "code": "checkout_reserved",
                "detail": "This work has an active or paid card checkout. Expire an unpaid checkout or reconcile its payment before using another payment route.",
            })


def bind_paid_checkout(session, metadata, payment):
    """Return the server attempt and binding error; never drop an unmatched paid intent."""
    checkout_id = metadata.get("fulfillment_checkout_id")
    if not checkout_id:
        return None, None  # Historical sessions retain their receipt/booking compatibility.
    try:
        attempt = FulfillmentCheckout.objects.select_for_update().filter(pk=checkout_id).first()
    except (ValueError, TypeError, DjangoValidationError):
        return None, "invalid_checkout_identity"
    if attempt is None or str(attempt.original_shift_id) != str(metadata.get("shift_id")):
        return attempt, "unknown_checkout_binding"
    expected = attempt.parameters.get("metadata", {})
    for field in ("shift_id", "type", "offer_ids", "slot_ids", "slot_id", "candidate_id", "owner_user_id",
                  "organization_id", "billing_contact_user_id", "billing_scope", "actor_user_id", "booking_policy",
                  "fulfillment_selection_hash", "platform_invoice_config_hash"):
        normalize = lambda value: "" if value is None else str(value)
        if normalize(expected.get(field)) != normalize(metadata.get(field)):
            return attempt, "checkout_metadata_mismatch"
    session_id = stripe_object_value(session, "id")
    if stripe_object_value(session, "currency") != "aud":
        return attempt, "checkout_currency_mismatch"
    if stripe_object_value(session, "amount_total") != attempt.expected_amount_cents:
        return attempt, "checkout_amount_mismatch"
    if attempt.payment_id not in (None, payment.pk):
        return attempt, "duplicate_paid_checkout_intent"
    if not session_id or attempt.stripe_session_id not in (None, session_id):
        return attempt, "checkout_session_mismatch"
    attempt.stripe_session_id = session_id
    attempt.payment = payment
    attempt.state = FulfillmentCheckout.State.COMPLETE
    attempt.save(update_fields=["stripe_session_id", "payment", "state", "updated_at"])
    return attempt, None
