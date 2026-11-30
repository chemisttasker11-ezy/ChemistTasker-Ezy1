"""Queued booking notes use the current recipient and recorded booking context."""
import re

from django.contrib.auth import get_user_model

from shifts.booking_notes import ACTION_URL, KIND, available_booking, booking_context, can_read_note
from shifts.models import BookingInformationNote


def _receipt(kind, event_key, user_id):
    match = re.fullmatch(r'booking-note:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})', event_key or '')
    if kind != KIND or match is None:
        return None
    user = get_user_model().objects.filter(pk=user_id, is_active=True, deleted_at__isnull=True).first()
    row = BookingInformationNote.objects.select_related(
        'shift__pharmacy', 'assignment__slot', 'assignment__source_offer', 'assignment__user',
        'assignment__shift__pharmacy').filter(pk=match[1], worker_id=user_id).first()
    if row is None or not can_read_note(row, user) or row.assignment_id != row.assignment_reference:
        return None
    assignment = row.assignment
    if (assignment.user_id != row.worker_id or assignment.shift_id != row.shift_id
            or not available_booking(assignment) or booking_context(assignment)[1] != row.booking_version):
        return None
    return row


def authorize_booking_note(event):
    return event.action_url == ACTION_URL and _receipt(event.kind, event.event_key, event.user_id) is not None


def booking_note_content(*, kind, event_key, user_id):
    row = _receipt(kind, event_key, user_id)
    if row is None:
        return None
    context = row.context
    return (f"{context.get('author_label', 'The pharmacy manager')} added a note for your booked shift "
        f"#{row.shift_reference}, booking #{row.assignment_reference}, {context['date']} "
        f"{context['start_time']}–{context['end_time']} ({context['timezone']}):\n\n{row.body}\n\n"
        'This is information for this booking. It does not change the agreed hours, pay or work site.')

