"""Shift-owned lifecycle events consumed by other installed domains."""
from django.dispatch import Signal


# Sent inside the activation transaction, after assignment settlement is updated.
# Receivers may refuse a locked period; otherwise persist invalidation now and
# defer background work until commit. The producer must roll back refusals.
payroll_activated = Signal()

# Billing may refuse another payment route while a card checkout can collect.
before_fulfillment = Signal()

# Sent after a cancelled unpaid offer is committed so billing can release its checkout.
unpaid_offer_cancelled = Signal()

# Billing must positively confirm that no unresolved provider/ledger ownership
# can collect for the pending intent. The caller holds its posting lock.
pending_intent_closure_allowed = Signal()

# Sent inside the model save transaction before settlement-linked assignment inputs change.
assignment_changing = Signal()

# Workforce owns internal staffing/leave eligibility. Legacy shift transport
# asks the installed owner before writing a direct staff roster assignment.
roster_assignment_admission = Signal()


# Booking-domain events consumed by optional notification transports.
booking_alert = Signal()
# Optional offer conditions persist their notice with the same domain command.
offer_requirements_alert = Signal()


def publish_booking_alert(*, event_key, kind, recipient_ids, action_url=''):
    from django.db import transaction

    if not booking_alert.has_listeners():
        return
    transaction.on_commit(lambda: booking_alert.send_robust(
        sender=booking_alert, event_key=event_key, kind=kind,
        recipient_ids=recipient_ids, action_url=action_url,
    ), robust=True)


def booking_catalogue_handles_delivery():
    """The assembled M14 receiver owns catalogue messages when connected."""
    return booking_alert.has_listeners()


def local_path(url):
    from urllib.parse import urlsplit
    parts = urlsplit(url)
    return (parts.path or '/') + (f'?{parts.query}' if parts.query else '')


def publish_active_shift_alert(*, event_key, kind, users, shift):
    from shifts.emails import active_shift_url_for_user
    for user in {user.pk: user for user in users}.values():
        publish_booking_alert(event_key=event_key, kind=kind, recipient_ids=[user.pk],
                              action_url=local_path(active_shift_url_for_user(user, shift)))


def publish_offer_alert(*, event_key, kind, offer):
    from shifts.emails import worker_offer_url
    from shifts.notifications import shift_manager_recipients
    shift = offer.shift
    managers = [u for u in shift_manager_recipients(shift) if u.pk != offer.user_id]
    publish_booking_alert(event_key=f'{event_key}:worker' if managers else event_key, kind=kind, recipient_ids=[offer.user_id],
                          action_url=local_path(worker_offer_url(offer.user, shift, offer)))
    publish_active_shift_alert(event_key=f'{event_key}:manager', kind=kind, users=managers, shift=shift)


def publish_offer_expired(offer):
    if not offer.shift.is_roster_container:
        publish_offer_alert(event_key=f'offer:{offer.pk}:expired', kind='offer_expired', offer=offer)
