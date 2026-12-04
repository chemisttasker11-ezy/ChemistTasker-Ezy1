"""GM24/OD31/W01: legacy rows are preserved, never runtime Explorer authority."""
from types import SimpleNamespace
from django.test import TestCase
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from organizations.models import Organization, PharmacyAdmin
from memberships.models import Membership
from users.models import OrganizationMembership
from organizations.access import (admin_assignments_for, managed_pharmacies, user_can_manage_pharmacy,
    user_can_edit_pharmacy_record, can_manage_admins, can_manage_comms, can_manage_staff)
from workforce.permissions import can_manage_roster_pharmacy, can_manage_staff_pharmacy, can_view_worker_timesheet
from memberships.access import user_can_invite_members_to_pharmacy, user_can_change_membership, user_can_decide_applications
from attendance.approvals import is_authorized_attendance_manager
from attendance.credentials import is_authorized_kiosk_manager
from users.org_roles import membership_capabilities, membership_covers_pharmacy, membership_visible_pharmacy_ids


class LegacyExplorerRuntimeAuthorityTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Private pharmacy')
        self.org = Organization.objects.create(name='Private organization')
        self.pharmacy.organization = self.org
        self.pharmacy.save(update_fields=['organization'])
        self.actor = make_user('PHARMACIST')
        self.assignment = PharmacyAdmin.objects.create(user=self.actor, pharmacy=self.pharmacy,
            admin_level='MANAGER', is_active=True)
        self.org_role = OrganizationMembership.objects.create(user=self.actor, organization=self.org,
            role='ORG_ADMIN', admin_level='MANAGER')
        self.worker = make_user('OTHER_STAFF')
        self.member = Membership.objects.create(user=self.worker, pharmacy=self.pharmacy,
            role='ASSISTANT', status='ACCEPTED', is_active=True)

    def legacy_explorer(self, **flags):
        # Isolated fixture reproduces retained production rows, never remediation.
        type(self.actor).objects.filter(pk=self.actor.pk).update(role='EXPLORER', **flags)
        self.actor.refresh_from_db()
        self.org_role.refresh_from_db()

    def assert_denied_capabilities(self):
        for check in (user_can_manage_pharmacy, user_can_edit_pharmacy_record,
            can_manage_admins, can_manage_comms, can_manage_staff, can_manage_roster_pharmacy,
            can_manage_staff_pharmacy, user_can_invite_members_to_pharmacy,
            user_can_decide_applications, is_authorized_attendance_manager, is_authorized_kiosk_manager):
            self.assertFalse(check(self.actor, self.pharmacy), check.__name__)
        self.assertFalse(user_can_change_membership(self.actor, self.member))
        self.assertFalse(admin_assignments_for(self.actor).exists())
        self.assertFalse(managed_pharmacies(self.actor).exists())
        self.assertEqual(membership_capabilities(self.org_role), set())
        self.assertFalse(membership_covers_pharmacy(self.org_role, self.pharmacy))
        self.assertEqual(membership_visible_pharmacy_ids(self.org_role), [])

    def test_all_legacy_pharmacy_levels_and_staff_flags_are_non_authoritative(self):
        for level in PharmacyAdmin.AdminLevel.values:
            for staff in (False, True):
                with self.subTest(level=level, support_flags=staff):
                    PharmacyAdmin.objects.filter(pk=self.assignment.pk).update(admin_level=level)
                    self.legacy_explorer(is_staff=staff, is_superuser=staff)
                    before = PharmacyAdmin.objects.values().get(pk=self.assignment.pk)
                    self.assert_denied_capabilities()
                    self.assertEqual(PharmacyAdmin.objects.values().get(pk=self.assignment.pk), before)
        # An independently authorized platform support role retains its authority.
        type(self.actor).objects.filter(pk=self.actor.pk).update(role='OWNER')
        self.actor.refresh_from_db()
        self.assertTrue(can_manage_roster_pharmacy(self.actor, self.pharmacy))
        self.assertTrue(is_authorized_kiosk_manager(self.actor, self.pharmacy))

    def test_legacy_region_scopes_and_historical_owner_do_not_restore_authority(self):
        self.org_role.role = 'REGION_ADMIN'
        self.org_role.save(update_fields=['role'])
        self.org_role.pharmacies.add(self.pharmacy)
        self.legacy_explorer()
        self.assert_denied_capabilities()
        type(self.owner).objects.filter(pk=self.owner.pk).update(role='EXPLORER')
        self.owner.refresh_from_db()
        self.assertFalse(can_manage_roster_pharmacy(self.owner, self.pharmacy))
        self.assertFalse(user_can_change_membership(self.owner, self.member))
        self.assertFalse(user_can_invite_members_to_pharmacy(self.owner, self.pharmacy))

    def test_real_private_management_endpoints_refuse_legacy_explorer(self):
        self.legacy_explorer()
        client = client_for(self.actor)
        urls = [
            f'/api/v1/workforce/roster/workspace/?pharmacy_id={self.pharmacy.pk}&week_start=2026-11-30',
            f'/api/v1/workforce/work-settings/?pharmacy_id={self.pharmacy.pk}',
            f'/api/v1/attendance/manager/pending/?pharmacy_id={self.pharmacy.pk}',
        ]
        before = PharmacyAdmin.objects.values().get(pk=self.assignment.pk)
        for url in urls:
            with self.subTest(url=url):
                denied = client.get(url)
                self.assertEqual(denied.status_code, 403, denied.content)
                self.assertNotIn(self.worker.email, denied.content.decode())
                self.assertEqual(client_for(self.owner).get(url).status_code, 200)
        self.assertEqual(client.get(f'/api/v1/pharmacies/{self.pharmacy.pk}/').status_code, 404)
        for url in ['/api/v1/pharmacies/', '/api/v1/pharmacy-admins/']:
            data = client.get(url).json()
            self.assertEqual(data.get('results', []) if isinstance(data, dict) else data, [])
        self.assertEqual(client.patch(f'/api/v1/organizations/{self.org.pk}/', {'name': 'Cannot edit'}, format='json').status_code, 403)
        denied = client.post('/api/v1/memberships/', {'pharmacy': self.pharmacy.pk,
            'email': 'another@example.test', 'role': 'ASSISTANT', 'employment_type': 'CASUAL'}, format='json')
        self.assertEqual(denied.status_code, 403, denied.content)
        self.assertEqual(client.post('/api/v1/pharmacy-admins/', {'pharmacy': self.pharmacy.pk,
            'email': 'another@example.test', 'staff_role': 'PHARMACIST', 'admin_level': 'MANAGER'}, format='json').status_code, 403)
        self.assertEqual(PharmacyAdmin.objects.values().get(pk=self.assignment.pk), before)
        self.org.refresh_from_db()
        self.assertEqual(self.org.name, 'Private organization')

    def test_own_worker_history_and_owner_legacy_revocation_remain_available(self):
        self.legacy_explorer()
        own_timesheet = SimpleNamespace(user_id=self.actor.pk, period=SimpleNamespace(pharmacy=self.pharmacy))
        self.assertTrue(can_view_worker_timesheet(self.actor, own_timesheet))
        other_timesheet = SimpleNamespace(user_id=self.worker.pk, period=SimpleNamespace(pharmacy=self.pharmacy))
        self.assertFalse(can_view_worker_timesheet(self.actor, other_timesheet))
        response = client_for(self.owner).delete(f'/api/v1/pharmacy-admins/{self.assignment.pk}/')
        self.assertEqual(response.status_code, 204, response.content)
        self.assignment.refresh_from_db()
        self.assertFalse(self.assignment.is_active)
        self.org_role.refresh_from_db()
        self.assertEqual(self.org_role.user_id, self.actor.pk)
