"""Putting a worker on a shift: sending a candidate a time-bound shift offer, and rostering direct pharmacy staff.

Refusals raise `ShiftActionRefused`, whose response body and status are those the views used to build by hand.
"""
from datetime import date
from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone

from users.task_dispatch import async_task
from memberships.models import Membership, PHARMACY_STAFF_EMPLOYMENT_TYPES
from organizations.chains import active_owner_chain_peer_pharmacy_ids
from shifts.access import ShiftActionRefused, _user_can_perform_shift_role, staff_membership_can_claim_role
from shifts.emails import build_offer_shift_details, build_shift_offer_context
from shifts.engagement import (
    direct_pharmacy_staff_membership, keep_accepted_terms, open_posted_occurrences, staff_assignment_defaults,
)
from shifts.models import Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment
from shifts.payment_deadlines import dated_offer_start_has_passed, posted_offer_deadline
from shifts.notifications import notify_shift_users, notify_worker_credentials
from shifts.booking import lock_booking_participants, require_current_booking_manager
from shifts.private_blocks import require_new_work_allowed

OFFER_EXPIRY_HOURS = 48


def _worker_in_shift_group(worker, shift):
    if shift.visibility not in ('OWNER_CHAIN', 'REGION', 'ORG_CHAIN'):
        return False
    pharmacy = shift.pharmacy
    staff = Membership.objects.filter(
        user=worker, is_active=True, status=Membership.Status.ACCEPTED,
        employment_type__in=PHARMACY_STAFF_EMPLOYMENT_TYPES,
    )
    if shift.visibility == 'OWNER_CHAIN':
        return staff.filter(pharmacy_id__in=active_owner_chain_peer_pharmacy_ids(pharmacy)).exists()
    if shift.visibility == 'REGION':
        from organizations.regional_escalation import regional_member_q
        return Shift.objects.filter(regional_member_q(staff.values('pharmacy_id')), pk=shift.pk).exists()
    return pharmacy.organization_id is not None and staff.filter(
        pharmacy__organization_id=pharmacy.organization_id,
    ).exists()


def lock_shift_offer_credentials(worker, shift, *, manager=False, schedule_recheck=True):
    from onboarding.verification.state import lock_ahpra_profiles

    lock_ahpra_profiles([worker])
    return check_shift_offer_credentials(worker, shift, manager=manager, schedule_recheck=schedule_recheck)


def check_shift_offer_credentials(worker, shift, *, manager=False, schedule_recheck=True):
    from onboarding.verification.state import check_public_ahpra

    return check_public_ahpra(
        worker, shift, manager=manager, schedule_recheck=schedule_recheck,
        allow_group_booking=_worker_in_shift_group(worker, shift),
    )


def has_group_pharmacist_registration_gate(shift):
    from onboarding.verification.state import GROUP_BOOKING_TIERS

    return (settings.AHPRA_ENFORCEMENT_ENABLED and not shift.is_roster_container
            and shift.visibility in GROUP_BOOKING_TIERS and shift.role_needed == 'PHARMACIST')


def require_new_group_booking_registration(worker, shift, *, manager=False):
    """Keep the group offer warning, but stop a new non-direct pharmacist booking."""
    from onboarding.verification.state import ahpra_profile, ahpra_state

    if worker.role != 'PHARMACIST' or not has_group_pharmacist_registration_gate(shift):
        return
    if direct_pharmacy_staff_membership(user=worker, pharmacy=shift.pharmacy) or not _worker_in_shift_group(worker, shift):
        return
    state = ahpra_state(ahpra_profile(worker))
    # The broader warning state also includes surrender; only the two expressly
    # confirmed register statuses stop a new group booking.
    if state['state'] != 'suspended' or (state['registration_status'] or '').casefold() not in {'suspended', 'cancelled'}:
        return
    if manager:
        raise ShiftActionRefused({
            'code': 'candidate_ahpra_ineligible', 'detail': "This worker can't be booked right now.",
        }, 403)
    raise ShiftActionRefused({
        'code': 'ahpra_suspended',
        'detail': 'Your AHPRA registration prevents accepting posted work at another pharmacy.',
    }, 403)


def lock_public_shift_for_manager(*, actor, shift_id):
    """Lock a public posted shift in the caller's transaction, before resolving a candidate."""
    from organizations.access import user_can_manage_pharmacy
    from rest_framework.exceptions import PermissionDenied

    shift = Shift.objects.select_for_update().filter(
        pk=shift_id, is_roster_container=False, visibility='PLATFORM',
        dedicated_user__isnull=True, public_hidden_at__isnull=True,
    ).first()
    if not shift or not user_can_manage_pharmacy(actor, shift.pharmacy):
        raise PermissionDenied('Choose a public shift at a pharmacy you manage.')
    return shift


@transaction.atomic
def offer_shift(*, shift, candidate, slot_id, slot_date=None, actor=None):
    """Offer the shift (or one slot) to a candidate, who must confirm before any assignment exists. A pending offer
    is refreshed instead of duplicated; an expired one is closed first. Returns the response body."""
    from onboarding.verification.state import GROUP_BOOKING_TIERS

    original_visibility = shift.visibility
    shift = Shift.objects.select_for_update().get(pk=shift.pk)
    if original_visibility in GROUP_BOOKING_TIERS and shift.visibility not in GROUP_BOOKING_TIERS:
        raise ShiftActionRefused('The shift audience changed. Refresh before sending this offer.', 409)
    credentials = lock_shift_offer_credentials(candidate, shift, manager=True)
    lock_booking_participants(shift, [candidate.pk, getattr(actor, 'pk', None)])
    if actor is not None:
        require_current_booking_manager(shift, actor)
    require_new_work_allowed(shift, candidate)
    from billing.recruitment_policy import is_slotless_recruitment
    multi_slot = not shift.single_user_only and not is_slotless_recruitment(shift)
    if not _user_can_perform_shift_role(candidate, shift.role_needed):
        raise ShiftActionRefused('The candidate role does not cover this shift.')
    # For multi-slot shifts, auto-pick when possible (prefer unassigned)
    if multi_slot and slot_id is None:
        slots_qs = shift.slots.all()
        if slots_qs.count() == 1:
            slot_id = slots_qs.first().id
        else:
            unassigned_ids = [
                s.id for s in slots_qs
                if not ShiftSlotAssignment.objects.filter(cover_released_at__isnull=True).filter(slot=s).exists()
            ]
            if len(unassigned_ids) == 1:
                slot_id = unassigned_ids[0]
            elif unassigned_ids:
                slot_id = unassigned_ids[0]

    # For multi-slot shifts, prefer an explicit slot_id; if still None after auto-pick, raise.
    if multi_slot and slot_id is None:
        raise ShiftActionRefused('slot_id is required for multi-slot shifts.')

    slot_obj = None
    if multi_slot and slot_id is not None:
        slot_obj = get_object_or_404(shift.slots, pk=slot_id)
        if slot_date is not None:
            from shifts.pricing import expand_shift_slots

            if not any(row['slot'].pk == slot_obj.pk and row['date'] == slot_date for row in expand_shift_slots(shift)):
                raise ShiftActionRefused('The selected shift date is unavailable.')
        if slot_locked_for_shift_offer(shift=shift, slot=slot_obj, slot_date=slot_date):
            raise ShiftActionRefused('This slot is already locked or awaiting payment.')
    elif shift.single_user_only:
        if shift.is_roster_container:
            locked_slot = next(
                (slot for slot in shift.slots.all() if slot_locked_for_shift_offer(shift=shift, slot=slot)),
                None,
            )
            if locked_slot:
                raise ShiftActionRefused('This shift is already locked or awaiting payment.')
        elif shift.slots.exists():
            from shifts.pricing import expand_shift_slots

            if not open_posted_occurrences(shift, expand_shift_slots(shift)):
                raise ShiftActionRefused('This shift is already locked or awaiting payment.')

    now = timezone.now()
    offered_slot_date = (slot_date or slot_obj.date) if slot_obj else None
    offered_start_time = slot_obj.start_time if slot_obj else None
    if slot_obj is not None and dated_offer_start_has_passed(
        shift, now, work_date=offered_slot_date, start_time=offered_start_time,
    ):
        raise ShiftActionRefused('The selected shift date has already started.')
    existing_offers = ShiftOffer.objects.filter(
        shift=shift, user=candidate, slot=slot_obj, status=ShiftOffer.Status.PENDING,
    )
    if slot_obj is not None and not shift.is_roster_container:
        occurrence = Q(offered_slot_date=offered_slot_date)
        if offered_slot_date == slot_obj.date:
            # Legacy unscoped rows only belong to the base slot occurrence.
            occurrence |= Q(offered_slot_date__isnull=True)
        existing_offers = existing_offers.filter(occurrence)
    elif slot_date is not None and slot_obj is not None:
        existing_offers = existing_offers.filter(offered_slot_date=slot_date)
    existing_offer = existing_offers.first()
    if existing_offer and existing_offer.expires_at and existing_offer.expires_at <= now:
        existing_offer.status = ShiftOffer.Status.EXPIRED
        existing_offer.save(update_fields=["status", "updated_at"])
        from shifts.events import publish_offer_expired
        publish_offer_expired(existing_offer)
        existing_offer = None

    offered_end_time = slot_obj.end_time if slot_obj else None
    offered_rate = slot_obj.rate if slot_obj else (shift.fixed_rate or shift.max_hourly_rate or shift.min_hourly_rate)
    from shifts.commercial_rates import validate_commercial_rate
    validate_commercial_rate(offered_rate, shift=shift, field='offered_rate')
    if shift.single_user_only and offered_rate is None:
        for posted_slot in shift.slots.all():
            validate_commercial_rate(posted_slot.rate, shift=shift, field='offered_rate')

    notify_worker_credentials(shift, candidate, credentials)
    credential_response = {'worker_credentials': credentials} if credentials is not None else {}
    if existing_offer:
        existing_offer.offered_slot_date = offered_slot_date
        existing_offer.offered_start_time = offered_start_time
        existing_offer.offered_end_time = offered_end_time
        existing_offer.offered_rate = offered_rate
        update_fields = ["offered_slot_date", "offered_start_time", "offered_end_time", "offered_rate", "updated_at"]
        if slot_obj is not None and not shift.is_roster_container:
            deadline = posted_offer_deadline(shift, now, slot_id=slot_obj.pk,
                                              work_date=offered_slot_date, start_time=offered_start_time)
            existing_offer.expires_at = min(existing_offer.expires_at or deadline, deadline)
            update_fields.append("expires_at")
        existing_offer.save(update_fields=update_fields)
        return {
            'status': 'Offer is already pending candidate confirmation.',
            'offer_id': existing_offer.id,
            'worker_confirmation_required': True,
            **credential_response,
        }
    else:
        offer = ShiftOffer.objects.create(
            shift=shift,
            slot=slot_obj,
            user=candidate,
            offered_slot_date=offered_slot_date,
            offered_start_time=offered_start_time,
            offered_end_time=offered_end_time,
            offered_rate=offered_rate,
            expires_at=posted_offer_deadline(shift, now, slot_id=slot_obj.pk if slot_obj else None,
                                              work_date=offered_slot_date, start_time=offered_start_time),
        )

    if candidate.email:
        ctx = build_shift_offer_context(shift, offer, recipient=candidate)
        offer_details = build_offer_shift_details(shift, offer, recipient=candidate)
        ctx.update(offer_details)
        notify_shift_users(
            [candidate],
            shift=shift,
            title="Shift offer received",
            body=f"You have received a shift offer. Please confirm to lock it in. {offer_details['shift_summary']}",
            kind="shift_offer_received",
            payload={"offer_id": offer.id, **offer_details},
            deliver_on_commit=True,
        )

        def enqueue_offer_email(recipient_email=candidate.email, context=ctx):
            async_task(
                'users.tasks.send_async_email',
                subject="You have a new shift offer",
                recipient_list=[recipient_email],
                template_name="emails/shift_offer.html",
                context=context,
                text_template="emails/shift_offer.txt",
                suppress_auto_notification=True,
            )

        transaction.on_commit(enqueue_offer_email, robust=True)

    return {
        'status': f'Offer sent to {candidate.get_full_name() or candidate.email}.',
        'offer_id': offer.id,
        **credential_response,
    }


def roster_direct_staff(*, shift, candidate, assignments):
    """Roster a direct full-time, part-time or casual member onto the given {slot_id, slot_date} entries; entries
    missing either are skipped. Returns the response body."""
    membership = Membership.objects.filter(
        user=candidate,
        pharmacy=shift.pharmacy,
        is_active=True,
    ).first()

    if not membership or membership.employment_type not in PHARMACY_STAFF_EMPLOYMENT_TYPES:
        raise ShiftActionRefused(
            "Only direct full-time, part-time or casual pharmacy staff can be rostered here. "
            "Locum, Shift Hero and external workers must accept a shift offer."
        )

    if not _user_can_perform_shift_role(candidate, shift.role_needed) or not staff_membership_can_claim_role(membership, shift.role_needed):
        raise ShiftActionRefused('The candidate role does not cover this shift.')

    assignment_ids = []

    # A submitted roster operation is one user action. If any requested slot is
    # invalid or belongs to a published roster week, do not leave earlier slots
    # from the same request persisted.
    with transaction.atomic():
        # Match offer finalization's Shift -> Slot order; an insert's deferred Shift FK otherwise deadlocks.
        shift = get_object_or_404(Shift.objects.select_for_update(), pk=shift.pk)
        for entry in assignments:
            slot_id = entry.get('slot_id')
            slot_date = entry.get('slot_date')

            if not slot_id or not slot_date:
                continue  # Preserve the historical skip semantics for incomplete entries.

            slot = get_object_or_404(shift.slots, pk=slot_id)
            try:
                slot_date = date.fromisoformat(str(slot_date))
            except ValueError:
                raise ShiftActionRefused('Invalid slot_date format, use YYYY-MM-DD')

            if shift.visibility == 'PLATFORM' and not shift.is_roster_container:
                # An approved attendance backfill records work already performed.
                # Re-saving that exact existing worker/occurrence is not a new
                # public booking. Never allow a new row or a different worker
                # through this exception (owner decision 70).
                if not ShiftSlotAssignment.objects.filter(cover_released_at__isnull=True).filter(
                    shift=shift, slot=slot, slot_date=slot_date, user=candidate,
                    source_offer__isnull=True, provisional_backfills__status='APPROVED',
                ).exists():
                    raise ShiftActionRefused('Send a public shift offer so the worker can agree before you confirm.')
            try:
                guard_roster_assignment(shift=shift, slot=slot, slot_date=slot_date, candidate=candidate)
                from shifts.events import roster_assignment_admission
                current = ShiftSlotAssignment.objects.filter(
                    slot=slot, slot_date=slot_date, cover_released_at__isnull=True,
                ).first()
                if current is None or current.user_id != candidate.pk:
                    roster_assignment_admission.send(
                        sender=ShiftSlotAssignment, worker=candidate, pharmacy=shift.pharmacy,
                        work_date=slot_date, start_time=slot.start_time, end_time=slot.end_time,
                        role=shift.role_needed, exclude_assignment_id=current.pk if current else None,
                    )
                assignment_defaults = staff_assignment_defaults(
                    user=candidate,
                    pharmacy=shift.pharmacy,
                    work_date=slot_date,
                )
                # The published-roster guard on save refuses changes to a published roster week.
                assn, _ = ShiftSlotAssignment.objects.update_or_create(
                    cover_released_at__isnull=True,
                    slot=slot,
                    slot_date=slot_date,
                    defaults=keep_accepted_terms({
                        "shift": shift,
                        "user": candidate,
                        "unit_rate": Decimal('0.00'),
                        "rate_reason": {"source": "Rostered manual assign"},
                        "is_rostered": True,
                        **assignment_defaults,
                    }, slot=slot, slot_date=slot_date),
                )
            except DjangoValidationError as exc:
                raise ShiftActionRefused(getattr(exc, "message_dict", {"detail": exc.messages}))
            assignment_ids.append(assn.id)

    if assignment_ids:
        notify_shift_users(
            [candidate],
            shift=shift,
            title="Shift assigned",
            body=f"You have been assigned {len(assignment_ids)} slot(s) at {shift.pharmacy.name}.",
            kind="shift_assigned",
            payload={
                "assignment_ids": assignment_ids,
            },
        )

    return {
        "detail": f"{len(assignment_ids)} slot(s) rostered for {candidate.get_full_name()}",
        "assignment_ids": assignment_ids
    }


def guard_roster_assignment(*, shift, slot, slot_date, candidate=None):
    """Call inside the assignment transaction; share the slot lock with offer finalization.
    Offer-booked or payment-pending occurrences are never changed, not even for their own worker; with a candidate,
    another worker's rostered occurrence is refused too (only the candidate's own may be re-saved or moved)."""
    ShiftSlot.objects.select_for_update().get(pk=slot.pk)
    held = ShiftSlotAssignment.objects.filter(cover_released_at__isnull=True).filter(slot=slot, slot_date=slot_date)
    held = held.filter(source_offer__isnull=False) if candidate is None else held.exclude(user=candidate, source_offer__isnull=True)
    pending = ShiftOffer.objects.filter(
        Q(slot=slot) | Q(slot__isnull=True), Q(offered_slot_date=slot_date) | Q(offered_slot_date__isnull=True),
        shift=shift, status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
    )
    if held.exists() or pending.exists():
        raise DjangoValidationError('This shift occurrence is already assigned or awaiting payment.')


def slot_locked_for_shift_offer(*, shift, slot, slot_date=None, ignore_user=None, include_pending=False):
    if not slot:
        return False
    target_date = slot_date or getattr(slot, "date", None)
    assignment_qs = ShiftSlotAssignment.objects.filter(cover_released_at__isnull=True).filter(shift=shift, slot=slot)
    if target_date:
        assignment_qs = assignment_qs.filter(
            Q(slot_date=target_date) | Q(slot_date__isnull=True, slot__date=target_date)
        )
    if assignment_qs.exists():
        return True
    pending_qs = ShiftOffer.objects.filter(
        Q(slot=slot) | Q(slot__isnull=True),
        shift=shift,
        status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
    )
    if not include_pending and not shift.is_roster_container:
        pending_qs = pending_qs.exclude(engagement_terms_snapshot__has_key='booking_occurrence_ids')
    if ignore_user is not None:
        ignore_user_id = getattr(ignore_user, "id", ignore_user)
        pending_qs = pending_qs.exclude(user_id=ignore_user_id)
    if target_date:
        pending_qs = pending_qs.filter(
            Q(offered_slot_date=target_date) | Q(offered_slot_date__isnull=True)
        )
    return pending_qs.exists()
@transaction.atomic
def offer_dedicated_shift(shift, dedicated_user):
    """A shift posted for one worker: offer them the whole shift (single-user or slotless) or each slot, and after
    commit send one offer e-mail with its notification."""
    from rest_framework.exceptions import ValidationError
    from shifts.pricing import expand_shift_slots

    shift = Shift.objects.select_for_update().get(pk=shift.pk)
    lock_booking_participants(shift, [dedicated_user.pk])
    require_new_work_allowed(shift, dedicated_user)
    from shifts.commercial_rates import validate_commercial_rate
    validate_commercial_rate(shift.fixed_rate, shift=shift, field='offered_rate')
    slots = list(shift.slots.all())
    for posted_slot in slots:
        validate_commercial_rate(posted_slot.rate, shift=shift, field='offered_rate')
    offers = []
    now = timezone.now()
    if slots and not shift.is_roster_container:
        # A whole-shift offer covers its actual dates; a per-slot offer still
        # targets exactly the base occurrence. A recurrence anchor is not a date
        # to check when that weekday was not selected.
        if any(
            dated_offer_start_has_passed(shift, now, work_date=row['date'], start_time=row['start_time'])
            for row in expand_shift_slots(shift)
            if shift.single_user_only or row['date'] == row['slot'].date
        ):
            raise ValidationError({'slots': ['A selected shift date has already started. Review the dates and times.']})
    if shift.single_user_only or not slots:
        offers.append(ShiftOffer.objects.create(
            shift=shift,
            slot=None,
            user=dedicated_user,
            offered_slot_date=None,
            offered_start_time=None,
            offered_end_time=None,
            offered_rate=shift.fixed_rate or shift.max_hourly_rate or shift.min_hourly_rate,
            expires_at=posted_offer_deadline(shift, now),
        ))
    else:
        for slot in slots:
            offers.append(ShiftOffer.objects.create(
                shift=shift,
                slot=slot,
                user=dedicated_user,
                offered_slot_date=slot.date,
                offered_start_time=slot.start_time,
                offered_end_time=slot.end_time,
                offered_rate=slot.rate,
                expires_at=posted_offer_deadline(shift, now, slot_id=slot.pk, work_date=slot.date),
            ))

    if offers and dedicated_user.email:
        offer_for_email = offers[0]
        ctx = build_shift_offer_context(
            shift,
            offer_for_email,
            recipient=dedicated_user,
            ignore_slot_filter=True,
        )
        offer_details = build_offer_shift_details(shift, offer_for_email, recipient=dedicated_user)
        ctx.update(offer_details)
        notify_shift_users(
            [dedicated_user],
            shift=shift,
            title="Shift offer received",
            body=f"You have received a shift offer. Please confirm to lock it in. {offer_details['shift_summary']}",
            kind="shift_offer_received",
            payload={"offer_id": offer_for_email.id, **offer_details},
            deliver_on_commit=True,
        )

        def enqueue_offer_email(recipient_email=dedicated_user.email, context=ctx):
            async_task(
                'users.tasks.send_async_email',
                subject="You have a new shift offer",
                recipient_list=[recipient_email],
                template_name="emails/shift_offer.html",
                context=context,
                text_template="emails/shift_offer.txt",
                suppress_auto_notification=True,
            )

        transaction.on_commit(enqueue_offer_email, robust=True)

