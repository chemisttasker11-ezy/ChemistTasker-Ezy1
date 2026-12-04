"""Roster API (V1): owner and manager roster views, shift assignment and the worker roster."""
from rest_framework import permissions, status, viewsets
from memberships.models import Membership
from organizations.models import Pharmacy
from shifts.models import Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment
from workforce.models import RosterPeriod
from memberships.serializers import MembershipSerializer
from workforce.roster.serializers import RosterAssignmentSerializer
from workforce.roster.slot_edit import edit_roster_slots, has_roster_ownership
from workforce.roster.slot_edit_inputs import RosterSlotEditCommand
from shifts.serializers import OpenShiftSerializer, ShiftSerializer
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.exceptions import ValidationError as DRFValidationError
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.decorators import action
from django.shortcuts import get_object_or_404
from django.db.models import Count, Q
from shifts.pricing import get_locked_rate_for_slot
from shifts.limits import enforce_public_shift_daily_limit, first_publication_values
from shifts.posting import validate_posting_window
from shifts.notifications import notify_shift_users
from shifts.engagement import keep_accepted_terms, staff_assignment_defaults
from shifts.assignment import guard_roster_assignment
from datetime import date, datetime
from django.db import transaction
from datetime import timedelta
from users.models import User
from organizations.access import managed_pharmacies as managed_pharmacies_for, user_can_manage_pharmacy
from shifts.escalation import PUBLIC_LEVEL, apply_escalation, resolve_current_index, validate_visibility
from shifts.history import _protect_assignment_history
from shifts.deletion import protect_shift_payment_deletion


def _slot_locked_by_published_roster(slot):
    if slot.unpublished_at is not None:
        return False
    week_start = slot.date - timedelta(days=slot.date.weekday())
    return RosterPeriod.objects.filter(
        pharmacy_id=slot.shift.pharmacy_id,
        week_start=week_start,
        status=RosterPeriod.Status.PUBLISHED,
    ).exists()


def _protect_removed_assignments(assignments):
    try:
        for assignment in assignments:
            _protect_assignment_history(assignment)
    except DjangoValidationError as exc:
        raise DRFValidationError({"detail": exc.messages}) from exc


def _guard_booked_occurrences(assignment, *slot_dates):
    """Offer-booked or payment-pending occurrences stay as booked; plain rostered staff remain editable."""
    try:
        for slot_date in dict.fromkeys(slot_dates):
            guard_roster_assignment(shift=assignment.shift, slot=assignment.slot, slot_date=slot_date)
    except DjangoValidationError as exc:
        raise DRFValidationError({"detail": exc.messages}) from exc


def _notify_unassigned(assignments):
    for assignment in assignments:
        notify_shift_users(
            [assignment.user],
            shift=assignment.shift,
            title="Shift unassigned",
            body=f"You are no longer assigned to the {assignment.slot_date or assignment.slot.date} shift at {assignment.shift.pharmacy.name}.",
            kind="shift_unassigned",
            payload={"slot_id": assignment.slot_id},
        )


# Roster
class RosterOwnerViewSet(viewsets.ModelViewSet):
    """
    Lists rostered assignments and allows DELETING a specific assignment.
    """
    serializer_class = RosterAssignmentSerializer
    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ['get', 'patch', 'delete', 'head', 'options']

    def handle_exception(self, exc):
        if isinstance(exc, DjangoValidationError) and getattr(exc, 'code', None) == 'locked_payroll_period':
            exc = DRFValidationError({'code': exc.code, 'detail': exc.message,
                                      'period_ids': exc.params['period_ids']})
        return super().handle_exception(exc)

    def get_queryset(self):
        user = self.request.user
        # Include all assignments for controlled pharmacies (historical records
        # may not have been marked is_rostered=True)
        qs = ShiftSlotAssignment.objects.all()

        controlled_pharmacies = managed_pharmacies_for(user)
        qs = qs.filter(
            shift__pharmacy__in=controlled_pharmacies
        ).select_related('shift__pharmacy', 'slot', 'slot__roster_period', 'user').prefetch_related(
            'user__workforce_timesheets__period'
        ).distinct()

        # <<< --- START OF FIX --- >>>
        # Filter by the specific pharmacy ID if provided in the request
        pharmacy_id = self.request.query_params.get('pharmacy')
        if pharmacy_id:
            qs = qs.filter(shift__pharmacy__id=pharmacy_id)
        # <<< --- END OF FIX --- >>>

        start_date_str = self.request.query_params.get('start_date')
        end_date_str = self.request.query_params.get('end_date')

        if start_date_str:
            try:
                start_date = date.fromisoformat(start_date_str)
                qs = qs.filter(slot_date__gte=start_date)
            except ValueError:
                pass

        if end_date_str:
            try:
                end_date = date.fromisoformat(end_date_str)
                qs = qs.filter(slot_date__lte=end_date)
            except ValueError:
                pass
        return qs

    def _validate_assignment_scope(self, serializer):
        """A PATCHed assignment must stay inside the caller's roster capability and slot."""
        from workforce.permissions import can_manage_roster_pharmacy

        instance = serializer.instance
        for field in ('shift', 'slot'):
            target = serializer.validated_data.get(field)
            if target is not None and target.pk != getattr(instance, f'{field}_id'):
                raise DRFValidationError({field: 'Cannot reassign a roster assignment to another shift or slot.'})
        target_user = serializer.validated_data.get('user')
        if instance.engagement_terms_accepted_at and target_user is not None and target_user.pk != instance.user_id:
            raise DRFValidationError({'user': 'Terms accepted by this worker cannot be transferred to another worker.'})
        shift, slot = instance.shift, instance.slot
        slot_date = serializer.validated_data.get("slot_date", instance.slot_date)
        if not can_manage_roster_pharmacy(self.request.user, shift.pharmacy):
            self.permission_denied(self.request)
        if slot_date is None:
            raise DRFValidationError({"slot_date": "A roster occurrence date is required."})
        if slot_date != slot.date and not (
            slot.is_recurring and slot.recurring_end_date
            and slot.date <= slot_date <= slot.recurring_end_date
            and slot_date.weekday() in slot.recurring_days
        ):
            raise DRFValidationError({"slot_date": "Date is not a valid slot occurrence."})

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        with transaction.atomic():
            # Validate and save the locked current row (slot -> assignment, as roster writers lock): a full save
            # of a stale copy would erase terms the worker accepted meanwhile.
            ShiftSlot.objects.select_for_update().get(pk=instance.slot_id)
            instance = ShiftSlotAssignment.objects.select_for_update(of=("self",)).get(pk=instance.pk)
            serializer = self.get_serializer(instance, data=request.data, partial=partial)
            serializer.is_valid(raise_exception=True)
            self.perform_update(serializer)
        return Response(serializer.data)

    def perform_update(self, serializer):
        self._validate_assignment_scope(serializer)
        if _slot_locked_by_published_roster(serializer.instance.slot):
            raise DRFValidationError(
                "Unpublish this shift for editing before changing its assignment in a published roster."
            )
        instance = serializer.instance
        with transaction.atomic():
            _guard_booked_occurrences(instance, instance.slot_date, serializer.validated_data.get("slot_date", instance.slot_date))
            target_user = serializer.validated_data.get("user")
            if (not instance.source_offer_id and not instance.cover_released_at and (
                    (target_user is not None and target_user.pk != instance.user_id)
                    or serializer.validated_data.get('slot_date', instance.slot_date) != instance.slot_date)):
                from workforce.roster.admission import guard_internal_roster_assignment
                try:
                    guard_internal_roster_assignment(
                        worker=target_user or instance.user, pharmacy=instance.shift.pharmacy,
                        work_date=serializer.validated_data.get('slot_date', instance.slot_date) or instance.slot.date,
                        start_time=instance.slot.start_time, end_time=instance.slot.end_time,
                        role=instance.shift.role_needed, exclude_assignment_id=instance.pk,
                    )
                except DjangoValidationError as exc:
                    raise DRFValidationError({'detail': exc.messages}) from exc
            if ((target_user is not None and target_user.pk != instance.user_id)
                    or serializer.validated_data.get("slot_date", instance.slot_date) != instance.slot_date):
                _protect_removed_assignments([instance])
            super().perform_update(serializer)

    def perform_destroy(self, instance):
        if _slot_locked_by_published_roster(instance.slot):
            raise DRFValidationError(
                "Unpublish this shift for editing before removing its assignment from a published roster."
            )
        _protect_removed_assignments([instance])
        with transaction.atomic():
            _guard_booked_occurrences(instance, instance.slot_date)
            super().perform_destroy(instance)
        _notify_unassigned([instance])

    @action(detail=False, methods=['get'], url_path='members-for-roster')
    def members_for_roster(self, request):
        # This action is correct as you provided.
        user = request.user
        pharmacy_id = request.query_params.get('pharmacy_id')
        target_role = request.query_params.get('role')

        controlled_pharmacies_query = managed_pharmacies_for(user)

        qs = Membership.objects.filter(
            Q(is_active=True, status=Membership.Status.ACCEPTED) | Membership.roster_invite_filter(),
            pharmacy__in=controlled_pharmacies_query
        )

        if pharmacy_id:
            qs = qs.filter(pharmacy_id=pharmacy_id)
        if target_role:
            qs = qs.filter(role=target_role)

        serializer = MembershipSerializer(qs.select_related('user'), many=True)
        return Response(serializer.data)


class RosterShiftManageViewSet(viewsets.ModelViewSet):
    """
    Handles EDITING, DELETING, and ESCALATING a Shift from the roster context.
    """
    queryset = Shift.objects.all()
    serializer_class = ShiftSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Shift.objects.filter(pharmacy__in=managed_pharmacies_for(self.request.user))

    def perform_create(self, serializer):
        pharmacy = serializer.validated_data['pharmacy']
        if not managed_pharmacies_for(self.request.user).filter(pk=pharmacy.pk).exists():
            self.permission_denied(self.request)
        serializer.save()

    def destroy(self, request, *args, **kwargs):
        # Plain rostered staff on a draft shift may go with it (grill #9); offer-booked or payment-pending may not.
        with transaction.atomic():
            shift = Shift.objects.select_for_update().get(pk=self.get_object().pk)
            if (shift.slot_assignments.filter(source_offer__isnull=False).exists()
                    or shift.offers.filter(status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT).exists()):
                return Response({'detail': 'This shift has a booked or payment-pending worker and cannot be deleted.'},
                                status=status.HTTP_409_CONFLICT)
            protect_shift_payment_deletion(shift)  # A live checkout outlives its offer.
            # Worked, accepted or invoiced cover must not cascade away with the shift.
            _protect_removed_assignments(shift.slot_assignments.all())
            self.perform_destroy(shift)
        return Response(status=status.HTTP_204_NO_CONTENT)

    def perform_destroy(self, instance):
        if any(_slot_locked_by_published_roster(slot) for slot in instance.slots.select_related("shift")):
            raise DRFValidationError(
                "Unpublish published roster shifts for editing before deleting this shift."
            )
        super().perform_destroy(instance)

    def update(self, request, *args, **kwargs):
        """
        Handles PATCH requests to edit a shift.
        It now supports re-assigning a new user at the same time.
        """
        shift_instance = self.get_object()
        if "slots" in request.data and has_roster_ownership(shift_instance):
            command = RosterSlotEditCommand(data=request.data)
            command.is_valid(raise_exception=True)
            try:
                updated = edit_roster_slots(shift_instance, request.user, command.validated_data)
            except DjangoValidationError as exc:
                raise DRFValidationError(getattr(exc, "message_dict", {"detail": exc.messages})) from exc
            return Response(self.get_serializer(updated).data)
        if any(_slot_locked_by_published_roster(slot) for slot in shift_instance.slots.select_related("shift")):
            raise DRFValidationError(
                "Unpublish this shift for editing before changing or reassigning a published roster shift."
            )

        with transaction.atomic():
            # First, let the serializer handle the update of the Shift and its Slots.
            response = super().update(request, *args, **kwargs)

            # Only mutate assignments when the caller explicitly includes user_id.
            if 'user_id' not in request.data:
                return response

            shift_instance.refresh_from_db()
            existing_assignments = {
                (assignment.slot_id, assignment.slot_date): assignment
                for assignment in shift_instance.slot_assignments.select_related('slot')
            }

            new_user_id = request.data.get('user_id')
            if new_user_id in (None, '', 'null'):
                # Explicit clear requested by caller.
                _protect_removed_assignments(existing_assignments.values())
                for assignment in existing_assignments.values():
                    _guard_booked_occurrences(assignment, assignment.slot_date)
                shift_instance.slot_assignments.all().delete()
                return response

            newly_assigned_user = get_object_or_404(User, pk=new_user_id)
            # Worked, invoiced or leave-linked rows must not be handed to someone else.
            _protect_removed_assignments(
                a for a in existing_assignments.values() if a.user_id != newly_assigned_user.pk
            )
            desired_keys = set()

            # Build the desired assignment state first, then remove obsolete rows.
            for slot in shift_instance.slots.all():
                slot_date = slot.date
                desired_keys.add((slot.id, slot_date))
                try:
                    guard_roster_assignment(shift=shift_instance, slot=slot, slot_date=slot_date, candidate=newly_assigned_user)
                    assignment_defaults = staff_assignment_defaults(
                        user=newly_assigned_user,
                        pharmacy=shift_instance.pharmacy,
                        work_date=slot_date,
                    )
                except DjangoValidationError as exc:
                    raise DRFValidationError(
                        getattr(exc, "message_dict", {"detail": exc.messages})
                    ) from exc
                rate, rate_reason = get_locked_rate_for_slot(
                    slot=slot,
                    shift=shift_instance,
                    user=newly_assigned_user,
                    override_date=slot_date,
                    staff_terms=assignment_defaults['engagement_terms_snapshot'],
                )
                ShiftSlotAssignment.objects.update_or_create(
                    slot=slot,
                    slot_date=slot_date,
                    defaults=keep_accepted_terms({
                        'shift': shift_instance,
                        'user': newly_assigned_user,
                        'unit_rate': rate,
                        'rate_reason': rate_reason,
                        'is_rostered': True,
                        **assignment_defaults,
                    }, slot=slot, slot_date=slot_date),
                )

            obsolete = [assignment for key, assignment in existing_assignments.items() if key not in desired_keys]
            _protect_removed_assignments(obsolete)
            for assignment in obsolete:
                _guard_booked_occurrences(assignment, assignment.slot_date)
            if obsolete:
                ShiftSlotAssignment.objects.filter(id__in=[assignment.id for assignment in obsolete]).delete()

            return response

    @action(detail=False, methods=['get'], url_path='list-open-shifts')
    def list_open_shifts(self, request):
        """
        Lists all unassigned shifts for pharmacies controlled by the current user.
        This is for the owner's view to see their own created open shifts.
        """
        user = self.request.user
        # Use the existing get_queryset logic to filter by controlled pharmacies
        controlled_pharmacy_ids = self.get_queryset().values_list('pharmacy', flat=True).distinct()

        # Filter for shifts in controlled pharmacies that have no assignments
        qs = Shift.objects.filter(
            pharmacy__id__in=controlled_pharmacy_ids,
            slots__date__gte=date.today() # Only future/current shifts
        ).annotate(
            assigned_slot_count=Count('slots__assignments', distinct=True)
        ).filter(assigned_slot_count=0).distinct()

        # Filter by pharmacy if provided
        pharmacy_id = request.query_params.get('pharmacy')
        if pharmacy_id:
            qs = qs.filter(pharmacy_id=pharmacy_id)

        # Apply date filters if present
        start_date_str = request.query_params.get('start_date')
        end_date_str = request.query_params.get('end_date')

        if start_date_str:
            start_date = date.fromisoformat(start_date_str)
            qs = qs.filter(slots__date__gte=start_date)
        if end_date_str:
            end_date = date.fromisoformat(end_date_str)
            qs = qs.filter(slots__date__lte=end_date)

        shifts = list(qs.prefetch_related("slots"))
        week_pairs = {
            (shift.pharmacy_id, slot.date - timedelta(days=slot.date.weekday()))
            for shift in shifts
            for slot in shift.slots.all()
        }
        published_pairs = set()
        if week_pairs:
            published_pairs = set(
                RosterPeriod.objects.filter(
                    status=RosterPeriod.Status.PUBLISHED,
                    pharmacy_id__in={pair[0] for pair in week_pairs},
                    week_start__in={pair[1] for pair in week_pairs},
                ).values_list("pharmacy_id", "week_start")
            )

        payload = list(OpenShiftSerializer(shifts, many=True).data)
        for shift, shift_payload in zip(shifts, payload):
            slot_objects = {slot.pk: slot for slot in shift.slots.all()}
            for slot_payload in shift_payload.get("slots", []):
                slot = slot_objects.get(slot_payload.get("id"))
                if slot is None:
                    continue
                slot_payload["is_unpublished"] = slot.unpublished_at is not None
                slot_payload["is_published_roster"] = (
                    shift.pharmacy_id,
                    slot.date - timedelta(days=slot.date.weekday()),
                ) in published_pairs
        return Response(payload)

    @action(detail=False, methods=['post'], url_path='create-open-shift')
    @transaction.atomic
    def create_open_shift(self, request):
        """
        Allows an owner/admin to create an unassigned community shift for others to claim.
        """
        pharmacy_id = request.data.get('pharmacy_id')
        role_needed = request.data.get('role_needed')
        slot_date_str = request.data.get('slot_date')
        start_time_str = request.data.get('start_time')
        end_time_str = request.data.get('end_time')
        description = request.data.get('description', '')

        if not all([pharmacy_id, role_needed, slot_date_str, start_time_str, end_time_str]):
            return Response({"detail": "Missing required fields for open shift creation."}, status=status.HTTP_400_BAD_REQUEST)

        pharmacy = get_object_or_404(Pharmacy, pk=pharmacy_id)

        try:
            slot_date = date.fromisoformat(slot_date_str)
            start_time = datetime.strptime(start_time_str, '%H:%M').time()
            end_time = datetime.strptime(end_time_str, '%H:%M').time()
            if start_time >= end_time:
                return Response({"detail": "End time must be after start time."}, status=status.HTTP_400_BAD_REQUEST)
        except ValueError:
            return Response({"detail": "Invalid date or time format. Use YYYY-MM-DD and HH:MM."}, status=status.HTTP_400_BAD_REQUEST)

        requesting_user = request.user
        if not managed_pharmacies_for(requesting_user).filter(pk=pharmacy.pk).exists():
            return Response({'detail': 'Permission denied: Not authorized to create shifts for this pharmacy.'}, status=status.HTTP_403_FORBIDDEN)

        validate_posting_window(pharmacy, [{'date': slot_date}])

        rate_kwargs = {
            'rate_type': None,
            'fixed_rate': None,
        }
        if role_needed == 'PHARMACIST':
            default_rate_type = getattr(pharmacy, 'default_rate_type', None)
            default_fixed_rate = getattr(pharmacy, 'default_fixed_rate', None)
            rate_kwargs['rate_type'] = default_rate_type or 'FLEXIBLE'
            rate_kwargs['fixed_rate'] = default_fixed_rate if rate_kwargs['rate_type'] == 'FIXED' else None

        # Determine starting visibility (escalation level)
        allowed_tiers = self.serializer_class.build_allowed_tiers(pharmacy)
        requested_visibility = request.data.get('visibility')
        if requested_visibility:
            if allowed_tiers and requested_visibility not in allowed_tiers:
                return Response(
                    {"detail": f"Invalid visibility. Must be one of {allowed_tiers}."},
                    status=status.HTTP_400_BAD_REQUEST
                )
            start_visibility = requested_visibility
        else:
            # Default to LOCUM_CASUAL if permitted, else fall back to first allowed tier
            if allowed_tiers and 'LOCUM_CASUAL' in allowed_tiers:
                start_visibility = 'LOCUM_CASUAL'
            elif allowed_tiers:
                start_visibility = allowed_tiers[0]
            else:
                start_visibility = 'LOCUM_CASUAL'

        from organizations.publication_scope import current_publication_pharmacy
        from organizations.proprietor_publication import require_public_pharmacist_verification
        from users.authority_lock import lock_authority_users, current_authority_actor
        pharmacy = current_publication_pharmacy(pharmacy)
        requesting_user = current_authority_actor(lock_authority_users([requesting_user.pk]), requesting_user)
        if not managed_pharmacies_for(requesting_user).filter(pk=pharmacy.pk).exists():
            return Response({'detail': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
        validate_visibility(pharmacy, start_visibility, self.serializer_class.build_allowed_tiers(pharmacy))
        require_public_pharmacist_verification(pharmacy, role_needed, start_visibility)
        from organizations.regional_escalation import validate_region_selection
        region_data = {'visibility': start_visibility, 'escalation_region': request.data.get('escalation_region', '')}
        validate_region_selection(pharmacy, region_data)
        publication = first_publication_values(pharmacy) if start_visibility == PUBLIC_LEVEL else {}
        new_shift = Shift.objects.create(
            pharmacy=pharmacy,
            role_needed=role_needed,
            # Open shifts should be treated as locum/casual so they don't require pay bands
            employment_type='LOCUM',
            visibility=start_visibility,
            escalation_region=region_data.get('escalation_region', ''),
            single_user_only=True,
            created_by=requesting_user,
            description=description,
            **rate_kwargs,
            **publication,
        )

        new_slot = ShiftSlot.objects.create(
            shift=new_shift,
            date=slot_date,
            start_time=start_time,
            end_time=end_time,
            is_recurring=False,
        )


        # _dbg(f"approve: created open shift id={new_shift.id} vis={new_shift.visibility} emp={new_shift.employment_type}")

        return Response({
            "detail": "Open shift created successfully.",
            "shift_id": new_shift.id,
            "slot_id": new_slot.id,
        }, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'])
    def escalate(self, request, pk=None):
        """
        Open linked cover for internal staff without erasing the original roster.
        Existing posted vacancies continue through the canonical escalation path.
        """
        shift = self.get_object()

        if not user_can_manage_pharmacy(request.user, shift.pharmacy):
            return Response({'detail': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
        allowed_tiers = self.serializer_class.build_allowed_tiers(shift.pharmacy)
        if not allowed_tiers:
            return Response({'detail': 'No escalation tiers available for this pharmacy.'}, status=status.HTTP_400_BAD_REQUEST)

        current_index = resolve_current_index(shift, allowed_tiers)

        target_visibility = request.data.get('target_visibility')
        if target_visibility:
            if target_visibility == PUBLIC_LEVEL:
                validate_visibility(shift.pharmacy, target_visibility, allowed_tiers)
            if target_visibility not in allowed_tiers:
                return Response(
                    {'detail': f"Invalid target_visibility. Must be one of {allowed_tiers}."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            target_index = allowed_tiers.index(target_visibility)
        else:
            target_index = current_index + 1

        if target_index <= current_index:
            return Response({'detail': 'Shift is already at or above that visibility level.'}, status=status.HTTP_400_BAD_REQUEST)
        if target_index >= len(allowed_tiers):
            return Response({'detail': 'Already at the highest escalation level.'}, status=status.HTTP_400_BAD_REQUEST)

        next_visibility = allowed_tiers[target_index]
        current = list(shift.slot_assignments.filter(cover_released_at__isnull=True))
        if current:
            from workforce.roster.cover_vacancies import open_roster_cover, serialize_vacancy
            if len(current) != 1:
                raise DRFValidationError({'detail': 'Review cover for each roster occurrence individually.'})
            try:
                vacancy = open_roster_cover(request.user, current[0].pk,
                    visibility=next_visibility, fixed_rate=request.data.get('fixed_rate'))
            except DjangoValidationError as exc:
                raise DRFValidationError(getattr(exc, 'message_dict', {'detail': exc.messages})) from exc
            return Response({'detail': 'Cover prepared on the same shift; republish the roster change.',
                             'cover_vacancy': serialize_vacancy(vacancy)}, status=status.HTTP_200_OK)
        if shift.roster_cover_vacancies.exists():
            from shifts.escalation import escalate_shift
            visibility = escalate_shift(shift, allowed_tiers=allowed_tiers, target_visibility=next_visibility, actor=request.user)
            return Response({'detail': f'Shift escalated to {visibility}.'}, status=status.HTTP_200_OK)
        if next_visibility == PUBLIC_LEVEL:
            enforce_public_shift_daily_limit(shift.pharmacy)

        try:
            with transaction.atomic():
                # An initially empty shift must still be empty under the booking lock.
                shift = Shift.objects.select_for_update(of=("self",)).get(pk=shift.pk)
                from organizations.publication_scope import current_publication_pharmacy
                from shifts.booking import lock_booking_participants, require_current_booking_manager
                shift.pharmacy = current_publication_pharmacy(shift.pharmacy)
                lock_booking_participants(shift, [request.user.pk])
                require_current_booking_manager(shift, request.user)
                allowed_tiers = self.serializer_class.build_allowed_tiers(shift.pharmacy)
                validate_visibility(shift.pharmacy, next_visibility, allowed_tiers)
                target_index = allowed_tiers.index(next_visibility)
                if target_index <= resolve_current_index(shift, allowed_tiers):
                    raise DjangoValidationError('The audience changed. Refresh before escalating.')
                list(ShiftSlot.objects.select_for_update(of=("self",)).filter(shift=shift).order_by("pk"))
                removed = list(shift.slot_assignments.select_related('user', 'slot', 'shift__pharmacy'))
                if removed:
                    raise DjangoValidationError('The assignments changed. Refresh before opening cover.')
                visibility = apply_escalation(shift, allowed_tiers, target_index)
        except DjangoValidationError as exc:   # e.g. the shift belongs to a published roster
            raise DRFValidationError(getattr(exc, "message_dict", {"detail": exc.messages})) from exc
        detail_prefix = f'Shift escalated to {visibility}'.rstrip('.')
        return Response({'detail': f'{detail_prefix} and is now unassigned.'}, status=status.HTTP_200_OK)


class CreateShiftAndAssignView(APIView):
    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request, *args, **kwargs):
        pharmacy_id = request.data.get('pharmacy_id')
        role_needed = request.data.get('role_needed')
        slot_date_str = request.data.get('slot_date')
        start_time_str = request.data.get('start_time')
        end_time_str = request.data.get('end_time')
        user_id = request.data.get('user_id')

        if not all([pharmacy_id, role_needed, slot_date_str, start_time_str, end_time_str, user_id]):
            return Response({"detail": "Missing required fields for shift creation and assignment."}, status=status.HTTP_400_BAD_REQUEST)

        pharmacy = get_object_or_404(Pharmacy, pk=pharmacy_id)
        candidate_user = get_object_or_404(User, pk=user_id)

        try:
            slot_date = date.fromisoformat(slot_date_str)
            start_time = datetime.strptime(start_time_str, '%H:%M').time()
            end_time = datetime.strptime(end_time_str, '%H:%M').time()
            if start_time >= end_time:
                return Response({"detail": "End time must be after start time."}, status=status.HTTP_400_BAD_REQUEST)
        except ValueError:
            return Response({"detail": "Invalid date or time format. Use YYYY-MM-DD and HH:MM."}, status=status.HTTP_400_BAD_REQUEST)

        requesting_user = request.user
        if not managed_pharmacies_for(requesting_user).filter(pk=pharmacy.pk).exists():
            return Response({'detail': 'Permission denied: Not authorized to create shifts for this pharmacy.'}, status=status.HTTP_403_FORBIDDEN)

        try:
            from workforce.roster.admission import guard_internal_roster_assignment
            guard_internal_roster_assignment(
                worker=candidate_user, pharmacy=pharmacy, work_date=slot_date,
                start_time=start_time, end_time=end_time, role=role_needed,
            )
            assignment_defaults = staff_assignment_defaults(
                user=candidate_user,
                pharmacy=pharmacy,
                work_date=slot_date,
            )
        except DjangoValidationError as exc:
            return Response(
                getattr(exc, "message_dict", {"detail": exc.messages}),
                status=status.HTTP_400_BAD_REQUEST,
            )

        shift_data = {
            "pharmacy": pharmacy,
            "role_needed": role_needed,
            "employment_type": assignment_defaults["engagement_terms_snapshot"]["employment_type"],
            "is_roster_container": True,
            "visibility": "FULL_PART_TIME",
            "single_user_only": True,
            "created_by": requesting_user,
        }
        if role_needed == "PHARMACIST":
            shift_data["rate_type"] = "FLEXIBLE"

        new_shift = Shift.objects.create(**shift_data)

        try:
            new_slot = ShiftSlot.objects.create(
                shift=new_shift, date=slot_date, start_time=start_time, end_time=end_time,
                is_recurring=False, recurring_days=[], recurring_end_date=None,
                planned_breaks=request.data.get('planned_breaks', []),
                planned_break_minutes=request.data.get('planned_break_minutes', 0),
            )
        except DjangoValidationError as exc:
            # Raising through the atomic command prevents an orphan shift.
            raise DRFValidationError(getattr(exc, "message_dict", {"detail": exc.messages})) from exc

        rate, rate_reason = get_locked_rate_for_slot(
            slot=new_slot,
            shift=new_shift,
            user=candidate_user,
            override_date=slot_date,
            staff_terms=assignment_defaults['engagement_terms_snapshot'],
        )

        assignment = ShiftSlotAssignment.objects.create(
            shift=new_shift,
            slot=new_slot,
            slot_date=slot_date,
            user=candidate_user,
            unit_rate=rate,
            rate_reason=rate_reason,
            is_rostered=True,
            **assignment_defaults,
        )

        notify_shift_users(
            [candidate_user],
            shift=new_shift,
            title="Shift assigned",
            body=f"You have been assigned a shift at {pharmacy.name}.",
            kind="shift_assigned",
            payload={
                "slot_id": new_slot.id,
                "assignment_ids": [assignment.id],
            },
        )

        return Response({
            "detail": "Shift created and assigned successfully.",
            "shift_id": new_shift.id,
            "slot_id": new_slot.id,
            "assignment_id": assignment.id
        }, status=status.HTTP_201_CREATED)


class RosterWorkerViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = RosterAssignmentSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        """
        Returns rostered assignments for pharmacies where the user is a member.
        The queryset is now filtered by the 'pharmacy', 'start_date', and 
        'end_date' query parameters if they are provided in the request.
        """
        user = self.request.user
        
        # Only accepted staff see a pharmacy's roster; pending, rejected and contact rows do not.
        member_pharmacy_ids = list(Membership.objects.filter(
            user=user, is_active=True, status=Membership.Status.ACCEPTED,
        ).exclude(role="CONTACT").values_list('pharmacy_id', flat=True))
        
        # Start with a base queryset of all assignments either in those pharmacies
        # OR explicitly assigned to the current user (to surface public-pool assignments).
        qs = ShiftSlotAssignment.objects.filter(
            Q(shift__pharmacy_id__in=member_pharmacy_ids) | Q(user=user),
            slot__unpublished_at__isnull=True,
        ).select_related('shift__pharmacy', 'slot', 'user').prefetch_related(
            'user__workforce_timesheets__period'
        ).distinct()

        # --- START OF FIX (This part is correct, but the following part needs to be removed) ---

        # 1. Filter by the specific pharmacy ID from the request
        pharmacy_id_param = self.request.query_params.get('pharmacy')
        # The user-specific filter is removed to show all assignments for the pharmacy.
        # The frontend will handle opacity/interactivity for non-user shifts.
        if pharmacy_id_param:
            try:
                # Security check: Ensure the requested pharmacy is one the user can see
                requested_pharmacy_id = int(pharmacy_id_param)
                if requested_pharmacy_id in member_pharmacy_ids:
                    qs = qs.filter(shift__pharmacy_id=requested_pharmacy_id)
                else:
                    # If not a member, still allow if the user is directly assigned there
                    has_assignment = ShiftSlotAssignment.objects.filter(
                        is_rostered=True,
                        user=user,
                        shift__pharmacy_id=requested_pharmacy_id
                    ).exists()
                    if has_assignment:
                        qs = qs.filter(shift__pharmacy_id=requested_pharmacy_id)
                    else:
                        return ShiftSlotAssignment.objects.none()
            except (ValueError, TypeError):
                # If pharmacy_id is not a valid integer, ignore it
                pass

        # 2. Filter by the date range from the request
        start_date_str = self.request.query_params.get('start_date')
        end_date_str = self.request.query_params.get('end_date')

        if start_date_str:
            try:
                start_date = date.fromisoformat(start_date_str)
                qs = qs.filter(slot_date__gte=start_date)
            except ValueError:
                pass  # Ignore invalid date format

        if end_date_str:
            try:
                end_date = date.fromisoformat(end_date_str)
                qs = qs.filter(slot_date__lte=end_date)
            except ValueError:
                pass  # Ignore invalid date format
                
        # --- END OF FIX (The user-specific filter was here) ---

        # 3. Exclude draft roster period assignments:
        # Workers can view shifts for published roster periods only.
        # Legacy assignments and marketplace shifts (is_rostered=False) remain visible.
        try:
            draft_periods = list(RosterPeriod.objects.filter(status=RosterPeriod.Status.DRAFT))
            draft_q = Q()
            for dp in draft_periods:
                draft_q |= Q(
                    is_rostered=True,
                    shift__pharmacy_id=dp.pharmacy_id,
                    slot_date__gte=dp.week_start,
                    slot_date__lte=dp.week_start + timedelta(days=6),
                )
            if draft_q:
                qs = qs.exclude(draft_q)
        except Exception:
            # If RosterPeriod table is missing (e.g. unmigrated database) or query fails,
            # preserve original queryset to guarantee legacy worker roster continuity.
            pass

        return qs

    @action(detail=False, methods=['get'])
    def pharmacies(self, request):
        user = request.user
        memberships = (
            Membership.objects
            .filter(user=user, is_active=True)
            .select_related('pharmacy')
        )

        data = []
        for m in memberships:
            p = m.pharmacy

            # Safely use legacy 'address' if it exists; otherwise compose from new parts.
            address = (
                getattr(p, "address", None)  # legacy compatibility (if still present anywhere)
                or ", ".join(filter(None, [
                    (p.street_address or "").strip(),
                    (p.suburb or "").strip(),
                    (p.state or "").strip(),
                    (p.postcode or "").strip(),
                ]))
            )

            data.append({
                "id": p.id,
                "name": p.name,
                "address": address,
                # keep returning the structured bits too (harmless + future-proof)
                "street_address": p.street_address,
                "suburb": p.suburb,
                "state": p.state,
                "postcode": p.postcode,
                "latitude": p.latitude,
                "longitude": p.longitude,
            })

        return Response(data)
