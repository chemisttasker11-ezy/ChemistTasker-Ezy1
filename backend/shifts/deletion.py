"""The same booking protection applies to direct and parent cascade deletion."""
from rest_framework import status

from shifts.access import ShiftActionRefused
from shifts.models import Shift, ShiftOffer


def lock_pharmacy_booking_scope(pharmacy_ids, *, deleting=False):
    """Acquire Shift → Pharmacy before any User or assignment mutation.

    A strong parent lock fences new FK inserts for deletion. If a new posting
    committed while we waited for the parent, retry instead of taking its Shift
    lock in reverse order. No new booking can be silently cascaded away.
    """
    from organizations.models import Pharmacy
    ids = sorted({int(value) for value in pharmacy_ids})
    shift_ids = set(Shift.objects.select_for_update().filter(pharmacy_id__in=ids)
                    .order_by('pk').values_list('pk', flat=True))
    list(Pharmacy.objects.select_for_update(no_key=not deleting).filter(pk__in=ids)
         .order_by('pk').values_list('pk', flat=True))
    if deleting and set(Shift.objects.filter(pharmacy_id__in=ids).values_list('pk', flat=True)) != shift_ids:
        raise ShiftActionRefused('The pharmacy bookings changed. Refresh before deleting.', status.HTTP_409_CONFLICT)


def protect_shift_deletion(shift):
    """Require the caller to hold the Shift row lock until deletion commits."""
    if shift.slot_assignments.exists():
        raise ShiftActionRefused(
            'This shift has assigned workers and cannot be deleted.',
            status.HTTP_409_CONFLICT,
        )
    protect_shift_payment_deletion(shift)


def protect_shift_payment_deletion(shift):
    """Payment-owned part of the guard; roster deletion of plain draft staff uses only this part."""
    if (shift.payment_status == 'PENDING'
            or shift.fulfillment_checkouts.exclude(state='expired').exists()
            or shift.offers.filter(status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT).exists()
            or shift.payments.filter(status='pending').exists()):
        raise ShiftActionRefused(
            'This shift has a pending payment. Complete payment before deleting it.',
            status.HTTP_409_CONFLICT,
        )


def protect_pharmacy_shift_deletion(pharmacy_ids):
    """Lock descendants in the caller's parent-deletion transaction, then guard."""
    shifts = Shift.objects.select_for_update().filter(pharmacy_id__in=pharmacy_ids).order_by('pk')
    for shift in shifts:
        protect_shift_deletion(shift)
