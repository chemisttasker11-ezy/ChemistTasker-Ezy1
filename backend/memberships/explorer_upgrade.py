"""GM-24-Q27 / decision 31: an invited Explorer chooses their staff upgrade.

The invitation grants no membership or administrator access. Each invitation has
its own consent version; accepting an old version cannot accept a replacement.
Onboarding remains the sole owner of changing the account and carrying its CV.
"""
import uuid

from django.db import models
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from memberships.upgrade_port import explorer_upgrade_services


STAFF_ROLES = frozenset(('PHARMACIST', 'INTERN', 'STUDENT', 'TECHNICIAN', 'ASSISTANT'))
STAFF_TYPES = frozenset(('FULL_TIME', 'PART_TIME', 'CASUAL'))
UPGRADE_NOTICE = (
    'Accepting upgrades your New to pharmacy account to the invited staff role and joins this pharmacy. '
    'Your profile and CV carry over. After you connect, this pharmacy can access your CV and contact details. '
    'You must complete the new role’s verification before taking outside paid work. '
    'This invitation does not grant administrator access.'
)


class ExplorerUpgradeConsent(models.Model):
    membership = models.ForeignKey('client_profile.Membership', null=True, on_delete=models.SET_NULL,
                                   related_name='explorer_upgrade_consents')
    subject_reference = models.PositiveBigIntegerField()
    inviter_reference = models.PositiveBigIntegerField()
    invited_at = models.DateTimeField()
    token = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    target_account_role = models.CharField(max_length=20)
    staff_role = models.CharField(max_length=20)
    accepted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        app_label = 'client_profile'
        constraints = [models.UniqueConstraint(fields=('membership', 'invited_at'), name='explorer_invite_consent_version')]


def is_explorer_staff_invite(user, role, employment_type):
    return user.role == 'EXPLORER' and role in STAFF_ROLES and employment_type in STAFF_TYPES


def has_legacy_explorer_admin_assignment(user):
    from organizations.models import PharmacyAdmin

    return PharmacyAdmin.objects.filter(user=user).exists() or user.organization_memberships.exists()


def record_upgrade_invitation(membership):
    return ExplorerUpgradeConsent.objects.create(
        membership=membership, subject_reference=membership.user_id,
        inviter_reference=membership.invited_by_id, invited_at=membership.direct_invited_at,
        target_account_role='PHARMACIST' if membership.role == 'PHARMACIST' else 'OTHER_STAFF',
        staff_role=membership.role,
    )


def upgrade_receipt(membership, *, for_update=False):
    rows = ExplorerUpgradeConsent.objects
    if for_update:
        rows = rows.select_for_update()
    return rows.filter(membership=membership, invited_at=membership.direct_invited_at).first()


def upgrade_details(membership, viewer):
    receipt = upgrade_receipt(membership)
    if receipt is None:
        return None
    return {
        'target_account_role': receipt.target_account_role,
        'staff_role': receipt.staff_role,
        'notice': UPGRADE_NOTICE,
        'requires_consent': receipt.accepted_at is None,
        'accepted_at': receipt.accepted_at,
        # Only the authenticated invitee can act on the version they reviewed.
        'token': str(receipt.token) if getattr(viewer, 'pk', None) == membership.user_id else None,
    }


def connected_explorer_profile(membership, request):
    from memberships.access import user_can_invite_members_to_pharmacy
    from users.lifecycle_policy import current_account_can_participate

    if request is None or membership.status != 'ACCEPTED' or not membership.is_active:
        return None
    if not current_account_can_participate(membership.user_id) or not current_account_can_participate(request.user.pk):
        return None
    receipt = upgrade_receipt(membership)
    if receipt is None or receipt.accepted_at is None:
        return None
    if (getattr(request.user, 'pk', None) != membership.user_id
            and not user_can_invite_members_to_pharmacy(request.user, membership.pharmacy)):
        return None
    return explorer_upgrade_services().connected_profile(membership.user, request)


def notify_upgrade_inviter(membership):
    from memberships.notifications import _pharmacy_membership_manage_url
    from notifications.models import Notification
    from notifications.services import notify_users

    notify_users(
        [membership.invited_by_id], title='Staff account upgrade requested',
        body='This New to pharmacy account must explicitly agree to upgrade before membership starts. '
             'Their CV and contact details are shared after they accept. Administrator access is not included.',
        notification_type=Notification.Type.ALERT,
        action_url=_pharmacy_membership_manage_url(membership.pharmacy, membership.invited_by),
        payload={'membership_id': membership.pk, 'pharmacy_id': membership.pharmacy_id},
    )


def accept_explorer_upgrade(membership, data):
    """Inside the user -> membership transaction; True means an accepted retry."""
    from memberships.access import user_can_invite_members_to_pharmacy
    from memberships.invites import direct_invite_expired
    from users.lifecycle_policy import require_current_account_participation

    require_current_account_participation(membership.user)

    receipt = upgrade_receipt(membership, for_update=True)
    if receipt is None:
        if membership.user.role == 'EXPLORER' and membership.role in STAFF_ROLES:
            raise ValidationError({'detail': 'Ask the pharmacy for a direct staff upgrade invitation.'})
        return False
    consented = data.get('accept_upgrade') is True and str(data.get('upgrade_consent_token', '')) == str(receipt.token)
    if membership.status == 'ACCEPTED' and membership.is_active and receipt.accepted_at is not None and consented:
        return True
    if membership.status != 'PENDING':
        return False  # The existing membership state guard supplies its refusal.
    if not consented:
        raise ValidationError({'detail': 'Review and explicitly agree to the staff account upgrade before accepting.',
                               'code': 'explorer_upgrade_consent_required'})
    if direct_invite_expired(membership, timezone.now()):
        raise ValidationError({'detail': 'This invitation has expired. Ask for a new invitation.'})
    inviter = membership.invited_by
    if (inviter is None or not inviter.is_active or inviter.deleted_at
            or not user_can_invite_members_to_pharmacy(inviter, membership.pharmacy)):
        raise ValidationError({'detail': 'The inviter no longer has permission to connect this pharmacy.'})
    require_current_account_participation(inviter)
    if has_legacy_explorer_admin_assignment(membership.user):
        raise ValidationError({'detail': 'An existing administrator assignment needs support review before this account can upgrade.'})
    if (membership.user.role != 'EXPLORER' or membership.role != receipt.staff_role
            or membership.employment_type not in STAFF_TYPES):
        raise ValidationError({'detail': 'Your account or invitation changed. Ask for a new invitation.'})
    user, _ = explorer_upgrade_services().upgrade_newcomer(
        membership.user_id, receipt.target_account_role,
        None if receipt.target_account_role == 'PHARMACIST' else receipt.staff_role,
    )
    membership.user = user
    receipt.accepted_at = timezone.now()
    receipt.save(update_fields=['accepted_at'])
    return False
