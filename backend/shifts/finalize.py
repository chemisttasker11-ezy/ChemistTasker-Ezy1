"""Finalising an accepted shift offer: assignments, rates and notifications."""
from shifts.pricing import expand_shift_slots, get_locked_rate_for_slot
from shifts.pharmacy_changes import booking_site
from shifts.models import Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment
from datetime import datetime, timedelta
from decimal import Decimal
from django.db import OperationalError, transaction
from django.db.models import Q
from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from organizations.timezone import get_pharmacy_timezone
from shifts.access import ShiftActionRefused, _user_can_perform_shift_role
from shifts.assignment import check_shift_offer_credentials
from shifts.booking import ensure_worker_booking_available, lock_booking_profiles, lock_booking_participants, validate_posted_booking_credentials
from shifts.engagement import KIND_STAFF_EMPLOYMENT, staff_assignment_defaults, shift_engagement_terms_version
from shifts.events import before_fulfillment, publish_booking_alert, publish_active_shift_alert, local_path
from shifts.notifications import notify_worker_credentials
from shifts.occurrences import accepted_occurrence_pairs, accepted_occurrences, uses_posted_booking_policy


class BookingRosterBusy(ValidationError):
    default_detail = {'detail': 'The roster is being edited. Try confirming this booking again.'}


def offer_occurrence_key(offer):
    return offer.slot_id, offer.offered_slot_date


def publish_filled_application_alerts(shift, expanded, booked):
    """Tell applicants without offers only when their entire remaining scope is filled.

    Interest is shift- or slot-scoped, not date-scoped. A partial booking must
    not tell someone that their still-open dates have been filled. The interest
    row provides a stable key across retries and allows a genuinely new application.
    """
    from shifts.emails import worker_interests_url
    from shifts.models import ShiftInterest

    zone = get_pharmacy_timezone(shift.pharmacy)
    now = timezone.now()
    future = {(row['slot'].pk, row['date']) for row in expanded
              if datetime.combine(row['date'], row['start_time'], zone) > now}
    if not future and expanded:
        return
    # Someone with an offer receives the offer lifecycle, not a second alert
    # for the same application. Never put the winner or pharmacy in the alert.
    offered_users = shift.offers.values_list('user_id', flat=True)
    interests = ShiftInterest.objects.filter(
        shift=shift, user__is_active=True,
    ).exclude(user_id__in=offered_users).select_related('user').order_by('pk')
    for interest in interests:
        relevant = future if interest.slot_id is None else {
            pair for pair in future if pair[0] == interest.slot_id
        }
        if (relevant and relevant <= booked) or (not expanded and interest.slot_id is None):
            publish_booking_alert(
                event_key=f'application:{interest.pk}:not-selected',
                kind='application_not_selected', recipient_ids=[interest.user_id],
                action_url=local_path(worker_interests_url(interest.user)),
            )


def expire_competing_offers(shift, offers):
    selected_ids = [offer.pk for offer in offers]
    if not shift.is_roster_container and offers:
        booked = {(slot_id, day or slot_date) for slot_id, day, slot_date in
                  shift.slot_assignments.filter(cover_released_at__isnull=True).values_list('slot_id', 'slot_date', 'slot__date')}
        expanded = expand_shift_slots(shift)
        if not expanded and shift.employment_type in ('FULL_TIME', 'PART_TIME'):
            from billing.recruitment_entitlements import has_unfilled_recruitment_vacancy
            if has_unfilled_recruitment_vacancy(shift):
                return  # Keep the remaining paid vacancies and candidate choices open.
        for competitor in shift.offers.filter(status__in=[
            ShiftOffer.Status.PENDING, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
        ]).exclude(pk__in=selected_ids):
            selected = set((row['slot'].pk, row['date']) for row in accepted_occurrences(competitor, expanded))
            if (not selected and not expanded) or (selected and selected <= booked):
                competitor.status = ShiftOffer.Status.EXPIRED
                competitor.save(update_fields=['status', 'updated_at'])
                from shifts.emails import worker_offer_url
                publish_booking_alert(
                    event_key=f'offer:{competitor.pk}:displaced', kind='competing_offer_displaced',
                    recipient_ids=[competitor.user_id],
                    action_url=local_path(worker_offer_url(competitor.user, shift, competitor)),
                )
        publish_filled_application_alerts(shift, expanded, booked)
        return
    for offer in offers:
        slot_id, slot_date = offer_occurrence_key(offer)
        if slot_id:
            ShiftOffer.objects.filter(
                shift=shift, slot_id=slot_id, offered_slot_date=slot_date,
                status__in=[ShiftOffer.Status.PENDING, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT],
            ).exclude(pk__in=selected_ids).update(status=ShiftOffer.Status.EXPIRED, updated_at=timezone.now())


def _accepted_offer_rate_for_occurrence(offer, slot_id, slot_date):
    snapshot = getattr(offer, "engagement_terms_snapshot", None) or {}
    for occurrence in snapshot.get("occurrences") or []:
        if str(occurrence.get("slot_id") or "") != str(slot_id or ""):
            continue
        if str(occurrence.get("date") or "") != str(slot_date):
            continue
        value = occurrence.get("agreed_rate")
        if value not in (None, ""):
            return Decimal(str(value))
    return None


def _lock_roster_revisions(shift, occurrences):
    # Assignment saves update these weeks. Roster edits lock their week before their workers.
    weeks = {row['date'] - timedelta(days=row['date'].weekday()) for row in occurrences}
    try:
        list(shift.pharmacy.roster_periods.select_for_update(nowait=True).filter(
            week_start__in=weeks,
        ).order_by('pk').values_list('pk', flat=True))
    except OperationalError as exc:
        cause = exc.__cause__
        if (getattr(cause, 'sqlstate', None) or getattr(cause, 'pgcode', None)) != '55P03':
            raise
        raise BookingRosterBusy() from exc


def _check_fulfillment_credentials(offer, occurrences):
    try:
        credentials = check_shift_offer_credentials(offer.user, offer.shift, manager=True, schedule_recheck=False)
    except ShiftActionRefused as exc:
        # Paid fulfillment reconciles a refused booking through its existing validation path.
        raise ValidationError(exc.detail) from exc
    notify_worker_credentials(offer.shift, offer.user, credentials)
    validate_posted_booking_credentials(offer, occurrences)


def finalize_shift_offer(offer: ShiftOffer, *, checkout_id=None, payment_completed_at=None,
                         manager_cancellation_acknowledgement=None):
    """
    Finalize a worker-confirmed offer by creating slot assignments exactly once.
    Safe to call multiple times (idempotent for already assigned slots).
    """
    assignment_ids = []
    assignment_rates = []

    with transaction.atomic():
        shift = Shift.objects.select_for_update().get(pk=offer.shift_id)
        if shift.withdrawn_at is not None:
            raise ValidationError({'code': 'booking_selection_unavailable', 'detail': 'This post was withdrawn.'})
        worker_id = offer.user_id
        lock_booking_profiles([offer.user])
        offer.refresh_from_db(from_queryset=ShiftOffer.objects.select_for_update(of=("self",)))
        if offer.shift_id != shift.pk or offer.user_id != worker_id:
            raise ValidationError({'detail': 'The selected offer changed. Refresh before fulfillment.'})
        if manager_cancellation_acknowledgement:
            policy = (offer.engagement_terms_snapshot or {}).get('cancellation_policy') or {}
            if policy.get('version') != manager_cancellation_acknowledgement['policy_version']:
                raise ValidationError({'code': 'checkout_selection_changed',
                                       'detail': 'The accepted cancellation policy changed before booking.'})
        if not shift.single_user_only and not offer.slot_id:
            from billing.recruitment_policy import is_slotless_recruitment
            if not is_slotless_recruitment(shift):
                raise ValidationError({"detail": "Offer is missing slot selection."})

        lock_booking_participants(shift, [offer.user_id])
        list(ShiftSlot.objects.select_for_update().filter(shift=shift).order_by('pk'))
        before_fulfillment.send(
            sender=ShiftOffer, offer=offer, checkout_id=checkout_id, payment_completed_at=payment_completed_at,
        )
        occurrences = list(accepted_occurrences(offer, expand_shift_slots(shift)))
        accepted_pairs = accepted_occurrence_pairs(offer)
        matched_pairs = {(str(row['slot'].pk), str(row['date'])) for row in occurrences}
        if (accepted_pairs and accepted_pairs != matched_pairs) or (shift.slots.exists() and not matched_pairs):
            raise ValidationError({'detail': 'The accepted shift occurrences are no longer available.'})

        if not shift.is_roster_container and not occurrences:
            recruitment_capacity = None
            if shift.employment_type in ('FULL_TIME', 'PART_TIME'):
                from billing.recruitment_entitlements import require_slotless_recruitment_capacity
                recruitment_capacity = require_slotless_recruitment_capacity(shift, offer)
            if recruitment_capacity is None and shift.offers.filter(
                status=ShiftOffer.Status.ACCEPTED,
            ).exclude(pk=offer.pk).exists():
                raise ValidationError({'code': 'booking_selection_unavailable', 'detail': 'This shift is already booked.'})

        new_occurrences = []
        for entry in occurrences:
            existing = ShiftSlotAssignment.objects.filter(cover_released_at__isnull=True).filter(slot=entry['slot']).filter(
                Q(slot_date=entry['date']) | Q(slot_date__isnull=True, slot__date=entry['date']),
            ).first()
            if existing and existing.source_offer_id != offer.pk:
                raise ValidationError({'code': 'booking_selection_unavailable',
                                       'detail': 'This shift occurrence is already assigned.'})
            if not existing:
                new_occurrences.append(entry)
        if not shift.is_roster_container and (offer.engagement_terms_snapshot or {}).get('booking_occurrence_ids'):
            zone = get_pharmacy_timezone(shift.pharmacy)
            if any(datetime.combine(row['date'], offer.offered_start_time or row['start_time'], zone)
                   <= (payment_completed_at or timezone.now()) for row in new_occurrences):
                raise ValidationError({'code': 'payment_deadline_passed', 'detail': 'The selected work has started.'})
        if new_occurrences or (not occurrences and offer.status != ShiftOffer.Status.ACCEPTED):
            _check_fulfillment_credentials(offer, new_occurrences)
        ensure_worker_booking_available(offer, new_occurrences)
        if new_occurrences:
            _lock_roster_revisions(shift, new_occurrences)

        for entry in new_occurrences:
            slot, slot_date = entry['slot'], entry['date']
            staff_defaults = {}
            if offer.engagement_kind == KIND_STAFF_EMPLOYMENT:
                staff_defaults = staff_assignment_defaults(
                    user=offer.user, pharmacy=shift.pharmacy, work_date=slot_date,
                )
            rate, reason = get_locked_rate_for_slot(
                shift=shift,
                slot=slot,
                user=offer.user,
                override_date=slot_date,
                staff_terms=staff_defaults.get('engagement_terms_snapshot'),
            )
            accepted_terms_rate = _accepted_offer_rate_for_occurrence(
                offer,
                slot.id,
                slot_date,
            )
            if not staff_defaults and accepted_terms_rate is not None:
                rate = accepted_terms_rate
                reason = {
                    "type": "AcceptedTerms",
                    "source": "AcceptedShiftTerms",
                    "offer_id": offer.id,
                    "settlement_channel": offer.settlement_channel,
                }
            elif not staff_defaults and getattr(offer, "offered_rate", None) is not None:
                rate = Decimal(str(offer.offered_rate))
                reason = {
                    "type": "Offer",
                    "source": "ShiftOffer",
                    "offer_id": offer.id,
                }

            if 'error' in reason:
                raise ValidationError({
                    'code': 'booking_rate_unavailable',
                    'detail': 'The booking rate could not be determined. Review the shift or employment rates.',
                })

            if not staff_defaults:
                from shifts.commercial_rates import validate_commercial_rate
                validate_commercial_rate(rate, shift=shift, required=True, reason=reason)

            try:
                assn = ShiftSlotAssignment.objects.create(
                    shift=shift,
                    slot=slot,
                    slot_date=slot_date,
                    user=offer.user,
                    unit_rate=rate,
                    rate_reason=reason,
                    is_rostered=True,
                    payment_preference_snapshot=staff_defaults.get('payment_preference_snapshot', offer.payment_preference_snapshot),
                    settlement_channel=staff_defaults.get('settlement_channel', offer.settlement_channel),
                    engagement_kind=staff_defaults.get('engagement_kind', offer.engagement_kind),
                    engagement_terms_snapshot={
                        **(staff_defaults.get('engagement_terms_snapshot', offer.engagement_terms_snapshot) or {}),
                        'booking_site': booking_site(shift.pharmacy),
                    },
                    engagement_terms_accepted_at=staff_defaults.get('engagement_terms_accepted_at', offer.engagement_terms_accepted_at),
                    payroll_activated_at=offer.payroll_activated_at,
                    source_offer=offer,
                )
            except DjangoValidationError as exc:
                if getattr(exc, 'code', None) != 'locked_payroll_period':
                    raise
                raise ValidationError({'code': exc.code, 'detail': exc.message,
                                       'period_ids': exc.params['period_ids']}) from exc
            assignment_ids.append(assn.id)
            assignment_rates.append(assn.unit_rate)

        if offer.status != ShiftOffer.Status.ACCEPTED:
            offer.status = ShiftOffer.Status.ACCEPTED
            offer.save(update_fields=["status", "updated_at"])
            if manager_cancellation_acknowledgement:
                from shifts.agreements import record_booking_agreement

                record_booking_agreement(offer, manager_acknowledgement=manager_cancellation_acknowledgement)
            if not shift.is_roster_container:
                from shifts.notifications import shift_manager_recipients
                version = shift_engagement_terms_version(offer.engagement_terms_snapshot)
                publish_active_shift_alert(
                    event_key=f'booking:{offer.pk}:confirmed:{version}', kind='booking_confirmed',
                    users=[offer.user, *shift_manager_recipients(shift)], shift=shift,
                )

        if not shift.is_roster_container:
            from shifts.clashing_intents import close_worker_clashing_intents
            # Never take another posting lock while holding this booking's
            # worker/profile locks. A losing confirmation may own that posting.
            transaction.on_commit(lambda: close_worker_clashing_intents(offer.user_id), robust=True)

    return assignment_ids, assignment_rates
