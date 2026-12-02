"""Version-bound copies of terms the booking parties actually accepted."""
from copy import deepcopy

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from organizations.access import user_can_manage_pharmacy
from shifts.engagement import shift_engagement_terms_version
from shifts.models import BookingAgreement, BookingAgreementDelivery, ShiftOffer
from shifts.notifications import shift_manager_recipients
from shifts.pharmacy_changes import booking_site


TERM_FIELDS = (
    'pharmacy_name', 'pharmacy_abn', 'worker_name', 'role', 'engagement_kind', 'payment_preference',
    'settlement_channel', 'provider_abn', 'provider_entity_name', 'gst_registered', 'employment_type',
    'award_code', 'award_classification', 'pay_basis', 'owner_bonus', 'super_review_required',
    'super_payable_confirmed', 'facilitator_notice', 'relationship_notice', 'super_notice',
    'invoice_notice', 'notice', 'legal_review_notice', 'payroll_setup_notice', 'cancellation_policy',
)
OCCURRENCE_FIELDS = (
    'slot_id', 'date', 'start_time', 'end_time', 'agreed_rate', 'posted_rate', 'award_floor_rate',
    'owner_bonus', 'award_review_required', 'award_review_reason', 'minimum_with_bonus',
    'unpaid_break_minutes',
)


def agreement_party(user, offer):
    return bool(getattr(user, 'is_authenticated', False) and user.is_active and (
        user.pk == offer.user_id or user_can_manage_pharmacy(user, offer.shift.pharmacy)
    ))


def agreement_access(user, offer):
    # A stored, unmasked terms record is not disclosure authority. In particular,
    # accepting an anonymous offer does not reveal its pharmacy before booking.
    from shifts.pharmacy_visibility import should_mask_shift_pharmacy
    return agreement_party(user, offer) and not should_mask_shift_pharmacy(offer.shift, user)


def acknowledge_booking_cancellation(offers, versions, *, actor, method):
    """Validate the selected offers' frozen policy while their booking locks are held."""
    expected = {}
    for offer in offers:
        policy = (offer.engagement_terms_snapshot or {}).get('cancellation_policy')
        if policy:
            expected[str(offer.pk)] = policy['version']
    if versions is None and expected:
        raise ValidationError({'code': 'cancellation_acknowledgement_required',
                               'detail': 'Review and accept the pharmacy cancellation pay before booking.'})
    if versions is not None and versions != expected:
        raise ValidationError({'code': 'cancellation_acknowledgement_changed',
                               'detail': 'The cancellation terms or selected offers changed. Refresh and review before booking.'})
    accepted_at = timezone.now().isoformat()
    return {key: {'policy_version': version, 'accepted_at': accepted_at,
                  'accepted_by_user_id': actor.pk, 'booking_method': method}
            for key, version in expected.items()}


def _include_amendment(snapshot, assignment):
    changes = (assignment.engagement_terms_snapshot or {}).get('agreed_booking_changes')
    if not changes:
        return
    day = str(assignment.slot_date or assignment.slot.date)
    for row in snapshot['occurrences']:
        if row.get('slot_id') == assignment.slot_id and row.get('date') == day:
            row.update({key: changes[key] for key in ('start_time', 'end_time', 'break_minutes', 'notes')})
            row['unpaid_break_minutes'] = changes['break_minutes']
    if not any(row['assignment_id'] == assignment.pk and row['version'] == changes['version'] for row in snapshot['amendments']):
        snapshot['amendments'].append({
            'assignment_id': assignment.pk, 'date': day,
            **{key: changes[key] for key in ('version', 'start_time', 'end_time', 'break_minutes', 'notes')},
        })


@transaction.atomic
def record_booking_agreement(offer, *, assignment=None, manager_acknowledgement=None):
    """Caller holds the booking lock; creation and email intents commit with consent.

    Direct staff roster allocations without new accepted terms are covered by
    their employment record, not a fabricated new shift agreement. Existing
    historical offers are not silently backfilled from current profile data.
    """
    terms = offer.engagement_terms_snapshot or {}
    if not offer.engagement_terms_accepted_at or offer.status not in (
        ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT, ShiftOffer.Status.ACCEPTED,
    ) or not terms.get('occurrences'):
        return None
    changes = (assignment.engagement_terms_snapshot or {}).get('agreed_booking_changes') if assignment else None
    terms_version = shift_engagement_terms_version(terms)
    source = (f'amendment:{assignment.pk}:{changes["version"]}' if changes
              else f'confirmed:{terms_version}' if manager_acknowledgement else f'terms:{terms_version}')
    existing = BookingAgreement.objects.filter(offer=offer, source_key=source).first()
    if existing:
        return existing
    previous = BookingAgreement.objects.filter(offer=offer).order_by('-created_at', '-pk').first()
    if changes and previous:
        snapshot = deepcopy(previous.snapshot)
    else:
        snapshot = {
            'schema_version': 1, 'offer_id': offer.pk, 'shift_id': offer.shift_id,
            'accepted_at': offer.engagement_terms_accepted_at.isoformat(),
            'terms': {key: deepcopy(terms[key]) for key in TERM_FIELDS if key in terms},
            'occurrences': [{key: deepcopy(row[key]) for key in OCCURRENCE_FIELDS if key in row}
                            for row in terms['occurrences']],
            'booking_site': deepcopy(previous.snapshot['booking_site']) if previous else deepcopy(
                ((assignment.engagement_terms_snapshot or {}) if assignment else terms).get('booking_site')
                or booking_site(offer.shift.pharmacy)),
            'amendments': [],
        }
    if changes:
        if not previous:
            # An accepted change to a legacy booking must include the other
            # occurrences' already-agreed changes, not just the original offer.
            for other in offer.slot_assignments.select_related('slot').order_by('pk'):
                _include_amendment(snapshot, other)
        _include_amendment(snapshot, assignment)
    if manager_acknowledgement:
        snapshot['manager_cancellation_acknowledgement'] = deepcopy(manager_acknowledgement)
    version = shift_engagement_terms_version(snapshot)
    agreement, created = BookingAgreement.objects.get_or_create(
        offer=offer, source_key=source, defaults={'snapshot': snapshot, 'version': version},
    )
    if created:
        recipients = {user.pk: user for user in [offer.user, *shift_manager_recipients(offer.shift)]}
        for user in recipients.values():
            if user.email and agreement_party(user, offer):
                BookingAgreementDelivery.objects.create(agreement=agreement, user=user, recipient=user.email)
    return agreement
