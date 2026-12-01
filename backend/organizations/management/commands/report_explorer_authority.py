"""Read-only inventory of retained Explorer administration data, without personal text."""
import json
from django.core.management.base import BaseCommand, CommandError
from django.db.models import Q
from access_control.admin_roles import can_use_admin_authority
from organizations.models import Chain, Pharmacy, PharmacyAdmin
from users.models import OrganizationMembership, User


class Command(BaseCommand):
    help = 'Report legacy Explorer administration flags, grants and ownership. Never modifies accounts or grants.'

    def add_arguments(self, parser):
        parser.add_argument('--limit', type=int, default=100)
        parser.add_argument('--after-user-id', type=int, default=0)
        parser.add_argument('--user-id', type=int)

    def handle(self, *args, **options):
        limit, after, user_id = options['limit'], options['after_user_id'], options['user_id']
        if not 1 <= limit <= 1000 or after < 0 or (user_id is not None and user_id <= 0):
            raise CommandError('Use limit 1–1000 and positive account identifiers (after-user-id may be zero).')
        scope = User.objects.filter(role='EXPLORER').filter(
            Q(is_staff=True) | Q(is_superuser=True)
            | Q(pk__in=PharmacyAdmin.objects.values('user_id'))
            | Q(pk__in=OrganizationMembership.objects.values('user_id'))
            | Q(pk__in=Pharmacy.objects.exclude(owner=None).values('owner__user_id'))
            | Q(pk__in=Chain.objects.exclude(owner=None).values('owner__user_id')))
        if user_id is not None:
            scope = scope.filter(pk=user_id)
        total = scope.count()
        accounts = list(scope.filter(pk__gt=after).order_by('pk')[:limit + 1])
        rows = []
        for user in accounts[:limit]:
            rows.append({
                'user_id': user.pk, 'is_staff': user.is_staff, 'is_superuser': user.is_superuser,
                'is_active': user.is_active, 'deleted': user.deleted_at is not None,
                'runtime_authority_allowed': can_use_admin_authority(user),
                'pharmacy_grants': list(PharmacyAdmin.objects.filter(user_id=user.pk).order_by('pk').values(
                    'id', 'pharmacy_id', 'admin_level', 'is_active', 'membership_id')),
                'organization_grants': [
                    {'id': grant.pk, 'organization_id': grant.organization_id, 'role': grant.role,
                     'pharmacy_ids': list(grant.pharmacies.order_by('pk').values_list('pk', flat=True))}
                    for grant in OrganizationMembership.objects.filter(user_id=user.pk).order_by('pk')],
                'owned_pharmacy_ids': list(Pharmacy.objects.filter(owner__user_id=user.pk).order_by('pk').values_list('pk', flat=True)),
                'owned_chain_ids': list(Chain.objects.filter(owner__user_id=user.pk).order_by('pk').values_list('pk', flat=True)),
            })
        self.stdout.write(json.dumps({'schema': 'chemisttasker-explorer-authority-inventory-v1',
            'read_only': True, 'total_matching_accounts': total, 'accounts': rows,
            'next_after_user_id': rows[-1]['user_id'] if len(accounts) > limit else None}, sort_keys=True))
