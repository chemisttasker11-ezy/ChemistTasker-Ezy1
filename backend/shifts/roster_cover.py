"""Adapt an existing roster occurrence to the established posted-shift path.

This seam configures the advertisement only. M1 still owns offers, consent,
credentials, payment/trial entitlement and the eventual assignment.
"""
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError as ApiValidationError

from shifts.announcements import announce_availability_matches, announce_posted_shift
from shifts.escalation import allowed_tiers, apply_escalation, validate_visibility
from shifts.limits import enforce_public_shift_daily_limit
from shifts.models import Shift
from shifts.posting import normalize_money_value, validate_posted_rates, validate_posting_window


def prepare_roster_cover(shift, slot, *, visibility, fixed_rate=None, escalation_region=None):
    """Reuse the same Shift/Slot; never manufacture a booked assignment."""
    tiers = allowed_tiers(shift.pharmacy)
    if visibility == 'FULL_PART_TIME':
        raise ValidationError('Use the internal roster replacement path for your own team.')
    try:
        validate_visibility(shift.pharmacy, visibility, tiers)
        region_values = {'visibility': visibility}
        if visibility == 'REGION':
            from organizations.regional_escalation import validate_region_selection
            if escalation_region is not None:
                region_values['escalation_region'] = escalation_region
            validate_region_selection(shift.pharmacy, region_values, instance=shift)
        rate = normalize_money_value(fixed_rate, field_name='fixed_rate', slot_index=1)
        pharmacist = shift.role_needed == 'PHARMACIST'
        employment_type = 'LOCUM' if pharmacist else 'CASUAL'
        rate_type = 'FIXED' if pharmacist else None
        payload = [{'date': slot.date, 'start_time': slot.start_time, 'end_time': slot.end_time,
                    'rate': rate if pharmacist else None}]
        validate_posted_rates(rate_type, rate, employment_type, payload, role_needed=shift.role_needed)
        validate_posting_window(shift.pharmacy, payload)
        if visibility == 'PLATFORM' and shift.visibility != 'PLATFORM':
            enforce_public_shift_daily_limit(shift.pharmacy)
    except ApiValidationError as exc:
        raise ValidationError(str(exc.detail)) from exc
    if pharmacist and rate is None:
        raise ValidationError('Review and enter the hourly rate for outside cover.')
    if shift.offers.exists():
        raise ValidationError('This shift has offer history. Review it through the existing booking workflow.')

    if visibility == 'REGION':
        shift.escalation_region = region_values['escalation_region']
    shift.is_roster_container = False
    shift.dedicated_user = None
    shift.employment_type = employment_type
    shift.payment_preference = 'ABN' if pharmacist else 'TFN'
    shift.rate_type = rate_type
    shift.fixed_rate = rate if pharmacist else None
    shift.single_user_only = False
    shift.save()
    slot.rate = rate if pharmacist else None
    # Share the outside advertisement only when the reviewed roster change is
    # republished. Opening cover must not publish a private draft accidentally.
    slot.unpublished_at = slot.unpublished_at or timezone.now()
    slot.save(update_fields=['rate', 'unpublished_at'])
    apply_escalation(shift, tiers, tiers.index(visibility))


def publish_prepared_roster_cover(shift, slot):
    """Called by roster publication after the same slot becomes visible.

    The first actual advertisement is durable and cannot inherit an earlier
    internal roster creation date for trial eligibility. Re-publication does
    not send duplicate new-work announcements or reset that date.
    """
    if shift.is_roster_container or slot.unpublished_at:
        return
    from organizations.publication_scope import current_publication_pharmacy
    shift.pharmacy = current_publication_pharmacy(shift.pharmacy)
    validate_visibility(shift.pharmacy, shift.visibility, allowed_tiers(shift.pharmacy))
    from organizations.proprietor_publication import require_public_pharmacist_verification
    require_public_pharmacist_verification(shift.pharmacy, shift.role_needed, shift.visibility)
    from organizations.regional_escalation import require_current_region
    require_current_region(shift, shift.visibility)
    posted_at = timezone.now()
    changed = Shift.objects.filter(pk=shift.pk, marketplace_posted_at__isnull=True).update(
        marketplace_posted_at=posted_at,
    )
    if not changed:
        return
    shift.marketplace_posted_at = posted_at
    payload = [{'date': slot.date, 'start_time': slot.start_time, 'end_time': slot.end_time, 'rate': slot.rate}]
    transaction.on_commit(lambda: announce_posted_shift(
        shift, payload, notify_favorite_staff=True, notify_chain_members=True,
    ), robust=True)
    transaction.on_commit(lambda: announce_availability_matches(shift), robust=True)
