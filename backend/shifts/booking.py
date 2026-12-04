"""Worker booking locks and overlap checks shared by acceptance and fulfillment."""
from datetime import date, datetime, time, timedelta, timezone as datetime_timezone
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.db.models import Q
from django.http import Http404
from rest_framework.exceptions import ValidationError

from shifts.models import Shift, ShiftOffer, ShiftSlotAssignment
from shifts.occurrences import accepted_occurrences, assignment_occurrence, uses_posted_booking_policy
from shifts.pricing import expand_shift_slots
from organizations.timezone import get_booking_timezone


def lock_booking_profiles(workers):
    from onboarding.verification.state import lock_ahpra_profiles

    lock_ahpra_profiles(workers)


def lock_booking_offers(shift, *, offer_ids=(), workers=()):
    """With the shift locked, lock selected and live offers before any competing offer can be expired."""
    offers = shift.offers.filter(Q(pk__in=offer_ids) | Q(status__in=[
        ShiftOffer.Status.PENDING, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
    ]))
    owners = dict(offers.values_list('pk', 'user_id'))
    workers_by_id = get_user_model().objects.in_bulk(set(owners.values()))
    workers_by_id.update((worker.pk, worker) for worker in workers)
    lock_booking_profiles(workers_by_id.values())
    locked = list(shift.offers.select_for_update(of=('self',)).filter(pk__in=owners).order_by('pk'))
    if any(owners[offer.pk] != offer.user_id for offer in locked):
        raise ValidationError({'detail': 'The selected offer changed. Refresh before fulfillment.'})
    return locked


def lock_offer_for_acceptance(offer, worker):
    shift = Shift.objects.select_for_update().get(pk=offer.shift_id)
    locked_offers = lock_booking_offers(shift, offer_ids=[offer.pk], workers=[worker])
    locked_offer = next((row for row in locked_offers if row.pk == offer.pk), None)
    if locked_offer is None:
        raise Http404
    if locked_offer.user_id != offer.user_id:
        raise ValidationError({'detail': 'The selected offer changed. Refresh before accepting.'})
    return shift, locked_offer


def lock_booking_workers(worker_ids):
    """Lock users by PK in booking order: shift, profiles, offers, users, slots, roster weeks."""
    # NO KEY UPDATE serializes bookings without blocking unrelated foreign-key inserts.
    list(get_user_model().objects.select_for_update(no_key=True).filter(
        pk__in=worker_ids,
    ).order_by('pk').values_list('pk', flat=True))


def booking_owner_account_id(shift):
    """Read the current posting owner, never a cached or former creator."""
    from organizations.models import Pharmacy

    return Pharmacy.objects.filter(pk=shift.pharmacy_id).values_list('owner__user_id', flat=True).first()


def lock_booking_participants(shift, worker_ids=()):
    """Fence new work against pause/deletion for both sides of the booking.

    Call after Shift -> profiles -> offers. Lock the complete set together;
    taking a worker first and their posting owner later reverses reciprocal
    bookings. Ownership transfer also holds the posting lock.
    """
    ids = {value for value in worker_ids if value}
    owner_id = booking_owner_account_id(shift)
    if owner_id:
        ids.add(owner_id)
    lock_booking_workers(ids)
    if owner_id != booking_owner_account_id(shift):
        raise ValidationError({'code': 'booking_owner_changed',
                               'detail': 'The posting account changed. Refresh before continuing.'})


def require_booking_accounts_active(shift, worker):
    """Fresh admission only; existing work, money and appeals stay available."""
    from users.lifecycle_policy import current_account_can_participate

    if not current_account_can_participate(worker.pk):
        raise ValidationError({'code': 'account_participation_paused',
                               'detail': 'Resume your account before starting new work.'})
    owner_id = booking_owner_account_id(shift)
    if owner_id and not current_account_can_participate(owner_id):
        raise ValidationError({'code': 'posting_account_unavailable',
                               'detail': 'This posting is not accepting new work.'})


def require_current_booking_manager(shift, actor):
    """Call after including the actor in the ordered participant lock set."""
    from organizations.access import user_can_manage_pharmacy
    from rest_framework.exceptions import PermissionDenied

    current = get_user_model().objects.get(pk=actor.pk)
    require_booking_accounts_active(shift, current)
    if not user_can_manage_pharmacy(current, shift.pharmacy):
        raise PermissionDenied('You can no longer manage this posting.')
    return current


def _work_interval(tz, work_date, start_time, end_time):
    start = datetime.combine(work_date, start_time, tzinfo=tz)
    end = datetime.combine(work_date, end_time, tzinfo=tz)
    return start, end + timedelta(days=1) if end <= start else end


def _booking_interval(pharmacy, slot, day, offer, terms=None):
    return _work_interval(
        get_booking_timezone(pharmacy, terms),
        day,
        (offer and offer.offered_start_time) or slot.start_time,
        (offer and offer.offered_end_time) or slot.end_time,
    )


def _utc_interval(interval):
    return tuple(moment.astimezone(datetime_timezone.utc) for moment in interval)


def _overlaps(interval, proposed):
    start, end = interval
    return any(proposed_start < end and start < proposed_end for proposed_start, proposed_end in proposed)


def _worker_assignments_near(worker_id, days):
    # Allow for overnight work and local dates on either side of the date line.
    nearby = (min(days) - timedelta(days=3), max(days) + timedelta(days=3))
    return ShiftSlotAssignment.objects.filter(cover_released_at__isnull=True, user_id=worker_id).filter(
        Q(slot_date__range=nearby) | Q(slot_date__isnull=True, slot__date__range=nearby)
    ).select_related('shift__pharmacy', 'slot', 'source_offer')


def _worker_unpaid_offers(offer):
    return ShiftOffer.objects.filter(
        user_id=offer.user_id, status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
    ).exclude(pk=offer.pk).select_related('shift__pharmacy').prefetch_related('shift__slots')


def _terms_interval(row, tz):
    return _utc_interval(_work_interval(
        tz, date.fromisoformat(str(row['date'])), time.fromisoformat(str(row['start_time'])),
        time.fromisoformat(str(row['end_time'])),
    ))


def _assignment_interval(assignment):
    row = assignment_occurrence(assignment)
    return _terms_interval(row, ZoneInfo(row['timezone']))


def has_worker_schedule_overlap(offer, terms):
    """Advisory only. The caller must restrict this to the offer's worker."""
    rows = terms.get('occurrences') or []
    if not rows:
        return False
    zone = get_booking_timezone(offer.shift.pharmacy, terms)
    proposed = [_terms_interval(row, zone) for row in rows]
    days = [date.fromisoformat(row['date']) for row in rows]
    for assignment in _worker_assignments_near(offer.user_id, days):
        if _overlaps(_assignment_interval(assignment), proposed):
            return True
    for hold in _worker_unpaid_offers(offer):
        snapshot = hold.engagement_terms_snapshot or {}
        frozen = {(str(row.get('slot_id')), str(row.get('date'))): row
                  for row in snapshot.get('occurrences') or [] if isinstance(row, dict)}
        zone = get_booking_timezone(hold.shift.pharmacy, snapshot)
        for row in accepted_occurrences(hold, expand_shift_slots(hold.shift)):
            agreed = frozen.get((str(row['slot'].pk), str(row['date'])), {})
            interval = _terms_interval({
                'date': row['date'],
                'start_time': agreed.get('start_time') or hold.offered_start_time or row['start_time'],
                'end_time': agreed.get('end_time') or hold.offered_end_time or row['end_time'],
            }, zone)
            if _overlaps(interval, proposed):
                return True
    return False


def ensure_worker_booking_available(offer, occurrences=None, *, excluding_assignment=None, posted_intent_only=False):
    """Guard selected intervals; only a non-reserving posted intent may proceed with a clash."""
    if occurrences is None:
        occurrences = list(accepted_occurrences(offer, expand_shift_slots(offer.shift)))
    if not occurrences:
        return

    intervals = [
        _utc_interval(_booking_interval(
            offer.shift.pharmacy, row['slot'], row['date'], offer, offer.engagement_terms_snapshot,
        ))
        for row in occurrences
    ]

    def check(interval):
        if _overlaps(interval, intervals):
            raise ValidationError({
                'code': 'worker_booking_overlap',
                'detail': 'This booking overlaps another item in the worker’s schedule.',
            })

    intervals.sort()
    for (_, end), (next_start, _) in zip(intervals, intervals[1:]):
        if next_start < end:
            raise ValidationError({
                'code': 'worker_booking_overlap',
                'detail': 'The selected shifts overlap each other.',
            })

    # Q22 distinguishes a posted intent from a booking. Checkout and all
    # assignment paths still use the hard overlap guard under the worker lock.
    if posted_intent_only and uses_posted_booking_policy(offer):
        return

    assignments = _worker_assignments_near(offer.user_id, [row['date'] for row in occurrences])
    if excluding_assignment is not None:
        assignments = assignments.exclude(pk=excluding_assignment)
    for assignment in assignments:
        try:
            interval = _assignment_interval(assignment)
        except (KeyError, TypeError, ValueError):
            raise ValidationError({
                'code': 'worker_schedule_unavailable',
                'detail': 'The worker’s schedule could not be checked. Review before confirming.',
            }) from None
        check(interval)

    if not offer.shift.is_roster_container:
        return

    # Payment expiry transitions the offer only after confirming the provider no longer owns the hold.
    for hold in _worker_unpaid_offers(offer):
        for row in accepted_occurrences(hold, expand_shift_slots(hold.shift)):
            check(_utc_interval(_booking_interval(hold.shift.pharmacy, row['slot'], row['date'], hold)))


def validate_posted_booking_credentials(offer, occurrences=None):
    """Final-booking eligibility, also enforced before creating a provider checkout.

    Caller owns the booking locks and performs the AHPRA gate. Reuse the
    same ID, cover, role, required skills and membership checks at payment
    preparation and fulfillment so a known refusal is not charged first.
    """
    from shifts.access import _user_can_perform_shift_role
    from shifts.engagement import KIND_STAFF_EMPLOYMENT

    if occurrences is None:
        occurrences = list(accepted_occurrences(offer, expand_shift_slots(offer.shift)))
    shift = offer.shift
    require_booking_accounts_active(shift, offer.user)
    if shift.is_roster_container:
        return
    if not offer.user.is_active or not _user_can_perform_shift_role(offer.user, shift.role_needed):
        raise ValidationError({'code': 'worker_ineligible', 'detail': 'The worker can no longer perform this role.'})

    from shifts.requirement_evidence import validate_offer_requirements
    validate_offer_requirements(offer, occurrences)

    if shift.visibility == 'PLATFORM' and uses_posted_booking_policy(offer):
        from onboarding.services.skill_identity import evaluate_match
        from onboarding.services.work_profile import current_worker_profile
        from onboarding.verification.policy import mobile_waived
        from shifts.engagement import direct_pharmacy_staff_membership

        profile = current_worker_profile(offer.user)
        if not profile and offer.user.role in ('EXPLORER', 'OWNER'):
            from onboarding.models import ExplorerOnboarding, OwnerOnboarding

            model = ExplorerOnboarding if offer.user.role == 'EXPLORER' else OwnerOnboarding
            profile = model.objects.filter(user=offer.user).first()
        # ID is a base requirement only for the retained overseas-mobile waiver.
        # Other ID/cover badges become conditions only on an explicit offer request.
        if profile is not None and mobile_waived(profile) and not profile.gov_id_verified:
            raise ValidationError({'code': 'worker_id_required', 'detail': 'The worker must have verified identity.'})
        if shift.must_have and not evaluate_match(shift.must_have, [], getattr(profile, 'skills', []))['matches_required']:
            raise ValidationError({'code': 'worker_requirements_unmet',
                                   'detail': 'The worker no longer meets the required skills.'})
        is_own_staff = bool(direct_pharmacy_staff_membership(user=offer.user, pharmacy=shift.pharmacy))
        if (offer.engagement_kind == KIND_STAFF_EMPLOYMENT) != is_own_staff:
            raise ValidationError({'code': 'staff_membership_changed',
                                   'detail': 'The worker’s employment relationship changed. Review new terms.'})

