"""Read-only form seed for copying previously advertised work at one pharmacy."""
from datetime import timedelta

from django.db.models import Exists, OuterRef
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import NotFound
from rest_framework.response import Response

from organizations.access import user_can_manage_pharmacy
from organizations.timezone import get_pharmacy_timezone
from shifts.models import Shift
from shifts.posting_drafts import PrivateDraftView, get_pharmacy
from shifts.selectors import slot_occurrence_ended


def _last_advertised_date(slot):
    if not slot.is_recurring:
        return None if slot.recurring_days or slot.recurring_end_date else slot.date
    if (
        not slot.recurring_end_date or slot.recurring_end_date <= slot.date
        or not isinstance(slot.recurring_days, list) or not slot.recurring_days
        or any(type(day) is not int or not 0 <= day <= 6 for day in slot.recurring_days)
    ):
        return None
    for offset in range(min(6, (slot.recurring_end_date - slot.date).days) + 1):
        day = slot.recurring_end_date - timedelta(days=offset)
        # Match the weekday encoding used by expand_shift_slots, Sunday = 0.
        if (day.weekday() + 1) % 7 in slot.recurring_days:
            return day
    return None


def with_copy_source_status(queryset):
    """Annotate once in the source query; attendance records never advertised a job."""
    return queryset.annotate(copy_source_is_attendance_backfill=Exists(
        Shift.objects.filter(pk=OuterRef('pk'), provisional_backfills__isnull=False),
    ))


def copy_clock_windows(source, *, now):
    """Return closed advertised clock windows, or an empty list for an ineligible source."""
    if (getattr(source, 'copy_source_is_attendance_backfill', True)
            or source.is_roster_container or source.dedicated_user_id is not None
            or source.withdrawn_at is not None or source.public_hidden_at is not None):
        return []
    local_now = now.astimezone(get_pharmacy_timezone(source.pharmacy))
    windows = {}
    local_date, local_time = local_now.date(), local_now.time()
    # .all() reuses History's bulk prefetch; sort as the seed already does.
    for slot in sorted(source.slots.all(), key=lambda slot: (slot.date, slot.start_time, slot.pk)):
        day = _last_advertised_date(slot)
        start, end = slot.start_time.strftime('%H:%M'), slot.end_time.strftime('%H:%M')
        if (slot.unpublished_at is not None or day is None or day > local_date or start == end
                or not slot_occurrence_ended(day, slot.start_time, slot.end_time, local_date, local_time)):
            # A history card can also represent open/future work. Do not seed
            # a fresh post from only the expired portion of an active source.
            return []
        windows[start, end] = {'start_time': start, 'end_time': end}
    return list(windows.values())


def _list(value):
    return value if isinstance(value, list) else []


def _job_fields(shift):
    # A source is neither an editable shift nor a serialized booking or pharmacy.
    # Enumerate only reusable job fields, including the fields within support rows.
    return {
        'roleNeeded': shift.role_needed,
        'employmentType': shift.employment_type,
        'description': shift.description or '',
        'workloadTags': [tag for tag in _list(shift.workload_tags) if isinstance(tag, str)],
        'supportOnShift': [
            {'role': row['role'], 'count': row['count']}
            for row in _list(shift.support_on_shift)
            if isinstance(row, dict) and isinstance(row.get('role'), str) and type(row.get('count')) is int
        ],
        'mustHave': [skill for skill in _list(shift.must_have) if isinstance(skill, str)],
        'niceToHave': [skill for skill in _list(shift.nice_to_have) if isinstance(skill, str)],
        'singleUserOnly': shift.single_user_only,
        'flexibleTiming': shift.flexible_timing,
    }


class PostingCopySeedView(PrivateDraftView):
    def get(self, request, shift_id):
        pharmacy = get_pharmacy(request.query_params.get('pharmacy_id'))
        if not user_can_manage_pharmacy(request.user, pharmacy):
            raise NotFound()
        sources = with_copy_source_status(Shift.objects.select_related('pharmacy'))
        source = get_object_or_404(sources, pk=shift_id, pharmacy=pharmacy)
        windows = copy_clock_windows(source, now=timezone.now())
        if not windows:
            raise NotFound()
        return Response({'pharmacy_id': pharmacy.pk, 'draft': _job_fields(source), 'clock_windows': windows})
