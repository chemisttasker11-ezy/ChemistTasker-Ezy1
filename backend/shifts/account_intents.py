"""Decision 59 / GM26-Q40: close pending work through the booking owner.

The identity service calls this after releasing its User lock. Every posting
uses Shift -> profiles -> offers -> sorted Users, then rechecks the exact
deletion generation. Provider-owned attempts stay with M1 billing recovery.
Confirmed assignments and their accepted terms are never canceled here.
"""
import re

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from organizations.access import user_can_manage_pharmacy
from shifts.booking import booking_owner_account_id, lock_booking_offers, lock_booking_participants
from shifts.emails import active_shift_url_for_user, worker_interests_url
from shifts.events import booking_alert, local_path, pending_intent_closure_allowed, unpaid_offer_cancelled
from shifts.models import Shift, ShiftAccountIntentClosure, ShiftCounterOffer, ShiftInterest, ShiftOffer
from shifts.notifications import shift_manager_recipients
from users.lifecycle_policy import current_account_deletion_request
from users.models import User

KIND = 'account_intent_closed'
PENDING = (ShiftOffer.Status.PENDING, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)


class AccountIntentClosurePending(RuntimeError):
    """The durable identity request must retry, without losing payment ownership."""


def _payment_clear(shift, offer_ids):
    responses = pending_intent_closure_allowed.send(
        sender=ShiftOffer, shift=shift, offer_ids=offer_ids,
    )
    if not responses or any(result is not True for _receiver, result in responses):
        raise AccountIntentClosurePending('Pending payment ownership needs canonical billing recovery.')


def _notify(row, shift):
    if not booking_alert.has_listeners():
        raise AccountIntentClosurePending('The canonical booking notification receiver is unavailable.')
    worker = User.objects.filter(pk=row.worker_reference, is_active=True, deleted_at__isnull=True).first()
    if worker:
        booking_alert.send(sender=booking_alert, event_key=f'account-intent:{row.pk}:worker', kind=KIND,
            recipient_ids=[worker.pk], action_url=local_path(worker_interests_url(worker)))
    for manager in shift_manager_recipients(shift):
        if (manager.pk != row.worker_reference and manager.is_active and manager.deleted_at is None
                and user_can_manage_pharmacy(manager, shift.pharmacy)):
            booking_alert.send(sender=booking_alert, event_key=f'account-intent:{row.pk}:manager', kind=KIND,
                recipient_ids=[manager.pk], action_url=local_path(active_shift_url_for_user(manager, shift)))


def _record(shift, subject_id, request_id, intent, kind, previous_state, next_state):
    row = ShiftAccountIntentClosure.objects.create(
        request_id=request_id, subject_reference=subject_id, worker_reference=intent.user_id,
        shift_reference=shift.pk, pharmacy_reference=shift.pharmacy_id,
        intent_kind=kind, intent_reference=intent.pk, previous_state=previous_state, next_state=next_state,
    )
    if kind == ShiftAccountIntentClosure.Kind.INTEREST:
        intent.delete()
    elif kind == ShiftAccountIntentClosure.Kind.OFFER:
        intent.status = next_state
        intent.save(update_fields=['status', 'updated_at'])
        if previous_state == ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT:
            transaction.on_commit(lambda: unpaid_offer_cancelled.send(
                sender=ShiftOffer, shift_id=shift.pk, offer_id=intent.pk,
            ), robust=True)
    else:
        intent.status, intent.decided_by_id, intent.decided_at = next_state, None, timezone.now()
        intent.save(update_fields=['status', 'decided_by', 'decided_at', 'updated_at'])
    # The receipt and canonical M14 notice persist in the same transaction.
    # A failed receiver rolls back this posting; retries cannot double-close it.
    _notify(row, shift)


@transaction.atomic
def _close_for_posting(subject_id, request_id, shift_id):
    shift = Shift.objects.select_for_update(of=('self',)).filter(pk=shift_id).first()
    if shift is None:
        return True
    owns_post = booking_owner_account_id(shift) == subject_id
    scope = Q() if owns_post else Q(user_id=subject_id)
    interests = ShiftInterest.objects.filter(scope, shift=shift)
    counters = ShiftCounterOffer.objects.filter(scope, shift=shift, status=ShiftCounterOffer.Status.PENDING)
    worker_ids = set(interests.values_list('user_id', flat=True)) | set(counters.values_list('user_id', flat=True))
    workers = User.objects.filter(pk__in=worker_ids)
    offers = lock_booking_offers(shift, workers=workers)
    offers = [row for row in offers if row.status in PENDING and (owns_post or row.user_id == subject_id)]
    counters = list(counters.select_for_update(of=('self',)).order_by('pk'))
    lock_booking_participants(shift, worker_ids | {subject_id} | {row.user_id for row in offers})
    if not current_account_deletion_request(subject_id, request_id):
        return False

    # An anomalous pending status does not erase an existing assignment. Keep
    # accepted/assigned application history separate from outstanding intent.
    offers = [row for row in offers if not row.slot_assignments.exists()]
    confirmed_workers = set(shift.slot_assignments.values_list('user_id', flat=True)) | set(
        shift.offers.filter(status=ShiftOffer.Status.ACCEPTED).values_list('user_id', flat=True))
    interests = list(interests.exclude(user_id__in=confirmed_workers).select_for_update().order_by('pk'))
    if not (offers or interests or counters):
        return True
    _payment_clear(shift, [row.pk for row in offers])
    for offer in offers:
        _record(shift, subject_id, request_id, offer, ShiftAccountIntentClosure.Kind.OFFER,
                offer.status, ShiftOffer.Status.DECLINED)
    for interest in interests:
        _record(shift, subject_id, request_id, interest, ShiftAccountIntentClosure.Kind.INTEREST,
                'OPEN', 'CLOSED')
    for counter in counters:
        _record(shift, subject_id, request_id, counter, ShiftAccountIntentClosure.Kind.COUNTER_OFFER,
                counter.status, ShiftCounterOffer.Status.REJECTED)
    if offers:
        from shifts.reduced_dates import update_shift_after_offer_withdrawal
        update_shift_after_offer_withdrawal(shift)
    return True


def close_account_intents(user, request_id):
    """Close only the current request's pending intents, safely after interruption."""
    subject_id = getattr(user, 'pk', None)
    if not current_account_deletion_request(subject_id, request_id):
        return False
    scope = Q(user_id=subject_id) | Q(shift__pharmacy__owner__user_id=subject_id)
    postings = set(ShiftInterest.objects.filter(scope).values_list('shift_id', flat=True))
    postings.update(ShiftOffer.objects.filter(scope, status__in=PENDING).values_list('shift_id', flat=True))
    postings.update(ShiftCounterOffer.objects.filter(scope, status=ShiftCounterOffer.Status.PENDING)
                    .values_list('shift_id', flat=True))
    for shift_id in sorted(postings):
        if not _close_for_posting(subject_id, request_id, shift_id):
            return False
    # Identity repeats this fence while marking completion under its User lock.
    return current_account_deletion_request(subject_id, request_id)


def _alert_record(*, kind, event_key, user_id):
    match = re.fullmatch(r'account-intent:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(worker|manager)',
                         event_key or '')
    if kind != KIND or not match:
        return None
    row = ShiftAccountIntentClosure.objects.filter(pk=match[1]).first()
    user = User.objects.filter(pk=user_id, is_active=True, deleted_at__isnull=True).first()
    if row is None or user is None:
        return None
    if match[2] == 'worker' and user.pk == row.worker_reference:
        return row, local_path(worker_interests_url(user))
    shift = Shift.objects.filter(pk=row.shift_reference, pharmacy_id=row.pharmacy_reference).first()
    if match[2] == 'manager' and shift and user_can_manage_pharmacy(user, shift.pharmacy):
        return row, local_path(active_shift_url_for_user(user, shift))
    return None


def authorize_account_intent_alert(event):
    current = _alert_record(kind=event.kind, event_key=event.event_key, user_id=event.user_id)
    return current is not None and event.action_url == current[1]


def account_intent_alert_content(*, kind, event_key, user_id):
    current = _alert_record(kind=kind, event_key=event_key, user_id=user_id)
    if current is None:
        return None
    row, _path = current
    noun = {ShiftAccountIntentClosure.Kind.INTEREST: 'application', ShiftAccountIntentClosure.Kind.OFFER: 'offer',
            ShiftAccountIntentClosure.Kind.COUNTER_OFFER: 'counter offer'}[row.intent_kind]
    return (f'The pending {noun} for shift #{row.shift_reference} was closed because an account is no longer '
            'accepting new work. Confirmed bookings have not changed.')
