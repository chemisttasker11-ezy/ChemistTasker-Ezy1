"""The existing private invoice visibility boundary, reusable after row locks."""
from django.db.models import Q

from invoicing.models import Invoice, manager_visible_state
from organizations.access import _get_org_pharmacies_queryset, pharmacies_user_admins
from organizations.models import Pharmacy


def active_finance_user(user):
    return bool(user and getattr(user, 'is_authenticated', False)
                and getattr(user, 'is_active', False)
                and getattr(user, 'deleted_at', None) is None
                and getattr(user, 'role', None) != 'EXPLORER')


def invoice_queryset_for_user(user):
    if not active_finance_user(user):
        return Invoice.objects.none()
    owned = Pharmacy.objects.filter(owner__user=user).values_list('id', flat=True)
    admins = pharmacies_user_admins(user).values_list('id', flat=True)
    organizations = _get_org_pharmacies_queryset(user).values_list('id', flat=True)
    managed = Q(pharmacy_id__in=owned) | Q(pharmacy_id__in=admins) | Q(pharmacy_id__in=organizations)
    return Invoice.objects.filter(Q(user=user) | (managed & manager_visible_state())).distinct()
