"""Reasoned manager withdrawal before confirmation, using the booking lock order."""
import re

from django.db import transaction
from django.contrib.auth import get_user_model
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError

from organizations.access import user_can_manage_pharmacy
from shifts.booking import lock_offer_for_acceptance
from shifts.models import ShiftOffer, ShiftOfferWithdrawal


class WithdrawalConflict(APIException):
    status_code = 409
    default_detail = 'This offer was already withdrawn with a different reason. Refresh to review the recorded decision.'


def _reason(value):
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > 2000 or any(
        (ord(char) < 32 and char not in '\n\r\t') or ord(char) == 127 for char in value
    ):
        raise ValidationError({'reason': 'Enter a reason of 1 to 2000 characters.'})
    return value.strip()


def withdrawal_summary(row):
    return {'id': str(row.pk), 'offer_id': row.offer_reference, 'reason': row.reason,
            'withdrawn_at': row.created_at.isoformat()}


def _notify(row, offer):
    from shifts.emails import worker_offer_url
    from shifts.events import booking_alert, local_path

    # Persist the app/email receipt in this transaction; only its transports
    # run after commit. A retry repairs a missing receipt without duplicating it.
    if booking_alert.has_listeners():
        booking_alert.send(sender=booking_alert, event_key=f'offer:{row.offer_reference}:withdrawn',
                           kind='offer_withdrawn', recipient_ids=[row.worker_id],
                           action_url=local_path(worker_offer_url(offer.user, offer.shift, offer)))


@transaction.atomic
def withdraw_posted_offer(*, offer, actor, reason=None):
    shift, offer = lock_offer_for_acceptance(offer, offer.user)
    # A request may have waited behind confirmation while its account was
    # deactivated. Refresh authority after that wait without changing lock order.
    actor = get_user_model().objects.filter(pk=getattr(actor, 'pk', None)).first()
    if not user_can_manage_pharmacy(actor, shift.pharmacy):
        raise PermissionDenied()
    reason = _reason(reason)
    previous = ShiftOfferWithdrawal.objects.filter(offer_reference=offer.pk).first()
    if previous:
        if previous.reason != reason or offer.status != ShiftOffer.Status.DECLINED:
            raise WithdrawalConflict()
        _notify(previous, offer)
        return previous
    if shift.is_roster_container or offer.status not in (
        ShiftOffer.Status.PENDING, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
    ):
        raise ValidationError({'detail': 'This offer can no longer be withdrawn. Use the booking cancellation process for confirmed work.'})
    waiting = offer.status == ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT
    row = ShiftOfferWithdrawal.objects.create(
        offer=offer, offer_reference=offer.pk, shift_reference=shift.pk,
        pharmacy_reference=shift.pharmacy_id, worker=offer.user, actor=actor, reason=reason,
    )
    offer.status = ShiftOffer.Status.DECLINED
    offer.save(update_fields=['status', 'updated_at'])
    from shifts.reduced_dates import update_shift_after_offer_withdrawal
    update_shift_after_offer_withdrawal(shift)
    _notify(row, offer)
    if waiting:
        from shifts.events import unpaid_offer_cancelled
        transaction.on_commit(lambda: unpaid_offer_cancelled.send(
            sender=ShiftOffer, shift_id=shift.pk, offer_id=offer.pk,
        ), robust=True)
    return row


def _alert_record(*, kind, event_key, user_id):
    match = re.fullmatch(r'offer:([1-9][0-9]*):withdrawn', event_key or '')
    if kind != 'offer_withdrawn' or not match:
        return None
    return ShiftOfferWithdrawal.objects.filter(offer_reference=int(match[1]), worker_id=user_id,
                                               worker__is_active=True).first()


def authorize_withdrawal_alert(event):
    return _alert_record(kind=event.kind, event_key=event.event_key, user_id=event.user_id) is not None


def withdrawal_alert_content(*, kind, event_key, user_id):
    row = _alert_record(kind=kind, event_key=event_key, user_id=user_id)
    if row is None:
        return None
    # Deliberately contains no pharmacy identity, manager contact or live profile
    # data. The reason is the exact message the manager chose for this worker.
    return f'The pharmacy withdrew offer #{row.offer_reference}.\n\nReason from the manager:\n{row.reason}'
