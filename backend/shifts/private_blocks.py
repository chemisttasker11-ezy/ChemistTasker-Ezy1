"""Apply a private block only to future posted opportunities.

A current assignment or worker-accepted offer remains readable/payable. Released
roster history is a separate read permission, never a fresh opportunity exception.
This is not a cancellation, public blacklist, or employment/roster restriction.
"""
from django.db.models import Q
from rest_framework.exceptions import NotFound
from organizations.access import managed_pharmacies
from shifts.models import ShiftOffer
from shifts.private_block_port import private_block_policy


def filter_shift_opportunities(queryset, user, *, preserve_existing=False, preserve_assignment_history=False):
    open_post = Q(withdrawn_at__isnull=True)
    if preserve_existing and getattr(user, 'is_authenticated', False):
        open_post |= Q(pharmacy__in=managed_pharmacies(user))
    queryset = queryset.filter(open_post)
    if not getattr(user, 'is_authenticated', False):
        return queryset
    allowed = (~Q(pharmacy_id__in=private_block_policy().blocked_pharmacy_ids(user))
               | Q(is_roster_container=True) | Q(visibility='FULL_PART_TIME'))
    if preserve_existing:
        allowed |= (Q(slot_assignments__user=user, slot_assignments__cover_released_at__isnull=True)
                    | Q(offers__user=user, offers__status__in=[ShiftOffer.Status.ACCEPTED, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT])
                    | Q(pharmacy__in=managed_pharmacies(user)))
    if preserve_assignment_history:
        # Only an explicit historical detail reader may use retained cover rows.
        allowed |= Q(slot_assignments__user=user)
    return queryset.filter(allowed).distinct()


def require_new_work_allowed(shift, worker):
    from shifts.booking import require_booking_accounts_active

    require_booking_accounts_active(shift, worker)
    if getattr(shift, 'withdrawn_at', None) is not None:
        raise NotFound('This shift is unavailable.')
    if (not shift.is_roster_container and shift.visibility != 'FULL_PART_TIME'
            and private_block_policy().is_worker_blocked(shift.pharmacy_id, worker.pk)):
        # Do not disclose a pharmacy's private preference to the worker.
        raise NotFound('This shift is unavailable.')


def blocked_workers_for_shift(shift):
    if shift.is_roster_container or shift.visibility == 'FULL_PART_TIME':
        return ()
    return private_block_policy().blocked_worker_ids(shift.pharmacy_id)
