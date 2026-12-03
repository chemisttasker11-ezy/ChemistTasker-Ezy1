"""Read-only manager review of existing roster work, shared with member removal."""
from datetime import timedelta

from django.db.models import Count
from django.utils import timezone

from shifts.models import ShiftSlot
from users.presentation import user_display_name
from workforce.leave_staffing import assignment_allows_internal_cover, assignment_interval
from workforce.models import RosterCoverVacancy, RosterPeriod
from workforce.permissions import can_manage_roster_pharmacy


def roster_cover_review_rows(pharmacy, assignments, *, actor=None):
    from shifts.escalation import allowed_tiers
    from organizations.regional_escalation import available_regions

    assignments = list(assignments)
    if not assignments:
        return []
    vacancies = {row.original_assignment_id: row for row in RosterCoverVacancy.objects.filter(
        original_assignment_id__in=[assignment.pk for assignment in assignments])}
    periods = {row.week_start: row for row in RosterPeriod.objects.filter(pharmacy=pharmacy)}
    slot_counts = dict(ShiftSlot.objects.filter(shift_id__in={row.shift_id for row in assignments})
                       .values('shift_id').annotate(total=Count('id')).values_list('shift_id', 'total'))
    permitted = actor is None or can_manage_roster_pharmacy(actor, pharmacy)
    tiers = allowed_tiers(pharmacy) if permitted else []
    regions = available_regions(pharmacy) if 'REGION' in tiers else []
    now, result = timezone.now(), []
    for assignment in assignments:
        start, end = assignment_interval(assignment)
        vacancy = vacancies.get(assignment.pk)
        if end <= now or (assignment.cover_released_at and (vacancy is None or vacancy.status != 'OPEN')):
            continue
        period = periods.get(start.date() - timedelta(days=start.weekday()))
        needs_unpublish = bool(period and period.status == 'PUBLISHED' and not assignment.slot.unpublished_at)
        archived = bool(period and period.status == 'ARCHIVED')
        internal = bool(assignment.is_rostered and (
            assignment_allows_internal_cover(assignment) or vacancy is not None))
        can_open = bool(internal and start > now and not archived
            and not assignment.slot.is_recurring and slot_counts.get(assignment.shift_id) == 1
            and permitted)
        result.append({
            'assignment_id': assignment.pk, 'shift_id': assignment.shift_id, 'slot_id': assignment.slot_id,
            'worker_id': assignment.user_id, 'worker_name': user_display_name(assignment.user),
            'start_at': start.isoformat(), 'end_at': end.isoformat(), 'timezone': start.tzinfo.key,
            'role': assignment.shift.role_needed, 'kind': 'INTERNAL_ROSTER' if internal else 'BOOKING',
            'can_request_cover': can_open, 'needs_unpublish': needs_unpublish,
            'cover_audiences': tiers if can_open else [],
            'cover_regions': regions if can_open else [],
            'cover_vacancy': ({'id': vacancy.pk, 'status': vacancy.status, 'audience': vacancy.audience,
                               'shift_id': vacancy.shift_id} if vacancy else None),
        })
    return sorted(result, key=lambda row: (row['start_at'], row['assignment_id']))

