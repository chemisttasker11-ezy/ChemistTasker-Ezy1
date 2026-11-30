"""GM-12-Q21: close genuinely clashing pending intents after confirmation.

This runs after the winning transaction releases its locks. Each losing posting
uses the same Shift -> profiles -> offers -> worker lock order as confirmation.
Confirmed assignments are the durable recovery source, including when a process
dies between commit and its callback. No provider call is needed to decide a clash.
"""
from datetime import date, datetime, time, timedelta, timezone as dt_timezone
import logging
import re
from types import SimpleNamespace
from zoneinfo import ZoneInfo

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from organizations.access import user_can_manage_pharmacy
from organizations.timezone import get_booking_timezone, get_pharmacy_timezone
from shifts.booking import lock_booking_offers, lock_booking_workers
from shifts.emails import active_shift_url_for_user, worker_interests_url, worker_offer_url
from shifts.engagement import open_posted_occurrences
from shifts.events import booking_alert, local_path, pending_intent_closure_allowed, unpaid_offer_cancelled
from shifts.models import Shift, ShiftInterest, ShiftOffer, ShiftOpportunityClosure, ShiftSlotAssignment
from shifts.notifications import shift_manager_recipients
from shifts.occurrences import accepted_occurrences, assignment_occurrence, booking_occurrence_id
from shifts.pricing import expand_shift_slots
from users.models import User

logger = logging.getLogger(__name__)
KIND = 'clashing_intent_closed'
PENDING = (ShiftOffer.Status.PENDING, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)


def _interval(work_date, start, end, zone):
    day = date.fromisoformat(str(work_date))
    start = datetime.combine(day, time.fromisoformat(str(start)), zone)
    end = datetime.combine(day, time.fromisoformat(str(end)), zone)
    if end <= start:
        end += timedelta(days=1)
    return start.astimezone(dt_timezone.utc), end.astimezone(dt_timezone.utc)


def _confirmed_intervals(worker_id, *, excluding_shift, now):
    # A persisted, active assignment from an accepted posted booking is proof
    # of confirmation. A checkout redirect or unpaid offer alone is not.
    rows = ShiftSlotAssignment.objects.filter(user_id=worker_id, cover_released_at__isnull=True,
        source_offer__status=ShiftOffer.Status.ACCEPTED, shift__is_roster_container=False).exclude(
        shift_id=excluding_shift).filter(Q(slot_date__gte=now.date() - timedelta(days=3)) |
        Q(slot_date__isnull=True, slot__date__gte=now.date() - timedelta(days=3))).select_related(
        'slot', 'source_offer', 'shift__pharmacy').order_by('pk')
    result = []
    for assignment in rows:
        row = assignment_occurrence(assignment)
        start, end = _interval(row['date'], row['start_time'], row['end_time'], ZoneInfo(row['timezone']))
        if end > now:
            result.append((assignment.pk, start, end))
    return result


def _selected_rows(shift, expanded, offer=None):
    rows = list(accepted_occurrences(offer, expanded)) if offer else expanded
    terms = (offer.engagement_terms_snapshot or {}) if offer else {}
    zone = get_booking_timezone(shift.pharmacy, terms) if offer else get_pharmacy_timezone(shift.pharmacy)
    result = []
    for row in rows:
        start, end = row['start_time'], row['end_time']
        if offer:
            start, end = offer.offered_start_time or start, offer.offered_end_time or end
            for frozen in terms.get('occurrences') or []:
                if str(frozen.get('slot_id')) == str(row['slot'].pk) and str(frozen.get('date')) == str(row['date']):
                    start, end = frozen.get('start_time') or start, frozen.get('end_time') or end
                    break
        result.append((booking_occurrence_id(row), *_interval(row['date'], start, end, zone)))
    return result


def _overlaps(selected, confirmed, now):
    matches = [(key, assignment_id) for key, start, end in selected if end > now
               for assignment_id, booked_start, booked_end in confirmed if start < booked_end and booked_start < end]
    return sorted({key for key, _ in matches}), min((pk for _, pk in matches), default=None)


def _payment_clear(shift, offer_ids):
    responses = pending_intent_closure_allowed.send(sender=ShiftOffer, shift=shift, offer_ids=offer_ids)
    # An absent billing binding is not permission to release a potential charge.
    return bool(responses) and all(result is True for _receiver, result in responses)


def _worker_path(row, worker):
    if row.intent_kind == ShiftOpportunityClosure.Kind.OFFER and row.shift_id:
        return local_path(worker_offer_url(worker, row.shift, SimpleNamespace(id=row.intent_reference)))
    return local_path(worker_interests_url(worker))


def _notify(row, shift, worker):
    if not booking_alert.has_listeners():
        raise RuntimeError('The booking alert receiver is not configured')
    key = f'clash:{row.pk}'
    booking_alert.send(sender=booking_alert, event_key=key + ':worker', kind=KIND,
                       recipient_ids=[worker.pk], action_url=_worker_path(row, worker))
    for manager in shift_manager_recipients(shift):
        if manager.pk != worker.pk and user_can_manage_pharmacy(manager, shift.pharmacy):
            booking_alert.send(sender=booking_alert, event_key=key + ':manager', kind=KIND,
                recipient_ids=[manager.pk], action_url=local_path(active_shift_url_for_user(manager, shift)))


def _record(shift, worker, intent, kind, selected, overlap, assignment_id):
    row = ShiftOpportunityClosure.objects.create(intent_kind=kind, intent_reference=intent.pk,
        shift=shift, shift_reference=shift.pk, pharmacy_reference=shift.pharmacy_id, worker=worker,
        confirmed_assignment_reference=assignment_id,
        selected_occurrence_ids=sorted({key for key, _start, _end in selected}), overlapping_occurrence_ids=overlap)
    if kind == ShiftOpportunityClosure.Kind.INTEREST:
        intent.delete()
    else:
        waiting = intent.status == ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT
        intent.status = ShiftOffer.Status.DECLINED
        intent.save(update_fields=['status', 'updated_at'])
        if waiting:
            transaction.on_commit(lambda: unpaid_offer_cancelled.send(
                sender=ShiftOffer, shift_id=shift.pk, offer_id=intent.pk), robust=True)
    _notify(row, shift, worker)
    return 1


@transaction.atomic
def _close_for_posting(worker_id, shift_id):
    shift = Shift.objects.select_for_update(of=('self',)).select_related('pharmacy__owner__user').filter(
        pk=shift_id, is_roster_container=False).first()
    worker = User.objects.filter(pk=worker_id, is_active=True, deleted_at__isnull=True).first()
    if shift is None or worker is None:
        return 0
    offers = lock_booking_offers(shift, workers=[worker])
    lock_booking_workers([worker_id])
    worker = User.objects.filter(pk=worker_id, is_active=True, deleted_at__isnull=True).first()
    if worker is None:
        return 0
    now = timezone.now()
    confirmed = _confirmed_intervals(worker_id, excluding_shift=shift.pk, now=now)
    if not confirmed:
        return 0
    expanded = list(expand_shift_slots(shift))
    changed = 0
    offer_changed = False
    for offer in offers:
        if offer.user_id != worker_id or offer.status not in PENDING or offer.slot_assignments.exists():
            continue
        selected = _selected_rows(shift, expanded, offer)
        overlap, assignment_id = _overlaps(selected, confirmed, now)
        if overlap and _payment_clear(shift, [offer.pk]):
            changed += _record(shift, worker, offer, ShiftOpportunityClosure.Kind.OFFER, selected, overlap, assignment_id)
            offer_changed = True
    # Interests have no per-date selection/status. Their scope remains the
    # whole post or slot; do not silently convert a whole intent to fewer dates.
    # Preserve a confirmed or payment-owned intent on this same posting.
    if not shift.slot_assignments.filter(user_id=worker_id).exists() and _payment_clear(
        shift, list(shift.offers.filter(user_id=worker_id).values_list('pk', flat=True)),
    ):
        open_rows = open_posted_occurrences(shift, expanded, now=now)
        for interest in ShiftInterest.objects.select_for_update().filter(shift=shift, user_id=worker_id).order_by('pk'):
            rows = [row for row in open_rows if interest.slot_id is None or row['slot'].pk == interest.slot_id]
            selected = _selected_rows(shift, rows)
            overlap, assignment_id = _overlaps(selected, confirmed, now)
            if overlap:
                changed += _record(shift, worker, interest, ShiftOpportunityClosure.Kind.INTEREST, selected, overlap, assignment_id)
    if offer_changed and _payment_clear(shift, list(shift.offers.values_list('pk', flat=True))):
        from shifts.reduced_dates import update_shift_after_offer_withdrawal
        update_shift_after_offer_withdrawal(shift)
    return changed


def close_worker_clashing_intents(worker_id):
    if not _confirmed_intervals(worker_id, excluding_shift=None, now=timezone.now()):
        return 0
    postings = ShiftInterest.objects.filter(user_id=worker_id).values_list('shift_id', flat=True).union(
        ShiftOffer.objects.filter(user_id=worker_id, status__in=PENDING).values_list('shift_id', flat=True))
    changed = 0
    for shift_id in sorted(postings):
        try:
            changed += _close_for_posting(worker_id, shift_id)
        except Exception:
            logger.exception('Clashing intent cleanup deferred for worker=%s posting=%s', worker_id, shift_id)
    return changed


def recover_clashing_intents():
    workers = ShiftInterest.objects.values_list('user_id', flat=True).union(
        ShiftOffer.objects.filter(status__in=PENDING).values_list('user_id', flat=True))
    return sum(close_worker_clashing_intents(worker_id) for worker_id in workers.iterator(chunk_size=250))


def _receipt(*, kind, event_key, user_id):
    match = re.fullmatch(r'clash:([1-9][0-9]*):(worker|manager)', event_key or '')
    if kind != KIND or not match:
        return None
    row = ShiftOpportunityClosure.objects.select_related('shift__pharmacy__owner__user').filter(pk=int(match[1])).first()
    user = User.objects.filter(pk=user_id, is_active=True, deleted_at__isnull=True).first()
    if row is None or user is None:
        return None
    if match[2] == 'worker' and row.worker_id == user.pk:
        return row, user, _worker_path(row, user), True
    if match[2] == 'manager' and row.shift_id and user_can_manage_pharmacy(user, row.shift.pharmacy):
        return row, user, local_path(active_shift_url_for_user(user, row.shift)), False
    return None


def authorize_closure_alert(event):
    current = _receipt(kind=event.kind, event_key=event.event_key, user_id=event.user_id)
    return current is not None and event.action_url == current[2]


def closure_alert_content(*, kind, event_key, user_id):
    current = _receipt(kind=kind, event_key=event_key, user_id=user_id)
    if current is None:
        return None
    row, _user, _path, own = current
    noun = 'application' if row.intent_kind == ShiftOpportunityClosure.Kind.INTEREST else 'offer'
    if own:
        return (f'Your {noun} for shift #{row.shift_reference} was closed because you have a confirmed booking '
                'for overlapping work. Your confirmed booking has not changed.')
    return (f'A worker\'s {noun} for shift #{row.shift_reference} was closed because they were booked elsewhere '
            'for overlapping work. Review the remaining applicants and offers for this shift.')
