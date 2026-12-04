"""Existing worker/manager read authority; intentionally no import/adjustment API."""
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from memberships.models import Membership
from organizations.models import Pharmacy
from organizations.timezone import get_pharmacy_timezone
from users.models import User
from users.presentation import user_display_name
from .models import EmploymentEngagement
from .leave_balance_models import LeaveBalanceScope
from .leave_balance_ledger import (balance, lock_members, lock_policy_gates,
                                  lock_scoped_accounts, uninitialized_balance)
from .permissions import can_manage_pharmacy


def covered_now(member, scope):
    """Only the selected policy's current coverage creates an unknown projection."""
    policy = scope.current_policy
    if member.status not in policy.inputs['membership_statuses'] or (
        policy.inputs['require_active_membership'] and not member.is_active
    ):
        return False
    day = timezone.now().astimezone(get_pharmacy_timezone(scope.pharmacy)).date()
    if day < policy.effective_from or (policy.effective_to and day > policy.effective_to):
        return False
    return EmploymentEngagement.objects.filter(membership=member,
        employment_type__in=policy.inputs['employment_types'], effective_from__lte=day).filter(
        Q(effective_to__isnull=True) | Q(effective_to__gte=day)
    ).exists()


class LeaveBalanceListView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @transaction.atomic
    def get(self, request):
        actor = User.objects.filter(pk=request.user.pk, is_active=True, deleted_at__isnull=True).first()
        if actor is None:
            return Response({'error': 'A current active account is required.'}, status=status.HTTP_403_FORBIDDEN)
        members = Membership.objects.all()
        raw_pharmacy = request.query_params.get('pharmacy_id')
        if raw_pharmacy is not None:
            if not isinstance(raw_pharmacy, str) or not raw_pharmacy.isdecimal() or int(raw_pharmacy) < 1:
                return Response({'error': 'A valid pharmacy scope is required.'}, status=status.HTTP_400_BAD_REQUEST)
            pharmacy = Pharmacy.objects.filter(pk=int(raw_pharmacy)).first()
            if pharmacy is None:
                return Response([], status=status.HTTP_200_OK)
            members = members.filter(pharmacy=pharmacy)
            if not can_manage_pharmacy(actor, pharmacy):
                members = members.filter(user=actor)
        else:
            members = members.filter(user=actor)
        selected = list(members.order_by('pharmacy_id', 'pk'))
        locked_members = lock_members([m.pk for m in selected])
        selected = [m for m in locked_members.values() if raw_pharmacy is None or m.pharmacy_id == int(raw_pharmacy)]
        lock_policy_gates({m.pharmacy_id for m in selected if m.pharmacy_id is not None})
        scopes = list(LeaveBalanceScope.objects.filter(pharmacy_id__in={m.pharmacy_id for m in selected},
                                                      current_policy__isnull=False).order_by('pk'))
        pairs = [(m.pk, s.pk) for m in selected for s in scopes if m.pharmacy_id == s.pharmacy_id]
        locked = lock_scoped_accounts(locked_members, pairs)
        actor = User.objects.filter(pk=request.user.pk, is_active=True, deleted_at__isnull=True).first()
        if actor is None:
            return Response({'error': 'A current active account is required.'}, status=status.HTTP_403_FORBIDDEN)
        result = []
        for pair in pairs:
            member, scope, account = locked[pair]
            scope.pharmacy.refresh_from_db()
            if member.user_id != actor.pk and not can_manage_pharmacy(actor, scope.pharmacy):
                continue
            if account is None and not covered_now(member, scope):
                continue
            projection = balance(account, history=True) if account else uninitialized_balance(member, scope)
            result.append({**projection, 'pharmacy_name': scope.pharmacy.name,
                           'worker_id': member.user_id, 'worker_name': user_display_name(member.user)})
        return Response(result)
