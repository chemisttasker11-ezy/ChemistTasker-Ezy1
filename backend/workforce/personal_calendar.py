"""Own confirmed/rostered work only, using canonical accepted occurrences.

No pharmacy communication event, note, birthday, rate or colleague is read.
"""
from datetime import timedelta, timezone as datetime_timezone
from django.db.models import Q
from rest_framework.exceptions import ValidationError
from shifts.models import ShiftSlotAssignment, ShiftOffer
from shifts.engagement import KIND_STAFF_EMPLOYMENT, KIND_INDEPENDENT_CONTRACTOR, KIND_SHIFT_EMPLOYMENT
from talent.personal_calendar import personal_busy_conflict
from workforce.leave_staffing import assignment_interval
from workforce.models import RosterPeriod, WorkforceLeaveRequest


def own_work_calendar(user, start, end):
    nearby = (start.date() - timedelta(days=2), end.date() + timedelta(days=2))
    assignments = list(ShiftSlotAssignment.objects.filter(user=user, cover_released_at__isnull=True,
        slot__unpublished_at__isnull=True).filter(Q(slot_date__range=nearby) |
        Q(slot_date__isnull=True, slot__date__range=nearby)).select_related(
            'slot__roster_period', 'shift__pharmacy', 'source_offer').order_by('pk'))
    periods = {(row.pharmacy_id, row.week_start): row for row in RosterPeriod.objects.filter(
        pharmacy_id__in={row.shift.pharmacy_id for row in assignments},
        week_start__range=(nearby[0] - timedelta(days=6), nearby[1]),
    )}
    leaves = list(WorkforceLeaveRequest.objects.filter(user=user, status='APPROVED',
                                                     start_at__lt=end, end_at__gt=start).order_by('start_at', 'pk'))
    rows = []
    for assignment in assignments:
        outside = assignment.engagement_kind in (KIND_INDEPENDENT_CONTRACTOR, KIND_SHIFT_EMPLOYMENT)
        if outside or assignment.source_offer_id:
            offer = assignment.source_offer
            if not offer or offer.status != ShiftOffer.Status.ACCEPTED or offer.user_id != user.pk or offer.shift_id != assignment.shift_id:
                continue
            kind = 'BOOKING'
        elif assignment.engagement_kind == KIND_STAFF_EMPLOYMENT or assignment.is_rostered:
            day = assignment.slot_date or assignment.slot.date
            period = assignment.slot.roster_period or periods.get((assignment.shift.pharmacy_id, day - timedelta(days=day.weekday())))
            if not period or period.status not in ('PUBLISHED', 'ARCHIVED'):
                continue
            kind = 'ROSTER'
        else:
            continue
        try:
            first, last = assignment_interval(assignment)
            # Reject nonexistent DST wall times, not silently shift exported work.
            for instant in (first, last):
                if instant.astimezone(datetime_timezone.utc).astimezone(instant.tzinfo).replace(tzinfo=None) != instant.replace(tzinfo=None):
                    raise ValueError('Invalid local time')
        except (AttributeError, KeyError, ValueError, TypeError):
            raise ValidationError('An assigned work time needs review. Calendar synchronization was not changed.')
        if first >= end or last <= start:
            continue
        # Segment identities use the persisted leave boundary, not its list position.
        # Removing a leading segment must not rename an unchanged later segment.
        pieces = [(first, last, 0)]
        if kind == 'ROSTER':
            for leave in leaves:
                if leave.pharmacy_id != assignment.shift.pharmacy_id:
                    continue
                next_pieces = []
                for lower, upper, boundary in pieces:
                    if leave.end_at <= lower or leave.start_at >= upper:
                        next_pieces.append((lower, upper, boundary))
                    else:
                        if lower < leave.start_at:
                            next_pieces.append((lower, leave.start_at, boundary))
                        if leave.end_at < upper:
                            next_pieces.append((leave.end_at, upper, leave.pk))
                pieces = next_pieces
        for lower, upper, boundary in pieces:
            rows.append({'key': f'work-{assignment.pk}-{boundary}', 'kind': kind,
                'start_at': lower.isoformat(), 'end_at': upper.isoformat(), 'timezone': first.tzinfo.key,
                'busy_conflict': personal_busy_conflict(user.pk, lower, upper)})
    return rows
