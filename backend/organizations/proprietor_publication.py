"""Owner-approved public pharmacist advertising gate (1 December 2026).

Setup, drafts, internal staffing and non-pharmacist advertising do not consume
this gate. Nomination, SMS consent and the existing AHPRA provider facts remain
owned by organizations.proprietors and onboarding verification respectively.
"""
from django.db import transaction
from django.db.models import Q
from django.db.models.functions import Trim
from django.utils import timezone
from rest_framework.exceptions import APIException

from organizations.models import PharmacyProprietor
from organizations.publication_scope import current_publication_pharmacy, lock_publication_rows


MESSAGES = {
    'MISSING': 'Nominate the proprietor pharmacist in pharmacy details before advertising pharmacist shifts publicly.',
    'PENDING': 'Complete the nominated proprietor’s mobile confirmation and AHPRA verification before advertising pharmacist shifts publicly.',
    'REJECTED': 'The proprietor registration check needs correction or review. Update the nomination or recheck AHPRA before public pharmacist advertising.',
    'EXPIRED': 'The proprietor’s AHPRA registration has expired. Recheck the current registration before public pharmacist advertising.',
    'REVOKED': 'The proprietor’s registration is suspended, cancelled or revoked. Review the nomination before public pharmacist advertising.',
    'VERIFIED': 'The current proprietor’s mobile confirmation and AHPRA verification are complete for public pharmacist advertising.',
}


class ProprietorPublicationRequired(APIException):
    status_code = 400
    default_code = 'proprietor_verification_required'


def verification_state(record):
    """Project provider evidence, never infer approval from a bare verified flag."""
    if record is None:
        return 'MISSING'
    registration = (record.ahpra_registration_status or '').strip().casefold()
    if any(value in registration for value in ('suspended', 'cancelled', 'canceled', 'revoked', 'deregistered', 'removed', 'surrendered')):
        return 'REVOKED'
    if record.ahpra_expiry_date and record.ahpra_expiry_date < timezone.localdate():
        return 'EXPIRED'
    if (record.ahpra_verification_note or '').strip().casefold().startswith('rejected'):
        return 'REJECTED'
    if record.is_verified:
        return 'VERIFIED'
    return 'PENDING'


def publication_status(record):
    state = verification_state(record)
    return {'ready': state == 'VERIFIED', 'state': state, 'detail': MESSAGES[state]}


def current_public_pharmacist_pharmacy_ids():
    return PharmacyProprietor.objects.annotate(publication_note=Trim('ahpra_verification_note')).filter(
        confirmed_at__isnull=False, ahpra_verified=True,
        ahpra_expiry_date__gte=timezone.localdate(),
        ahpra_registration_type__iexact='General', ahpra_registration_status__iexact='Registered',
    ).exclude(publication_note__istartswith='Rejected').values('pharmacy_id')


def public_advertising_q():
    """Fresh opportunity reads only; callers retain explicit booking/history scope."""
    return (~Q(visibility='PLATFORM', role_needed='PHARMACIST')
            | Q(is_roster_container=True) | Q(dedicated_user__isnull=False)
            | Q(pharmacy_id__in=current_public_pharmacist_pharmacy_ids()))


def _require_ready_record(record):
    result = publication_status(record)
    if not result['ready']:
        raise ProprietorPublicationRequired({
            'code': 'PROPRIETOR_VERIFICATION_REQUIRED',
            'proprietor_state': result['state'],
            'detail': result['detail'],
        })


def validate_public_pharmacist_advertising(pharmacy, role_needed, visibility):
    """Give the same actionable refusal before a paid quote/checkout can start.

    This current read is advisory. Actual publication always repeats the check
    under the nomination and pharmacy locks below.
    """
    if visibility == 'PLATFORM' and str(role_needed or '').strip().upper() == 'PHARMACIST':
        _require_ready_record(PharmacyProprietor.objects.filter(pharmacy_id=pharmacy.pk).first())


def require_public_pharmacist_verification(pharmacy, role_needed, visibility):
    """Check the current nomination under its existing replacement mutex.

    Call inside the publication transaction after actor/booking authorization.
    Parent and nomination locks serialize identity replacement and provider
    revocation with the actual publication, rather than a previous form read.
    """
    if visibility != 'PLATFORM' or str(role_needed or '').strip().upper() != 'PHARMACIST':
        return
    if not transaction.get_connection().in_atomic_block:
        raise RuntimeError('Public pharmacist verification requires the publication transaction.')
    pharmacy = current_publication_pharmacy(pharmacy)
    records = lock_publication_rows(PharmacyProprietor.objects.select_for_update(
        nowait=True).filter(pharmacy_id=pharmacy.pk))
    record = records[0] if records else None
    _require_ready_record(record)


def is_advertised_shift(shift):
    """A prepared roster cover or withdrawn posting is still private work."""
    return (not shift.is_roster_container and shift.withdrawn_at is None
            and not shift.dedicated_user_id
            and not shift.slots.filter(unpublished_at__isnull=False).exists())
