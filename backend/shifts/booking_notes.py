"""Private information for booked work, without changes to accepted terms."""
from uuid import UUID

from django.contrib.auth import get_user_model
from django.db import transaction
from django.dispatch import Signal
from rest_framework.exceptions import APIException, NotFound, ValidationError

from infrastructure.request_fingerprint import request_fingerprint
from organizations.access import user_can_manage_pharmacy
from shifts.booking import lock_booking_offers, lock_booking_workers
from shifts.models import BookingInformationNote, Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment
from shifts.occurrences import assignment_occurrence

KIND = 'booking_note_added'
ACTION_URL = '/dashboard/alerts'
booking_note_notice = Signal()


class BookingNoteConflict(APIException):
    status_code = 409
    default_detail = 'This booking changed. Refresh it before adding a note.'


def active_actor(actor):
    user = get_user_model().objects.filter(pk=getattr(actor, 'pk', None), is_active=True,
                                          deleted_at__isnull=True).first()
    if user is None:
        raise NotFound()
    return user


def current_bookings(shift):
    # An existing assignment is the confirmation evidence. Pending offers and
    # unpublished/internal roster drafts are not a private booking-note audience.
    return shift.slot_assignments.filter(cover_released_at__isnull=True,
        slot__unpublished_at__isnull=True).select_related('slot', 'source_offer', 'user', 'shift__pharmacy')


def available_booking(row):
    return bool(not row.shift.is_roster_container and row.cover_released_at is None
        and row.slot.unpublished_at is None and row.user.is_active and row.user.deleted_at is None
        and row.slot.shift_id == row.shift_id
        and (row.slot_date or row.slot.date) is not None
        and (row.source_offer.status == ShiftOffer.Status.ACCEPTED and row.source_offer.shift_id == row.shift_id
             and row.source_offer.user_id == row.user_id if row.source_offer_id else not row.is_rostered))


def booking_context(row):
    occurrence = assignment_occurrence(row)
    context = {**occurrence, 'shift_id': row.shift_id, 'pharmacy_id': row.shift.pharmacy_id,
        'worker_id': row.user_id, 'worker_name': row.user.get_full_name() or 'Booked worker',
        'offer_id': row.source_offer_id,
        'terms_version': request_fingerprint(row.engagement_terms_snapshot or {})}
    return context, request_fingerprint(context)


def note_integrity(row):
    return request_fingerprint({'shift': row.shift_reference, 'assignment': row.assignment_reference,
        'pharmacy': row.pharmacy_reference, 'worker': row.worker_id, 'author': row.author_reference,
        'body': row.body, 'context': row.context, 'booking_version': row.booking_version})


def can_read_note(row, actor):
    return bool(actor and actor.is_active and actor.deleted_at is None and row.shift_id
        and row.shift_id == row.shift_reference and row.shift.pharmacy_id == row.pharmacy_reference
        and row.context.get('assignment_id') == row.assignment_reference
        and row.context.get('worker_id') == row.worker_id
        and row.context.get('shift_id') == row.shift_reference
        and row.context.get('pharmacy_id') == row.pharmacy_reference
        and note_integrity(row) == row.integrity_hash
        and (actor.pk == row.worker_id or user_can_manage_pharmacy(actor, row.shift.pharmacy)))


def note_summary(row):
    context = row.context
    return {'id': str(row.pk), 'assignment_id': row.assignment_reference,
        **{field: context[field] for field in ('worker_name', 'date', 'start_time', 'end_time', 'timezone')},
        'body': row.body, 'created_at': row.created_at.isoformat(),
        'author_label': context.get('author_label', 'Pharmacy manager')}


def booking_notes_panel(shift, actor):
    actor = active_actor(actor)
    manager = user_can_manage_pharmacy(actor, shift.pharmacy)
    queryset = BookingInformationNote.objects.filter(shift=shift).select_related('shift__pharmacy')
    if not manager:
        queryset = queryset.filter(worker=actor)
        if not shift.slot_assignments.filter(user=actor).exists() and not queryset.exists():
            raise NotFound()
    notes = [note_summary(row) for row in queryset.order_by('created_at', 'pk') if can_read_note(row, actor)]
    bookings = []
    for row in current_bookings(shift).order_by('slot_date', 'pk'):
        if (manager or row.user_id == actor.pk) and available_booking(row):
            context, version = booking_context(row)
            bookings.append({**{field: context[field] for field in (
                'assignment_id', 'worker_name', 'date', 'start_time', 'end_time', 'timezone')}, 'version': version})
    return {'can_write': manager, 'bookings': bookings, 'notes': notes}


def _body(data):
    expected = {'assignment_id', 'expected_booking_version', 'request_id', 'body'}
    if not isinstance(data, dict) or set(data) != expected:
        raise ValidationError('Send the selected booking, current version, request identity and note.')
    if type(data['assignment_id']) is not int or data['assignment_id'] <= 0:
        raise ValidationError({'assignment_id': 'Choose a confirmed booking.'})
    version, body = data['expected_booking_version'], data['body']
    if not isinstance(version, str) or len(version) != 64 or any(c not in '0123456789abcdef' for c in version):
        raise ValidationError({'expected_booking_version': 'Review the current booking first.'})
    if (not isinstance(body, str) or not 1 <= len(body.strip()) <= 2000
            or any((ord(c) < 32 and c not in '\n\r\t') or ord(c) == 127 for c in body)):
        raise ValidationError({'body': 'Write an informational note of 1 to 2000 characters.'})
    try:
        identity = UUID(str(data['request_id']))
    except (ValueError, TypeError, AttributeError):
        raise ValidationError({'request_id': 'Use a request UUID.'})
    return identity, body.strip()


def _replay(actor, identity, fingerprint):
    prior = BookingInformationNote.objects.filter(author=actor, request_id=identity).first()
    if prior and prior.request_fingerprint != fingerprint:
        raise BookingNoteConflict('This request identity belongs to a different note.')
    return prior


@transaction.atomic
def add_booking_note(*, shift_id, actor, data):
    identity, body = _body(data)
    shift = Shift.objects.select_for_update().filter(pk=shift_id).first()
    actor = active_actor(actor)
    if shift is None or not user_can_manage_pharmacy(actor, shift.pharmacy):
        raise NotFound()
    fingerprint = request_fingerprint({'shift_id': shift.pk, **data, 'request_id': str(identity), 'body': body})
    prior = _replay(actor, identity, fingerprint)
    if prior:
        return shift, False
    observed = ShiftSlotAssignment.objects.select_related('user').filter(pk=data['assignment_id'], shift=shift).first()
    if observed is None:
        raise NotFound()
    lock_booking_offers(shift, offer_ids=[observed.source_offer_id] if observed.source_offer_id else [], workers=[observed.user])
    lock_booking_workers([actor.pk, observed.user_id])
    actor = active_actor(actor)
    if not user_can_manage_pharmacy(actor, shift.pharmacy):
        raise NotFound()
    # Serializing the author also prevents one UUID creating notes on two posts.
    prior = _replay(actor, identity, fingerprint)
    if prior:
        return shift, False
    slot = ShiftSlot.objects.select_for_update().get(pk=observed.slot_id)
    row = ShiftSlotAssignment.objects.select_for_update(of=('self',)).select_related('user', 'source_offer').filter(
        pk=observed.pk, shift=shift, slot=slot, user_id=observed.user_id).first()
    if row is None:
        raise BookingNoteConflict()
    row.slot, row.shift = slot, shift
    if not available_booking(row):
        raise BookingNoteConflict('Choose currently confirmed, published work for this note.')
    context, version = booking_context(row)
    if version != data['expected_booking_version']:
        raise BookingNoteConflict()
    context['author_label'] = actor.get_full_name() or 'Pharmacy manager'
    note = BookingInformationNote(shift=shift, assignment=row, worker_id=row.user_id, author=actor,
        shift_reference=shift.pk, assignment_reference=row.pk, pharmacy_reference=shift.pharmacy_id,
        author_reference=actor.pk, request_id=identity, request_fingerprint=fingerprint,
        booking_version=version, context=context, body=body)
    note.integrity_hash = note_integrity(note)
    note.save()
    if not booking_note_notice.has_listeners():
        raise RuntimeError('The booking-note notification receiver is not configured.')
    booking_note_notice.send(sender=BookingInformationNote, event_key=f'booking-note:{note.pk}', kind=KIND,
                             recipient_ids=[row.user_id], action_url=ACTION_URL)
    return shift, True

