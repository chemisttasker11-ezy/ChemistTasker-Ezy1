"""Shift interests, rejections, saved shifts and offers."""
from rest_framework import mixins, permissions, status, viewsets
from shifts.models import (
    Shift,
    ShiftInterest,
    ShiftOffer,
    ShiftRejection,
    ShiftSaved,
    ShiftSlot,
    ShiftSlotAssignment,
)
from rest_framework.response import Response
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.decorators import action
from django.shortcuts import get_object_or_404
from django.db.models import Avg, Q
from django.utils import timezone
from shifts.pricing import expand_shift_slots
from shifts.booking import ensure_worker_booking_available, lock_booking_participants, lock_offer_for_acceptance
from shifts.finalize import finalize_shift_offer
from shifts.events import payroll_activated, publish_booking_alert
from shifts.payment_deadlines import dated_posted_payment_deadline, offer_payment_deadline, posted_offer_deadline
from shifts.payroll import activation_work_dates
from shifts.emails import (
    active_shift_url_for_user,
    build_offer_shift_details,
    build_roster_email_link,
    build_shift_email_context,
    format_offer_deadline_for_email,
    send_shift_payment_finalized_notifications,
    worker_offer_url,
)
from users.role_labels import user_work_role_label
from shifts.notifications import notify_shift_users, notify_worker_credentials
from users.task_dispatch import async_task
from shifts.access import Http400
from shifts.private_blocks import filter_shift_opportunities, require_new_work_allowed
from django.db import transaction
from decimal import Decimal
from organizations.access import managed_pharmacies as managed_pharmacies_for, user_can_manage_pharmacy
from shifts.base import SHIFT_OFFER_BUZZ_COOLDOWN
from shifts.assignment import (
    check_shift_offer_credentials, require_new_group_booking_registration, slot_locked_for_shift_offer,
)
from shifts.access import _user_can_perform_shift_role
from shifts.serializers import (
    ShiftInterestSerializer,
    ShiftOfferSerializer,
    ShiftRejectionSerializer,
    ShiftSavedSerializer,
)


class ShiftInterestViewSet(viewsets.ModelViewSet):
    """
    Only return interests for the given `?shift=` (and optional `?slot=`),
    so that each shift’s page only shows its own interests.
    """
    serializer_class = ShiftInterestSerializer
    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ['get', 'delete', 'head', 'options']

    def get_queryset(self):
        from shifts.candidates import revealed_indemnity_audit_exists

        qs = ShiftInterest.objects.select_related('shift', 'slot', 'user').annotate(
            average_rating=Avg('user__ratings_received_as_worker__stars'),
            has_indemnity_reveal_audit=revealed_indemnity_audit_exists(),
        )

        shift_id = self.request.query_params.get('shift')
        if shift_id is not None:
            shift = get_object_or_404(Shift, pk=shift_id)
            if user_can_manage_pharmacy(self.request.user, shift.pharmacy):
                qs = qs.filter(shift_id=shift_id)
            else:
                qs = qs.filter(shift_id=shift_id, user=self.request.user)
        else:
            qs = qs.filter(user=self.request.user)

        slot_param = self.request.query_params.get('slot')
        if slot_param == 'null':
            qs = qs.filter(slot__isnull=True)
        elif slot_param is not None:
            try:
                slot_id_int = int(slot_param)
                qs = qs.filter(slot_id=slot_id_int)
            except ValueError:
                raise Http400('Invalid slot ID provided. Must be an integer or "null".')

        user_id = self.request.query_params.get('user')
        if user_id is not None:
            if str(user_id) == str(self.request.user.id):
                qs = qs.filter(user_id=user_id)
            else:
                qs = qs.filter(user=self.request.user)

        # The pharmacy's applicant queue is oldest first on every page. A stable
        # tie-breaker also covers interests created together for multiple slots.
        return qs.order_by('expressed_at', 'pk')

    def destroy(self, request, *args, **kwargs):
        from shifts.post_lifecycle import withdraw_interest
        withdraw_interest(interest_id=self.kwargs['pk'], actor=request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)

    # Add a custom list method to ensure a 200 OK with content
    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())

        page = self.paginate_queryset(queryset)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            return self.get_paginated_response(serializer.data)

        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK) # Ensure 200 OK


class ShiftRejectionViewSet(viewsets.ModelViewSet):
    queryset = ShiftRejection.objects.all()
    serializer_class = ShiftRejectionSerializer
    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ['get', 'delete', 'head', 'options']

    def get_queryset(self):
        qs = ShiftRejection.objects.select_related('shift', 'slot', 'user')

        shift_id = self.request.query_params.get('shift')
        if shift_id is not None:
            shift = get_object_or_404(Shift, pk=shift_id)
            if user_can_manage_pharmacy(self.request.user, shift.pharmacy):
                qs = qs.filter(shift_id=shift_id)
            else:
                qs = qs.filter(shift_id=shift_id, user=self.request.user)
        else:
            qs = qs.filter(user=self.request.user)

        slot_param = self.request.query_params.get('slot')
        if slot_param == 'null':
            qs = qs.filter(slot__isnull=True)
        elif slot_param is not None:
            try:
                slot_id_int = int(slot_param)
                qs = qs.filter(slot_id=slot_id_int)
            except ValueError:
                raise Http400('Invalid slot ID provided. Must be an integer or "null".')

        user_id = self.request.query_params.get('user')
        if user_id is not None:
            if str(user_id) == str(self.request.user.id):
                qs = qs.filter(user_id=user_id)
            else:
                qs = qs.filter(user=self.request.user)

        return qs


class ShiftSavedViewSet(viewsets.ModelViewSet):
    serializer_class = ShiftSavedSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        qs = ShiftSaved.objects.filter(user=self.request.user).select_related('shift')
        shift_id = self.request.query_params.get('shift')
        if shift_id is not None:
            qs = qs.filter(shift_id=shift_id)
        allowed = filter_shift_opportunities(Shift.objects.all(), self.request.user)
        return qs.filter(shift__in=allowed)

    @transaction.atomic
    def perform_create(self, serializer):
        # Keep the canonical shift -> worker order. The saved row's shift FK
        # also takes a lock, so worker-first admission can deadlock acceptance.
        shift = get_object_or_404(
            Shift.objects.select_for_update(), pk=serializer.validated_data['shift'].pk,
        )
        lock_booking_participants(shift, [self.request.user.pk])
        require_new_work_allowed(shift, self.request.user)
        serializer.save(user=self.request.user, shift=shift)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        self.perform_destroy(instance)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ShiftOfferViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.UpdateModelMixin,
                        viewsets.GenericViewSet):
    # Offers are made by the shift's offer actions (every serializer field is read-only), so there is no create here.
    serializer_class = ShiftOfferSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        qs = ShiftOffer.objects.select_related('shift', 'slot', 'user', 'shift__pharmacy')
        user = self.request.user
        status_param = self.request.query_params.get('status')
        if status_param:
            qs = qs.filter(status=status_param)
        if status_param == ShiftOffer.Status.EXPIRED:
            qs = qs.order_by('-updated_at', '-pk')

        if self.action == 'propose_reduced_dates':
            return qs.filter(shift__pharmacy__in=managed_pharmacies_for(user))

        if getattr(user, "role", None) in ["PHARMACIST", "OTHER_STAFF", "EXPLORER"]:
            allowed = filter_shift_opportunities(Shift.objects.all(), user, preserve_existing=True)
            return qs.filter(user=user).filter(Q(shift__in=allowed) | ~Q(status=ShiftOffer.Status.PENDING))

        managed = managed_pharmacies_for(user)
        # Owners who also work as pharmacists can receive offers outside their
        # managed pharmacies. That participant access must not confer manager
        # authority, and a later role change must not erase accepted history.
        allowed = filter_shift_opportunities(Shift.objects.all(), user, preserve_existing=True)
        own_history = Q(user=user) & ~Q(status=ShiftOffer.Status.PENDING)
        own_pending = Q(
            user=user, user__role='OWNER',
            user__owneronboarding__role='PHARMACIST',
            status=ShiftOffer.Status.PENDING, shift__in=allowed,
        )
        return qs.filter(Q(shift__pharmacy__in=managed) | own_history | own_pending)

    def list(self, request, *args, **kwargs):
        now = timezone.now()
        from shifts.events import publish_offer_expired
        for offer in ShiftOffer.objects.filter(status=ShiftOffer.Status.PENDING, expires_at__lt=now):
            if ShiftOffer.objects.filter(pk=offer.pk, status=ShiftOffer.Status.PENDING, expires_at__lt=now).update(
                status=ShiftOffer.Status.EXPIRED, updated_at=now,
            ):
                publish_offer_expired(offer)
        return super().list(request, *args, **kwargs)

    def _resolve_owner_recipient(self, shift):
        pharmacy_owner = getattr(getattr(shift, "pharmacy", None), "owner", None)
        owner_user = getattr(pharmacy_owner, "user", None) if pharmacy_owner else None
        if owner_user and getattr(owner_user, "email", None):
            return owner_user
        creator = getattr(shift, "created_by", None)
        if creator and getattr(creator, "email", None):
            return creator
        return None

    def _first_offer_date(self, shift, offer):
        offered_date = getattr(offer, "offered_slot_date", None)
        if offered_date:
            return offered_date
        try:
            entries = expand_shift_slots(shift)
        except Exception:
            entries = []
        if getattr(offer, "slot_id", None):
            entries = [e for e in entries if e.get("slot") and e["slot"].id == offer.slot_id]
        if entries:
            return entries[0].get("date")
        if offer.slot and getattr(offer.slot, "date", None):
            return offer.slot.date
        return None

    def _format_rate_label(self, shift, *, assignment_rates=None, offer=None):
        assignment_rates = [Decimal(str(r)) for r in (assignment_rates or []) if r is not None]
        if assignment_rates:
            minimum = min(assignment_rates)
            maximum = max(assignment_rates)
            if minimum == maximum:
                return f"${minimum:.2f}/hr"
            return f"${minimum:.2f}–${maximum:.2f}/hr"

        if offer and getattr(offer, "offered_rate", None) is not None:
            return f"${Decimal(str(offer.offered_rate)):.2f}/hr"

        if offer and getattr(offer, "slot", None) and getattr(offer.slot, "rate", None) is not None:
            return f"${Decimal(str(offer.slot.rate)):.2f}/hr"

        fixed_rate = getattr(shift, "fixed_rate", None)
        if fixed_rate is not None:
            return f"${Decimal(str(fixed_rate)):.2f}/hr"

        min_hourly = getattr(shift, "min_hourly_rate", None)
        max_hourly = getattr(shift, "max_hourly_rate", None)
        if min_hourly is not None or max_hourly is not None:
            if min_hourly is not None and max_hourly is not None:
                return f"${Decimal(str(min_hourly)):.2f}–${Decimal(str(max_hourly)):.2f}/hr"
            only = min_hourly if min_hourly is not None else max_hourly
            return f"${Decimal(str(only)):.2f}/hr"

        min_annual = getattr(shift, "min_annual_salary", None)
        max_annual = getattr(shift, "max_annual_salary", None)
        if min_annual is not None or max_annual is not None:
            if min_annual is not None and max_annual is not None:
                return f"${Decimal(str(min_annual)):.0f}–${Decimal(str(max_annual)):.0f} package"
            only = min_annual if min_annual is not None else max_annual
            return f"${Decimal(str(only)):.0f} package"

        return "N/A"

    @action(detail=True, methods=['post'])
    def buzz(self, request, pk=None):
        with transaction.atomic():
            offer = (
                ShiftOffer.objects
                .select_for_update(of=("self",))
                .select_related("shift__pharmacy", "user")
                .get(pk=pk)
            )
            shift = offer.shift
            if not user_can_manage_pharmacy(request.user, shift.pharmacy):
                return Response({'detail': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
            if offer.status != ShiftOffer.Status.PENDING:
                return Response({
                    'detail': 'This offer no longer needs a reminder.',
                    'offer_id': offer.id,
                    'status': offer.status,
                }, status=status.HTTP_400_BAD_REQUEST)

            now = timezone.now()
            if offer.last_buzzed_at:
                next_buzz_at = offer.last_buzzed_at + SHIFT_OFFER_BUZZ_COOLDOWN
                if next_buzz_at > now:
                    seconds_remaining = int((next_buzz_at - now).total_seconds())
                    minutes_remaining = max(1, (seconds_remaining + 59) // 60)
                    wait_label = (
                        "about 1 hour"
                        if minutes_remaining >= 60
                        else f"about {minutes_remaining} minute{'s' if minutes_remaining != 1 else ''}"
                    )
                    return Response({
                        'detail': f'A reminder was already sent recently. You can send another confirmation reminder in {wait_label}.',
                        'offer_id': offer.id,
                        'next_buzz_at': next_buzz_at.isoformat(),
                        'seconds_remaining': seconds_remaining,
                    }, status=status.HTTP_429_TOO_MANY_REQUESTS)

            offer.last_buzzed_at = now
            offer.save(update_fields=['last_buzzed_at', 'updated_at'])

        worker_name = offer.user.get_full_name() or offer.user.email
        ctx = build_shift_email_context(shift, user=offer.user, role=offer.user.role.lower())
        ctx["offered_rate"] = offer.offered_rate
        ctx["expires_at"] = offer.expires_at
        ctx["expires_at_display"] = format_offer_deadline_for_email(shift, offer.expires_at, recipient=offer.user)
        offer_details = build_offer_shift_details(shift, offer, recipient=offer.user)
        pharmacy_display = offer_details["pharmacy_name"]
        ctx.update(offer_details)
        ctx["shift_link"] = worker_offer_url(offer.user, shift, offer)

        notify_shift_users(
            [offer.user],
            shift=shift,
            title="Reminder: confirm your shift offer",
            body=f"{pharmacy_display} is waiting for you to confirm this shift offer. {offer_details['shift_summary']}",
            kind="shift_offer_buzz",
            payload={
                "offer_id": offer.id,
                "status": offer.status,
                "worker_confirmation_required": True,
                **offer_details,
            },
        )
        if offer.user and offer.user.email:
            async_task(
                'users.tasks.send_async_email',
                subject=f"Reminder: confirm your shift offer at {pharmacy_display}",
                recipient_list=[offer.user.email],
                template_name="emails/shift_offer_buzz.html",
                context=ctx,
                text_template="emails/shift_offer_buzz.txt",
                suppress_auto_notification=True,
            )

        return Response({
            'detail': f'Reminder sent to {worker_name}.',
            'offer_id': offer.id,
        }, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def accept(self, request, pk=None):
        from billing.utils import (
            BILLING_STATE_PAYMENT_REQUIRED,
            get_billing_state_for_pharmacy,
        )

        shift, offer = lock_offer_for_acceptance(self.get_object(), request.user)
        if offer.user_id != request.user.id:
            return Response({'detail': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
        if offer.status != ShiftOffer.Status.PENDING:
            return Response({'detail': 'Offer is not pending.'}, status=status.HTTP_400_BAD_REQUEST)
        shift = offer.shift
        lock_booking_participants(shift, [offer.user_id])
        require_new_work_allowed(shift, request.user)
        credentials = check_shift_offer_credentials(request.user, shift)
        list(ShiftSlot.objects.select_for_update().filter(shift=shift).order_by('pk'))

        now = timezone.now()
        if offer.expires_at and offer.expires_at <= now:
            offer.status = ShiftOffer.Status.EXPIRED
            offer.save(update_fields=['status', 'updated_at'])
            from shifts.events import publish_offer_expired
            publish_offer_expired(offer)
            return Response({'detail': 'Offer has expired.'}, status=status.HTTP_400_BAD_REQUEST)

        if not _user_can_perform_shift_role(offer.user, shift.role_needed):
            return Response({'detail': 'Your role does not cover this shift.'}, status=status.HTTP_400_BAD_REQUEST)
        if credentials and credentials.get('code') == 'ahpra_suspended':
            require_new_group_booking_registration(offer.user, shift)
        slot_obj = offer.slot
        from billing.recruitment_entitlements import is_purchased_slotless_recruitment, has_unfilled_recruitment_vacancy
        purchased_recruitment = is_purchased_slotless_recruitment(shift)
        if purchased_recruitment and not has_unfilled_recruitment_vacancy(shift):
            return Response({'detail': 'All purchased vacancies have been filled.'}, status=status.HTTP_409_CONFLICT)
        if not shift.is_roster_container:
            locked = slot_obj is not None and slot_locked_for_shift_offer(
                shift=shift, slot=slot_obj, slot_date=offer.offered_slot_date,
            )
        elif slot_obj is None:
            locked = shift.slot_assignments.filter(cover_released_at__isnull=True).exists() or shift.offers.filter(
                status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
            ).exclude(pk=offer.pk).exists()
        else:
            locked = slot_locked_for_shift_offer(shift=shift, slot=slot_obj, slot_date=offer.offered_slot_date)
            if shift.single_user_only:
                pending = shift.offers.filter(status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
                locked = (locked or shift.slot_assignments.filter(cover_released_at__isnull=True).exclude(user=offer.user).exists()
                          or pending.exclude(user=offer.user).exists() or pending.filter(slot__isnull=True).exists())
        if locked:
            return Response({'detail': 'This shift occurrence is already locked or awaiting payment.'}, status=status.HTTP_400_BAD_REQUEST)
        from billing.recruitment_policy import is_slotless_recruitment
        if not shift.single_user_only and slot_obj is None and not is_slotless_recruitment(shift):
            return Response({'detail': 'Offer is missing slot selection.'}, status=status.HTTP_400_BAD_REQUEST)

        from shifts.engagement import (
            build_shift_engagement_terms,
            freeze_accepted_terms,
            require_acceptance_payload,
            shift_engagement_terms_version,
        )
        from shifts.cancellation_agreement import (
            cancellation_consent_enabled,
            record_worker_cancellation_consent,
            worker_cancellation_review,
        )
        try:
            engagement_terms = build_shift_engagement_terms(shift=shift, user=offer.user, offer=offer)
            consent_review = worker_cancellation_review(
                shift=shift, offer_id=offer.pk, terms=engagement_terms,
            ) if cancellation_consent_enabled() else {}
            terms_version = consent_review.get('terms_version') or shift_engagement_terms_version(engagement_terms)
            if engagement_terms.get("acceptance_required") and request.data.get("terms_version") != terms_version:
                return Response({
                    "code": "TERMS_CHANGED",
                    "detail": "These terms changed since you reviewed them. Review the updated terms.",
                }, status=status.HTTP_409_CONFLICT)
            require_acceptance_payload(terms=engagement_terms, data=request.data)
            if consent_review:
                engagement_terms = record_worker_cancellation_consent(
                    shift=shift, offer_id=offer.pk, terms=engagement_terms, data=request.data,
                )
        except DjangoValidationError as exc:
            return Response(getattr(exc, 'message_dict', {'detail': exc.messages}), status=status.HTTP_400_BAD_REQUEST)

        if engagement_terms.get("acceptance_required"):
            accepted_terms, terms_accepted_at = freeze_accepted_terms(
                terms=engagement_terms,
                user=request.user,
            )
        else:
            accepted_terms, terms_accepted_at = engagement_terms, None

        assignment_ids = []
        assignment_rates = []
        billing_state = get_billing_state_for_pharmacy(shift.pharmacy, acting_user=request.user)
        requires_payment = billing_state == BILLING_STATE_PAYMENT_REQUIRED
        requires_manager_confirmation = requires_payment or not shift.is_roster_container
        payment_due_at = None
        if not shift.is_roster_container:
            rows = accepted_terms.get('occurrences') or []
            if not rows and shift.slots.exists():
                return Response({'detail': 'This offer has no open occurrences.'}, status=status.HTTP_409_CONFLICT)
            try:
                accepted_terms['booking_occurrence_ids'] = [f"{row['slot_id']}:{row['date']}" for row in rows]
                payment_due_at = dated_posted_payment_deadline(
                    shift, accepted_terms, terms_accepted_at or timezone.now(),
                )
            except (KeyError, TypeError, ValueError, OverflowError):
                return Response({'detail': 'The agreed start time is unavailable. Review the offer again.'},
                                status=status.HTTP_409_CONFLICT)

        with transaction.atomic():
            notify_worker_credentials(shift, request.user, credentials)
            offer.payment_preference_snapshot = accepted_terms.get("payment_preference", "")
            offer.settlement_channel = accepted_terms.get("settlement_channel", "")
            offer.engagement_kind = accepted_terms.get("engagement_kind", "")
            offer.engagement_terms_snapshot = accepted_terms
            offer.engagement_terms_accepted_at = terms_accepted_at
            if accepted_terms.get('requirements_version') is not None and engagement_terms.get('acceptance_required'):
                from shifts.offer_requirements import acknowledge_requirements
                acknowledge_requirements(offer, request.user, accepted_terms['requirements_version'])
            ensure_worker_booking_available(offer, posted_intent_only=not shift.is_roster_container)
            offer.save(update_fields=[
                "payment_preference_snapshot",
                "settlement_channel",
                "engagement_kind",
                "engagement_terms_snapshot",
                "engagement_terms_accepted_at",
                "updated_at",
            ])

            if requires_manager_confirmation:
                offer.status = ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT
                if shift.is_roster_container:
                    offer.pay_by_at = offer_payment_deadline(offer, now)
                else:
                    deadline = posted_offer_deadline(shift, now, slot_id=offer.slot_id,
                        work_date=offer.offered_slot_date, start_time=offer.offered_start_time)
                    offer.pay_by_at = min(deadline, offer.expires_at or deadline)
                    offer.payment_due_at = payment_due_at
                offer.save(update_fields=['status', 'pay_by_at', 'payment_due_at', 'updated_at'])
                if not shift.is_roster_container:
                    from shifts.notifications import shift_manager_recipients
                    from shifts.events import publish_active_shift_alert

                    publish_active_shift_alert(
                        event_key=f'offer:{offer.pk}:accepted', kind='acceptance_awaiting_payment',
                        users=shift_manager_recipients(shift), shift=shift,
                    )
                if shift.payment_status != 'PENDING':
                    shift.payment_status = 'PENDING'
                    shift.save(update_fields=['payment_status'])
            else:
                if shift.payment_status != 'PAID':
                    shift.payment_status = 'PAID'
                    shift.save(update_fields=['payment_status'])
                assignment_ids, assignment_rates = finalize_shift_offer(offer)
                if slot_obj:
                    ShiftOffer.objects.filter(
                        shift=shift,
                        slot=slot_obj,
                        status__in=[ShiftOffer.Status.PENDING, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT],
                    ).filter(offered_slot_date=offer.offered_slot_date).exclude(id=offer.id).update(status=ShiftOffer.Status.EXPIRED, updated_at=timezone.now())
                elif (shift.single_user_only or purchased_recruitment) and not (
                    purchased_recruitment and has_unfilled_recruitment_vacancy(shift)
                ):
                    ShiftOffer.objects.filter(
                        shift=shift,
                        slot__isnull=True,
                        status__in=[ShiftOffer.Status.PENDING, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT],
                    ).exclude(id=offer.id).update(status=ShiftOffer.Status.EXPIRED, updated_at=timezone.now())

        from shifts.agreements import record_booking_agreement
        record_booking_agreement(offer)

        def send_acceptance_notifications():
            from shifts.events import booking_catalogue_handles_delivery

            if (requires_manager_confirmation and not shift.is_roster_container
                    and booking_catalogue_handles_delivery()):
                return
            def enqueue_confirmation_email(**kwargs):
                def enqueue():
                    async_task('users.tasks.send_async_email', **kwargs)
                transaction.on_commit(enqueue, robust=True)

            if not requires_manager_confirmation:
                send_shift_payment_finalized_notifications(
                    shift=shift,
                    offers=[offer],
                    paid_by=self._resolve_owner_recipient(shift),
                    payment_method="free",
                )

            if offer.user and offer.user.email:
                ctx = build_shift_email_context(shift, user=offer.user, role=offer.user.role.lower())
                offer_details = build_offer_shift_details(shift, offer, recipient=offer.user)
                pharmacy_display = offer_details["pharmacy_name"]
                ctx.update(offer_details)
                ctx["shift_link"] = worker_offer_url(offer.user, shift, offer) if requires_manager_confirmation else active_shift_url_for_user(offer.user, shift)
                ctx["payment_required"] = requires_manager_confirmation
                ctx["rate"] = offer_details["slot_details"][0].get("rate") if offer_details["slot_details"] else ""
                worker_title = "Offer accepted - manager confirmation pending" if requires_manager_confirmation else "Shift confirmed"
                worker_body = (
                    f"Thanks for confirming. The manager must confirm this booking. {offer_details['shift_summary']}"
                    if requires_manager_confirmation
                    else f"You are confirmed for a shift at {pharmacy_display}. {offer_details['shift_summary']}"
                )
                notify_shift_users(
                    [offer.user],
                    shift=shift,
                    title=worker_title,
                    body=worker_body,
                    kind="shift_acceptance_awaiting_confirmation" if requires_manager_confirmation else "shift_confirmed",
                    payload={
                        "offer_id": offer.id,
                        "assignment_ids": assignment_ids,
                        "status": offer.status,
                        "payment_required": requires_manager_confirmation,
                        **offer_details,
                    },
                )
                enqueue_confirmation_email(
                    subject=(
                        f"Thanks for confirming your shift at {pharmacy_display} - manager confirmation pending"
                        if requires_manager_confirmation
                        else f"You've been accepted for a shift at {pharmacy_display}"
                    ),
                    recipient_list=[offer.user.email],
                    template_name="emails/shift_accept.html",
                    context=ctx,
                    text_template="emails/shift_accept.txt",
                    suppress_auto_notification=True,
                )

            owner_user = self._resolve_owner_recipient(shift)
            if owner_user and owner_user.email:
                pharmacy_display = shift.pharmacy.name
                if shift.post_anonymously:
                    suburb = shift.pharmacy.suburb
                    pharmacy_display = f"Shift in {suburb}" if suburb else "Anonymous Pharmacy"
                worker_name = offer.user.get_full_name() or offer.user.email
                worker_role_label = user_work_role_label(offer.user, "candidate")
                shift_date = self._first_offer_date(shift, offer)
                shift_link = active_shift_url_for_user(owner_user, shift)
                rate_label = self._format_rate_label(shift, assignment_rates=assignment_rates, offer=offer)
                offer_details = build_offer_shift_details(shift, offer)
                owner_ctx = {
                    "owner_name": owner_user.get_full_name() or owner_user.email,
                    "worker_name": worker_name,
                    "worker_role_label": worker_role_label,
                    "pharmacy_name": pharmacy_display,
                    "role_needed": shift.role_needed,
                    "shift_date": shift_date,
                    "shift_link": shift_link,
                    "rate": rate_label,
                    "billing_state": billing_state,
                    "payment_required": requires_manager_confirmation,
                    **offer_details,
                }
                notify_shift_users(
                    [owner_user],
                    shift=shift,
                    title=f"{worker_role_label} confirmed: {pharmacy_display}",
                    body=f"{worker_name} confirmed your shift offer." + (" Manager confirmation is required." if requires_manager_confirmation else ""),
                    kind="shift_worker_confirmed",
                    payload={
                        "offer_id": offer.id,
                        "status": offer.status,
                        "payment_required": requires_manager_confirmation,
                        "billing_state": billing_state,
                        **offer_details,
                    },
                )
                enqueue_confirmation_email(
                    subject=f"{worker_role_label} confirmed shift offer at {pharmacy_display}" + (" - Action Required" if requires_manager_confirmation else ""),
                    recipient_list=[owner_user.email],
                    template_name="emails/owner_worker_confirmed.html",
                    context=owner_ctx,
                    text_template="emails/owner_worker_confirmed.txt",
                    suppress_auto_notification=True,
                )

        transaction.on_commit(send_acceptance_notifications, robust=True)

        return Response({
            'detail': 'Offer accepted.',
            'assignment_ids': assignment_ids,
            'status': offer.status,
            'payment_status': shift.payment_status,
            'requires_payment': requires_manager_confirmation,
            'manager_confirmation_required': requires_manager_confirmation,
            'billing_state': billing_state,
        }, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path=r'booked-occurrences/(?P<assignment_id>[0-9]+)/propose-amendment')
    def propose_booking_amendment(self, request, pk=None, assignment_id=None):
        from shifts.booking_amendments import propose_amendment

        return Response(propose_amendment(
            offer=self.get_object(), actor=request.user, assignment_id=assignment_id, requested=request.data,
        ))

    @action(detail=True, methods=['post'], url_path=r'booked-occurrences/(?P<assignment_id>[0-9]+)/decide-amendment')
    def decide_booking_amendment(self, request, pk=None, assignment_id=None):
        from shifts.booking_amendments import decide_amendment

        return Response(decide_amendment(
            offer=self.get_object(), actor=request.user, assignment_id=assignment_id,
            version=request.data.get('version'), decision=request.data.get('decision'),
        ))

    @action(detail=True, methods=['post'], url_path='propose-reduced-dates')
    @transaction.atomic
    def propose_reduced_dates(self, request, pk=None):
        from shifts.reduced_dates import propose_reduced_dates

        offer = propose_reduced_dates(
            offer=self.get_object(), actor=request.user, occurrence_ids=request.data.get('occurrence_ids'),
        )
        return Response(self.get_serializer(offer).data)

    @action(detail=True, methods=['post'], url_path='decide-reduced-dates')
    @transaction.atomic
    def decide_reduced_dates(self, request, pk=None):
        from shifts.reduced_dates import decide_reduced_dates
        from rest_framework.exceptions import ValidationError

        decision = request.data.get('decision')
        if decision not in ('accept', 'decline'):
            raise ValidationError({'decision': 'Choose accept or decline.'})
        offer = decide_reduced_dates(
            offer=self.get_object(), worker=request.user, version=request.data.get('version'),
            accept=decision == 'accept', consent_data=request.data,
        )
        return Response(self.get_serializer(offer).data)

    @action(detail=True, methods=['post'], url_path='activate-payroll')
    def activate_payroll(self, request, pk=None):
        from shifts.engagement import (
            KIND_SHIFT_EMPLOYMENT,
            PAYMENT_TFN,
            SETTLEMENT_PAYROLL,
            validate_tfn_payroll_profile,
        )

        with transaction.atomic():
            offer = (
                ShiftOffer.objects
                .select_for_update(of=("self",))
                .select_related("shift__pharmacy", "user")
                .get(pk=pk)
            )
            shift = offer.shift
            if not user_can_manage_pharmacy(request.user, shift.pharmacy):
                return Response({'detail': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
            if not getattr(shift.pharmacy, "use_chemisttasker_payroll", False):
                return Response(
                    {'detail': 'ChemistTasker Payroll is not enabled for this pharmacy.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if (
                offer.payment_preference_snapshot != PAYMENT_TFN
                or offer.engagement_kind != KIND_SHIFT_EMPLOYMENT
            ):
                return Response(
                    {'detail': 'Only accepted external TFN employee shifts can be activated for payroll.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if offer.status not in {
                ShiftOffer.Status.ACCEPTED,
                ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
            }:
                return Response(
                    {'detail': 'Accept the shift offer before activating payroll.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            snapshot = offer.engagement_terms_snapshot or {}
            if snapshot.get('recruitment_terms'):
                return Response({'detail': 'Complete the permanent employment setup separately before using employee payroll.'},
                                status=status.HTTP_400_BAD_REQUEST)
            if snapshot.get("award_payroll_review_required"):
                return Response(
                    {
                        'detail': 'This shift needs Award/overtime review before ChemistTasker Payroll can process it.',
                        'reasons': snapshot.get("award_payroll_review_reasons") or [],
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            try:
                validate_tfn_payroll_profile(offer.user)
            except DjangoValidationError as exc:
                return Response(
                    getattr(exc, 'message_dict', {'detail': exc.messages}),
                    status=status.HTTP_400_BAD_REQUEST,
                )

            activated_at = offer.payroll_activated_at or timezone.now()
            offer_changed = offer.settlement_channel != SETTLEMENT_PAYROLL or offer.payroll_activated_at is None
            if offer_changed:
                offer.settlement_channel = SETTLEMENT_PAYROLL
                offer.payroll_activated_at = activated_at
                offer.save(update_fields=[
                    "settlement_channel",
                    "payroll_activated_at",
                    "updated_at",
                ])
            assignments = list(ShiftSlotAssignment.objects.filter(
                source_offer=offer,
                payment_preference_snapshot=PAYMENT_TFN,
                engagement_kind=KIND_SHIFT_EMPLOYMENT,
            ).select_related("slot").order_by("pk"))
            assignment_count = len(assignments)
            changed = [row for row in assignments if (
                row.settlement_channel != SETTLEMENT_PAYROLL or row.payroll_activated_at != activated_at
            )]
            if changed:
                # Settlement activation is not a published-roster edit. Keep the
                # bounded bulk write, then let workforce invalidate its projections.
                ShiftSlotAssignment.objects.filter(pk__in=[row.pk for row in changed]).update(
                    settlement_channel=SETTLEMENT_PAYROLL,
                    payroll_activated_at=activated_at,
                )
            if changed or offer_changed:
                try:
                    payroll_activated.send(
                        sender=ShiftOffer,
                        pharmacy_id=shift.pharmacy_id,
                        user_id=offer.user_id,
                        work_dates=activation_work_dates(offer, changed, include_pending=offer_changed),
                        assignment_ids=[row.pk for row in changed],
                    )
                except DjangoValidationError as exc:
                    if getattr(exc, "code", None) != "locked_payroll_period":
                        raise
                    # The workforce refusal happens inside this transaction;
                    # returning a conflict must roll back offer and assignment writes.
                    transaction.set_rollback(True)
                    return Response({
                        "code": exc.code,
                        "detail": exc.message,
                        "period_ids": exc.params["period_ids"],
                    }, status=status.HTTP_409_CONFLICT)

        return Response({
            'status': 'payroll_activated',
            'offer_id': offer.id,
            'assignment_count': assignment_count,
            'payroll_activated_at': activated_at.isoformat(),
        })

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def decline(self, request, pk=None):
        shift, offer = lock_offer_for_acceptance(self.get_object(), request.user)
        if offer.user_id != request.user.id:
            return Response({'detail': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
        if 'requirements_version' in request.data:
            from shifts.offer_requirements import requirement_decline
            if requirement_decline(offer, request.user, request.data['requirements_version']):
                return Response({'detail': 'Offer declined.'})
        pending = offer.status == ShiftOffer.Status.PENDING
        waiting = (offer.status == ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT and not shift.is_roster_container)
        if not pending and not waiting:
            return Response({'detail': 'This offer can no longer be declined.'}, status=status.HTTP_400_BAD_REQUEST)
        offer.status = ShiftOffer.Status.DECLINED
        offer.save(update_fields=['status', 'updated_at'])
        if waiting:
            from shifts.reduced_dates import update_shift_after_offer_withdrawal

            update_shift_after_offer_withdrawal(shift)
        from shifts.events import booking_catalogue_handles_delivery
        from shifts.notifications import shift_manager_recipients
        from shifts.events import publish_active_shift_alert
        publish_active_shift_alert(
            event_key=f'offer:{offer.pk}:declined', kind='offer_declined',
            users=shift_manager_recipients(offer.shift), shift=offer.shift,
        )

        if booking_catalogue_handles_delivery():
            return Response({'detail': 'Offer declined.'})
        pharmacy_display = shift.pharmacy.name
        if getattr(shift, "post_anonymously", False):
            suburb = getattr(shift.pharmacy, "suburb", None)
            pharmacy_display = f"Shift in {suburb}" if suburb else "Anonymous Pharmacy"

        owner_user = self._resolve_owner_recipient(shift)
        if owner_user and owner_user.email:
            worker_name = offer.user.get_full_name() or offer.user.email
            worker_role_label = user_work_role_label(offer.user, "candidate")
            shift_date = self._first_offer_date(shift, offer)
            shift_link = build_roster_email_link(owner_user, shift.pharmacy)
            rate_label = self._format_rate_label(shift, offer=offer)
            owner_ctx = {
                "owner_name": owner_user.get_full_name() or owner_user.email,
                "worker_name": worker_name,
                "worker_role_label": worker_role_label,
                "pharmacy_name": pharmacy_display,
                "role_needed": shift.role_needed,
                "shift_date": shift_date,
                "shift_link": shift_link,
                "rate": rate_label,
            }
            notify_shift_users(
                [owner_user],
                shift=shift,
                title=f"{worker_role_label} rejected: {pharmacy_display}",
                body=f"{worker_name} rejected your shift offer.",
                kind="shift_worker_rejected",
                payload={"offer_id": offer.id, "status": "DECLINED"},
            )
            async_task(
                'users.tasks.send_async_email',
                subject=f"{worker_role_label} rejected shift offer at {pharmacy_display}",
                recipient_list=[owner_user.email],
                template_name="emails/owner_worker_rejected.html",
                context=owner_ctx,
                text_template="emails/owner_worker_rejected.txt",
                suppress_auto_notification=True,
            )
        return Response({'detail': 'Offer declined.'}, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def withdraw(self, request, pk=None):
        from shifts.offer_withdrawals import withdraw_posted_offer, withdrawal_summary

        # Management capability is independent of the actor's worker persona.
        offer = get_object_or_404(ShiftOffer.objects.filter(
            shift__pharmacy__in=managed_pharmacies_for(request.user),
        ), pk=pk)
        row = withdraw_posted_offer(offer=offer, actor=request.user, reason=request.data.get('reason'))
        response = Response({'detail': 'Offer withdrawn.', 'withdrawal': withdrawal_summary(row)})
        response['Cache-Control'] = 'private, no-store'
        return response
