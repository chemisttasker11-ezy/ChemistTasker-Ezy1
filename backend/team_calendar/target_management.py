"""Manager-only KPI portfolios and audited target lifecycle operations."""
from uuid import uuid4

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import permissions, serializers
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.views import APIView

from organizations.models import Pharmacy
from organizations.timezone import get_known_pharmacy_timezone
from team_calendar.drafts import clean, private
from team_calendar.models import PharmacyTarget, PharmacyTargetRevision
from team_calendar.targets import (
    Amount, TargetFields, TargetQuery, access, create_target, goal_at, next_period_start,
    period_totals, period_window, refresh_target_scope, target_manager_ids, target_projection, view_target,
)

MAX_BULK_PHARMACIES = 100


class BulkTargetFields(serializers.Serializer):
    pharmacy_ids = serializers.ListField(child=serializers.IntegerField(min_value=1), min_length=1,
                                         max_length=MAX_BULK_PHARMACIES)
    target = TargetFields()

    def validate_pharmacy_ids(self, value):
        if len(set(value)) != len(value):
            raise ValidationError('Select each pharmacy only once.')
        return sorted(value)


class TargetAction(serializers.Serializer):
    action = serializers.ChoiceField(choices=('adjust', 'pause', 'resume', 'end'))
    goal = Amount(required=False)
    effective = serializers.ChoiceField(choices=('current', 'next'), required=False)

    def validate(self, attrs):
        if attrs['action'] == 'adjust':
            if 'goal' not in attrs:
                raise ValidationError({'goal': 'Enter the new target.'})
            attrs.setdefault('effective', 'next')
        elif 'goal' in attrs or 'effective' in attrs:
            raise ValidationError('Only an adjustment can change the target amount.')
        return attrs


def store_local_dates(pharmacies, now):
    result = {}
    for pharmacy in pharmacies:
        zone = get_known_pharmacy_timezone(pharmacy)
        if zone:
            result[pharmacy.pk] = timezone.localdate(value=now, timezone=zone)
    return result


def comparison_key(target):
    if target.preset:
        return f'preset:{target.preset}:{target.unit}:{target.period}'
    if target.cohort_id:
        return f'batch:{target.cohort_id}'
    # A custom KPI with the same label at multiple stores does not prove the
    # staff are measuring the same thing. A bulk definition does.
    return f'target:{target.pk}'


class TargetPortfolio(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        manager_ids = target_manager_ids(request)
        if not manager_ids:
            raise PermissionDenied('Only pharmacy managers can view a KPI comparison.')
        selected_day = clean(TargetQuery, request.query_params).get('date')
        pharmacies = list(Pharmacy.objects.filter(pk__in=manager_ids).order_by('name', 'pk'))
        local_dates = store_local_dates(pharmacies, timezone.now())
        if not local_dates:
            return private({'pharmacies': [], 'items': []})
        pharmacy_by_id = {pharmacy.pk: pharmacy for pharmacy in pharmacies}
        targets = PharmacyTarget.objects.filter(pharmacy_id__in=local_dates).filter(
            Q(ends_on__isnull=True) | Q(ends_on__gte=selected_day or min(local_dates.values())),
        ).order_by('title', 'pharmacy__name', 'pk').prefetch_related('revisions')
        if selected_day:
            targets = targets.filter(starts_on__lte=selected_day)
        rows = []
        for target in targets:
            today = local_dates[target.pharmacy_id]
            projection = target_projection(target, selected_day or today, today, show_scheduled=not selected_day)
            if projection:
                rows.append((target, projection, today))
        totals = period_totals([target.pk for target, _, _ in rows], {window[0] for _, window, _ in rows}, request.user.pk)
        return private({
            'pharmacies': [{'id': store.pk, 'name': store.name, 'today': local_dates[store.pk].isoformat()}
                           for store in pharmacies if store.pk in local_dates],
            'items': [
                {**view_target(target, projection, manage=True, may_record=False, today=today, totals=totals),
                 'pharmacy_id': target.pharmacy_id, 'pharmacy_name': pharmacy_by_id[target.pharmacy_id].name,
                 'comparison_key': comparison_key(target)}
                for target, projection, today in rows
            ],
        })

    def post(self, request):
        if not target_manager_ids(request):
            raise PermissionDenied('Only pharmacy managers can create KPIs.')
        payload = clean(BulkTargetFields, request.data)
        selected = set(payload['pharmacy_ids'])
        if not selected <= target_manager_ids(request):
            raise PermissionDenied('You need KPI management access to every selected pharmacy.')
        with transaction.atomic():
            pharmacies = list(Pharmacy.objects.select_for_update().filter(pk__in=selected).order_by('pk'))
            refresh_target_scope(request)
            if len(pharmacies) != len(selected) or not selected <= target_manager_ids(request):
                raise PermissionDenied('You need KPI management access to every selected pharmacy.')
            local_dates = store_local_dates(pharmacies, timezone.now())
            if len(local_dates) != len(selected):
                raise ValidationError({'pharmacy_ids': 'Set a time zone for every selected pharmacy before creating these targets.'})
            cohort_id = uuid4()
            created = [
                create_target(store, payload['target'], local_dates[store.pk], request.user, cohort_id=cohort_id)
                for store in pharmacies
            ]
        return private({'items': [{'id': row.pk, 'pharmacy_id': row.pharmacy_id} for row in created]}, 201)


def adjust_target(target, today, actor, *, goal, effective):
    if target.unit == 'count' and goal % 1:
        raise ValidationError({'goal': 'Enter a whole number.'})
    current = period_window(target, max(today, target.starts_on))
    applies_on = next_period_start(target, today) if effective == 'next' else current[0]
    if applies_on is None:
        raise ValidationError({'effective': 'This target has no next period. Choose the current period instead.'})
    previous_goal = goal_at(target, applies_on)
    if previous_goal != goal:
        PharmacyTargetRevision.objects.create(target=target, actor=actor, action='adjust',
                                               effective_on=applies_on, previous_goal=previous_goal, goal=goal)


def change_status(target, action, today, actor):
    if (action == 'pause' and target.paused_at) or (action == 'resume' and not target.paused_at):
        return
    if action == 'end':
        target.ended_on = today
        target.save(update_fields=['ended_on'])
    else:
        target.paused_at = timezone.now() if action == 'pause' else None
        target.save(update_fields=['paused_at'])
    PharmacyTargetRevision.objects.create(target=target, actor=actor, action=action, effective_on=today)


class TargetManage(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pharmacy_id, target_id):
        if not access(request, pharmacy_id)[1]:
            raise PermissionDenied('Only pharmacy managers can manage KPIs.')
        payload = clean(TargetAction, request.data)
        with transaction.atomic():
            target = PharmacyTarget.objects.select_for_update().filter(pk=target_id, pharmacy_id=pharmacy_id).first()
            if not target:
                raise NotFound('This KPI is not available.')
            _, manage, _, today = access(request, pharmacy_id, write=True)
            if not manage:
                raise PermissionDenied('Only pharmacy managers can manage KPIs.')
            action = payload['action']
            if action == 'end' and target.ended_on:
                return private({'id': target.pk})
            if target.ended_on or not period_window(target, max(today, target.starts_on)):
                raise ValidationError('This target has ended. Past results stay in its history.')
            if today < target.starts_on and action in {'pause', 'resume'}:
                raise ValidationError('A scheduled target can be adjusted or ended. Pause and resume are available once it starts.')
            if action == 'adjust':
                adjust_target(target, today, request.user, goal=payload['goal'], effective=payload['effective'])
            else:
                change_status(target, action, today, request.user)
        return private({'id': target.pk})
