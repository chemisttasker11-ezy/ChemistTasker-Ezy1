"""Ordinary internal transfers: source ownership and receiving-manager consent."""
import uuid

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import APIException, NotFound, PermissionDenied, ValidationError

from organizations.access import user_can_manage_pharmacy
from marketplace.models import MarketplaceAuditEvent, MarketplaceInternalTransfer, MarketplaceListing, MarketplaceRequestReceipt
from marketplace.services import assert_listing_manager, can_read_listing, request_receipt
from marketplace.policy import (pharmacy_trade_blocker, pharmacy_rereview_blocker,
                                require_current_pharmacy_trade, user_restriction_blocker)
from marketplace.notification_port import record_marketplace_update


class TransferConflict(APIException):
    status_code = 409


class TransferUnavailable(APIException):
    status_code = 503


TRANSITIONS = {
    'authorise': ('PROPOSED', 'AUTHORISED', 'destination'),
    'decline': ('PROPOSED', 'DECLINED', 'destination'),
    'dispatch': ('AUTHORISED', 'IN_TRANSIT', 'source'),
    'receive': ('IN_TRANSIT', 'RECEIVED', 'destination'),
    'cancel': ('PROPOSED', 'CANCELLED', 'source'),
}


def transfer_scope(user, row):
    # Read access follows current ownership/receiving scope. New trading policy
    # is checked at the action boundary so historical custody receipts survive.
    source = bool(can_read_listing(user, row.listing) and user.pk == row.accountable_owner_id
                  and row.listing.pharmacy_id == row.source_pharmacy_id)
    same_network = (bool(row.source_pharmacy.owner_id) and row.source_pharmacy.verified and row.destination_pharmacy.verified
                    and row.source_pharmacy_id != row.destination_pharmacy_id
                    and row.source_pharmacy.owner_id == row.destination_pharmacy.owner_id)
    destination = bool(same_network and user_can_manage_pharmacy(user, row.destination_pharmacy))
    return {'source': source, 'destination': destination}


def source_can_trade(row):
    owner = get_user_model().objects.get(pk=row.accountable_owner_id)
    try:
        assert_listing_manager(owner, row.listing)
    except PermissionDenied:
        return False
    return transfer_scope(owner, row)['source']


def transfer_payload(user, row):
    scope = transfer_scope(user, row)
    if not any(scope.values()):
        raise NotFound()
    actions = [action for action, (previous, _target, side) in TRANSITIONS.items()
               if row.state == previous and scope[side]]
    if not settings.MARKETPLACE_NEW_COMMITMENTS_ENABLED or not settings.MARKETPLACE_ALL_WRITES_ENABLED:
        actions = [action for action in actions if action != 'authorise']
    if row.listing.publication_status != 'PUBLISHED' or row.listing.availability_status != 'AVAILABLE':
        actions = [action for action in actions if action != 'authorise']
    source_trade = source_can_trade(row) if any(action in actions for action in ('authorise', 'dispatch')) else True
    if 'authorise' in actions and (not source_trade or pharmacy_rereview_blocker(row.source_pharmacy)
            or pharmacy_rereview_blocker(row.destination_pharmacy) or pharmacy_trade_blocker(row.destination_pharmacy)
            or user_restriction_blocker(user)):
        actions.remove('authorise')
    if 'dispatch' in actions and (not source_trade or not scope['destination']
                                  or row.listing.availability_status != 'RESERVED'):
        actions.remove('dispatch')
        if row.listing.availability_status == 'RESERVED':
            actions.append('cancel')
    return {
        'id': row.pk, 'listing_id': str(row.listing_id), 'listing_title': row.listing.title,
        'source_pharmacy': {'id': row.source_pharmacy_id, 'label': row.source_pharmacy.name},
        'destination_pharmacy': {'id': row.destination_pharmacy_id, 'label': row.destination_pharmacy.name},
        'transport_terms': row.transport_terms, 'state': row.state, 'version': row.version,
        'allowed_actions': actions, 'created_at': row.created_at, 'updated_at': row.updated_at,
    }


def scoped_transfers(user):
    candidates = MarketplaceInternalTransfer.objects.filter(
        Q(accountable_owner=user) | Q(destination_pharmacy__owner__user=user)
        | Q(destination_pharmacy__admin_assignments__user=user, destination_pharmacy__admin_assignments__is_active=True)
        | Q(destination_pharmacy__organization__memberships__user=user)
    ).select_related('listing__pharmacy__owner', 'source_pharmacy__owner', 'destination_pharmacy__owner').distinct().order_by('-updated_at', '-pk')
    # Resolve capability and explicit regional scope before pagination/counting.
    return [row for row in candidates if any(transfer_scope(user, row).values())]


@transaction.atomic
def transition_transfer(*, actor, transfer_id, action, expected_version, idempotency_key=None):
    if action not in TRANSITIONS:
        raise NotFound()
    if type(expected_version) is not int or expected_version < 1:
        raise ValidationError({'expected_version': 'A positive version is required.'})
    actor = get_object_or_404(get_user_model().objects.select_for_update(no_key=True), pk=actor.pk, is_active=True)
    key, existing, digest = None, None, None
    receipt_action = 'TRANSFER_' + action.upper()
    if idempotency_key:
        try:
            key = uuid.UUID(str(idempotency_key))
        except (ValueError, TypeError):
            raise ValidationError({'Idempotency-Key': 'Enter a valid UUID.'})
        try:
            existing, digest = request_receipt(actor, receipt_action, key,
                {'transfer': transfer_id, 'expected_version': expected_version})
        except ValidationError as exc:
            raise TransferConflict({'code': 'IDEMPOTENCY_PAYLOAD_MISMATCH'}) from exc
    reference = get_object_or_404(MarketplaceInternalTransfer.objects.only('listing_id'), pk=transfer_id)
    listing = get_object_or_404(MarketplaceListing.objects.select_for_update(of=('self',)), pk=reference.listing_id)
    row = get_object_or_404(MarketplaceInternalTransfer.objects.select_for_update(of=('self',)).select_related(
        'listing__pharmacy__owner', 'source_pharmacy__owner', 'destination_pharmacy__owner'), pk=transfer_id)
    previous, target, side = TRANSITIONS[action]
    scope = transfer_scope(actor, row)
    if not scope[side]:
        raise NotFound()
    if existing:
        return existing.outcome
    release = action == 'cancel' and row.state == 'AUTHORISED'
    if release:
        previous = 'AUTHORISED'
    if row.state != previous or row.version != expected_version:
        raise TransferConflict({'code': 'INVALID_OR_STALE_TRANSITION'})
    if action == 'authorise':
        if not settings.MARKETPLACE_NEW_COMMITMENTS_ENABLED or not settings.MARKETPLACE_ALL_WRITES_ENABLED:
            raise TransferUnavailable({'code': 'NEW_COMMITMENTS_DISABLED'})
        # A pharmacy owner still controls whether stock can leave the source.
        # Receiving authority grants consent only for an already proposed item.
        if not source_can_trade(row):
            raise TransferConflict({'code': 'SOURCE_AUTHORITY_CHANGED'})
        if blocker := pharmacy_trade_blocker(row.destination_pharmacy) or user_restriction_blocker(actor):
            raise PermissionDenied(blocker)
        if (listing.publication_status != 'PUBLISHED' or listing.availability_status != 'AVAILABLE'
                or not listing.category.is_active or listing.category.is_medicine
                or listing.reservations.filter(active=True).exists()):
            raise TransferConflict({'code': 'LISTING_UNAVAILABLE'})
        require_current_pharmacy_trade(row.source_pharmacy_id, row.destination_pharmacy_id, actor=actor)
        listing.availability_status = 'RESERVED'
    elif action == 'receive':
        if listing.availability_status != 'RESERVED':
            raise TransferConflict({'code': 'TRANSFER_STOCK_STATE_CHANGED'})
        listing.availability_status = 'COMPLETED'
    elif action == 'dispatch':
        assert_listing_manager(actor, listing)
        if not scope['destination'] or listing.availability_status != 'RESERVED':
            raise TransferConflict({'code': 'TRANSFER_STOCK_OR_DESTINATION_CHANGED'})
    elif release:
        if listing.availability_status != 'RESERVED' or (scope['destination'] and source_can_trade(row)):
            raise TransferConflict({'code': 'INVALID_OR_STALE_TRANSITION'})
        listing.availability_status = 'AVAILABLE'
    if action in ('authorise', 'receive') or release:
        listing.version += 1
        # Releasing or receiving already committed stock must work after a trade restriction.
        MarketplaceListing.objects.filter(pk=listing.pk).update(
            availability_status=listing.availability_status, version=listing.version, updated_at=timezone.now())
    row.state, row.version = target, row.version + 1
    row.save(update_fields=('state', 'version', 'updated_at'))
    MarketplaceAuditEvent.objects.create(actor=actor,
        acting_pharmacy=row.destination_pharmacy if side == 'destination' else row.source_pharmacy,
        action=receipt_action, target_type='internal_transfer', target_id=str(row.pk),
        safe_changes={'from': previous, 'to': target, 'version': row.version})
    outcome = {'id': row.pk, 'state': row.state, 'version': row.version}
    if key:
        MarketplaceRequestReceipt.objects.create(actor=actor, action=receipt_action,
            client_request_id=key, payload_hash=digest, outcome=outcome)
    event_type = {'authorise': 'transfer_authorised', 'decline': 'transfer_declined',
                  'dispatch': 'transfer_dispatched', 'receive': 'transfer_received', 'cancel': 'transfer_cancelled'}[action]
    record_marketplace_update(event_type=event_type, target_type='transfer', target_id=row.pk, version=row.version)
    return outcome
