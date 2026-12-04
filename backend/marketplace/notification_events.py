"""Durable ordinary-marketplace updates through the existing alert transports.

The outbox carries opaque references, never listing titles, pickup details,
messages, report text or historic email addresses. Each channel resolves current
authority. Once SMTP starts, notifications.alerts owns its uncertain outcome.
"""
import hashlib
import logging
from datetime import timedelta
from types import SimpleNamespace

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Exists, OuterRef, Q
from django.utils import timezone

from notifications.alerts import emit_alert
from organizations.models import Pharmacy
from marketplace import policy
from marketplace.models import (
    MarketplaceCatalogueProduct, MarketplaceExchange, MarketplaceInternalTransfer,
    MarketplaceListing, MarketplaceNotificationOutbox, MarketplaceReport, MarketplaceRestriction,
    MarketplaceSavedListing, MarketplaceTermsAcceptance,
)
from marketplace.services import buyer_can_contact, can_read_exchange, can_read_listing
from marketplace.transfers import transfer_scope


logger = logging.getLogger(__name__)
KINDS = ('marketplace_update', 'marketplace_terms_changed', 'marketplace_moderation')
# Exact producer/target catalogue prevents arbitrary URLs or sensitive payloads.
EVENTS = {
    'listing_created': ('listing', 'Your marketplace listing was created.'),
    'listing_updated': ('listing', 'A marketplace listing was updated.'),
    'listing_price_changed': ('listing', 'A marketplace listing price was updated.'),
    'listing_published': ('listing', 'A marketplace listing was published.'),
    'listing_withdrawn': ('listing', 'A marketplace listing was withdrawn.'),
    'listing_relisted': ('listing', 'A marketplace listing was made available again.'),
    'audience_changed': ('listing', 'A marketplace listing audience was updated.'),
    'audience_expanded': ('listing', 'A marketplace listing became available to a wider audience.'),
    'image_added': ('listing', 'An image was added to a marketplace listing.'),
    'image_removed': ('listing', 'An image was removed from a marketplace listing.'),
    'listing_moderated': ('listing', 'A marketplace listing moderation decision was recorded.'),
    'image_moderated': ('listing', 'A marketplace image moderation decision was recorded.'),
    'exchange_created': ('exchange', 'A marketplace enquiry was started.'),
    'exchange_message': ('exchange', 'A marketplace exchange received a message.'),
    'exchange_terms_proposed': ('exchange', 'Marketplace exchange terms were proposed.'),
    'exchange_accepted': ('exchange', 'A marketplace exchange was accepted.'),
    'exchange_declined': ('exchange', 'A marketplace exchange was declined.'),
    'exchange_cancelled': ('exchange', 'A marketplace exchange was cancelled.'),
    'exchange_confirmation': ('exchange', 'A marketplace completion confirmation was recorded.'),
    'exchange_completed': ('exchange', 'Both parties confirmed a marketplace exchange was completed.'),
    'transfer_proposed': ('transfer', 'An internal marketplace transfer needs receiving approval.'),
    'transfer_authorised': ('transfer', 'An internal marketplace transfer was authorised.'),
    'transfer_declined': ('transfer', 'An internal marketplace transfer was declined.'),
    'transfer_dispatched': ('transfer', 'An internal marketplace transfer was dispatched.'),
    'transfer_received': ('transfer', 'An internal marketplace transfer was received.'),
    'transfer_cancelled': ('transfer', 'An internal marketplace transfer was cancelled.'),
    'report_created': ('report', 'A marketplace report was recorded.'),
    'report_reviewed': ('report', 'A marketplace report review was recorded.'),
    'restriction_changed': ('restriction', 'Your marketplace trading restrictions were updated.'),
    'catalogue_reviewed': ('catalogue', 'Your marketplace catalogue suggestion was reviewed.'),
    'terms_changed': ('terms', 'The marketplace terms have changed since a version you accepted. Read the current terms before your next marketplace action.'),
}
MODERATION_EVENTS = frozenset({'listing_moderated', 'image_moderated', 'report_created', 'report_reviewed', 'restriction_changed'})


def event_kind(event_type):
    return ('marketplace_terms_changed' if event_type == 'terms_changed' else
            'marketplace_moderation' if event_type in MODERATION_EVENTS else 'marketplace_update')


def _active(user):
    return bool(user and user.is_active and not user.deleted_at)


def _listing_owner(user, listing):
    # Existing receipts and moderation must remain readable while terms or new
    # trading eligibility are blocked, but never after ownership is lost.
    return can_read_listing(user, listing)


def _can_enquire(user, listing):
    if not _active(user) or not getattr(listing, 'audience', None) or not listing.audience.public_discovery:
        return False
    if listing.pharmacy_id:
        return any(buyer_can_contact(user, listing, pharmacy)[0] for pharmacy in
                   Pharmacy.objects.filter(owner__user_id=user.pk, verified=True).select_related('owner'))
    return buyer_can_contact(user, listing)[0]


def _target(target_type, target_id):
    querysets = {
        'listing': MarketplaceListing.objects.select_related('creator', 'pharmacy__owner', 'category', 'audience'),
        'exchange': MarketplaceExchange.objects.select_related('buyer', 'buying_pharmacy__owner', 'listing__creator', 'listing__pharmacy__owner'),
        'transfer': MarketplaceInternalTransfer.objects.select_related('listing__pharmacy__owner', 'source_pharmacy__owner', 'destination_pharmacy__owner'),
        'report': MarketplaceReport.objects.select_related('listing__creator', 'listing__pharmacy__owner'),
        'restriction': MarketplaceRestriction.objects.select_related('pharmacy__owner'),
        'catalogue': MarketplaceCatalogueProduct.objects.all(),
    }
    return querysets[target_type].filter(pk=target_id).first() if target_type in querysets else None


def _moderator(user):
    return _active(user) and user.is_staff and user.has_perm('marketplace.change_marketplacereport')


def _recipients(event_type, target, previous_circle):
    target_type = EVENTS[event_type][0]
    if target_type == 'exchange':
        return {target.buyer_id, target.listing.creator_id}
    if target_type == 'transfer':
        return set(get_user_model().objects.filter(
            Q(pk=target.accountable_owner_id) | Q(pk=target.destination_pharmacy.owner.user_id)
            | Q(pk__in=target.destination_pharmacy.admin_assignments.filter(is_active=True).values('user_id'))
            | Q(pk__in=target.destination_pharmacy.organization.memberships.values('user_id')
                if target.destination_pharmacy.organization_id else [])
        ).values_list('pk', flat=True))
    if target_type == 'catalogue':
        return {getattr(target, 'proposed_by_id', None)}
    if target_type == 'restriction':
        return {target.user_id, target.pharmacy.owner.user_id if target.pharmacy_id and target.pharmacy.owner_id else None}
    if target_type == 'report':
        return {target.reporter_id, target.listing.creator_id} | {
            user.pk for user in get_user_model().objects.filter(is_active=True, is_staff=True) if _moderator(user)
        }
    if target_type != 'listing':
        return set()
    recipients = {target.creator_id}
    # Drafts have no public audience, including when a previously public listing
    # was withdrawn; exchange parties can still receive their own private receipt.
    recipients.update(target.exchanges.values_list('buyer_id', flat=True))
    recipients.update(MarketplaceSavedListing.objects.filter(listing=target).values_list('user_id', flat=True))
    order = {'OWNED_CHAIN': 1, 'ORGANISATION': 2, 'PLATFORM': 3}
    audience = getattr(target, 'audience', None)
    if (event_type == 'audience_expanded' and audience and target.pharmacy_id
            and order.get(audience.current_circle, 0) > order.get(previous_circle, 0)):
        # Newly eligible owners only. The current domain policy still checks
        # verification, terms, restrictions, buyer role and exact pharmacy scope.
        for pharmacy in Pharmacy.objects.filter(verified=True).select_related('owner__user'):
            owner = pharmacy.owner.user if pharmacy.owner_id else None
            if not owner or not buyer_can_contact(owner, target, pharmacy)[0]:
                continue
            old_allowed = (previous_circle == 'PLATFORM'
                           or previous_circle == 'OWNED_CHAIN' and pharmacy.owner_id == target.pharmacy.owner_id
                           or previous_circle == 'ORGANISATION' and target.pharmacy.organization_id
                           and pharmacy.organization_id == target.pharmacy.organization_id)
            if not old_allowed:
                recipients.add(owner.pk)
    return recipients


def _authorized(row, user, target=None):
    data = row.safe_payload
    definition = EVENTS.get(row.event_type)
    if (not _active(user) or user.pk != row.recipient_id or not definition or
            data.get('target_type') != definition[0]):
        return False
    target_type = definition[0]
    if target_type == 'terms':
        return (data.get('version') == policy.CURRENT_TERMS_VERSION
                and MarketplaceTermsAcceptance.objects.filter(user=user).exclude(version=policy.CURRENT_TERMS_VERSION).exists())
    target = target or _target(target_type, data.get('target_id'))
    if target is None:
        return False
    if target_type == 'exchange':
        return can_read_exchange(user, target)
    if target_type == 'transfer':
        return any(transfer_scope(user, target).values())
    if target_type == 'catalogue':
        return (getattr(target, 'proposed_by_id', None) == user.pk
                and str(getattr(target, 'version', '')) == data.get('version'))
    if target_type == 'report':
        return user.pk == target.reporter_id or _listing_owner(user, target.listing) or _moderator(user)
    if target_type == 'restriction':
        return target.user_id == user.pk or bool(target.pharmacy_id and policy.owns_pharmacy(user, target.pharmacy))
    if _listing_owner(user, target):
        return True
    # An exchange participant's historic business updates survive withdrawal,
    # but the opportunity notification itself requires current listing eligibility.
    if row.event_type != 'audience_expanded' and any(can_read_exchange(user, exchange) for exchange in
            target.exchanges.filter(buyer=user).select_related('buying_pharmacy__owner', 'listing__pharmacy__owner')):
        return True
    return _can_enquire(user, target)


def _path(row):
    target_type = row.safe_payload['target_type']
    if target_type == 'terms':
        return '/terms-of-service'
    if target_type == 'restriction':
        return '/marketplace'
    if target_type in ('exchange', 'transfer', 'catalogue'):
        return {'exchange': '/marketplace/exchanges', 'transfer': '/marketplace/transfers',
                'catalogue': '/marketplace/catalogue'}[target_type]
    target = _target(target_type, row.safe_payload.get('target_id'))
    listing = target.listing if target_type == 'report' and target else target
    return '/marketplace/mine' if listing and listing.creator_id == row.recipient_id else '/marketplace'


def _dedup(event_type, target_type, target_id, version, recipient_id):
    value = '|'.join(map(str, (event_type, target_type, target_id, version, recipient_id)))
    return 'marketplace:' + hashlib.sha256(value.encode()).hexdigest()


def record_marketplace_update(*, event_type, target_type, target_id, version,
                              recipient_ids=None, previous_circle=None):
    if event_type not in EVENTS or EVENTS[event_type][0] != target_type:
        raise ValueError('A known ordinary-marketplace event and target are required')
    if not str(version) or not str(target_id):
        raise ValueError('A persisted target and version are required')
    target = _target(target_type, target_id)
    if target_type != 'terms' and target is None:
        raise ValueError('The marketplace event target does not exist')
    ids = (_recipients(event_type, target, previous_circle) if recipient_ids is None else set(recipient_ids))
    ids.discard(None)
    data = {'target_type': target_type, 'target_id': str(target_id), 'version': str(version)}
    count = 0
    for user in get_user_model().objects.filter(pk__in=ids, is_active=True, deleted_at__isnull=True):
        reference = SimpleNamespace(safe_payload=data, event_type=event_type, recipient_id=user.pk)
        if not _authorized(reference, user, target):
            continue
        row, created = MarketplaceNotificationOutbox.objects.get_or_create(
            deduplication_key=_dedup(event_type, target_type, target_id, version, user.pk),
            defaults={'recipient': user, 'event_type': event_type, 'safe_payload': data},
        )
        if created:
            count += 1
            transaction.on_commit(lambda pk=row.pk: queue_marketplace_update(pk), robust=True)
    return count


def queue_marketplace_update(outbox_id):
    # Broker failure leaves the transaction's PENDING row for periodic recovery.
    from marketplace.tasks import deliver_marketplace_update
    deliver_marketplace_update.delay(outbox_id)


def _receipt(event_key, user_id):
    if not isinstance(event_key, str) or not event_key.startswith('marketplace:'):
        return None
    raw_id = event_key.removeprefix('marketplace:')
    if not raw_id.isascii() or not raw_id.isdecimal():
        return None
    return MarketplaceNotificationOutbox.objects.select_related('recipient').filter(pk=raw_id, recipient_id=user_id).first()


def authorize_marketplace_alert(event):
    row = _receipt(event.event_key, event.user_id)
    return bool(row and event.kind == event_kind(row.event_type) and event.action_url == _path(row)
                and _authorized(row, row.recipient))


def marketplace_alert_content(*, kind, event_key, user_id):
    row = _receipt(event_key, user_id)
    if not row or kind != event_kind(row.event_type) or not _authorized(row, row.recipient):
        return None
    return EVENTS[row.event_type][1] + ' Open ChemistTasker to review the current details.'


def dispatch_marketplace_update(outbox_id):
    with transaction.atomic():
        row = MarketplaceNotificationOutbox.objects.select_for_update(of=('self',)).select_related('recipient').filter(
            pk=outbox_id, status='PENDING',
        ).first()
        if row is None or row.next_retry_at and row.next_retry_at > timezone.now():
            return False
        row.attempts += 1
        try:
            with transaction.atomic():
                if not _authorized(row, row.recipient):
                    row.status = 'SUPPRESSED'
                else:
                    emit_alert(event_key=f'marketplace:{row.pk}', kind=event_kind(row.event_type),
                               recipient_ids=[row.recipient_id], action_url=_path(row))
                    row.status = 'DISPATCHED'
                row.next_retry_at = None
        except Exception:
            # No email is sent here. Preserve a failed pre-delivery receipt for
            # bounded, durable retry, independent of the broker's initial result.
            row.next_retry_at = timezone.now() + timedelta(seconds=min(3600, 30 * 2 ** min(row.attempts, 7)))
            logger.exception('Marketplace notification receipt %s could not dispatch', row.pk)
        row.save(update_fields=('status', 'attempts', 'next_retry_at', 'updated_at'))
        return row.status == 'DISPATCHED'


def record_terms_changes(limit=100):
    """Fan out the deployed terms version to prior acceptors, in resumable batches."""
    version = policy.CURRENT_TERMS_VERSION
    already_recorded = MarketplaceNotificationOutbox.objects.filter(
        recipient_id=OuterRef('pk'), event_type='terms_changed', safe_payload__version=version,
    )
    # A user who accepted both versions still receives the promised change email.
    prior_ids = MarketplaceTermsAcceptance.objects.exclude(version=version).values('user_id')
    users = get_user_model().objects.filter(pk__in=prior_ids, is_active=True, deleted_at__isnull=True).annotate(
        notified=Exists(already_recorded),
    ).filter(notified=False).order_by('pk')
    return sum(record_marketplace_update(event_type='terms_changed', target_type='terms',
        target_id=version, version=version, recipient_ids=[user.pk]) for user in users[:max(0, min(limit, 1000))])


def recover_marketplace_updates(limit=100):
    ids = MarketplaceNotificationOutbox.objects.filter(status='PENDING').filter(
        Q(next_retry_at__isnull=True) | Q(next_retry_at__lte=timezone.now()),
    ).order_by('pk').values_list('pk', flat=True)[:max(0, min(limit, 1000))]
    return sum(dispatch_marketplace_update(pk) for pk in list(ids))
