"""Stripe signature verification, delivery deduplication, event routing and atomic retry handling."""
import logging

from django.conf import settings
from django.db import transaction
from django.http import HttpResponse
from django.utils import timezone

from .models import StripeWebhookEvent
from .payment_events import handle_charge_refunded, handle_payment_checkout, reconcile_booking_refund, REFUND_RETRY_PENDING
from .paid_fulfillment import PAYROLL_CORRECTION_PENDING
from .stripe_support import stripe
from .platform_invoices import handle_platform_invoice_paid
from .subscription_events import (
    handle_invoice_paid,
    handle_invoice_payment_failed,
    handle_subscription_checkout,
    handle_subscription_deleted,
    handle_subscription_updated,
)


logger = logging.getLogger(__name__)


def _process_stripe_event(event):
    if event.type == 'checkout.session.completed':
        session = event.data.object
        metadata = session.get('metadata', {})
        subscription_kind = metadata.get('subscription_kind', 'base')
        if session.mode == 'subscription':
            handle_subscription_checkout(session, metadata, subscription_kind)
        elif session.mode == 'payment' and session.payment_status == 'paid':
            if metadata.get('type') == 'posting_purchase':
                from .posting_purchase_events import handle_posting_payment
                return handle_posting_payment(session)
            return handle_payment_checkout(session, metadata, completed_at=event.get('created'))
    elif event.type == 'customer.subscription.updated':
        handle_subscription_updated(event)
    elif event.type == 'invoice.paid':
        from .posting_purchase_events import handle_posting_invoice_paid
        if not handle_posting_invoice_paid(event) and not handle_platform_invoice_paid(event):
            handle_invoice_paid(event)
    elif event.type in ('invoice.payment_failed', 'invoice.payment_action_required'):
        handle_invoice_payment_failed(event)
    elif event.type == 'charge.refunded':
        from .posting_purchase_events import handle_posting_refund
        if not handle_posting_refund(event):
            handle_charge_refunded(event)
    elif event.type == 'customer.subscription.deleted':
        handle_subscription_deleted(event)
    elif event.type in ('refund.created', 'refund.updated', 'refund.failed'):
        from .recruitment_refunds import reconcile_publication_refund
        if not reconcile_publication_refund(event.data.object):
            from .cancellation_bundle_refunds import reconcile_bundle_refund

            if not reconcile_bundle_refund(event.data.object, webhook_livemode=event.get('livemode')):
                reconcile_booking_refund(event.data.object)



def receive_stripe_webhook(payload, sig_header):
    try:
        event = stripe.Webhook.construct_event(
            payload, sig_header, settings.STRIPE_WEBHOOK_SECRET
        )
    except ValueError:
        logger.warning('Stripe webhook rejected due to invalid payload.')
        return HttpResponse(status=400)
    except stripe.error.SignatureVerificationError:
        logger.warning('Stripe webhook signature verification failed.')
        return HttpResponse(status=400)

    event_id = str(getattr(event, 'id', '') or '')
    event_type = str(getattr(event, 'type', '') or '')
    if not event_id or not event_type:
        logger.warning('Stripe webhook rejected because event identity was missing.')
        return HttpResponse(status=400)

    try:
        with transaction.atomic():
            delivery, created = StripeWebhookEvent.objects.select_for_update().get_or_create(
                event_id=event_id,
                defaults={
                    'event_type': event_type,
                    'status': StripeWebhookEvent.Status.PROCESSING,
                },
            )
            if not created and delivery.status == StripeWebhookEvent.Status.PROCESSED:
                return HttpResponse(status=200)

            delivery.event_type = event_type
            delivery.status = StripeWebhookEvent.Status.PROCESSING
            delivery.failed_at = None
            delivery.save(update_fields=['event_type', 'status', 'failed_at'])

            pending_retry = _process_stripe_event(event) in (PAYROLL_CORRECTION_PENDING, REFUND_RETRY_PENDING)
            if pending_retry:
                # Commit the paid ledger and retained reservation, but let Stripe
                # retry when payroll correction or a refund submission is pending.
                delivery.status = StripeWebhookEvent.Status.FAILED
                delivery.failed_at = timezone.now()
                delivery.processed_at = None
            else:
                delivery.status = StripeWebhookEvent.Status.PROCESSED
                delivery.processed_at = timezone.now()
            delivery.save(update_fields=['status', 'processed_at', 'failed_at'])
    except Exception:
        logger.exception(
            'Stripe webhook processing failed for event_id=%s event_type=%s',
            event_id,
            event_type,
        )
        with transaction.atomic():
            delivery, _ = StripeWebhookEvent.objects.select_for_update().get_or_create(
                event_id=event_id,
                defaults={'event_type': event_type},
            )
            # Another delivery may have succeeded after this transaction rolled
            # back. Never downgrade its processed marker and enable a replay.
            if delivery.status != StripeWebhookEvent.Status.PROCESSED:
                delivery.status = StripeWebhookEvent.Status.FAILED
                delivery.failed_at = timezone.now()
                delivery.save(update_fields=['status', 'failed_at'])
        return HttpResponse(status=500)

    return HttpResponse(status=503 if pending_retry else 200)
