"""Remove future posted and public-source roster bookings after an AHPRA restriction."""
import logging
from datetime import datetime, timedelta

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from users.task_dispatch import async_task
from organizations.timezone import get_booking_timezone
from shifts.events import booking_catalogue_handles_delivery, publish_booking_alert, unpaid_offer_cancelled
from shifts.occurrences import accepted_occurrences
from shifts.models import ShiftOffer, ShiftSlotAssignment, SuspensionRepostCredit
from shifts.notifications import notify_shift_change, notify_shift_managers, shift_manager_recipients
from shifts.history import _protect_assignment_history
from shifts.pricing import expand_shift_slots

logger = logging.getLogger(__name__)


@transaction.atomic
def cancel_upcoming_assignments(user, *, reason='their AHPRA registration is paused', cancel=True):
    """With cancel=False, report eligible upcoming bookings as retained without changing them."""
    if not settings.AHPRA_ENFORCEMENT_ENABLED:
        return {'cancelled': [], 'retained': []}
    now = timezone.now()

    def upcoming(shift, day, start, terms=None):
        return datetime.combine(day, start, get_booking_timezone(shift.pharmacy, terms)) > now

    # Today's start time is checked below: a negotiated offer can move it away from the slot template.
    nearby = now.date() - timedelta(days=1)
    from_today = Q(slot_date__gte=nearby) | Q(slot_date__isnull=True, slot__date__gte=nearby)
    posted_or_public = Q(shift__is_roster_container=False) | Q(engagement_terms_snapshot__booking_source='PUBLIC')
    # Assignment deletions can lock roster weeks through their signals.
    offers = list(ShiftOffer.objects.select_for_update(of=('self',)).filter(
        posted_or_public, user=user,
        status__in=[ShiftOffer.Status.ACCEPTED, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT],
    ).select_related('shift__pharmacy', 'slot').order_by('pk'))
    assignments = list(ShiftSlotAssignment.objects.select_for_update(of=('self',))
                       .filter(from_today, posted_or_public, user=user, cover_released_at__isnull=True)
                       .select_related('shift__pharmacy', 'slot', 'source_offer'))
    cancelled, retained, confirmed = {}, {}, {}
    for assignment in assignments:
        offer = assignment.source_offer
        day = assignment.slot_date or assignment.slot.date
        if not upcoming(assignment.shift, day, (offer and offer.offered_start_time) or assignment.slot.start_time,
                        assignment.engagement_terms_snapshot):
            continue
        key = (assignment.shift_id, day)
        if not cancel:
            retained[key] = (assignment.shift, day)
            continue
        try:
            _protect_assignment_history(assignment)
        except ValidationError:
            logger.warning('AHPRA suspension kept assignment %s: linked leave/attendance/invoice history', assignment.pk)
            retained[key] = (assignment.shift, day)
            continue
        cancelled[key] = (assignment.shift, day)
        confirmed[key] = assignment.pk
        # An AHPRA restriction must also remove published roster bookings. QuerySet.delete keeps deletion signals.
        ShiftSlotAssignment.objects.filter(pk=assignment.pk).delete()
        if offer is not None and not assignment.shift.is_roster_container:
            # Retain immutable identifiers without locking the shift from the AHPRA reconciliation transaction.
            SuspensionRepostCredit.objects.get_or_create(
                cancelled_assignment_id=assignment.pk,
                defaults=dict(pharmacy_id=assignment.shift.pharmacy_id, shift_id=assignment.shift_id,
                              slot_id=assignment.slot_id, work_date=day, suspension_source_offer_id=offer.pk),
            )
    for offer in offers:
        future = [(entry['slot'], entry['date']) for entry in accepted_occurrences(offer, expand_shift_slots(offer.shift))
                  if upcoming(offer.shift, entry['date'], offer.offered_start_time or entry['start_time'])]
        if not future and (not cancel or offer.status != ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT
                           or offer.shift.slots.exists()):
            continue
        if not cancel:
            retained.update({(offer.shift_id, day): (offer.shift, day) for _, day in future})
            continue
        # Keep a partially worked recurring offer as historical evidence.
        if not offer.slot_assignments.exists() and not any((offer.shift_id, day) in retained for _, day in future):
            update_fields = ['status', 'updated_at']
            if offer.status == ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT:
                # Keep a durable retry marker on legacy offers and release after dropping the AHPRA/offer locks.
                offer.pay_by_at = offer.pay_by_at or timezone.now()
                update_fields.append('pay_by_at')
                transaction.on_commit(lambda shift_id=offer.shift_id, offer_id=offer.pk:
                                      unpaid_offer_cancelled.send(sender=ShiftOffer, shift_id=shift_id, offer_id=offer_id),
                                      robust=True)
            offer.status = ShiftOffer.Status.DECLINED
            offer.save(update_fields=update_fields)
        for _, day in future:
            if (offer.shift_id, day) not in retained:
                cancelled[(offer.shift_id, day)] = (offer.shift, day)
    rows = []
    for shift, day in cancelled.values():
        if (shift.pk, day) in retained:
            continue  # The booking still exists; managers must not be told it was cancelled.
        row = {'id': shift.pk, 'date': day.isoformat(), 'pharmacy': shift.pharmacy.name, 'pharmacy_id': shift.pharmacy_id}
        rows.append(row)
        confirmation_id = confirmed.get((shift.pk, day))
        if confirmation_id and booking_catalogue_handles_delivery():
            from shifts.events import publish_active_shift_alert
            publish_active_shift_alert(
                event_key=f'assignment:{confirmation_id}:suspension-cancelled', kind='suspension_cancellation_confirmed',
                users=[user, *shift_manager_recipients(shift)], shift=shift,
            )
        else:
            transaction.on_commit(lambda shift=shift, row=row: _announce_cancellation(shift, row, reason, user), robust=True)
    return {'cancelled': rows, 'retained': [
        {'id': shift.pk, 'date': day.isoformat(), 'pharmacy': shift.pharmacy.name, 'pharmacy_id': shift.pharmacy_id}
        for shift, day in retained.values()
    ]}


def _announce_cancellation(shift, row, reason, worker):
    message = f"A worker's booking for shift {shift.pk} on {row['date']} at {row['pharmacy']} was cancelled because {reason}."
    recipients = _announce(shift, row, 'Shift booking cancelled', message, 'shift_cancelled', include_org_wide=False)
    notify_shift_change(
        shift, kind='shift_cancelled', title='Shift booking cancelled', workers=[worker],
        already_notified=[manager.pk for manager in recipients], include_managers=False,
    )


def announce_bookings(rows, *, title, message):
    """Tell each booking's pharmacy owner/admins (in-app and email) about it; message(row) builds the text."""
    from shifts.models import Shift
    shifts = Shift.objects.select_related('pharmacy').in_bulk({row['id'] for row in rows})
    for row in rows:
        _announce(shifts[row['id']], row, title, message(row), 'shift_booking_attention')


def _announce(shift, row, title, message, kind, *, include_org_wide=True):
    recipients = notify_shift_managers(
        shift, title=title, body=message, kind=kind, payload={'date': row['date']}, include_org_wide=include_org_wide,
    )
    emails = sorted({recipient.email for recipient in recipients if recipient.email})
    if emails:
        async_task('users.tasks.send_async_email', subject=title, recipient_list=emails,
                   template_name='emails/ahpra_status.html', text_template='emails/ahpra_status.txt',
                   context={'message': message}, suppress_auto_notification=True)
    return recipients
