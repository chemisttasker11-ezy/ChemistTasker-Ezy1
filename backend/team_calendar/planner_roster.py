"""Read published roster availability without changing any workforce records."""
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone as utc

from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_date

from memberships.models import FAVORITE_STAFF_EMPLOYMENT_TYPES, Membership
from onboarding.verification.state import ahpra_profile, ahpra_state
from organizations.timezone import get_known_pharmacy_timezone, unambiguous_wall_time_utc
from shifts.models import ShiftSlotAssignment
from workforce.leave_staffing import assignment_interval
from workforce.models import RosterPeriod, WorkforceLeaveRequest
from workforce.roster.slot_locking import week_start


def eligible_staff(pharmacy_id):
    return Membership.objects.filter(
        pharmacy_id=pharmacy_id, user__is_active=True, is_active=True, status=Membership.Status.ACCEPTED,
    ).exclude(role='CONTACT').exclude(employment_type__in=FAVORITE_STAFF_EMPLOYMENT_TYPES)


class PlannerRoster:
    def __init__(self, pharmacy, dates, *, lock=False):
        self.pharmacy = pharmacy
        self.zone = get_known_pharmacy_timezone(pharmacy)
        self.weeks = set()
        self.by_worker = defaultdict(list)
        self.leave = defaultdict(list)
        self.register = {}
        if not self.zone or not dates:
            return
        earliest, latest = min(dates), max(dates)
        days = set(dates)
        days.update(day - timedelta(days=1) for day in dates if day > date.min)
        periods = RosterPeriod.objects.filter(
            pharmacy_id=pharmacy.pk, week_start__in={week_start(day) for day in days},
        ).order_by('pk')
        if lock:
            periods = periods.select_for_update()
        published = {period.pk: period.week_start for period in periods if period.status == RosterPeriod.Status.PUBLISHED}
        self.weeks = set(published.values())
        assignments = ShiftSlotAssignment.objects.filter(
            Q(slot_date__in=days) | Q(slot_date__isnull=True, slot__date__in=days),
            shift__pharmacy_id=pharmacy.pk, slot__roster_period_id__in=published,
            slot__unpublished_at__isnull=True, is_rostered=True, cover_released_at__isnull=True,
        ).select_related('slot', 'shift__pharmacy', 'source_offer')
        for assignment in assignments:
            start, end = assignment_interval(assignment)
            self.by_worker[assignment.user_id].append((start.astimezone(utc.utc), end.astimezone(utc.utc)))
        day_start = datetime.combine(earliest, time.min, tzinfo=self.zone)
        day_end = datetime.combine(latest + timedelta(days=1), time.min, tzinfo=self.zone)
        leaves = WorkforceLeaveRequest.objects.filter(
            pharmacy_id=pharmacy.pk, user_id__in=self.by_worker, status=WorkforceLeaveRequest.Status.APPROVED,
            start_at__lt=day_end, end_at__gt=day_start,
        ).order_by('start_at', 'end_at').values_list('user_id', 'start_at', 'end_at')
        for user_id, start, end in leaves:
            self.leave[user_id].append((start.astimezone(utc.utc), end.astimezone(utc.utc)))

    def is_published(self, day):
        return week_start(day) in self.weeks

    def available(self, member, day, due_time=None):
        if not self.zone or not member.user_id:
            return False
        if due_time is not None:
            try:
                instant = unambiguous_wall_time_utc(datetime.combine(day, due_time), self.zone)
            except ValueError:
                return False
            return (any(start <= instant < end for start, end in self.by_worker[member.user_id])
                    and not any(start <= instant < end for start, end in self.leave[member.user_id]))
        day_start = datetime.combine(day, time.min, tzinfo=self.zone).astimezone(utc.utc)
        day_end = datetime.combine(day + timedelta(days=1), time.min, tzinfo=self.zone).astimezone(utc.utc)
        for start, end in self.by_worker[member.user_id]:
            start, end = max(start, day_start), min(end, day_end)
            for leave_start, leave_end in self.leave[member.user_id]:
                if leave_end <= start:
                    continue
                if leave_start >= end:
                    break
                if start < leave_start and start < end:
                    return True
                start = max(start, leave_end)
            if start < end:
                return True
        return False

    def has_current_pharmacist_registration(self, member, day):
        if member.role != 'PHARMACIST' or not self.zone:
            return False
        if member.user_id not in self.register:
            profile = ahpra_profile(member.user)
            self.register[member.user_id] = ahpra_state(profile) if profile is not None else None
        state = self.register[member.user_id]
        if not state or state['state'] != 'ok' or (state.get('registration_type') or '').casefold() != 'general':
            return False
        try:
            expiry = parse_date(state.get('expiry_date') or '')
        except (TypeError, ValueError):
            return False
        return bool(expiry and expiry >= max(day, timezone.localdate(timezone=self.zone)))
