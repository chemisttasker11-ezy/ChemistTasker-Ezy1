"""Pharmacy KPI targets; store-local periods and retry-safe contributions."""
from calendar import monthrange
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Q, Sum
from django.utils import timezone
from rest_framework import permissions, serializers
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.views import APIView

from organizations.access import admin_assignments_for
from organizations.models import Pharmacy
from organizations.timezone import get_known_pharmacy_timezone
from team_calendar.drafts import clean, private
from team_calendar.models import PharmacyTarget, PharmacyTargetEntry
from team_calendar.planner_roster import PlannerRoster, eligible_staff
from team_calendar.scope import refresh_mutation_scope, request_calendar_scope
from users.org_roles import OrgCapability, membership_capabilities, membership_visible_pharmacy_ids

ROLES = ('PHARMACIST', 'INTERN', 'TECHNICIAN', 'ASSISTANT', 'STUDENT')
P = ('PHARMACIST',)
PRESETS = {
    'scripts': ('Scripts dispensed', 'count', ('PHARMACIST', 'INTERN', 'TECHNICIAN')),
    'app-signups': ('Customer app sign-ups', 'count', ROLES),
    'sales': ('Sales', 'aud', ()),
    'gross-profit': ('Gross profit (GP)', 'aud', ()),
    'medication-reviews': ('Medication reviews', 'count', P),
    'medscheck': ('MedsCheck services', 'count', P),
    'diabetes-medscheck': ('Diabetes MedsCheck services', 'count', P),
    'webster': ('New Webster pack customers', 'count', ROLES),
    'flu': ('Influenza vaccinations', 'count', P),
    'vaccinations': ('Other vaccinations', 'count', P),
    'bp-checks': ('Blood pressure checks', 'count', ROLES),
    'customer-followups': ('Customer follow-ups', 'count', ROLES),
    'training-activities': ('Staff training activities', 'count', ROLES),
    'probiotic-activations': ('Probiotic activations', 'count', ROLES),
}
REGISTERED = {'medication-reviews', 'medscheck', 'diabetes-medscheck', 'flu', 'vaccinations'}


def period_window(target, day):
    """Return inclusive boundaries; preserve an explicitly selected partial first period."""
    if day < target.starts_on:
        return None
    first = target.starts_on
    if target.period == 'custom':
        return (first, target.ends_on) if day <= target.ends_on else None
    requested = day
    day = day if target.repeats else first
    if target.period == 'daily':
        first_day = last = day
    elif target.period == 'weekly':
        first_day = day - timedelta(days=day.weekday())
        last = first_day + timedelta(days=6)
    else:
        first_day = day.replace(day=1)
        last = day.replace(day=monthrange(day.year, day.month)[1])
    if target.ends_on:
        last = min(last, target.ends_on)
    return (max(first_day, first), last) if requested <= last else None


class TargetDate(serializers.DateField):
    def to_internal_value(self, data):
        value = super().to_internal_value(data)
        if not 1900 <= value.year <= 9998:
            raise ValidationError('Choose a date between 1900 and 9998.')
        return value


class Amount(serializers.DecimalField):
    def __init__(self, **kwargs):
        super().__init__(max_digits=12, decimal_places=2, min_value=Decimal('0.01'), **kwargs)


class TargetFields(serializers.Serializer):
    title = serializers.CharField(max_length=100)
    preset = serializers.ChoiceField(choices=('', *PRESETS), required=False, default='')
    unit = serializers.ChoiceField(choices=('count', 'aud'))
    period = serializers.ChoiceField(choices=('daily', 'weekly', 'monthly', 'custom'))
    goal = Amount()
    starts_on = TargetDate()
    ends_on = TargetDate(required=False, allow_null=True, default=None)
    repeats = serializers.BooleanField(required=False, default=False)
    roles = serializers.ListField(child=serializers.ChoiceField(choices=ROLES), max_length=len(ROLES), required=False, default=list)

    def validate(self, values):
        period, start, end = (values[k] for k in ('period', 'starts_on', 'ends_on'))
        preset, unit = values['preset'], values['unit']
        if end and start > end:
            raise ValidationError({'ends_on': 'End date must be on or after the start date.'})
        if period == 'custom' and (not end or values['repeats']):
            raise ValidationError({'ends_on': 'Choose an end date for a one-off custom period.'})
        if period != 'custom' and end:
            raise ValidationError({'ends_on': 'Use a custom period for an end date.'})
        if preset and unit != PRESETS[preset][1]:
            raise ValidationError({'unit': 'Use the unit from this preset or choose a custom KPI.'})
        if unit == 'count' and values['goal'] % 1:
            raise ValidationError({'goal': 'Enter a whole number.'})
        roles = sorted(set(values['roles']))
        if preset in REGISTERED and roles != list(P):
            raise ValidationError({'roles': 'Only eligible registered pharmacists can contribute to this target.'})
        if unit == 'count' and not roles:
            raise ValidationError({'roles': 'Choose who can contribute.'})
        values['managed_only'] = unit == 'aud'
        values['roles'] = [] if values['managed_only'] else roles
        return values


class TargetQuery(serializers.Serializer):
    date = TargetDate(required=False)


class EntryFields(serializers.Serializer):
    value = Amount()
    request_id = serializers.UUIDField()
    period_start = TargetDate()


def target_manager_ids(request):
    """Intersect existing full calendar scope with full staff-management authority."""
    if hasattr(request, '_target_manager_ids'):
        return request._target_manager_ids
    user = request.user
    full = request_calendar_scope(request).full
    managed = set(Pharmacy.objects.filter(pk__in=full, owner__user=user).values_list('pk', flat=True))
    managed.update(
        assignment.pharmacy_id
        for assignment in admin_assignments_for(user).filter(pharmacy_id__in=full)
        if assignment.has_capability(assignment.CAPABILITY_MANAGE_STAFF)
    )
    wide_orgs = set()
    for membership in user.organization_memberships.select_related('user').prefetch_related('pharmacies'):
        caps = membership_capabilities(membership)
        if OrgCapability.MANAGE_STAFF not in caps:
            continue
        if OrgCapability.VIEW_ALL_PHARMACIES in caps:
            wide_orgs.add(membership.organization_id)
        else:
            managed.update(membership_visible_pharmacy_ids(membership))
    managed.update(
        Pharmacy.objects.filter(pk__in=full, organization_id__in=wide_orgs).values_list('pk', flat=True)
    )
    request._target_manager_ids = managed & full
    return request._target_manager_ids


def refresh_target_scope(request):
    refresh_mutation_scope(request)
    if hasattr(request, '_target_manager_ids'):
        del request._target_manager_ids


def access(request, pharmacy_id, *, write=False):
    if write:
        refresh_target_scope(request)
    if pharmacy_id not in request_calendar_scope(request).full:
        raise PermissionDenied('KPIs are available only for your own pharmacy team.')
    pharmacy = Pharmacy.objects.get(pk=pharmacy_id)
    manage = pharmacy_id in target_manager_ids(request)
    member = eligible_staff(pharmacy_id).filter(user=request.user).select_related('user').order_by('pk').first()
    if not manage and not member:
        raise PermissionDenied('KPIs require current pharmacy team access.')
    zone = get_known_pharmacy_timezone(pharmacy)
    if zone is None:
        raise ValidationError('Set the pharmacy time zone before using KPIs.')
    return pharmacy, manage, member, timezone.localdate(timezone=zone)


def can_contribute(target, pharmacy, manage, member, today):
    if target.managed_only:
        return manage
    if not member or member.role not in target.roles:
        return False
    return target.preset not in REGISTERED or PlannerRoster(pharmacy, [today]).has_current_pharmacist_registration(member, today)


def next_period_start(target, today):
    if target.ended_on:
        return None
    if today < target.starts_on:
        return target.starts_on
    if not target.repeats:
        return None
    window = period_window(target, today)
    if window and window[1].year < 9999:
        candidate = window[1] + timedelta(days=1)
        if candidate.year <= 9998 and period_window(target, candidate):
            return candidate
    return None


def goal_at(target, period_start):
    latest = max(
        (change for change in target.revisions.all()
         if change.goal is not None and change.effective_on <= period_start),
        key=lambda change: (change.effective_on, change.pk), default=None,
    )
    return latest.goal if latest else target.goal


def target_projection(target, day, today, *, show_scheduled=False):
    """Show dates from the original cadence, even when a target is ended mid-period."""
    if day < target.starts_on:
        if not show_scheduled:
            return None
        window = period_window(target, target.starts_on)
    else:
        window = period_window(target, day)
    if not window:
        return None
    start, end = window
    if target.ended_on:
        if target.ended_on < target.starts_on:
            # A cancelled future target can only be acknowledged in the
            # manager's default view, not shown as zero in a later period.
            if not show_scheduled or day > target.starts_on:
                return None
        elif start > target.ended_on:
            return None
        status = 'ended' if end >= target.ended_on else 'completed'
    elif end < today:
        status = 'completed'
    elif start > today:
        status = 'scheduled'
    elif target.paused_at:
        status = 'paused'
    else:
        status = 'active'
    return start, end, status


def period_totals(target_ids, periods, user_id):
    """Aggregate once per response; never produce per-staff rows in a comparison."""
    records = PharmacyTargetEntry.objects.filter(
        target_id__in=target_ids, period_start__in=periods, voided_at__isnull=True,
    ).values('target_id', 'period_start').annotate(total=Sum('value'), mine=Sum('value', filter=Q(actor_id=user_id)))
    return {(record['target_id'], record['period_start']): (record['total'], record['mine'] or Decimal('0'))
            for record in records}


def view_target(target, projection, *, manage, may_record, today, totals):
    start, end, status = projection
    total, mine = totals.get((target.pk, start), (Decimal('0'), Decimal('0')))
    current_window = period_window(target, max(today, target.starts_on))
    can_manage = bool(manage and status in {'active', 'paused', 'scheduled'} and current_window and current_window[0] == start)
    following = next_period_start(target, today) if can_manage else None
    next_goal = None
    if following is not None and following > start:
        if any(change.goal is not None and change.effective_on == following for change in target.revisions.all()):
            next_goal = {'goal': str(goal_at(target, following)), 'effective_on': following.isoformat()}
    return {
        'id': target.pk, 'title': target.title, 'goal': str(goal_at(target, start)), 'unit': target.unit,
        'period': target.period, 'period_start': start.isoformat(), 'period_end': end.isoformat(),
        'total': str(total), 'mine': str(mine),
        'can_record': may_record and status == 'active' and start <= today <= end,
        'status': status, 'can_manage': can_manage, 'can_adjust_next': following is not None,
        'next_goal': next_goal,
    }


def create_target(pharmacy, fields, today, user, *, cohort_id=None):
    if fields['starts_on'] < today:
        raise ValidationError({'starts_on': 'Use today or a future start date for every selected pharmacy.'})
    if PharmacyTarget.objects.filter(pharmacy=pharmacy, starts_on=fields['starts_on'],
                                     title__iexact=fields['title']).exists():
        raise ValidationError({'title': 'A target with this name already starts that day in a selected pharmacy.'})
    return PharmacyTarget.objects.create(pharmacy=pharmacy, created_by=user, cohort_id=cohort_id, **fields)


class TargetList(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pharmacy_id):
        pharmacy, manage, member, today = access(request, pharmacy_id)
        selected_day = clean(TargetQuery, request.query_params).get('date')
        day = selected_day or today
        targets = PharmacyTarget.objects.filter(pharmacy=pharmacy).filter(
            Q(ends_on__isnull=True) | Q(ends_on__gte=day),
        ).order_by('title', 'pk').prefetch_related('revisions')
        if selected_day or not manage:
            targets = targets.filter(starts_on__lte=day)
        rows = []
        for target in targets:
            projection = target_projection(target, day, today, show_scheduled=manage and not selected_day)
            if projection:
                allowed = can_contribute(target, pharmacy, manage, member, today)
                if manage or allowed:
                    rows.append((target, projection, allowed))
        totals = period_totals([t.pk for t, _, _ in rows], {row[0] for _, row, _ in rows}, request.user.pk)
        items = [view_target(target, row, manage=manage, may_record=allowed, today=today, totals=totals)
                 for target, row, allowed in rows]
        return private({
            'items': items, 'can_manage': manage, 'today': today.isoformat(),
            'presets': [{'id': key, 'title': title, 'unit': unit, 'roles': list(roles), 'roles_locked': key in REGISTERED}
                        for key, (title, unit, roles) in PRESETS.items()] if manage else [],
        })

    def post(self, request, pharmacy_id):
        pharmacy, manage, _, today = access(request, pharmacy_id, write=True)
        if not manage:
            raise PermissionDenied('Only pharmacy managers can create KPIs.')
        fields = clean(TargetFields, request.data)
        if fields['starts_on'] < today:
            raise ValidationError({'starts_on': 'Use today or a future start date.'})
        with transaction.atomic():
            Pharmacy.objects.select_for_update().get(pk=pharmacy_id)
            pharmacy, manage, _, today = access(request, pharmacy_id, write=True)
            if not manage:
                raise PermissionDenied('Only pharmacy managers can create KPIs.')
            target = create_target(pharmacy, fields, today, request.user)
        return private({'id': target.pk}, 201)


class TargetContributions(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pharmacy_id, target_id):
        access(request, pharmacy_id)
        fields = clean(EntryFields, request.data)
        with transaction.atomic():
            target = PharmacyTarget.objects.select_for_update().filter(pk=target_id, pharmacy_id=pharmacy_id).first()
            if target is None:
                raise NotFound('This KPI is not available.')
            pharmacy, manage, member, today = access(request, pharmacy_id, write=True)
            if not can_contribute(target, pharmacy, manage, member, today):
                raise NotFound('This KPI is not available.')
            previous = target.entries.filter(request_id=fields['request_id']).first()
            if previous:
                if previous.actor_id != request.user.pk or previous.value != fields['value'] or previous.period_start != fields['period_start']:
                    raise ValidationError('This contribution reference is already in use.')
                return private({'id': previous.pk, 'period_start': previous.period_start.isoformat()})
            period = period_window(target, today)
            if target.ended_on or target.paused_at:
                raise ValidationError('This target is not accepting contributions.')
            if not period or period[0] != fields['period_start']:
                raise ValidationError('This target period is closed. Refresh to see the current target.')
            if target.unit == 'count' and fields['value'] % 1:
                raise ValidationError({'value': 'Enter a whole number.'})
            entry = target.entries.create(actor=request.user, **fields)
        return private({'id': entry.pk, 'period_start': entry.period_start.isoformat()}, 201)

    def get(self, request, pharmacy_id, target_id):
        pharmacy, manage, member, today = access(request, pharmacy_id)
        target = PharmacyTarget.objects.filter(pk=target_id, pharmacy=pharmacy).first()
        if not target or (not manage and not can_contribute(target, pharmacy, manage, member, today)):
            raise NotFound('This KPI is not available.')
        selected_day = clean(TargetQuery, request.query_params).get('date', today)
        period = target_projection(target, selected_day, today)
        rows = target.entries.filter(period_start=period[0]).select_related('actor', 'voided_by') if period else target.entries.none()
        if not manage:
            rows = rows.filter(actor=request.user)
        return private({'items': [
            {'id': row.pk, 'value': str(row.value), 'recorded_at': row.recorded_at.isoformat(),
             'voided_at': row.voided_at.isoformat() if row.voided_at else None,
             'actor': (row.actor.get_full_name() or 'Team member') if manage and row.actor else None,
             'voided_by': (row.voided_by.get_full_name() or 'Manager') if manage and row.voided_by else None}
            for row in rows.order_by('-pk')[:100]
        ]})


class TargetVoid(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pharmacy_id, target_id, entry_id):
        if not access(request, pharmacy_id)[1]:
            raise PermissionDenied('Only pharmacy managers can correct contributions.')
        with transaction.atomic():
            target = PharmacyTarget.objects.select_for_update().filter(pk=target_id, pharmacy_id=pharmacy_id).first()
            if not target:
                raise NotFound('This KPI is not available.')
            if not access(request, pharmacy_id, write=True)[1]:
                raise PermissionDenied('Only pharmacy managers can correct contributions.')
            row = target.entries.filter(pk=entry_id).first()
            if not row:
                raise NotFound('This contribution is not available.')
            if not row.voided_at:
                row.voided_at, row.voided_by = timezone.now(), request.user
                row.save(update_fields=['voided_at', 'voided_by'])
        return private({'id': row.pk})
