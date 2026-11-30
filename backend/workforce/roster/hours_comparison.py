"""GM-06-Q03: payroll planning information, never a pay or admission rule."""
from collections import defaultdict
from datetime import timedelta

from django.core.exceptions import ValidationError
from django.db.models import Q

from memberships.models import Membership
from shifts.breaks import planned_break_summary
from shifts.models import ShiftSlotAssignment
from users.presentation import user_display_name
from workforce.employment_terms import normalise_part_time_pattern
from workforce.leave_staffing import assignment_interval
from workforce.models import EmploymentEngagement, MembershipWorkSettings


def _members(period):
    if not period.pharmacy.use_chemisttasker_payroll:
        return Membership.objects.none()
    return Membership.objects.filter(pharmacy_id=period.pharmacy_id, employment_type='PART_TIME',
        is_active=True, status=Membership.Status.ACCEPTED, user__is_active=True,
        user__deleted_at__isnull=True).exclude(role='CONTACT').select_related('user').order_by('pk')


def roster_hours_worker_ids(period):
    # Include a part-timer with no shifts: zero rostered hours can still differ
    # from their agreement. Publication uses its existing worker mutex for them.
    return _members(period).values_list('user_id', flat=True)


def _agreement(member, period):
    terms = list(EmploymentEngagement.objects.filter(membership=member,
        effective_from__lte=period.week_end).filter(
        Q(effective_to__isnull=True) | Q(effective_to__gte=period.week_start)).order_by('effective_from', 'pk'))
    if terms:
        patterns = {}
        try:
            for row in terms:
                if row.employment_type != 'PART_TIME':
                    return None  # Do not apply today's part-time label to other dated terms.
                patterns[row.pk] = normalise_part_time_pattern(row.ordinary_hours_pattern)
        except ValidationError:
            return None  # Retained incomplete terms do not establish ordinary hours.
        expected, sources = {}, {}
        for offset in range(7):
            day = period.week_start + timedelta(days=offset)
            active = [row for row in terms if row.effective_from <= day and (row.effective_to is None or day <= row.effective_to)]
            if len(active) != 1:
                return None  # The existing missing/expired-terms validation owns gaps.
            row = active[0]
            planned = next((item for item in patterns[row.pk]['days'] if item['weekday'] == day.weekday()), None)
            expected[day] = planned
            sources[row.pk] = {'engagement_id': str(row.public_id), 'effective_from': str(row.effective_from),
                'effective_to': str(row.effective_to) if row.effective_to else None,
                'ordinary_hours_pattern': patterns[row.pk]}
        return {'source': 'DATED_ORDINARY_HOURS', 'minutes': sum(row['ordinary_minutes'] for row in expected.values() if row),
                'days': expected, 'evidence': list(sources.values())}
    settings = MembershipWorkSettings.objects.filter(membership=member).first()
    if (settings is None or settings.contracted_weekly_minutes is None
            or (settings.effective_from and settings.effective_from > period.week_start)):
        return None
    return {'source': 'CONTRACTED_WEEKLY_MINUTES', 'minutes': settings.contracted_weekly_minutes, 'days': None,
            'evidence': [{'work_settings_id': settings.pk, 'effective_from': str(settings.effective_from) if settings.effective_from else None,
                          'contracted_weekly_minutes': settings.contracted_weekly_minutes}]}


def roster_hours_warnings(period, assignments):
    if not period.pharmacy.use_chemisttasker_payroll:
        return []
    by_worker = defaultdict(list)
    for assignment in assignments:
        if not assignment.cover_released_at:
            by_worker[assignment.user_id].append(assignment)
    warnings = []
    seen_workers = set()
    for member in _members(period):
        if member.user_id in seen_workers:
            continue
        seen_workers.add(member.user_id)
        all_rows = by_worker[member.user_id]
        rows = [row for row in all_rows if row.settlement_channel == 'PAYROLL'
                and not row.source_offer_id and row.engagement_kind not in ('INDEPENDENT_CONTRACTOR', 'SHIFT_EMPLOYMENT')]
        if all_rows and not rows:
            continue  # INVOICE, TIMESHEET_ONLY and outside bookings never imply payroll work.
        if not all_rows and ShiftSlotAssignment.objects.filter(user_id=member.user_id,
                shift__pharmacy_id=period.pharmacy_id, cover_released_at__isnull=True,
                slot_date__range=(period.week_start, period.week_end)).exists():
            continue  # A week containing only posted/invoice work is not an empty employee roster.
        agreement = _agreement(member, period)
        if agreement is None:
            continue
        minutes, actual_days, assignment_ids = 0, defaultdict(list), []
        for row in rows:
            start, end = assignment_interval(row)
            breaks = planned_break_summary(row.slot, work_date=row.slot_date or row.slot.date,
                                           terms=row.engagement_terms_snapshot)
            # Paid planned breaks remain inside the paid span. Preserve the
            # canonical legacy scalar's unpaid meaning without a second deduction.
            paid_span = max(0, round((end - start).total_seconds() / 60) - breaks['planned_unpaid_break_minutes'])
            minutes += paid_span
            actual_days[start.date()].append({'start_time': start.strftime('%H:%M'), 'end_time': end.strftime('%H:%M'),
                'ordinary_minutes': paid_span, 'meal_break_minutes': breaks['planned_unpaid_break_minutes']})
            assignment_ids.append(row.pk)
        differing_days = []
        if agreement['days'] is not None:
            for day, expected in agreement['days'].items():
                actual = actual_days[day]
                if expected is None:
                    different = bool(actual)
                else:
                    different = len(actual) != 1 or any(actual[0][key] != expected[key]
                        for key in ('start_time', 'end_time', 'ordinary_minutes', 'meal_break_minutes'))
                if different:
                    differing_days.append(str(day))
        difference = minutes - agreement['minutes']
        if difference == 0 and not differing_days:
            continue
        relation = f'{abs(difference)} min {"above" if difference > 0 else "below"} agreed hours' if difference else 'same total, different ordinary-hours pattern'
        warnings.append({'type': 'CONTRACTED_HOURS_DIFFERENCE', 'user_id': member.user_id,
            'membership_id': member.pk, 'week_start': str(period.week_start),
            'message': f'{user_display_name(member.user)}: rostered {minutes} min; agreed {agreement["minutes"]} min ({relation}). '
                       'Review the payroll roster; this warning does not change pay or prevent publication after review.',
            'rostered_paid_minutes': minutes, 'agreed_minutes': agreement['minutes'], 'difference_minutes': difference,
            'pattern_difference_dates': differing_days, 'assignment_ids': sorted(assignment_ids),
            'agreement_source': agreement['source'], 'agreement_evidence': agreement['evidence']})
    return warnings
