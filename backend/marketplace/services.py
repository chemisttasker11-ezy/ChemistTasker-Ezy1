import hashlib
import json

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from rest_framework.exceptions import PermissionDenied, ValidationError

from .models import (
    MarketplaceAuditEvent, MarketplaceExchange, MarketplaceImage, MarketplaceListing,
    MarketplaceRequestReceipt, MarketplaceReservation,
)
from .policy import (evaluate_marketplace_access, owns_pharmacy, pharmacy_trade_blocker,
                     pharmacy_rereview_blocker, require_current_pharmacy_trade)
from .notification_port import record_marketplace_update
from .agreement_terms import acceptance_blocker, proposal_acceptance_blocker, record_agreed_delivery, validate_terms


def can_read_listing(user, listing):
    """Read a seller's private workspace using their current ownership."""
    return bool(user.is_active and not user.deleted_at and user.pk == listing.creator_id
                and (not listing.pharmacy_id or owns_pharmacy(user, listing.pharmacy)))


def can_read_exchange(user, exchange):
    """Existing private exchange access follows current party ownership and grants."""
    if not user.is_active or user.deleted_at or user.pk not in (exchange.buyer_id, exchange.listing.creator_id):
        return False
    participants = exchange.participants.all()
    participant = participants.filter(user_id=user.pk).first()
    if participant is not None:
        if participant.blocked_at or 'READ' not in participant.permissions:
            return False
    elif participants.exists():
        return False
    # Legacy exchanges without participant rows retain their actual two parties.
    pharmacy = exchange.buying_pharmacy if user.pk == exchange.buyer_id else exchange.listing.pharmacy
    return not pharmacy or owns_pharmacy(user, pharmacy)


def assert_listing_manager(user, listing):
    if listing.creator_id != user.id:
        raise PermissionDenied("This listing is not available in your marketplace workspace.")
    decision = evaluate_marketplace_access(user)
    if decision.blockers:
        raise PermissionDenied({"code": decision.blockers[0]["code"], "detail": decision.blockers[0]["message"]})
    if listing.pharmacy_id and not owns_pharmacy(user, listing.pharmacy):
        raise PermissionDenied("Current pharmacy ownership is required.")
    if blocker := pharmacy_trade_blocker(listing.pharmacy):
        raise PermissionDenied(blocker)


def listing_has_commitment(listing):
    """Stock is unavailable for relisting even if one historical status is stale."""
    return (listing.availability_status == 'COMPLETED'
            or listing.reservations.filter(active=True).exists()
            or listing.exchanges.filter(state__in=('ACCEPTED', 'AWAITING_COMPLETION', 'COMPLETED')).exists()
            or listing.internal_transfers.filter(state__in=('AUTHORISED', 'IN_TRANSIT', 'RECEIVED')).exists())


def relistable_state(listing):
    return ((listing.publication_status == 'WITHDRAWN' and listing.availability_status in ('WITHDRAWN', 'EXPIRED', 'AVAILABLE'))
            or (listing.publication_status == 'PUBLISHED' and listing.availability_status in ('EXPIRED', 'WITHDRAWN')))


def allowed_listing_actions(user, listing):
    try:
        assert_listing_manager(user, listing)
    except PermissionDenied:
        return []
    if listing_has_commitment(listing):
        return []
    actions = []
    if (settings.MARKETPLACE_ALL_WRITES_ENABLED and settings.MARKETPLACE_NEW_LISTINGS_ENABLED
            and not pharmacy_rereview_blocker(listing.pharmacy)):
        if listing.publication_status in ('DRAFT', 'REJECTED', 'PENDING_REVIEW'):
            actions.append('submit')
        if relistable_state(listing):
            actions.append('relist')
    if listing.publication_status in ('PUBLISHED', 'PENDING_REVIEW'):
        actions.append('withdraw')
    return actions


def allowed_exchange_actions(user, exchange):
    if not can_read_exchange(user, exchange):
        return []
    actions = ['message']
    seller = user.pk == exchange.listing.creator_id
    if exchange.state in ('ENQUIRY', 'TERMS_PROPOSED') and not MarketplaceReservation.objects.filter(exchange=exchange, active=True).exists():
        actions.append('decline' if seller else 'cancel')
        can_negotiate = (settings.MARKETPLACE_ALL_WRITES_ENABLED
                         and buyer_can_contact(exchange.buyer, exchange.listing, exchange.buying_pharmacy)[0])
        if can_negotiate:
            actions.append('propose-terms')
            if seller and settings.MARKETPLACE_NEW_COMMITMENTS_ENABLED and not acceptance_blocker(exchange):
                actions.append('accept')
    if exchange.state in ('ACCEPTED', 'AWAITING_COMPLETION'):
        already_confirmed = exchange.seller_confirmed if seller else exchange.buyer_confirmed
        if not already_confirmed:
            actions.append('confirm-completion')
    return actions


def public_listing_queryset():
    """Public discovery includes anonymous group previews, never hidden/private stock."""
    if not settings.MARKETPLACE_READ_ENABLED:
        return MarketplaceListing.objects.none()
    return MarketplaceListing.objects.filter(
        publication_status=MarketplaceListing.Publication.PUBLISHED,
        category__is_active=True, category__is_medicine=False,
        audience__public_discovery=True,
    ).exclude(
        availability_status__in=(MarketplaceListing.Availability.WITHDRAWN, MarketplaceListing.Availability.EXPIRED)
    ).filter(
        Q(seller_context=MarketplaceListing.SellerContext.PERSONAL) |
        Q(seller_context=MarketplaceListing.SellerContext.PHARMACY,
          pharmacy__verified=True, pharmacy__marketplace_rereview_required_at__isnull=True,
          audience__current_circle__in=("OWNED_CHAIN", "ORGANISATION", "PLATFORM"))
    )


def buyer_can_contact(user, listing, buying_pharmacy=None):
    if not listing.category.is_active or listing.category.is_medicine:
        return False, {"code": "CATEGORY_UNAVAILABLE", "message": "This item is no longer available in the ordinary marketplace."}
    if listing.publication_status != MarketplaceListing.Publication.PUBLISHED or listing.availability_status != MarketplaceListing.Availability.AVAILABLE:
        return False, {"code": "LISTING_UNAVAILABLE", "message": "This listing is no longer available."}
    audience = getattr(listing, "audience", None)
    if audience is None:
        return False, {"code": "AUDIENCE_NOT_CONFIGURED", "message": "The listing audience is not configured."}
    if listing.pharmacy_id and not owns_pharmacy(listing.creator, listing.pharmacy):
        return False, {"code": "SELLER_UNAVAILABLE", "message": "This seller context is no longer eligible."}
    if pharmacy_rereview_blocker(listing.pharmacy):
        return False, {"code": "SELLER_UNAVAILABLE", "message": "This seller context is no longer eligible."}
    if evaluate_marketplace_access(listing.creator).blockers or pharmacy_trade_blocker(listing.pharmacy):
        return False, {"code": "SELLER_UNAVAILABLE", "message": "This seller context is no longer eligible."}
    decision = evaluate_marketplace_access(user)
    if decision.blockers:
        return False, decision.blockers[0]
    if buying_pharmacy:
        if not owns_pharmacy(user, buying_pharmacy):
            return False, {"code": "OWNER_CONTEXT_REQUIRED", "message": "Use an eligible pharmacy you own."}
        if blocker := pharmacy_rereview_blocker(buying_pharmacy) or pharmacy_trade_blocker(buying_pharmacy):
            return False, blocker
    if user.id == listing.creator_id:
        return False, {"code": "SELF_CONTACT", "message": "You cannot enquire on your own listing."}
    allowed = set(audience.allowed_buyer_roles) & set(listing.category.maximum_buyer_roles)
    if decision.role_code not in allowed:
        return False, {"code": "ROLE_NOT_ELIGIBLE", "message": "Your verified role is not in this listing's buyer audience."}
    if listing.seller_context == MarketplaceListing.SellerContext.PHARMACY:
        if not buying_pharmacy or not owns_pharmacy(user, buying_pharmacy):
            return False, {"code": "OWNER_CONTEXT_REQUIRED", "message": "Use an eligible pharmacy you own."}
        circle = listing.audience.current_circle
        if circle not in {"OWNED_CHAIN", "ORGANISATION", "PLATFORM"}:
            return False, {"code": "AUDIENCE_NOT_CONFIGURED", "message": "This pharmacy listing is awaiting owner audience configuration."}
        source = listing.pharmacy
        if circle == "OWNED_CHAIN" and source.owner_id != buying_pharmacy.owner_id:
            return False, {"code": "OUTSIDE_CURRENT_CIRCLE", "message": "This pharmacy is outside the current owner network."}
        if circle == "ORGANISATION" and (not source.organization_id or source.organization_id != buying_pharmacy.organization_id):
            return False, {"code": "OUTSIDE_CURRENT_CIRCLE", "message": "This pharmacy is outside the current organisation."}
    return True, None


def request_receipt(user, action, request_id, payload):
    # Serialize actor receipts without blocking foreign keys for another party's
    # outbox/reservation. FOR UPDATE would deadlock a second actor waiting on
    # the same listing while the first transaction records that party's notice.
    user.__class__.objects.select_for_update(no_key=True).get(pk=user.pk)
    user.refresh_from_db()
    payload_hash = hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()
    existing = MarketplaceRequestReceipt.objects.filter(actor=user, action=action, client_request_id=request_id).first()
    if existing and existing.payload_hash != payload_hash:
        raise ValidationError({"client_request_id": "REQUEST_ID_REUSED_WITH_DIFFERENT_PAYLOAD"})
    return existing, payload_hash


def image_upload_observed(actor, listing, request_id):
    """A positive read requires a committed receipt and its surviving scoped image."""
    outcome = MarketplaceRequestReceipt.objects.filter(
        actor=actor, action='IMAGE_UPLOAD', client_request_id=request_id,
    ).values_list('outcome', flat=True).first()
    body = outcome.get('body') if isinstance(outcome, dict) else None
    image_id = body.get('id') if isinstance(body, dict) else None
    if type(image_id) is not int or image_id <= 0:
        return False
    # Legacy receipts bind the listing only in an opaque payload hash. Do not
    # infer scope from a key alone when its image has been deleted.
    return MarketplaceImage.objects.filter(pk=image_id, listing=listing, uploader=actor).exists()


@transaction.atomic
def accept_exchange(exchange_id, user, expected_version, request_id, payload):
    existing, payload_hash = request_receipt(user, "EXCHANGE_ACCEPT", request_id, payload)
    reference = MarketplaceExchange.objects.filter(pk=exchange_id).values("listing_id").first()
    if not reference:
        raise ValidationError({"exchange": "Exchange is no longer available."})
    # The listing is the common serialization point for reservations, audience edits and price changes.
    listing = MarketplaceListing.objects.select_for_update().get(pk=reference["listing_id"])
    exchange = MarketplaceExchange.objects.select_for_update().get(pk=exchange_id, listing=listing)
    assert_listing_manager(user, listing)
    if existing:
        if existing.outcome.get("id") != str(exchange.id):
            raise ValidationError({"client_request_id": "REQUEST_ID_REUSED_WITH_DIFFERENT_EXCHANGE"})
        return existing.outcome
    if exchange.version != expected_version:
        raise ValidationError({"expected_version": "STALE_VERSION"})
    if exchange.state not in (MarketplaceExchange.State.ENQUIRY, MarketplaceExchange.State.TERMS_PROPOSED):
        raise ValidationError({"state": "Exchange cannot be accepted from its current state."})
    if MarketplaceReservation.objects.filter(listing=listing, active=True).exists():
        raise ValidationError({"listing": "ALREADY_RESERVED"})
    require_current_pharmacy_trade(listing.pharmacy_id, exchange.buying_pharmacy_id, actor=user)
    allowed, blocker = buyer_can_contact(exchange.buyer, listing, exchange.buying_pharmacy)
    if not allowed:
        raise PermissionDenied(blocker)
    if blocker := proposal_acceptance_blocker(exchange):
        raise ValidationError({"terms": blocker})
    agreed = validate_terms(exchange.proposed_terms, listing, quantity=exchange.quantity, accepting=True)
    MarketplaceReservation.objects.create(listing=listing, exchange=exchange)
    listing.availability_status = MarketplaceListing.Availability.RESERVED
    listing.save(update_fields=("availability_status", "updated_at"))
    exchange.state = MarketplaceExchange.State.ACCEPTED
    exchange.agreed_terms = agreed
    exchange.version += 1
    exchange.save(update_fields=("state", "agreed_terms", "version", "updated_at"))
    record_agreed_delivery(exchange)
    outcome = {"id": str(exchange.id), "state": exchange.state, "version": exchange.version}
    MarketplaceRequestReceipt.objects.create(actor=user, action="EXCHANGE_ACCEPT", client_request_id=request_id, payload_hash=payload_hash, outcome=outcome)
    MarketplaceAuditEvent.objects.create(actor=user, action="EXCHANGE_ACCEPTED", target_type="exchange", target_id=str(exchange.id), safe_changes={"state": exchange.state})
    record_marketplace_update(event_type='exchange_accepted', target_type='exchange',
                              target_id=exchange.pk, version=exchange.version)
    return outcome
