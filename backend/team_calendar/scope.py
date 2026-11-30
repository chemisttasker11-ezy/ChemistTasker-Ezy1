"""Current calendar authority, including date-limited confirmed outside work."""
from django.db.models import Q

from memberships.models import FAVORITE_STAFF_EMPLOYMENT_TYPES, Membership
from organizations.access import has_admin_capability, pharmacies_user_admins
from organizations.models import Pharmacy, PharmacyAdmin
from shifts.calendar_projection import confirmed_calendar_days
from team_calendar.recurrence import expand_recurrence_dates
from users.models import OrganizationMembership
from users.org_roles import (OrgCapability, membership_capabilities,
                             membership_covers_pharmacy, membership_visible_pharmacies)


class CalendarScope:
    def __init__(self, user):
        self.user = user
        self.full = set()
        self.organizations = set()
        self.booked = {}
        self._manage = {}
        if not user or not user.is_active:
            return
        staff = Membership.objects.filter(user=user, is_active=True, status=Membership.Status.ACCEPTED).exclude(
            employment_type__in=FAVORITE_STAFF_EMPLOYMENT_TYPES,
        )
        self.full.update(staff.values_list('pharmacy_id', flat=True))
        self.organizations.update(staff.exclude(pharmacy__organization__isnull=True).values_list('pharmacy__organization_id', flat=True))
        self.full.update(pharmacies_user_admins(user).values_list('id', flat=True))
        self.full.update(Pharmacy.objects.filter(owner__user=user).values_list('id', flat=True))
        for membership in user.organization_memberships.select_related('organization').prefetch_related('pharmacies'):
            self.full.update(membership_visible_pharmacies(membership).values_list('id', flat=True))
            self.organizations.add(membership.organization_id)
        self.full.discard(None)
        self.booked = {key: days for key, days in confirmed_calendar_days(user).items() if key not in self.full}

    @property
    def pharmacies(self):
        return self.full | set(self.booked)

    def manages(self, pharmacy_id):
        if pharmacy_id in self._manage:
            return self._manage[pharmacy_id]
        pharmacy = Pharmacy.objects.filter(pk=pharmacy_id).select_related('owner').first()
        allowed = bool(pharmacy and self.user.is_active and pharmacy.owner_id and pharmacy.owner.user_id == self.user.pk)
        if pharmacy and self.user.is_active:
            allowed = allowed or any(has_admin_capability(self.user, pharmacy, capability) for capability in (
                PharmacyAdmin.CAPABILITY_MANAGE_COMMS, PharmacyAdmin.CAPABILITY_MANAGE_ROSTER,
                PharmacyAdmin.CAPABILITY_MANAGE_ADMINS,
            ))
            for membership in OrganizationMembership.objects.filter(user=self.user, organization_id=pharmacy.organization_id).prefetch_related('pharmacies'):
                caps = membership_capabilities(membership)
                if membership_covers_pharmacy(membership, pharmacy) and caps.intersection({
                    OrgCapability.MANAGE_COMMS, OrgCapability.MANAGE_ROSTER, OrgCapability.MANAGE_ADMINS,
                }):
                    allowed = True
        self._manage[pharmacy_id] = bool(allowed)
        return bool(allowed)

    def can_write_notes(self, pharmacy_id):
        if not self.user.is_active:
            return False
        return self.manages(pharmacy_id) or Membership.objects.filter(
            user=self.user, pharmacy_id=pharmacy_id, is_active=True, status=Membership.Status.ACCEPTED,
        ).exclude(employment_type__in=FAVORITE_STAFF_EMPLOYMENT_TYPES).exists()

    def days_for(self, row, lower=None, upper=None):
        days = {day for day in self.booked.get(row.pharmacy_id, set())
                if (lower is None or day >= lower) and (upper is None or day <= upper)}
        if not days:
            return []
        if not getattr(row, 'source', None) and not row.is_general and not row.assignees.filter(
            membership__user=self.user, membership__is_active=True,
            membership__status=Membership.Status.ACCEPTED,
        ).exists():
            return []
        if getattr(row, 'source', None) == 'birthday':
            return []
        if not row.recurrence:
            return [row.date] if row.date in days else []
        try:
            return [day for day in sorted(days) if expand_recurrence_dates(row.date, row.recurrence, day, day)]
        except (ValueError, TypeError, OverflowError):
            return []

    def restrict(self, queryset, *, events=False, occurrence=None, lower=None, upper=None):
        full = Q(pharmacy_id__in=self.full)
        if events:
            # A shared organization id is not authority over sibling pharmacy events.
            full |= Q(pharmacy__isnull=True, organization_id__in=self.organizations)
        outside = queryset.filter(pharmacy_id__in=self.booked)
        visible_ids = []
        for row in outside:
            days = self.days_for(row, lower, upper)
            if days and (occurrence is None or occurrence in days):
                visible_ids.append(row.pk)
        result = queryset.filter(full | Q(pk__in=visible_ids))
        if events:
            managers = [pk for pk in self.full if self.manages(pk)]
            result = result.exclude(Q(source='birthday') & ~Q(pharmacy_id__in=managers))
        return result

    def project(self, row, data, occurrence=None, lower=None, upper=None):
        if row.pharmacy_id not in self.booked:
            return data
        days = self.days_for(row, lower, upper)
        selected = occurrence if occurrence in days else (days[0] if days else None)
        data['date'] = selected.isoformat() if selected else None
        data['recurrence'] = None
        data['visible_occurrence_dates'] = [day.isoformat() for day in days]
        data['is_read_only'] = True
        data.pop('source_membership', None)
        # Outside readers do not need the internal assignment/member directory.
        data.pop('assignees', None)
        return data


def request_calendar_scope(request):
    if not hasattr(request, '_calendar_scope'):
        request._calendar_scope = CalendarScope(request.user)
    return request._calendar_scope


def refresh_mutation_scope(request):
    # The object row may have waited behind another transaction. Re-read both
    # the account and membership/capability graph after that wait; a cached
    # read scope is not authority for a later write.
    from rest_framework.exceptions import PermissionDenied
    try:
        request.user.refresh_from_db()
    except request.user.__class__.DoesNotExist:
        raise PermissionDenied('The account is no longer available.')
    if not request.user.is_active:
        raise PermissionDenied('Calendar changes require an active account.')
    request._calendar_scope = CalendarScope(request.user)


class CalendarScopeMixin:
    def calendar_scope(self, user):
        return request_calendar_scope(self.request)

    def get_accessible_pharmacy_ids(self, user):
        return self.calendar_scope(user).pharmacies

    def get_accessible_organization_ids(self, user):
        return self.calendar_scope(user).organizations

    def can_manage_calendar(self, user, pharmacy_id):
        return self.calendar_scope(user).manages(pharmacy_id)

    def can_create_work_notes(self, user, pharmacy_id):
        return self.calendar_scope(user).can_write_notes(pharmacy_id)

    def can_view_birthdays(self, user, pharmacy_id):
        return self.can_manage_calendar(user, pharmacy_id)
