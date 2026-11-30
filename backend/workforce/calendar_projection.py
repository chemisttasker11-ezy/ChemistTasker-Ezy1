"""Current manager-only daily roster, leave and cover projection."""
from datetime import datetime, time, timedelta
from django.db.models import Q
from organizations.timezone import get_pharmacy_timezone
from shifts.engagement import KIND_STAFF_EMPLOYMENT, KIND_INDEPENDENT_CONTRACTOR, KIND_SHIFT_EMPLOYMENT
from shifts.models import ShiftSlotAssignment, ShiftOffer
from workforce.leave_staffing import assignment_interval
from workforce.models import RosterCoverVacancy, RosterPeriod, WorkforceLeaveRequest
from workforce.permissions import require_manage_roster_pharmacy


def daily_workforce(user, pharmacy, work_date):
    require_manage_roster_pharmacy(user, pharmacy)
    zone = get_pharmacy_timezone(pharmacy)
    first = datetime.combine(work_date, time.min, zone)
    last = datetime.combine(work_date + timedelta(days=1), time.min, zone)
    nearby = (work_date - timedelta(days=2), work_date + timedelta(days=1))
    leaves = list(WorkforceLeaveRequest.objects.filter(pharmacy=pharmacy, status='APPROVED',
        start_at__lt=last, end_at__gt=first).select_related('user').order_by('start_at', 'id'))
    assignments = list(ShiftSlotAssignment.objects.filter(shift__pharmacy=pharmacy).filter(
        Q(slot_date__range=nearby) | Q(slot_date__isnull=True, slot__date__range=nearby),
    ).select_related('slot__roster_period', 'shift__pharmacy', 'source_offer', 'user').order_by('slot_date', 'id'))
    source_days = {row.slot_date or row.slot.date for row in assignments}
    weeks = {day - timedelta(days=day.weekday()) for day in source_days}
    periods = {row.week_start: row for row in RosterPeriod.objects.filter(pharmacy=pharmacy, week_start__in=weeks)}
    roster = []
    for row in assignments:
        outside = row.engagement_kind in (KIND_INDEPENDENT_CONTRACTOR, KIND_SHIFT_EMPLOYMENT)
        if outside:
            offer = row.source_offer
            if not offer or offer.status != ShiftOffer.Status.ACCEPTED or offer.user_id != row.user_id or offer.shift_id != row.shift_id:
                continue
            publication = 'CONFIRMED'
        elif row.engagement_kind == KIND_STAFF_EMPLOYMENT or (row.is_rostered and not row.source_offer_id):
            day = row.slot_date or row.slot.date
            period = row.slot.roster_period or periods.get(day-timedelta(days=day.weekday()))
            publication = period.status if period else 'DRAFT'
        else:
            continue
        try:
            start, end = assignment_interval(row)
        except (AttributeError, KeyError, ValueError, TypeError):
            continue
        if start >= last or end <= first:
            continue
        if row.slot.unpublished_at:
            publication = 'UNPUBLISHED'
        affected = [leave for leave in leaves if leave.user_id == row.user_id and leave.start_at < end and leave.end_at > start]
        cursor, boundary = max(start, first), min(end, last)
        available = []
        if not row.cover_released_at:
            for leave in affected:
                if leave.start_at > cursor:
                    available.append({'start_at': cursor.isoformat(), 'end_at': min(leave.start_at, boundary).isoformat()})
                cursor = max(cursor, leave.end_at)
                if cursor >= boundary:
                    break
            if cursor < boundary:
                available.append({'start_at': cursor.isoformat(), 'end_at': boundary.isoformat()})
        roster.append({'assignment_id': row.pk, 'worker_id': row.user_id,
            'worker_name': row.user.get_full_name() or row.user.email, 'role': row.shift.role_needed,
            'kind': 'CONFIRMED_BOOKING' if outside else 'STAFF_ROSTER', 'publication_status': publication,
            'start_at': start.isoformat(), 'end_at': end.isoformat(), 'timezone': start.tzinfo.key,
            'released_for_cover': bool(row.cover_released_at), 'leave_ids': [leave.pk for leave in affected],
            'available_intervals': available, 'counts_as_staffing': bool(available) and publication in ('PUBLISHED', 'CONFIRMED')})
    cover = []
    vacancies = RosterCoverVacancy.objects.filter(shift__pharmacy=pharmacy, work_date__range=nearby).select_related(
        'original_assignment__slot', 'original_assignment__shift__pharmacy', 'original_assignment__source_offer')
    for row in vacancies.order_by('pk'):
        start, end = assignment_interval(row.original_assignment)
        if start < last and end > first:
            cover.append({'id': row.pk, 'status': row.status, 'work_date': row.work_date.isoformat(),
                'original_assignment_id': row.original_assignment_id, 'filled_assignment_id': row.filled_assignment_id,
                'audience': row.audience, 'shift_id': row.shift_id, 'leave_id': row.leave_id,
                'start_at': start.isoformat(), 'end_at': end.isoformat()})
    return {'roster': roster, 'available_worker_count': len({row['worker_id'] for row in roster if row['counts_as_staffing']}),
        'approved_leave': [{'id': row.pk, 'worker_id': row.user_id, 'worker_name': row.user.get_full_name() or row.user.email,
            'leave_type': row.leave_type, 'start_at': row.start_at.isoformat(), 'end_at': row.end_at.isoformat(),
            'staffing_decisions': row.staffing_decisions} for row in leaves], 'cover': cover}
