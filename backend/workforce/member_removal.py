"""Read the work retained when a pharmacy member leaves, without changing bookings."""
from datetime import timedelta
import hashlib
import json

from django.db.models import Q
from django.utils import timezone

from memberships.models import Membership
from shifts.models import ShiftSlotAssignment
from shifts.pharmacy_changes import pharmacy_booking_impact
from shifts.emails import build_roster_email_link
from shifts.events import local_path
from users.presentation import user_display_name
from workforce.leave_staffing import assignment_allows_internal_cover, assignment_interval
from workforce.models import RosterCoverVacancy, RosterPeriod
from workforce.permissions import can_manage_roster_pharmacy


def _assignment_rows(pharmacy, assignments, *, actor=None):
    from shifts.escalation import allowed_tiers

    assignments = list(assignments)
    if not assignments:
        return []
    vacancies = {row.original_assignment_id: row for row in RosterCoverVacancy.objects.filter(
        original_assignment_id__in=[assignment.pk for assignment in assignments])}
    periods = {row.week_start: row for row in RosterPeriod.objects.filter(pharmacy=pharmacy)}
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
            and not assignment.slot.is_recurring and assignment.shift.slots.count() == 1
            and (actor is None or can_manage_roster_pharmacy(actor, pharmacy)))
        result.append({
            'assignment_id': assignment.pk, 'shift_id': assignment.shift_id, 'slot_id': assignment.slot_id,
            'worker_id': assignment.user_id, 'worker_name': user_display_name(assignment.user),
            'start_at': start.isoformat(), 'end_at': end.isoformat(), 'timezone': start.tzinfo.key,
            'role': assignment.shift.role_needed, 'kind': 'INTERNAL_ROSTER' if internal else 'BOOKING',
            'can_request_cover': can_open, 'needs_unpublish': needs_unpublish,
            'cover_audiences': ['FULL_PART_TIME', *allowed_tiers(pharmacy)[1:]] if can_open else [],
            'cover_vacancy': ({'id': vacancy.pk, 'status': vacancy.status, 'audience': vacancy.audience,
                               'shift_id': vacancy.shift_id} if vacancy else None),
        })
    return sorted(result, key=lambda row: (row['start_at'], row['assignment_id']))


def membership_removal_impact(membership, *, actor=None):
    if membership.pharmacy_id:
        # No draft/published filter: unpublished internal work is still a
        # manager obligation. Exact saved occurrence times decide recency.
        assignments = ShiftSlotAssignment.objects.filter(
            user_id=membership.user_id, shift__pharmacy_id=membership.pharmacy_id,
        ).select_related('shift__pharmacy', 'slot', 'user').order_by('pk')
        rows = _assignment_rows(membership.pharmacy, assignments, actor=actor)
        bookings = pharmacy_booking_impact(membership.pharmacy, user_id=membership.user_id)
    else:
        rows, bookings = [], []
    result = {'membership_id': membership.pk, 'pharmacy_id': membership.pharmacy_id,
              'worker_id': membership.user_id, 'assignments': rows, 'confirmed_bookings': bookings,
              'roster_url': local_path(build_roster_email_link(actor, membership.pharmacy))
                  if actor is not None and membership.pharmacy_id else None}
    # The server recomputes under the worker/membership locks when DELETE is
    # committed. Changed dates, new work, cover or publication need fresh review.
    result['review_token'] = hashlib.sha256(json.dumps(result, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    return result


def removed_member_roster_work(pharmacy, assignments):
    """A live next-roster reminder, including removals made before this feature."""
    assignments = list(assignments)
    current = set(Membership.objects.filter(
        Q(is_active=True, status=Membership.Status.ACCEPTED) | Membership.roster_invite_filter(),
        pharmacy=pharmacy, user_id__in=[row.user_id for row in assignments],
    ).exclude(role='CONTACT').values_list('user_id', flat=True))
    return _assignment_rows(pharmacy, [row for row in assignments if row.user_id not in current])
