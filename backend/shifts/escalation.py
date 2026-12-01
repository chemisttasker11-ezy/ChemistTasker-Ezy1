"""Shift visibility escalation: which tiers a pharmacy can escalate through, and moving a shift up those tiers.

FULL_PART_TIME -> LOCUM_CASUAL -> [OWNER_CHAIN if the pharmacy is in one of its owner's chains] ->
[ORG_CHAIN if the pharmacy belongs to an organization] -> PLATFORM. A shift escalates manually (owner action, roster)
or automatically when an escalate_to_* timestamp is due and work remains unconfirmed.
"""
import uuid

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from organizations.chains import active_owner_chains_for_pharmacy
from shifts.access import ShiftActionRefused
from shifts.limits import enforce_public_shift_daily_limit
from shifts.models import Shift, ShiftOffer

COMMUNITY_LEVELS = ['FULL_PART_TIME', 'LOCUM_CASUAL', 'OWNER_CHAIN', 'ORG_CHAIN']

PUBLIC_LEVEL = 'PLATFORM'

ESCALATION_FIELD_MAP = {
    'LOCUM_CASUAL': 'escalate_to_locum_casual',
    'OWNER_CHAIN': 'escalate_to_owner_chain',
    'ORG_CHAIN': 'escalate_to_org_chain',
    'PLATFORM': 'escalate_to_platform',
}


def allowed_tiers(pharmacy):
    """
    Determine which escalation tiers are available for this pharmacy.
    Chain escalation is only available when the pharmacy belongs to at least
    one of the owner's chains. Organization escalation requires the pharmacy
    to be claimed by an organization.
    """
    tiers = ['FULL_PART_TIME', 'LOCUM_CASUAL']

    if active_owner_chains_for_pharmacy(pharmacy).exists():
        tiers.append('OWNER_CHAIN')

    if pharmacy.organization_id:
        tiers.append('ORG_CHAIN')

    if pharmacy.abn_verified:
        tiers.append('PLATFORM')
    return tiers


def validate_visibility(pharmacy, visibility, tiers):
    if visibility == PUBLIC_LEVEL and not pharmacy.abn_verified:
        raise ShiftActionRefused({"detail": "Confirm your pharmacy's ABN to post public shifts.", "code": "ABN_NOT_VERIFIED"})
    if visibility not in tiers:
        raise ValidationError({'visibility': f"Invalid choice; must be one of {tiers}"})


def resolve_current_index(shift, allowed_tiers):
    try:
        return allowed_tiers.index(shift.visibility)
    except ValueError:
        idx = shift.escalation_level or 0
        if idx < 0:
            idx = 0
        if idx >= len(allowed_tiers):
            idx = len(allowed_tiers) - 1
        return idx


def apply_escalation(shift, allowed_tiers, target_index, *, stamp_missing=True, timestamp=None):
    target_visibility = allowed_tiers[target_index]
    from billing.posting_purchase_operations import require_posting_operation
    require_posting_operation(shift, 'audience', changes={'visibility': target_visibility},
                             locked=transaction.get_connection().in_atomic_block)
    update_fields = ['visibility', 'escalation_level']
    shift.visibility = target_visibility
    shift.escalation_level = target_index

    if stamp_missing:
        stamp_time = timestamp or timezone.now()
        for idx in range(1, target_index + 1):
            tier = allowed_tiers[idx]
            field = ESCALATION_FIELD_MAP.get(tier)
            if field and not getattr(shift, field):
                setattr(shift, field, stamp_time)
                update_fields.append(field)

    # Remove duplicates while preserving order
    shift.save(update_fields=list(dict.fromkeys(update_fields)))
    return target_visibility


def _has_open_posted_work(shift, now):
    """Do not use interest or provisional offer state as proof that work is booked."""
    from shifts.engagement import open_posted_occurrences
    from shifts.pricing import expand_shift_slots

    if getattr(shift, 'withdrawn_at', None) is not None or shift.is_roster_container or shift.dedicated_user_id:
        return False
    linked_cover = shift.slot_assignments.filter(cover_released_at__isnull=False).exists()
    if shift.slots.filter(unpublished_at__isnull=False).exists():
        return False
    if not linked_cover and shift.slots.filter(roster_period__isnull=False).exists():
        return False
    # Posted confirmations also appear in the roster (is_rostered=True).
    # An unlinked roster assignment, not a confirmed posted occurrence,
    # is the legacy internal-roster signal.
    if shift.slot_assignments.filter(is_rostered=True, source_offer__isnull=True, cover_released_at__isnull=True).exists():
        return False
    rows = expand_shift_slots(shift)
    if not rows:
        # Permanent role advertisements may have no dated slots.
        return (
            shift.employment_type in ('FULL_TIME', 'PART_TIME')
            and not shift.slots.exists()
            and not shift.offers.filter(status=ShiftOffer.Status.ACCEPTED).exists()
        )
    return bool(open_posted_occurrences(shift, rows, now=now))


def auto_escalate_due_shifts(now, tiers_for=allowed_tiers):
    """Decision 5: widen the audience until all future work is confirmed."""
    date_filter = Q()
    for field in ESCALATION_FIELD_MAP.values():
        date_filter |= Q(**{f'{field}__lte': now})

    candidates = Shift.objects.filter(
        is_roster_container=False, dedicated_user__isnull=True,
    ).exclude(visibility=PUBLIC_LEVEL).filter(date_filter)

    for shift_id in candidates.values_list('pk', flat=True).iterator():
        with transaction.atomic():
            # The booking finalizer also locks the Shift before assigning occurrences.
            shift = candidates.select_for_update(of=('self',)).filter(pk=shift_id).first()
            if shift is None or not _has_open_posted_work(shift, now):
                continue
            tiers = tiers_for(shift.pharmacy)
            if not tiers:
                continue
            current_index = resolve_current_index(shift, tiers)
            target_index = current_index
            for idx in range(current_index + 1, len(tiers)):
                tier = tiers[idx]
                field = ESCALATION_FIELD_MAP.get(tier)
                ts = getattr(shift, field, None) if field else None
                if not ts or ts > now:
                    continue
                if tier == PUBLIC_LEVEL:
                    if shift.public_hidden_at or not shift.pharmacy.abn_verified:
                        continue
                    try:
                        enforce_public_shift_daily_limit(shift.pharmacy)
                    except ValidationError:
                        continue
                target_index = idx
            if target_index > current_index:
                from billing.posting_purchase_policy import PostingPurchaseUnavailable
                from billing.posting_purchases import PostingPurchaseConflict
                try:
                    apply_escalation(shift, tiers, target_index, stamp_missing=False)
                except (PostingPurchaseUnavailable, PostingPurchaseConflict):
                    continue  # Keep this audience unchanged; do not break unrelated posts/read paths.


def escalate_shift(shift, *, allowed_tiers, target_visibility=None):
    """Manager escalation uses the same confirmed-occurrence and privacy guard."""
    with transaction.atomic():
        shift = Shift.objects.select_for_update(of=('self',)).get(
            pk=shift.pk, pharmacy_id=shift.pharmacy_id,
        )
        current_index = resolve_current_index(shift, allowed_tiers)

        if target_visibility:
            if target_visibility == PUBLIC_LEVEL:
                validate_visibility(shift.pharmacy, target_visibility, allowed_tiers)
            if target_visibility not in allowed_tiers:
                raise ShiftActionRefused(f"Invalid target_visibility. Must be one of {allowed_tiers}.")
            target_index = allowed_tiers.index(target_visibility)
        else:
            target_index = current_index + 1

        if target_index <= current_index:
            raise ShiftActionRefused('Shift is already at or above that visibility level.')
        if target_index >= len(allowed_tiers):
            raise ShiftActionRefused('Already at the highest escalation level.')
        if not _has_open_posted_work(shift, timezone.now()):
            raise ShiftActionRefused('Only open posted work can be escalated.')

        next_visibility = allowed_tiers[target_index]
        if next_visibility == PUBLIC_LEVEL:
            validate_visibility(shift.pharmacy, next_visibility, allowed_tiers)
            if shift.public_hidden_at:
                raise ShiftActionRefused('A moderated shift cannot be escalated to the public board.')
            enforce_public_shift_daily_limit(shift.pharmacy)

        return apply_escalation(shift, allowed_tiers, target_index)


def issue_share_token(shift):
    """A fresh public share token for a platform-visible shift (the previous link stops working)."""
    with transaction.atomic():
        # Sharing and withdrawal serialize on the same post; a captured instance
        # from before withdrawal must not mint a new public opportunity link.
        shift = Shift.objects.select_for_update(of=('self',)).get(pk=shift.pk)
        if shift.withdrawn_at is not None:
            raise ShiftActionRefused('Reopen this post before generating a share link.', 409)
        if shift.visibility != 'PLATFORM':
            raise ShiftActionRefused('You must escalate this shift to platform level before it can be shared.')

        shift.share_token = uuid.uuid4()
        shift.save(update_fields=['share_token'])
        return shift.share_token
