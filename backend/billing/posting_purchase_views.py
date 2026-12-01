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
