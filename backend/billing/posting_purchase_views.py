"""Authenticated, non-cacheable HTTP adapters for posting purchase recovery."""
from django.shortcuts import get_object_or_404
from django.db import transaction
from django.db.models import Q
from django.views.decorators.cache import never_cache
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import PostingPurchase, PostingPurchaseRequest
from .posting_purchase_provider import expire_posting_checkout, open_posting_checkout
from .posting_purchase_validation import (account_identity, current_scope, require_purchase_scope, uuid_value)
from .posting_purchases import prepare_purchase, purchase_status, quote_purchase, replace_expired_attempt


def _purchase(actor, purchase_id):
    row = get_object_or_404(PostingPurchase, pk=purchase_id)
    require_purchase_scope(actor, row)
    return row


def _attempt_body(data):
    if not isinstance(data, dict) or set(data) != {'attempt_id'}:
        raise ValidationError({'detail': 'Choose the exact existing payment attempt.'})
    return uuid_value(data['attempt_id'], 'attempt_id')


@never_cache
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def quote(request):
    return Response(quote_purchase(actor=request.user, data=request.data))


@never_cache
@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def create(request):
    if request.method == 'GET':
        return _list_purchases(request)
    purchase, attempt = prepare_purchase(actor=request.user, data=request.data)
    # Create and provider-open are deliberately distinct operations. A committed
    # 201 receipt is recoverable even if the device loses connectivity next.
    return Response(purchase_status(purchase, attempt=attempt), status=201)


@transaction.atomic
def _list_purchases(request):
    """Discover durable receipts after logout clears a device's local locators."""
    if set(request.query_params) - {'pharmacy_id', 'draft_id', 'before'}:
        raise ValidationError({'detail': 'Use supported purchase discovery filters only.'})
    pharmacy_id = request.query_params.get('pharmacy_id', '')
    if not pharmacy_id.isascii() or not pharmacy_id.isdecimal() or len(pharmacy_id) > 19:
        raise ValidationError({'pharmacy_id': 'Choose a pharmacy.'})
    actor, pharmacy, account = current_scope(request.user, int(pharmacy_id), locked=True)
    identity = account_identity(account)
    rows = PostingPurchase.objects.filter(original_actor_id=actor.pk, original_pharmacy_id=pharmacy.pk,
        billing_scope=identity['billing_scope'])
    key = 'organization_id' if identity['billing_scope'] == 'organization' else 'owner_id'
    field = 'billing_organization_id_snapshot' if key == 'organization_id' else 'billing_owner_id_snapshot'
    rows = rows.filter(**{field: identity[key]})
    if 'draft_id' in request.query_params:
        rows = rows.filter(draft_id=uuid_value(request.query_params['draft_id'], 'draft_id'))
    if 'before' in request.query_params:
        cursor = get_object_or_404(rows, pk=uuid_value(request.query_params['before'], 'before'))
        rows = rows.filter(Q(created_at__lt=cursor.created_at)
            | Q(created_at=cursor.created_at, pk__lt=cursor.pk))
    # Purchase locks follow the authority locks and keep each page coherent with
    # callbacks. The actor/account queryset, never the cursor, grants access.
    page = list(rows.select_for_update().order_by('-created_at', '-pk')[:26])
    results = []
    for purchase in page[:25]:
        receipt = purchase_status(purchase)
        receipt.pop('posting_payload')  # Exact immutable details require selecting this authorized purchase.
        results.append(receipt)
    return Response({'results': results, 'next_before': str(page[24].pk) if len(page) == 26 else None})


@never_cache
@api_view(['GET'])
@permission_classes([IsAuthenticated])
def status(request, purchase_id):
    return Response(purchase_status(_purchase(request.user, purchase_id)))


@never_cache
@api_view(['GET'])
@permission_classes([IsAuthenticated])
def request_status(request, request_key):
    receipt = get_object_or_404(PostingPurchaseRequest.objects.select_related('purchase', 'attempt'),
                               original_actor_id=request.user.pk, request_key=request_key)
    require_purchase_scope(request.user, receipt.purchase)
    return Response(purchase_status(receipt.purchase, attempt=receipt.attempt))


@never_cache
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def resolve_request(request, request_key):
    from .posting_purchase_recovery import resolve_create_request
    return Response(resolve_create_request(actor=request.user, request_key=request_key, data=request.data))


@never_cache
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def resume(request, purchase_id):
    purchase = _purchase(request.user, purchase_id)
    attempt_id = _attempt_body(request.data)
    attempt = get_object_or_404(purchase.attempts, pk=attempt_id)
    url = open_posting_checkout(actor=request.user, purchase_id=purchase.pk, attempt_id=attempt.pk)
    purchase.refresh_from_db()
    attempt.refresh_from_db()
    return Response(purchase_status(purchase, attempt=attempt, checkout_url=url))


@never_cache
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def expire(request, purchase_id):
    purchase = _purchase(request.user, purchase_id)
    attempt_id = _attempt_body(request.data)
    get_object_or_404(purchase.attempts, pk=attempt_id)
    attempt = expire_posting_checkout(actor=request.user, purchase_id=purchase.pk, attempt_id=attempt_id)
    purchase.refresh_from_db()
    return Response(purchase_status(purchase, attempt=attempt))


@never_cache
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def replace_attempt(request, purchase_id):
    purchase = _purchase(request.user, purchase_id)
    purchase, attempt = replace_expired_attempt(actor=request.user, purchase_id=purchase.pk, data=request.data)
    return Response(purchase_status(purchase, attempt=attempt), status=201)


@never_cache
@api_view(['GET'])
@permission_classes([IsAuthenticated])
def capability(request):
    from django.conf import settings
    return Response({'enabled': getattr(settings, 'BILLING_POSTING_PURCHASE_ENABLED', False) is True})


@never_cache
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def eligibility(request):
    """Authoritative free/internal classification for both posting clients."""
    from django.conf import settings
    from .posting_purchase_validation import validate_posting_payload
    from .recruitment_policy import internal_recruitment_payload
    if not isinstance(request.data, dict) or set(request.data) != {'pharmacy_id', 'posting_payload'}:
        raise ValidationError({'detail': 'Send the selected pharmacy and exact posting details.'})
    actor, pharmacy, _ = current_scope(request.user, request.data['pharmacy_id'])
    payload, _ = validate_posting_payload(actor, pharmacy, request.data['posting_payload'])
    enabled = getattr(settings, 'BILLING_POSTING_PURCHASE_ENABLED', False) is True
    internal = internal_recruitment_payload(payload, pharmacy=pharmacy)
    return Response({'pharmacy_id': pharmacy.pk, 'enabled': enabled,
                     'purchase_required': enabled and not internal,
                     'reason': 'internal_staff' if internal else 'external_advertising' if enabled else 'feature_disabled'})


@never_cache
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def recover_publication(request, purchase_id):
    from .posting_purchase_policy import authorize_policy_operation
    from .posting_purchase_publication import publish_paid_purchase
    from .posting_purchase_errors import PostingPurchaseConflict
    purchase = _purchase(request.user, purchase_id)
    if request.data != {'reviewed_policy_hash': purchase.policy_hash}:
        raise ValidationError({'detail': 'Review the retained purchase terms before retrying publication.'})
    if not purchase.payment_id or purchase.original_published_shift_id is not None:
        return Response(purchase_status(purchase))
    if purchase.reconciliation_reason not in ('', 'PUBLICATION_REVIEW_REQUIRED'):
        raise PostingPurchaseConflict('Resolve the retained payment or refund before publication.')
    authorize_policy_operation(purchase.policy, 'publish', actor=request.user, pharmacy=purchase.pharmacy,
                                posting_payload=purchase.posting_payload, purchase=purchase)
    publish_paid_purchase(purchase.pk)
    return Response(purchase_status(_purchase(request.user, purchase_id)))


@never_cache
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def prepare_refund(request, purchase_id):
    from .recruitment_refunds import prepare_publication_refund
    _purchase(request.user, purchase_id)
    prepare_publication_refund(actor=request.user, purchase_id=purchase_id, data=request.data)
    return Response(purchase_status(_purchase(request.user, purchase_id)))


@never_cache
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def submit_refund(request, purchase_id):
    from .recruitment_refunds import submit_publication_refund
    _purchase(request.user, purchase_id)
    if not isinstance(request.data, dict) or set(request.data) != {'refund_id'}:
        raise ValidationError({'detail': 'Select the retained publication refund instruction.'})
    submit_publication_refund(actor=request.user, purchase_id=purchase_id,
                              refund_id=uuid_value(request.data['refund_id'], 'refund_id'))
    return Response(purchase_status(_purchase(request.user, purchase_id)))
