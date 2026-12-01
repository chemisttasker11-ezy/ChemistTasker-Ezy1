"""Withdraw and reopen the same unconfirmed post without cancelling booked work."""
from datetime import datetime
import uuid

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import APIException, NotFound, ValidationError

from infrastructure.request_fingerprint import request_fingerprint
from organizations.access import user_can_manage_pharmacy
from organizations.timezone import get_pharmacy_timezone
from shifts.access import _user_can_perform_shift_role
from shifts.booking import lock_booking_offers, lock_booking_workers
from shifts.events import pending_intent_closure_allowed
from shifts.models import Shift, ShiftInterest, ShiftInterestWithdrawal, ShiftOffer, ShiftPostTransition
from shifts.pricing import expand_shift_slots


class PostingConflict(APIException):
    status_code = 409
    default_detail = 'This post changed. Refresh before deciding.'


def current_manager(shift, actor):
    actor = get_user_model().objects.filter(pk=getattr(actor, 'pk', None), is_active=True,
                                           deleted_at__isnull=True).first()
    if actor is None or not user_can_manage_pharmacy(actor, shift.pharmacy):
        raise NotFound()
    return actor


def post_state(shift):
    return {'shift_id': shift.pk, 'revision': shift.posting_revision,
            'state': 'WITHDRAWN' if shift.withdrawn_at else 'OPEN',
            'withdrawn_at': shift.withdrawn_at.isoformat() if shift.withdrawn_at else None}


def source_snapshot(shift):
    return {'role': shift.role_needed, 'visibility': shift.visibility,
            'anonymous': shift.post_anonymously, 'pharmacy_id': shift.pharmacy_id,
            'dedicated_user_id': shift.dedicated_user_id,
            'occurrences': [{'slot_id': row['slot'].pk, 'date': str(row['date']),
                             'start_time': str(row['start_time']), 'end_time': str(row['end_time'])}
                            for row in expand_shift_slots(shift)]}


def _payment_clear(shift, offer_ids):
    responses = pending_intent_closure_allowed.send(
        sender=Shift, shift=shift, offer_ids=offer_ids, whole_post=True,
    )
    if not responses or not all(value is True for _receiver, value in responses):
        raise PostingConflict('A payment attempt still owns this post. Resolve that attempt before withdrawing it.')


def _unconfirmed(shift):
    if shift.is_roster_container or shift.slots.filter(roster_period__isnull=False).exists():
        raise PostingConflict('Use the roster workflow for a roster-linked shift.')
    from billing.recruitment_entitlements import is_purchased_slotless_recruitment
    if is_purchased_slotless_recruitment(shift) and not shift.slot_assignments.exists():
        return  # Withdraw advertising while retaining each already completed hire.
    if shift.slot_assignments.exists() or shift.offers.filter(status=ShiftOffer.Status.ACCEPTED).exists():
        raise PostingConflict('Confirmed work cannot be withdrawn or reopened through this action.')


def _reason(value):
    if not isinstance(value, str) or len(value.strip()) > 1000 or any(
        (ord(char) < 32 and char not in '\n\r\t') or ord(char) == 127 for char in value
    ):
        raise ValidationError({'reason': 'Use a note of up to 1000 characters.'})
    return value.strip()


def can_receive_reopening(worker, shift):
    """Current audience and role, with the canonical private preference filter."""
    from shifts.private_blocks import filter_shift_opportunities
    from shifts.selectors import community_membership_q

    if (not worker.is_active or worker.deleted_at is not None or shift.withdrawn_at
            or not _user_can_perform_shift_role(worker, shift.role_needed)):
        return False
    if not filter_shift_opportunities(Shift.objects.filter(pk=shift.pk), worker).exists():
        return False
    if shift.dedicated_user_id:
        return shift.dedicated_user_id == worker.pk
    if shift.visibility == 'PLATFORM':
        return shift.public_hidden_at is None
    # Administrative authority is not worker membership of a community.
    return Shift.objects.filter(community_membership_q(worker), pk=shift.pk).exists()


def _notify_transition(row):
    from notifications.alerts import emit_alert_for_current_recipients

    emit_alert_for_current_recipients(event_key=f'post:{row.pk}',
        kind='shift_post_withdrawn' if row.action == 'withdraw' else 'shift_post_reopened',
        recipient_ids=list(row.affected_workers.values_list('pk', flat=True)), action_url='/dashboard/alerts')


@transaction.atomic
def change_post(*, shift_id, actor, action, expected_revision, request_id, reason=''):
    if action not in ('withdraw', 'reopen') or type(expected_revision) is not int or expected_revision < 0:
        raise ValidationError('A valid action and current revision are required.')
    try:
        request_id = uuid.UUID(str(request_id))
    except (ValueError, TypeError, AttributeError):
        raise ValidationError({'request_id': 'A request UUID is required.'})
    reason = _reason(reason)
    shift = Shift.objects.select_for_update().filter(pk=shift_id).first()
    if shift is None:
        raise NotFound()
    actor = current_manager(shift, actor)
    fingerprint = request_fingerprint({'shift_id': shift.pk, 'action': action,
                                       'expected_revision': expected_revision, 'reason': reason})
    previous = ShiftPostTransition.objects.filter(actor=actor, request_id=request_id).first()
    if previous:
        if previous.fingerprint != fingerprint:
            raise PostingConflict('This request identity already belongs to a different decision.')
        # Replays never apply an old decision to a later reopening or withdrawal.
        return post_state(shift)
    if shift.posting_revision != expected_revision:
        raise PostingConflict()
    if (action == 'withdraw') == bool(shift.withdrawn_at):
        raise PostingConflict('The post is already in that state. Refresh its recorded decision.')
    _unconfirmed(shift)
    offers = lock_booking_offers(shift)
    lock_booking_workers([actor.pk, *[offer.user_id for offer in offers]])
    actor = current_manager(shift, actor)
    previous = ShiftPostTransition.objects.filter(actor=actor, request_id=request_id).first()
    if previous:
        if previous.fingerprint != fingerprint:
            raise PostingConflict('This request identity already belongs to a different decision.')
        return post_state(shift)
    _payment_clear(shift, list(shift.offers.values_list("pk", flat=True)))
    # A permanent advertisement may have remaining purchased vacancies after a
    # hire. This operation closes only outstanding candidate decisions.
    offers = [offer for offer in offers if offer.status in (
        ShiftOffer.Status.PENDING, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)]
    snapshot = source_snapshot(shift)
    if action == 'reopen':
        from billing.posting_purchase_operations import require_posting_operation
        require_posting_operation(shift, 'reopen', actor=actor, locked=True)
        from shifts.escalation import allowed_tiers, validate_visibility
        from shifts.limits import enforce_public_shift_daily_limit

        validate_visibility(shift.pharmacy, shift.visibility, allowed_tiers(shift.pharmacy))
        from organizations.proprietor_publication import require_public_pharmacist_verification
        require_public_pharmacist_verification(shift.pharmacy, shift.role_needed, shift.visibility)
        from organizations.regional_escalation import require_current_region
        require_current_region(shift, shift.visibility)
        if shift.slots.filter(unpublished_at__isnull=False).exists():
            raise PostingConflict('Unpublished work must be reviewed in its publishing workflow.')
        if shift.public_hidden_at and shift.visibility == 'PLATFORM':
            raise PostingConflict('This public post is under moderation review.')
        zone = get_pharmacy_timezone(shift.pharmacy)
        rows = expand_shift_slots(shift)
        if (not rows and shift.employment_type not in ('FULL_TIME', 'PART_TIME')) or any(
            datetime.combine(row['date'], row['start_time'], zone) <= timezone.now() for row in rows
        ):
            raise PostingConflict('Update the post to future work dates before reopening it.')
        if shift.visibility == 'PLATFORM':
            enforce_public_shift_daily_limit(shift.pharmacy)
        last = shift.posting_transitions.filter(action='withdraw').order_by('-revision').first()
        workers = list(last.affected_workers.filter(is_active=True)) if last else []
        interests = []
    else:
        confirmed_workers = shift.offers.filter(status=ShiftOffer.Status.ACCEPTED).values_list('user_id', flat=True)
        interests = list(shift.interests.exclude(user_id__in=confirmed_workers).order_by('pk'))
        ids = {row.user_id for row in interests} | {row.user_id for row in offers}
        ids.update(shift.counter_offers.filter(status='PENDING').values_list('user_id', flat=True))
        workers = list(get_user_model().objects.filter(pk__in=ids, is_active=True, deleted_at__isnull=True))
    shift.posting_revision += 1
    shift.withdrawn_at = timezone.now() if action == 'withdraw' else None
    shift.save(update_fields=['posting_revision', 'withdrawn_at'])
    row = ShiftPostTransition.objects.create(shift=shift, shift_reference=shift.pk,
        pharmacy_reference=shift.pharmacy_id, actor=actor, request_id=request_id, action=action,
        revision=shift.posting_revision, fingerprint=fingerprint, reason=reason, snapshot=snapshot,
        closed_interest_ids=[interest.pk for interest in interests],
        closed_offer_ids=[offer.pk for offer in offers] if action == 'withdraw' else [])
    if action == 'withdraw':
        shift.interests.filter(pk__in=row.closed_interest_ids).delete()
        retained_users = list(shift.interested_users.filter(pk__in=shift.offers.filter(
            status=ShiftOffer.Status.ACCEPTED).values_list('user_id', flat=True)))
        shift.interested_users.set(retained_users)
        shift.offers.filter(pk__in=row.closed_offer_ids).update(status=ShiftOffer.Status.DECLINED, updated_at=timezone.now())
        shift.counter_offers.filter(status='PENDING').update(status='REJECTED')
        # Payment ownership was proven clear; the aggregate follows current offers.
        from shifts.reduced_dates import update_shift_after_offer_withdrawal
        update_shift_after_offer_withdrawal(shift)
    else:
        workers = [worker for worker in workers if can_receive_reopening(worker, shift)]
    row.affected_workers.set(workers)
    _notify_transition(row)
    return post_state(shift)


@transaction.atomic
def withdraw_interest(*, interest_id, actor):
    actor = get_user_model().objects.filter(pk=getattr(actor, 'pk', None), is_active=True,
                                           deleted_at__isnull=True).first()
    if actor is None:
        raise NotFound()
    previous = ShiftInterestWithdrawal.objects.filter(interest_reference=interest_id, worker=actor).first()
    if previous:
        return previous
    interest = ShiftInterest.objects.filter(pk=interest_id, user=actor).first()
    if interest is None:
        raise NotFound()
    shift = Shift.objects.select_for_update().get(pk=interest.shift_id)
    lock_booking_workers([actor.pk])
    actor = get_user_model().objects.filter(pk=actor.pk, is_active=True, deleted_at__isnull=True).first()
    if actor is None:
        raise NotFound()
    previous = ShiftInterestWithdrawal.objects.filter(interest_reference=interest_id, worker=actor).first()
    if previous:
        return previous
    interest = ShiftInterest.objects.filter(pk=interest_id, user=actor, shift=shift).first()
    if interest is None:
        raise NotFound()
    snapshot = source_snapshot(shift)
    snapshot['slot_id'] = interest.slot_id
    snapshot['worker_label'] = 'A candidate' if shift.visibility == 'PLATFORM' else (actor.get_full_name() or 'A worker')
    row = ShiftInterestWithdrawal.objects.create(interest_reference=interest.pk, shift=shift,
        shift_reference=shift.pk, pharmacy_reference=shift.pharmacy_id, worker=actor, snapshot=snapshot)
    interest.delete()
    from notifications.alerts import emit_alert_for_current_recipients
    from shifts.notifications import shift_manager_recipients

    emit_alert_for_current_recipients(event_key=f'interest-withdrawal:{row.pk}', kind='shift_interest_withdrawn',
        recipient_ids=[user.pk for user in shift_manager_recipients(shift)
                       if user_can_manage_pharmacy(user, shift.pharmacy)], action_url='/dashboard/alerts')
    return row
