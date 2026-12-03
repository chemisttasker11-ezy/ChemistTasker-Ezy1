"""Exact paid/invoice/refund binding for posting purchases, never worker booking."""
from decimal import Decimal
import re

from django.db import transaction
from django.db.models import Case, F, Value, When
from django.utils import timezone

from .models import PostingPurchase, PostingPurchaseAttempt, ShiftPayment
from .money_alerts import record_payment_notice, record_refund_notice
from .platform_invoices import object_id
from .posting_purchase_provider import _session_identity
from .posting_purchases import INVOICE_PURPOSE
from .stripe_support import stripe, stripe_object_value as value


def _record_invoice(payment, attempt, session):
    invoice_id = object_id(value(session, 'invoice'))
    if not invoice_id:
        return
    if (not isinstance(invoice_id, str) or not re.fullmatch(r'in_[A-Za-z0-9]+', invoice_id)
            or payment.stripe_invoice_id not in (None, '', invoice_id)):
        raise ValueError('Posting invoice identity does not match its payment.')
    if payment.stripe_invoice_id != invoice_id:
        payment.stripe_invoice_id = invoice_id
        payment.save(update_fields=['stripe_invoice_id'])


def _validate_paid_session(attempt, session):
    session_id = _session_identity(session, attempt, expected_id=attempt.stripe_session_id or None)
    intent_id = object_id(value(session, 'payment_intent'))
    if (value(session, 'payment_status') != 'paid' or value(session, 'status') != 'complete'
            or type(value(session, 'amount_total')) is not int
            or value(session, 'amount_total') != attempt.purchase.amount_cents
            or value(session, 'currency') != attempt.purchase.currency
            or not isinstance(intent_id, str) or not re.fullmatch(r'pi_[A-Za-z0-9]+', intent_id)):
        raise ValueError('Posting payment does not match its immutable amount, currency and intent.')
    return session_id, intent_id


def handle_posting_payment(session):
    metadata = value(session, 'metadata') or {}
    try:
        seed = PostingPurchaseAttempt.objects.get(pk=value(metadata, 'posting_attempt_id'),
                                                   purchase_id=value(metadata, 'posting_purchase_id'))
    except (PostingPurchaseAttempt.DoesNotExist, ValueError, TypeError) as exc:
        raise ValueError('Posting payment has no matching persisted attempt.') from exc
    with transaction.atomic():
        purchase = PostingPurchase.objects.select_for_update().get(pk=seed.purchase_id)
        attempt = PostingPurchaseAttempt.objects.select_for_update().select_related('purchase').get(pk=seed.pk)
        session_id, intent_id = _validate_paid_session(attempt, session)
        was_expired = attempt.state == attempt.State.EXPIRED
        if attempt.payment_id:
            previous = ShiftPayment.objects.select_for_update().get(pk=attempt.payment_id)
            if previous.stripe_payment_intent_id != intent_id:
                raise ValueError('A posting attempt cannot change its paid intent.')
        owner_id = purchase.billing_contact_id or purchase.original_actor_id
        amount = Decimal(purchase.amount_cents) / 100
        # The callback owns Purchase before Payment. A late/extra receipt must
        # not acquire a published Shift FK lock in reverse foundation order.
        # Its attempt already records the immutable purchase context; canonical
        # publication alone links the primary payment to its resulting Shift.
        payment, _ = ShiftPayment.objects.select_for_update().get_or_create(stripe_payment_intent_id=intent_id,
            defaults={'owner_id': owner_id,
                'payment_type': 'posting', 'payment_method': 'card', 'status': 'paid',
                'amount_aud': amount, 'paid_at': timezone.now()})
        if (payment.owner_id != owner_id or payment.payment_type != 'posting'
                or payment.payment_method != 'card' or payment.amount_aud != amount
                or payment.status not in ('paid', 'partially_refunded', 'refunded')
                or PostingPurchaseAttempt.objects.filter(payment=payment).exclude(pk=attempt.pk).exists()):
            raise ValueError('A payment intent cannot be rebound to another posting purchase.')
        attempt.stripe_session_id, attempt.payment, attempt.state = session_id, payment, attempt.State.PAID
        attempt.checkout_url = ''
        attempt.save(update_fields=['stripe_session_id', 'payment', 'state', 'checkout_url', 'updated_at'])
        purchase_fields = set()
        if purchase.payment_id and purchase.payment_id != payment.pk:
            # Preserve every confirmed money fact. An unexpected second payment
            # grants no second post and invents neither a refund nor a credit.
            payment.flag_for_reconciliation('POSTING_MULTIPLE_PAYMENTS')
            purchase.reconciliation_reason = 'POSTING_MULTIPLE_PAYMENTS'
            if purchase.original_published_shift_id is None:
                purchase.publication_state = purchase.Publication.RECONCILIATION
            purchase_fields.update(['reconciliation_reason', 'publication_state'])
        elif not purchase.payment_id:
            purchase.payment, purchase.paid_at = payment, payment.paid_at
            purchase_fields.update(['payment', 'paid_at'])
        if was_expired:
            payment.flag_for_reconciliation('POSTING_PAID_AFTER_CONFIRMED_EXPIRY')
            purchase.reconciliation_reason = payment.reconciliation_reason
            if purchase.original_published_shift_id is None:
                purchase.publication_state = purchase.Publication.RECONCILIATION
            purchase_fields.update(['reconciliation_reason', 'publication_state'])
        if was_expired or (purchase.payment_id and purchase.payment_id != payment.pk):
            # A hard ambiguity concerns the entire entitlement, not only the
            # latest receipt. Recovery cannot choose an unflagged primary payment.
            # Each payment keeps its own first-opened time, including unknown legacy starts.
            ids = purchase.attempts.exclude(payment_id=None).values_list('payment_id', flat=True)
            ShiftPayment.objects.filter(pk__in=ids).update(
                reconciliation_required=True,
                reconciliation_reason=purchase.reconciliation_reason,
                reconciliation_opened_at=Case(
                    When(reconciliation_required=False, then=Value(timezone.now())),
                    default=F('reconciliation_opened_at'),
                ),
            )
            payment.reconciliation_required = True
        if purchase_fields:
            # One state write also matters for lock order: a second UPDATE of
            # this transaction's new row version can recheck unchanged deferred
            # FKs, taking the published Shift key lock after Purchase. Retain all
            # money facts and the final hard reason without that reverse lock.
            purchase.save(update_fields=[*sorted(purchase_fields), 'updated_at'])
        _record_invoice(payment, attempt, session)
        record_payment_notice(payment)
        if not payment.reconciliation_required and payment.status == 'paid':
            from .posting_purchase_publication import publish_paid_purchase
            transaction.on_commit(lambda: publish_paid_purchase(purchase.pk), robust=True)
        return payment


def handle_posting_invoice_paid(event):
    invoice = event.data.object
    metadata = value(invoice, 'metadata') or {}
    if value(metadata, 'platform_invoice_purpose') != INVOICE_PURPOSE:
        return False
    try:
        seed = PostingPurchaseAttempt.objects.get(pk=value(metadata, 'posting_attempt_id'),
                                                   purchase_id=value(metadata, 'posting_purchase_id'))
    except (PostingPurchaseAttempt.DoesNotExist, ValueError, TypeError) as exc:
        raise ValueError('Posting invoice has no matching attempt.') from exc
    if not seed.payment_id or not seed.stripe_session_id:
        raise ValueError('Posting invoice is awaiting the paid checkout receipt.')
    # Provider reads may block or fail. Read before taking any ledger lock;
    # compare its complete binding again inside the transaction below.
    session = stripe.checkout.Session.retrieve(seed.stripe_session_id)
    with transaction.atomic():
        PostingPurchase.objects.select_for_update().get(pk=seed.purchase_id)
        attempt = PostingPurchaseAttempt.objects.select_for_update().select_related('purchase').get(pk=seed.pk)
        if not attempt.payment_id or not attempt.stripe_session_id:
            raise ValueError('Posting invoice is awaiting the paid checkout receipt.')
        payment = ShiftPayment.objects.select_for_update().get(pk=attempt.payment_id)
        expected = attempt.parameters['invoice_creation']['invoice_data']
        if (value(invoice, 'status') != 'paid' or value(invoice, 'currency') != attempt.purchase.currency
                or type(value(invoice, 'total')) is not int or value(invoice, 'total') != attempt.purchase.amount_cents
                or not object_id(value(invoice, 'customer'))
                or any(str(value(metadata, key, '')) != str(item) for key, item in expected['metadata'].items())
                or [object_id(item) for item in value(invoice, 'account_tax_ids', [])] != expected['account_tax_ids']):
            raise ValueError('Posting invoice does not match the frozen payment terms.')
        _, intent_id = _validate_paid_session(attempt, session)
        if (intent_id != payment.stripe_payment_intent_id
                or object_id(value(session, 'invoice')) != value(invoice, 'id')
                or object_id(value(session, 'customer')) != object_id(value(invoice, 'customer'))):
            raise ValueError('Posting invoice belongs to a different provider payment.')
        _record_invoice(payment, attempt, session)
        return True


def handle_posting_refund(event):
    charge = event.data.object
    intent_id = object_id(value(charge, 'payment_intent'))
    seed = PostingPurchaseAttempt.objects.filter(payment__stripe_payment_intent_id=intent_id).first() if intent_id else None
    if seed is None:
        return False
    with transaction.atomic():
        purchase = PostingPurchase.objects.select_for_update().get(pk=seed.purchase_id)
        attempt = PostingPurchaseAttempt.objects.select_for_update().get(pk=seed.pk)
        payment = ShiftPayment.objects.select_for_update().get(pk=attempt.payment_id)
        cents = value(charge, 'amount_refunded')
        if (type(cents) is not int or not 0 <= cents <= purchase.amount_cents
                or value(charge, 'currency') != purchase.currency
                or type(value(charge, 'amount')) is not int or value(charge, 'amount') != purchase.amount_cents):
            raise ValueError('Posting refund does not match the recorded payment.')
        cumulative = Decimal(cents) / 100
        if cumulative <= payment.refunded_amount_aud:
            return True
        payment.refunded_amount_aud = cumulative
        payment.status = 'refunded' if cents == purchase.amount_cents else 'partially_refunded'
        payment.flag_for_reconciliation('POSTING_REFUND_POLICY_REVIEW',
                                        update_fields=['refunded_amount_aud', 'status'])
        purchase.reconciliation_reason = 'POSTING_REFUND_POLICY_REVIEW'
        if purchase.original_published_shift_id is None:
            purchase.publication_state = purchase.Publication.RECONCILIATION
        purchase.save(update_fields=['reconciliation_reason', 'publication_state', 'updated_at'])
        record_refund_notice(payment)
        return True
