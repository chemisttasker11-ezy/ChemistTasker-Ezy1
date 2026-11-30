"""GM-24-Q23: a share token locates a shift; the current audience authorizes it.

Shared links and replacement referrals use this same read boundary. Applications,
offers and confirmations must still pass their owning services' eligibility rules.
"""
from organizations.access import user_can_manage_pharmacy
from django.db.models import Count, Q
from shifts.access import _shift_roles_visible_to_user
from shifts.escalation import COMMUNITY_LEVELS, PUBLIC_LEVEL
from shifts.models import Shift
from shifts.private_blocks import filter_shift_opportunities
from shifts.selectors import community_membership_q


def shared_shift_visible_to_user(shift, user):
    return shared_shift_for_user(shift, user) is not None


def shared_shift_for_user(shift, user):
    from users.lifecycle_policy import current_account_can_participate
    # Re-read even when a caller holds an earlier model instance. A withdrawn
    # publication, changed audience or dedicated worker revokes the old link.
    current = (Shift.objects.select_related('pharmacy', 'pharmacy__owner')
               .filter(pk=shift.pk, is_roster_container=False, public_hidden_at__isnull=True, withdrawn_at__isnull=True)
               .exclude(slots__unpublished_at__isnull=False).annotate(
                   slot_count=Count('slots', distinct=True),
                   assigned_count=Count('slots__assignments', filter=Q(slots__assignments__cover_released_at__isnull=True), distinct=True),
               ).first())
    if current is None:
        return None
    authenticated = bool(getattr(user, 'is_authenticated', False))
    if authenticated and (not user.is_active or getattr(user, 'deleted_at', None)
                          or not current_account_can_participate(user.pk)):
        return None
    if not filter_shift_opportunities(Shift.objects.filter(pk=current.pk), user, preserve_existing=True).exists():
        return None
    if current.visibility == PUBLIC_LEVEL and current.dedicated_user_id is None:
        return current
    if not authenticated:
        return None
    if current.visibility not in (*COMMUNITY_LEVELS, PUBLIC_LEVEL):
        return None
    if current.visibility in COMMUNITY_LEVELS and getattr(user, 'role', None) == 'EXPLORER':
        return None
    if user_can_manage_pharmacy(user, current.pharmacy):
        return current
    if current.dedicated_user_id is not None:
        return current if current.dedicated_user_id == user.pk else None
    if current.visibility not in COMMUNITY_LEVELS:
        return None
    member_visible = (Shift.objects.filter(pk=current.pk, role_needed__in=_shift_roles_visible_to_user(user))
                      .filter(community_membership_q(user)).exists())
    return current if member_visible else None
