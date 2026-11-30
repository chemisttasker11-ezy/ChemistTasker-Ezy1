"""Apply the existing membership and pharmacy authority to credential receipts."""
from django.contrib.auth import get_user_model

from memberships.models import Membership
from organizations.access import user_can_manage_pharmacy
from organizations.models import Pharmacy, PharmacyAdmin
from users.models import OrganizationMembership
from shifts.access import ShiftActionRefused
from shifts.assignment import check_shift_offer_credentials
from shifts.models import Shift


def _team_pharmacy_ids(user_id):
    return set(Membership.objects.filter(user_id=user_id, is_active=True,
        status=Membership.Status.ACCEPTED, pharmacy__isnull=False).values_list('pharmacy_id', flat=True))


def _managers(pharmacy):
    ids = {pharmacy.owner.user_id} if pharmacy.owner_id else set()
    ids.update(PharmacyAdmin.objects.filter(pharmacy=pharmacy, is_active=True).values_list('user_id', flat=True))
    if pharmacy.organization_id:
        ids.update(OrganizationMembership.objects.filter(organization_id=pharmacy.organization_id,
            role__in=('ORG_ADMIN', 'CHIEF_ADMIN', 'REGION_ADMIN')).values_list('user_id', flat=True))
    return [user.pk for user in get_user_model().objects.filter(pk__in=ids, is_active=True)
            if user_can_manage_pharmacy(user, pharmacy)]


def affected_pharmacies(worker_id, booking_pharmacy_ids):
    team_ids = _team_pharmacy_ids(worker_id)
    return [{'id': pharmacy.pk, 'source': 'booking' if pharmacy.pk in booking_pharmacy_ids else 'team',
             'recipient_ids': [pk for pk in _managers(pharmacy) if pk != worker_id]}
            for pharmacy in Pharmacy.objects.filter(pk__in=booking_pharmacy_ids | team_ids).select_related('owner')]


def authorized_pharmacy_name(*, worker_id, pharmacy_id, user, source):
    pharmacy = Pharmacy.objects.filter(pk=pharmacy_id).first()
    if (pharmacy is None or user.pk == worker_id or not user_can_manage_pharmacy(user, pharmacy)
            or (source == 'team' and pharmacy.pk not in _team_pharmacy_ids(worker_id))):
        return None
    return pharmacy.name


def booking_notice_scope(*, shift_id, worker_id):
    """Re-use the booking check without rechecks, locks, or booking mutations.

    Only the existing allowed group-booking warning can qualify. A recovered
    worker, removed group membership, or changed shift audience cannot keep an
    old warning readable or deliverable.
    """
    shift = Shift.objects.select_related('pharmacy__owner').filter(pk=shift_id).first()
    worker = get_user_model().objects.filter(pk=worker_id, is_active=True).first()
    if shift is None or worker is None:
        return None
    try:
        credentials = check_shift_offer_credentials(worker, shift, manager=True, schedule_recheck=False)
    except ShiftActionRefused:
        return None
    if not isinstance(credentials, dict) or credentials.get('ok') is not False:
        return None
    return {
        'worker_id': worker.pk, 'worker_name': worker.get_full_name() or 'A team member',
        'worker_role': worker.role, 'pharmacy_id': shift.pharmacy_id, 'pharmacy_name': shift.pharmacy.name,
        'recipient_ids': [pk for pk in _managers(shift.pharmacy) if pk != worker.pk],
    }
