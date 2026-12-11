"""A worker's own shifts: confirmed (upcoming) and history."""
from django.utils import timezone
from datetime import date
from shifts.access import IsPharmacistOrOtherStaff
from shifts.base import BaseShiftViewSet
from shifts.selectors import _matching_shift_slot_exists
from shifts.serializers import MyShiftSerializer


# --- “My Confirmed” Viewset ---
class MyConfirmedShiftsViewSet(BaseShiftViewSet):
    """
    Shifts I’m assigned to that haven’t ended yet.
    """
    read_only_create = True
    serializer_class   = MyShiftSerializer
    permission_classes = [IsPharmacistOrOtherStaff]

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['confirmed_roster_only'] = True
        return context

    def get_queryset(self):
        user  = self.request.user
        now   = timezone.now()
        today = date.today()

        qs = super().get_queryset().exclude(
            slots__unpublished_at__isnull=False
        ).filter(
            slot_assignments__user=user, slot_assignments__cover_released_at__isnull=True
        )
        qs = qs.annotate(
            has_confirmed_slot=_matching_shift_slot_exists(
                now=now,
                today=today,
                assigned_user_id=user.id,
                state='confirmed',
            )
        ).filter(has_confirmed_slot=True)

        return qs.distinct()


# --- “My History” Viewset ---
class MyHistoryShiftsViewSet(BaseShiftViewSet):
    """
    Shifts I’m assigned to that have already ended.
    """
    read_only_create = True
    serializer_class   = MyShiftSerializer
    permission_classes = [IsPharmacistOrOtherStaff]

    def get_queryset(self):
        user  = self.request.user
        now   = timezone.now()
        today = date.today()

        qs = super().get_queryset().exclude(
            slots__unpublished_at__isnull=False
        ).filter(
            slot_assignments__user=user, slot_assignments__cover_released_at__isnull=True
        )
        payment_pref = self.request.query_params.get('payment_preference')
        if payment_pref:
            qs = qs.filter(payment_preference__iexact=payment_pref)
        qs = qs.annotate(
            has_history_slot=_matching_shift_slot_exists(
                now=now,
                today=today,
                assigned_user_id=user.id,
                state='history',
            )
        ).filter(has_history_slot=True)

        return qs.distinct()
