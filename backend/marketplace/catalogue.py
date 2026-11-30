"""Ordinary catalogue proposals and explicit, audited platform review."""
import hashlib
import unicodedata

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError

from organizations.models import Pharmacy
from .listing_policy import can_list_category
from .models import (
    MarketplaceAuditEvent, MarketplaceCatalogueIdentifier, MarketplaceCatalogueProduct,
    MarketplaceCategory, MarketplaceRequestReceipt,
)
from .services import request_receipt
from .notification_port import record_marketplace_update


class CatalogueConflict(APIException):
    status_code = 409
    default_code = 'CATALOGUE_CONFLICT'
    default_detail = 'This product or request already exists. Refresh your proposals or use catalogue lookup.'


class CatalogueUnavailable(APIException):
    status_code = 503
    default_detail = 'Catalogue proposals are temporarily unavailable. Your details have not been submitted.'


def normalized(value):
    return ' '.join(unicodedata.normalize('NFKC', value).split())


def proposal_payload(product):
    return {
        'id': product.pk, 'name': product.name, 'brand': product.brand,
        'description': product.description, 'category': product.category_id,
        'status': product.status, 'review_note': product.review_note if product.status != 'PENDING' else '',
        'created_at': product.created_at.isoformat(),
        'reviewed_at': product.reviewed_at.isoformat() if product.reviewed_at else None,
        'version': product.version,
        'barcode': next((row.value for row in product.identifiers.all() if row.kind == 'BARCODE'), ''),
    }


def _receipt(user, action, key, payload):
    try:
        return request_receipt(user, action, key, payload)
    except ValidationError as exc:
        raise CatalogueConflict('This request key was already used for different details.') from exc


@transaction.atomic
def propose_product(user, payload):
    if not settings.MARKETPLACE_ALL_WRITES_ENABLED or not settings.MARKETPLACE_CATALOGUE_LOOKUP_ENABLED:
        raise CatalogueUnavailable()
    data = dict(payload)
    key = data.pop('client_request_id')
    existing, payload_hash = _receipt(user, 'CATALOGUE_PROPOSE', key, data)
    category = get_object_or_404(MarketplaceCategory.objects.select_for_update(), pk=data['category'])
    pharmacy = Pharmacy.objects.select_related('owner').filter(pk=data.get('pharmacy')).first()
    decision = can_list_category(user, category, data['seller_context'], pharmacy)
    if not decision.allowed:
        raise PermissionDenied({'code': decision.code, 'detail': decision.message})
    if existing:
        product = get_object_or_404(MarketplaceCatalogueProduct, pk=existing.outcome['id'], proposed_by=user)
        return proposal_payload(product), False
    name, brand = normalized(data['name']), normalized(data.get('brand', ''))
    proposal_key = hashlib.sha256(f'{category.pk}\0{name.casefold()}\0{brand.casefold()}'.encode()).hexdigest()
    barcode = ''.join(data.get('barcode', '').split()).upper()
    # Pre-proposal catalogue rows have no canonical key. Compare them with the
    # same normalization while the category lock serializes new suggestions;
    # preserve legacy identifiers and avoid a collision-prone data migration.
    legacy_duplicate = any(
        normalized(old_name).casefold() == name.casefold() and normalized(old_brand).casefold() == brand.casefold()
        for old_name, old_brand in MarketplaceCatalogueProduct.objects.filter(
            category=category, proposal_key__isnull=True,
        ).values_list('name', 'brand').iterator(chunk_size=200)
    )
    if (MarketplaceCatalogueProduct.objects.filter(proposal_key=proposal_key).exists()
            or legacy_duplicate
            or MarketplaceCatalogueProduct.objects.filter(category=category, name__iexact=name, brand__iexact=brand).exists()
            or (barcode and MarketplaceCatalogueIdentifier.objects.filter(kind='BARCODE', value=barcode).exists())):
        raise CatalogueConflict()
    try:
        with transaction.atomic():
            product = MarketplaceCatalogueProduct.objects.create(
                name=name, brand=brand, description=data.get('description', ''), category=category,
                provenance=data['provenance'], proposed_by=user, rights_attested=True,
                proposal_key=proposal_key, status='PENDING', is_medicine=False,
            )
            if barcode:
                MarketplaceCatalogueIdentifier.objects.create(product=product, kind='BARCODE', value=barcode)
    except IntegrityError as exc:
        raise CatalogueConflict() from exc
    MarketplaceAuditEvent.objects.create(actor=user, acting_pharmacy=pharmacy, action='CATALOGUE_PROPOSED',
        target_type='catalogue_product', target_id=str(product.pk), safe_changes={'status': 'PENDING'})
    MarketplaceRequestReceipt.objects.create(actor=user, action='CATALOGUE_PROPOSE', client_request_id=key,
        payload_hash=payload_hash, outcome={'id': product.pk})
    return proposal_payload(product), True


def _require_reviewer(user):
    # Fetch a fresh actor rather than reusing Django's per-instance permission cache.
    actor = get_user_model().objects.get(pk=user.pk)
    if (not actor.is_active or actor.deleted_at or not actor.is_staff
            or not actor.has_perm('marketplace.change_marketplacecatalogueproduct')):
        raise PermissionDenied('Platform catalogue review permission is required.')
    return actor


@transaction.atomic
def review_product(user, product_id, *, decision, reason, expected_version, client_request_id):
    if not settings.MARKETPLACE_ALL_WRITES_ENABLED:
        raise CatalogueUnavailable()
    _require_reviewer(user)
    data = {'id': product_id, 'decision': decision, 'reason': reason, 'expected_version': expected_version}
    existing, payload_hash = _receipt(user, 'CATALOGUE_REVIEW', client_request_id, data)
    product = get_object_or_404(MarketplaceCatalogueProduct.objects.select_for_update(), pk=product_id)
    actor = _require_reviewer(user)
    if existing:
        return existing.outcome
    if product.version != expected_version or product.status != 'PENDING':
        raise CatalogueConflict('This proposal has already changed. Refresh it before reviewing.')
    if decision not in ('APPROVED', 'REJECTED') or not reason.strip():
        raise ValidationError('An approval or rejection and a review reason are required.')
    if decision == 'APPROVED' and (
        product.is_medicine or product.category.is_medicine or not product.category.is_active
        or (product.proposed_by_id and not product.rights_attested)
    ):
        raise ValidationError('Only ordinary products with confirmed source rights can enter this catalogue.')
    product.status, product.review_note = decision, reason.strip()
    product.reviewed_by, product.reviewed_at = actor, timezone.now()
    product.version += 1
    product.save(update_fields=['status', 'review_note', 'reviewed_by', 'reviewed_at', 'version', 'updated_at'])
    MarketplaceAuditEvent.objects.create(actor=actor, action='CATALOGUE_REVIEWED',
        target_type='catalogue_product', target_id=str(product.pk), reason=product.review_note[:255],
        safe_changes={'before': 'PENDING', 'after': decision, 'version': product.version})
    record_marketplace_update(event_type='catalogue_reviewed', target_type='catalogue',
        target_id=product.pk, version=product.version, recipient_ids=[product.proposed_by_id])
    result = proposal_payload(product)
    MarketplaceRequestReceipt.objects.create(actor=actor, action='CATALOGUE_REVIEW', client_request_id=client_request_id,
        payload_hash=payload_hash, outcome=result)
    return result
