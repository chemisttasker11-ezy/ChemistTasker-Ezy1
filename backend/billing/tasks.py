from celery import shared_task
from django.db.models import Exists, OuterRef, Q
from django.utils import timezone

from shifts.models import ShiftOffer
from .checkout_reservations import expire_payment_reservation
from .models import FulfillmentCheckout


@shared_task
def expire_payment_reservations():
    now = timezone.now()
    open_checkouts = FulfillmentCheckout.objects.filter(original_shift_id=OuterRef('shift_id')).exclude(
        state__in=(FulfillmentCheckout.State.EXPIRED, FulfillmentCheckout.State.COMPLETE),
    )
    due = Q(status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT) & (
        Q(payment_due_at__lte=now)
        | Q(payment_due_at__isnull=True) & (Q(pay_by_at__lte=now) | Q(pay_by_at__isnull=True))
    )
    cancelled = Q(status=ShiftOffer.Status.DECLINED, pay_by_at__isnull=False) & Q(Exists(open_checkouts))
    for shift_id, offer_id in list(ShiftOffer.objects.filter(due | cancelled).values_list('shift_id', 'pk')):
        expire_payment_reservation(shift_id, offer_id, now=now)


@shared_task(name='billing.tasks.expire_subscription_grace')
def expire_subscription_grace():
    from .subscription_grace import expire_due_grace
    return expire_due_grace()


@shared_task(name='billing.tasks.retry_subscription_cancellations')
def retry_subscription_cancellations():
    from .subscription_cancellation import retry_pending_cancellations
    return retry_pending_cancellations()


@shared_task(name='billing.tasks.retry_booking_cancellation_refunds')
def retry_booking_cancellation_refunds():
    from django.conf import settings
    from shifts.cancellation_models import BookingCancellation
    from billing.cancellation_finance import retry_cancellation_refund
    if getattr(settings, 'BILLING_CANCELLATION_REFUNDS_ENABLED', False) is not True:
        return 0
    ids = list(BookingCancellation.objects.filter(platform_remedy__in=['refund_pending', 'refund_submitted']).values_list('pk', flat=True))
    for case_id in ids:
        retry_cancellation_refund(case_id)
    return len(ids)


@shared_task(name='billing.tasks.settle_booking_cancellation_reposts')
def settle_booking_cancellation_reposts():
    from shifts.cancellation_models import BookingCancellation
    from billing.cancellation_finance import settle_due_repost
    ids = list(BookingCancellation.objects.filter(platform_remedy='repost_credit').values_list('pk', flat=True))
    for case_id in ids:
        settle_due_repost(case_id)
    return len(ids)


@shared_task(name='billing.tasks.recover_paid_posting_purchases')
def recover_paid_posting_purchases():
    from .posting_purchase_publication import recover_paid_postings
    return recover_paid_postings(limit=100)
