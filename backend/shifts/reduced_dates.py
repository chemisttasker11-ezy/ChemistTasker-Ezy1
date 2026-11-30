"""Worker consent for changing the accepted occurrence set before confirmation."""
from uuid import uuid4

from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import PermissionDenied, ValidationError

from shifts.booking import lock_offer_for_acceptance
from shifts.engagement import freeze_accepted_terms, shift_engagement_terms_version
from shifts.events import publish_booking_alert
from shifts.models import ShiftOffer
from shifts.occurrences import accepted_occurrences, booking_occurrence_id
from shifts.pricing import expand_shift_slots


def booking_occurrences(offer):
    return list(accepted_occurrences(offer, expand_shift_slots(offer.shift)))


def terms_occurrence_id(row):
    return f"{row['slot_id']}:{row['date']}"


def active_reduced_date_proposal(offer):
    proposal = offer.reduced_date_proposal
    if (not proposal or offer.status != ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT
            or timezone.now() >= parse_datetime(proposal['expires_at'])):
        return None
    return proposal


def _accepted_booking(offer):
    if (offer.shift.is_roster_container or offer.status != ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT
            or not offer.pay_by_at or offer.pay_by_at <= timezone.now()):
        raise ValidationError({'detail': 'This offer no longer accepts a date change.'})


def propose_reduced_dates(*, offer, actor, occurrence_ids):
    from organizations.access import user_can_manage_pharmacy

    shift, offer = lock_offer_for_acceptance(offer, offer.user)
    if not user_can_manage_pharmacy(actor, shift.pharmacy):
        raise PermissionDenied()
    _accepted_booking(offer)
    if not isinstance(occurrence_ids, list) or not occurrence_ids or any(
        not isinstance(value, str) for value in occurrence_ids
    ):
        raise ValidationError({'occurrence_ids': 'Choose at least one accepted occurrence.'})
    selected = set(occurrence_ids)
    accepted = {booking_occurrence_id(row) for row in booking_occurrences(offer)}
    if len(selected) != len(occurrence_ids) or not selected < accepted:
        raise ValidationError({'occurrence_ids': 'Choose a smaller set of exact accepted dates.'})
    terms = offer.engagement_terms_snapshot
    rows = [row for row in terms.get('occurrences', []) if terms_occurrence_id(row) in selected]
    if {terms_occurrence_id(row) for row in rows} != selected:
        raise ValidationError({'detail': 'The original dated terms are incomplete. Send a new offer for these dates.'})
    current = active_reduced_date_proposal(offer)
    if current and current['occurrence_ids'] == sorted(selected):
        return offer

    proposal = {
        'version': str(uuid4()),
        'proposed_by': actor.pk,
        'base_version': shift_engagement_terms_version(terms),
        'occurrence_ids': sorted(selected),
        'occurrences': rows,
        'expires_at': offer.pay_by_at.isoformat(),
    }
    offer.reduced_date_proposal = proposal
    offer.save(update_fields=['reduced_date_proposal', 'updated_at'])
    from shifts.emails import worker_offer_url
    from shifts.events import local_path
    publish_booking_alert(
        event_key=f"reduced-date:{proposal['version']}:proposed", kind='reduced_date_proposed',
        recipient_ids=[offer.user_id],
        action_url=local_path(worker_offer_url(offer.user, shift, offer)),
    )
    return offer


def decide_reduced_dates(*, offer, worker, version, accept):
    shift, offer = lock_offer_for_acceptance(offer, worker)
    if worker.pk != offer.user_id:
        raise PermissionDenied()
    _accepted_booking(offer)
    proposal = active_reduced_date_proposal(offer)
    terms = offer.engagement_terms_snapshot
    if (not proposal or version != proposal['version']
            or shift_engagement_terms_version(terms) != proposal['base_version']):
        raise ValidationError({'detail': 'The date proposal changed. Review it again.'})

    updates = ['reduced_date_proposal', 'updated_at']
    if accept:
        from shifts.assignment import check_shift_offer_credentials
        from shifts.booking import ensure_worker_booking_available, lock_booking_workers

        check_shift_offer_credentials(worker, shift)
        lock_booking_workers([worker.pk])
        selected = set(proposal['occurrence_ids'])
        rows = [row for row in booking_occurrences(offer) if booking_occurrence_id(row) in selected]
        if {booking_occurrence_id(row) for row in rows} != selected:
            raise ValidationError({'detail': 'One or more proposed dates have changed.'})
        occupied = {f'{slot_id}:{day}' for slot_id, day in shift.slot_assignments.filter(cover_released_at__isnull=True).values_list('slot_id', 'slot_date')}
        if selected & occupied:
            raise ValidationError({'detail': 'One or more proposed dates were already booked.'})
        ensure_worker_booking_available(offer, rows)
        offer.engagement_terms_snapshot, offer.engagement_terms_accepted_at = freeze_accepted_terms(
            terms={**terms, 'booking_occurrence_ids': proposal['occurrence_ids'],
                   'occurrences': proposal['occurrences']},
            user=worker,
        )
        updates.extend(['engagement_terms_snapshot', 'engagement_terms_accepted_at'])

    offer.reduced_date_proposal = {}
    offer.save(update_fields=updates)
    if accept:
        from shifts.agreements import record_booking_agreement
        record_booking_agreement(offer)
    from shifts.notifications import shift_manager_recipients
    decision = 'accepted' if accept else 'declined'
    from shifts.events import publish_active_shift_alert
    publish_active_shift_alert(
        event_key=f"reduced-date:{version}:{decision}", kind=f'reduced_date_{decision}',
        users=shift_manager_recipients(shift), shift=shift,
    )
    return offer


def update_shift_after_offer_withdrawal(shift):
    if shift.offers.filter(status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT).exists():
        return
    shift.payment_status = 'PAID' if shift.offers.filter(status=ShiftOffer.Status.ACCEPTED).exists() else 'NOT_REQUIRED'
    shift.save(update_fields=['payment_status'])


def withdraw_posted_offer(*, offer, actor):
    from organizations.access import user_can_manage_pharmacy

    shift, offer = lock_offer_for_acceptance(offer, offer.user)
    if not user_can_manage_pharmacy(actor, shift.pharmacy):
        raise PermissionDenied()
    if shift.is_roster_container or offer.status not in (
        ShiftOffer.Status.PENDING, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
    ):
        raise ValidationError({'detail': 'This offer can no longer be withdrawn.'})
    offer.status = ShiftOffer.Status.DECLINED
    offer.save(update_fields=['status', 'updated_at'])
    update_shift_after_offer_withdrawal(shift)
    from shifts.emails import worker_offer_url
    from shifts.events import local_path
    publish_booking_alert(
        event_key=f'offer:{offer.pk}:withdrawn', kind='offer_withdrawn',
        recipient_ids=[offer.user_id], action_url=local_path(worker_offer_url(offer.user, shift, offer)),
    )
