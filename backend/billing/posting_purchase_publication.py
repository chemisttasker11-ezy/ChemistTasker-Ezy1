"""One canonical publication after a durable paid receipt, with bounded recovery."""
import logging
from types import SimpleNamespace

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone

from .models import PostingPurchase, ShiftPayment
from .posting_purchase_policy import policy_fingerprint, authorize_policy_operation
from .posting_purchase_operations import require_one_eligible_payment
from .posting_purchase_validation import require_purchase_scope, validate_posting_payload
from .posting_purchase_errors import PostingPurchaseConflict

log = logging.getLogger(__name__)


def require_paid_posting_purchase(*, purchase_id, actor, pharmacy, posting_payload, employment_type):
    if employment_type not in ('FULL_TIME', 'PART_TIME'):
        if purchase_id is not None:
            raise PostingPurchaseConflict('This purchase cannot publish a different type of work.')
        return
    if purchase_id is None:
        if getattr(settings, 'BILLING_POSTING_PURCHASE_ENABLED', False) is True:
            from .recruitment_policy import internal_recruitment_payload
            if internal_recruitment_payload(posting_payload, pharmacy=pharmacy):
                return
            raise PostingPurchaseConflict('Review the upfront posting purchase before publishing this vacancy.',
                                          'POSTING_PURCHASE_REQUIRED')
        return
    purchase = PostingPurchase.objects.select_for_update().get(pk=purchase_id)
    if (purchase.original_actor_id != actor.pk or purchase.original_pharmacy_id != pharmacy.pk
            or purchase.payload_hash != policy_fingerprint(posting_payload)
            or not purchase.payment_id or purchase.original_published_shift_id is not None
            or purchase.reconciliation_reason not in ('', 'PUBLICATION_REVIEW_REQUIRED')):
        raise PostingPurchaseConflict('This purchase cannot publish these posting details.')
    require_one_eligible_payment(purchase, locked=True)
    authorize_policy_operation(purchase.policy, 'publish', actor=actor, pharmacy=pharmacy,
        posting_payload=purchase.posting_payload, purchase=purchase)


def _record_publication_failure(purchase_id, reason):
    with transaction.atomic():
        purchase = PostingPurchase.objects.select_for_update().filter(pk=purchase_id).first()
        if (purchase and purchase.payment_id and purchase.original_published_shift_id is None
                and purchase.reconciliation_reason in ('', 'PUBLICATION_REVIEW_REQUIRED')):
            purchase.publication_state = purchase.Publication.RECONCILIATION
            purchase.reconciliation_reason = reason
            purchase.save(update_fields=['publication_state', 'reconciliation_reason', 'updated_at'])


def publish_paid_purchase(purchase_id):
    """A failed post never rolls back verified money or issues a new charge/refund."""
    seed = PostingPurchase.objects.filter(pk=purchase_id).first()
    if seed is None or not seed.payment_id or seed.original_published_shift_id is not None:
        return seed
    try:
        actor = get_user_model().objects.get(pk=seed.original_actor_id)
        with transaction.atomic():
            # Foundation/User locks precede Purchase to match authorization and
            # deletion. The callback owns no locks when it invokes this function.
            actor, pharmacy, _ = require_purchase_scope(actor, seed, locked=True)
            purchase = PostingPurchase.objects.select_for_update().get(pk=purchase_id)
            if purchase.original_published_shift_id is not None:
                return purchase
            if not purchase.payment_id:
                return purchase
            _, serializer = validate_posting_payload(actor, pharmacy, purchase.posting_payload)
            serializer.context['posting_purchase_id'] = purchase.pk
            shift = serializer.save()
            purchase.published_shift = shift
            purchase.original_published_shift_id = shift.pk
            purchase.publication_state = purchase.Publication.PUBLISHED
            purchase.reconciliation_reason = ''
            from .recruitment_policy import approved_purchase, publication_window
            if approved_purchase(purchase):
                purchase.published_at = timezone.now()
                purchase.advertising_expires_at = publication_window(purchase, purchase.published_at)
            purchase.save(update_fields=['published_shift', 'original_published_shift_id', 'publication_state',
                                        'reconciliation_reason', 'published_at', 'advertising_expires_at', 'updated_at'])
            # The payment remains a posting fee; linking the result does not
            # fulfill an offer, reserve a worker, consume a trial or write payroll.
            ShiftPayment.objects.filter(pk=purchase.payment_id, shift__isnull=True).update(shift=shift)
            return purchase
    except Exception:
        # Store a stable public reason, not request data, provider bodies or PII.
        _record_publication_failure(purchase_id, 'PUBLICATION_REVIEW_REQUIRED')
        log.warning('A paid posting purchase requires publication review: %s', purchase_id)
        return PostingPurchase.objects.filter(pk=purchase_id).first()


def recover_paid_postings(*, limit=100):
    if type(limit) is not int or not 1 <= limit <= 100:
        raise ValueError('Posting recovery is bounded to at most 100 purchases.')
    # Hard reconciliation is visible through normal discovery/status, but is not
    # an automatic retry. Selecting it forever would starve later eligible rows
    # because the immutable hard reason intentionally is not rewritten on failure.
    ids = list(PostingPurchase.objects.filter(payment__isnull=False, original_published_shift_id__isnull=True,
        reconciliation_reason__in=['', 'PUBLICATION_REVIEW_REQUIRED'], payment__status='paid',
        payment__refunded_amount_aud=0, payment__reconciliation_required=False)
        .order_by('updated_at', 'pk').values_list('pk', flat=True)[:limit])
    for purchase_id in ids:
        publish_paid_purchase(purchase_id)
    return len(ids)
