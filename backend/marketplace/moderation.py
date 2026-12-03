"""Audited moderation writes and their notification receipts share a transaction."""
from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied as TradeDenied

from organizations.publication_scope import PublicationScopeChanged

from marketplace.listing_policy import can_list_category
from marketplace.policy import require_current_pharmacy_trade
from marketplace.models import MarketplaceAuditEvent, MarketplaceImage, MarketplaceListing, MarketplaceReport
from marketplace.notification_port import record_marketplace_update


def _moderator(actor, permission):
    actor = get_user_model().objects.select_for_update(no_key=True).get(pk=actor.pk)
    if not actor.is_active or actor.deleted_at or not actor.is_staff or not actor.has_perm('marketplace.' + permission):
        raise PermissionDenied('Current marketplace moderation permission is required.')
    return actor


@transaction.atomic
def moderate_listing(*, actor, listing_id, publication_status):
    actor = _moderator(actor, 'change_marketplacelisting')
    listing = MarketplaceListing.objects.select_for_update(of=('self',)).select_related('creator', 'category', 'pharmacy').get(pk=listing_id)
    if publication_status not in ('PUBLISHED', 'REJECTED', 'HIDDEN'):
        raise ValueError('Unsupported moderation decision')
    if listing.publication_status == publication_status:
        return False
    if publication_status == 'PUBLISHED':
        try:
            require_current_pharmacy_trade(listing.pharmacy_id)
        except (TradeDenied, PublicationScopeChanged):
            return False
        if listing.publication_status not in ('PENDING_REVIEW', 'REJECTED'):
            return False
        if not can_list_category(listing.creator, listing.category, listing.seller_context, listing.pharmacy).allowed:
            return False
        try:
            listing.full_clean()
        except ValidationError:
            return False
    elif publication_status == 'REJECTED' and listing.publication_status == 'PUBLISHED':
        return False  # Published items use the explicit immediate hide action.
    previous = listing.publication_status
    listing.publication_status = publication_status
    listing.version += 1
    values = {'publication_status': publication_status, 'version': listing.version, 'updated_at': timezone.now()}
    if publication_status == 'PUBLISHED':
        values['published_at'] = timezone.now()
    # Moderators must be able to hide content after the seller loses eligibility.
    MarketplaceListing.objects.filter(pk=listing.pk).update(**values)
    MarketplaceAuditEvent.objects.create(actor=actor, action='LISTING_MODERATED', target_type='listing',
        target_id=str(listing.pk), safe_changes={'from': previous, 'to': publication_status, 'version': listing.version})
    record_marketplace_update(event_type='listing_moderated', target_type='listing', target_id=listing.pk, version=listing.version)
    return True


@transaction.atomic
def moderate_image(*, actor, image_id, moderation_status):
    actor = _moderator(actor, 'change_marketplaceimage')
    reference = MarketplaceImage.objects.only('listing_id').get(pk=image_id)
    MarketplaceListing.objects.select_for_update().get(pk=reference.listing_id)
    image = MarketplaceImage.objects.select_for_update().get(pk=image_id)
    if moderation_status not in ('APPROVED', 'REJECTED'):
        raise ValueError('Unsupported image moderation decision')
    if image.moderation_status == moderation_status:
        return False
    previous = image.moderation_status
    image.moderation_status = moderation_status
    image.save(update_fields=('moderation_status', 'updated_at'))
    audit = MarketplaceAuditEvent.objects.create(actor=actor, action='IMAGE_MODERATED', target_type='image',
        target_id=str(image.pk), safe_changes={'from': previous, 'to': moderation_status})
    record_marketplace_update(event_type='image_moderated', target_type='listing', target_id=image.listing_id, version=f'audit:{audit.pk}')
    return True


@transaction.atomic
def save_report_review(*, actor, report):
    actor = _moderator(actor, 'change_marketplacereport')
    previous = MarketplaceReport.objects.select_for_update().get(pk=report.pk)
    if previous.status == report.status:
        return False
    previous.status = report.status
    previous.save(update_fields=('status', 'updated_at'))
    audit = MarketplaceAuditEvent.objects.create(actor=actor, action='REPORT_REVIEWED', target_type='report',
        target_id=str(report.pk), safe_changes={'status': report.status})
    record_marketplace_update(event_type='report_reviewed', target_type='report', target_id=report.pk, version=f'audit:{audit.pk}')
    return True
