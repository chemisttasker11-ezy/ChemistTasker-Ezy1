"""Apply a private block only to future posted opportunities.

An existing assignment or worker-accepted offer remains readable/payable. This
is not a cancellation, a public blacklist, or an employment/roster restriction.
"""
from django.db.models import Q
from rest_framework.exceptions import NotFound
from organizations.access import managed_pharmacies
from shifts.models import ShiftOffer
from shifts.private_block_port import private_block_policy


def filter_shift_opportunities(queryset, user, *, preserve_existing=False):
    if not getattr(user, 'is_authenticated', False):
        return queryset
    allowed = (~Q(pharmacy_id__in=private_block_policy().blocked_pharmacy_ids(user))
               | Q(is_roster_container=True) | Q(visibility='FULL_PART_TIME'))
    if preserve_existing:
        allowed |= (Q(slot_assignments__user=user)
                    | Q(offers__user=user, offers__status__in=[ShiftOffer.Status.ACCEPTED, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT])
                    | Q(pharmacy__in=managed_pharmacies(user)))
    return queryset.filter(allowed).distinct()


def require_new_work_allowed(shift, worker):
    if (not shift.is_roster_container and shift.visibility != 'FULL_PART_TIME'
            and private_block_policy().is_worker_blocked(shift.pharmacy_id, worker.pk)):
        # Do not disclose a pharmacy's private preference to the worker.
        raise NotFound('This shift is unavailable.')


def blocked_workers_for_shift(shift):
    if shift.is_roster_container or shift.visibility == 'FULL_PART_TIME':
        return ()
    return private_block_policy().blocked_worker_ids(shift.pharmacy_id)
