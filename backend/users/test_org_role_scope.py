"""Organisation role scope: Org Admin and Chief Admin reach every pharmacy of their organisation; Region Admin only its
assigned pharmacies."""
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from organizations.models import Organization, Pharmacy, PharmacyAdmin
from organizations.serializers import PharmacySerializer, PharmacyWithEditSerializer
from users.models import OrganizationMembership, User
from users.org_roles import (
    ORG_WIDE_ADMIN_ROLES,
    ROLE_DEFINITIONS,
    membership_has_org_wide_scope,
    membership_visible_pharmacy_ids,
    role_capabilities,
)


class OrgRoleScopeTests(TestCase):
    def setUp(self):
        self.organization = Organization.objects.create(name="Scope Org", slug="scope-org")
        self.north = Pharmacy.objects.create(name="North", organization=self.organization)
        self.south = Pharmacy.objects.create(name="South", organization=self.organization)
        Pharmacy.objects.create(name="Elsewhere", organization=Organization.objects.create(name="Other", slug="other"))

    def membership(self, role, pharmacies=()):
        user = User.objects.create_user(email=f"{role.lower()}@scope.test", password=None, role="ORG_STAFF")
        membership = OrganizationMembership.objects.create(user=user, organization=self.organization, role=role)
        membership.pharmacies.set(pharmacies)
        return membership

    def test_org_wide_roles(self):
        self.assertEqual(set(ORG_WIDE_ADMIN_ROLES), {"ORG_ADMIN", "CHIEF_ADMIN"})
        self.assertEqual(role_capabilities("CHIEF_ADMIN"), role_capabilities("ORG_ADMIN"))
        self.assertFalse(ROLE_DEFINITIONS["CHIEF_ADMIN"].requires_pharmacies)
        self.assertTrue(ROLE_DEFINITIONS["REGION_ADMIN"].requires_pharmacies)

    def test_visible_pharmacies_per_role(self):
        org_wide = {self.north.id, self.south.id}
        for role in ("ORG_ADMIN", "CHIEF_ADMIN"):
            with self.subTest(role=role):
                membership = self.membership(role, [self.north])
                self.assertTrue(membership_has_org_wide_scope(membership))
                self.assertEqual(set(membership_visible_pharmacy_ids(membership)), org_wide)
        region = self.membership("REGION_ADMIN", [self.north])
        self.assertFalse(membership_has_org_wide_scope(region))
        self.assertEqual(membership_visible_pharmacy_ids(region), [self.north.id])

    def test_restricted_member_can_read_but_cannot_write_pharmacy(self):
        membership = self.membership("REGION_ADMIN", [self.north])
        membership.admin_level = PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER
        membership.save(update_fields=["admin_level"])
        client = client_for(membership.user)
        path = f"/api/v1/pharmacies/{self.north.pk}/"
        before = Pharmacy.objects.values().get(pk=self.north.pk)

        response = client.get(path)
        self.assertEqual(response.status_code, 200)
        self.assertIs(response.data["can_edit"], False)
        for method in (client.patch, client.put, client.delete):
            with self.subTest(method=method.__name__):
                self.assertEqual(method(path, {"name": "Changed"}, format="json").status_code, 403)
                self.assertEqual(Pharmacy.objects.values().get(pk=self.north.pk), before)

    def test_assigned_region_admin_cannot_patch_pharmacy(self):
        membership = self.membership("REGION_ADMIN", [self.north])
        detail = client_for(membership.user).get(f"/api/v1/pharmacies/{self.north.pk}/")
        self.assertEqual(detail.status_code, 200)
        self.assertIs(detail.data["can_edit"], False)
        response = client_for(membership.user).patch(
            f"/api/v1/pharmacies/{self.north.pk}/", {"name": "Changed"}, format="json",
        )
        self.assertEqual(response.status_code, 403)
        self.north.refresh_from_db()
        self.assertEqual(self.north.name, "North")

    def test_pharmacy_admin_cannot_write_pharmacy(self):
        for level in (PharmacyAdmin.AdminLevel.MANAGER, PharmacyAdmin.AdminLevel.OWNER):
            with self.subTest(level=level):
                user = make_user("OWNER")
                PharmacyAdmin.objects.create(user=user, pharmacy=self.north, admin_level=level)
                client = client_for(user)
                path = f"/api/v1/pharmacies/{self.north.pk}/"
                self.assertEqual(client.get(path).status_code, 200)
                self.assertEqual(client.patch(path, {"name": "Changed"}, format="json").status_code, 403)
                self.assertEqual(client.delete(path).status_code, 403)
                self.north.refresh_from_db()
                self.assertEqual(self.north.name, "North")

    def test_owner_can_patch_and_delete_pharmacy(self):
        owner, pharmacy = make_owner_with_pharmacy("Owned")
        client = client_for(owner)
        path = f"/api/v1/pharmacies/{pharmacy.pk}/"

        detail = client.get(path)
        self.assertEqual(detail.status_code, 200)
        self.assertIs(detail.data["can_edit"], True)
        response = client.patch(path, {"name": "Renamed", "can_edit": False}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertIs(response.data["can_edit"], True)
        pharmacy.refresh_from_db()
        self.assertEqual(pharmacy.name, "Renamed")
        self.assertEqual(client.delete(path).status_code, 204)
        self.assertFalse(Pharmacy.objects.filter(pk=pharmacy.pk).exists())

    def test_org_wide_admin_can_patch_pharmacy(self):
        for role in ORG_WIDE_ADMIN_ROLES:
            with self.subTest(role=role):
                membership = self.membership(role)
                response = client_for(membership.user).patch(
                    f"/api/v1/pharmacies/{self.north.pk}/", {"name": role}, format="json",
                )
                self.assertEqual(response.status_code, 200)
                self.assertIs(response.data["can_edit"], True)
                self.north.refresh_from_db()
                self.assertEqual(self.north.name, role)

    def test_can_edit_queries_do_not_grow_with_pharmacy_count(self):
        def can_edit_queries(count):
            organization = Organization.objects.create(name=f"Count {count}", slug=f"count-{count}")
            for index in range(count):
                _, pharmacy = make_owner_with_pharmacy(f"Count {count}-{index}")
                Pharmacy.objects.filter(pk=pharmacy.pk).update(organization=organization)
            user = User.objects.create_user(email=f"count{count}@scope.test", password=None, role="ORG_STAFF")
            OrganizationMembership.objects.create(user=user, organization=organization, role="ORG_ADMIN")
            client = client_for(user)
            with CaptureQueriesContext(connection) as ctx:
                response = client.get("/api/v1/pharmacies/")
            self.assertEqual(response.status_code, 200)
            rows = response.data["results"] if isinstance(response.data, dict) else response.data
            self.assertEqual([row["can_edit"] for row in rows], [True] * count)
            return sum(
                1 for query in ctx.captured_queries
                if "organizationmembership" in query["sql"] or "owneronboarding" in query["sql"]
            )

        self.assertEqual(can_edit_queries(1), can_edit_queries(3))

    def test_pharmacy_serializer_without_request_cannot_edit(self):
        self.assertIs(PharmacyWithEditSerializer(self.north).data["can_edit"], False)
        self.assertNotIn("can_edit", PharmacySerializer(self.north).data)

    def test_out_of_scope_pharmacy_remains_not_found(self):
        membership = self.membership("REGION_ADMIN", [self.north])
        client = client_for(membership.user)
        path = f"/api/v1/pharmacies/{self.south.pk}/"
        before = Pharmacy.objects.values().get(pk=self.south.pk)

        self.assertEqual(client.get(path).status_code, 404)
        for method in (client.patch, client.put, client.delete):
            with self.subTest(method=method.__name__):
                self.assertEqual(method(path, {"name": "Changed"}, format="json").status_code, 404)
                self.assertEqual(Pharmacy.objects.values().get(pk=self.south.pk), before)

    def test_other_organization_admin_cannot_write_visible_pharmacy(self):
        membership = self.membership("ORG_ADMIN")
        pharmacy = Pharmacy.objects.exclude(organization=self.organization).get()
        PharmacyAdmin.objects.create(user=membership.user, pharmacy=pharmacy)
        client = client_for(membership.user)
        path = f"/api/v1/pharmacies/{pharmacy.pk}/"

        self.assertEqual(client.get(path).status_code, 200)
        self.assertEqual(client.patch(path, {"name": "Changed"}, format="json").status_code, 403)
        self.assertEqual(client.delete(path).status_code, 403)
        pharmacy.refresh_from_db()
        self.assertEqual(pharmacy.name, "Elsewhere")

    def test_management_projections_preserve_org_roles_and_scope(self):
        for role in ("ORG_ADMIN", "CHIEF_ADMIN", "REGION_ADMIN"):
            membership = self.membership(role, [self.north])
            client = client_for(membership.user)
            for level in ("MANAGER", "ROSTER_MANAGER", "COMMUNICATION_MANAGER"):
                membership.admin_level = level
                membership.save(update_fields=["admin_level"])
                with self.subTest(role=role, level=level):
                    detail = client.get(f"/api/v1/pharmacies/{self.north.pk}/")
                    self.assertEqual(detail.status_code, 200)
                    can_edit = role in ("ORG_ADMIN", "CHIEF_ADMIN")
                    can_manage = can_edit or level != "COMMUNICATION_MANAGER"
                    self.assertIs(detail.data["can_edit"], can_edit)
                    for field in ("public_pharmacist_advertising", "regional_escalation"):
                        self.assertIs(detail.data[field] is not None, can_manage, field)
                    if can_manage:
                        self.assertIs(detail.data["public_pharmacist_advertising"]["ready"], False)
                        self.assertIs(detail.data["regional_escalation"]["enabled"], False)

        other = Pharmacy.objects.exclude(organization=self.organization).get()
        membership.pharmacies.add(other)
        membership.admin_level = "ROSTER_MANAGER"
        membership.save(update_fields=["admin_level"])
        self.assertEqual(client.get(f"/api/v1/pharmacies/{other.pk}/").status_code, 404)

    def test_management_projections_preserve_pharmacy_roster_authority(self):
        actor = make_user("OTHER_STAFF")
        assignment = PharmacyAdmin.objects.create(
            user=actor, pharmacy=self.north, admin_level="ROSTER_MANAGER",
        )
        client = client_for(actor)
        path = f"/api/v1/pharmacies/{self.north.pk}/"
        before = client.get(path)
        self.assertEqual(before.status_code, 200)
        self.assertIs(before.data["can_edit"], False)
        self.assertIsNotNone(before.data["public_pharmacist_advertising"])
        self.assertIsNotNone(before.data["regional_escalation"])
        assignment.admin_level = "COMMUNICATION_MANAGER"
        assignment.save(update_fields=["admin_level"])
        after = client.get(path)
        self.assertEqual(after.status_code, 200)
        self.assertIsNone(after.data["public_pharmacist_advertising"])
        self.assertIsNone(after.data["regional_escalation"])

    def test_management_projections_recheck_revocation_and_account_on_next_request(self):
        membership = self.membership("ORG_ADMIN")
        PharmacyAdmin.objects.create(user=membership.user, pharmacy=self.north,
                                     admin_level="COMMUNICATION_MANAGER")
        client = client_for(membership.user)
        path = f"/api/v1/pharmacies/{self.north.pk}/"
        allowed = client.get(path)
        self.assertEqual(allowed.status_code, 200)
        self.assertIsNotNone(allowed.data["public_pharmacist_advertising"])
        self.assertIsNotNone(allowed.data["regional_escalation"])
        membership.delete()
        revoked = client.get(path)
        self.assertEqual(revoked.status_code, 200)
        self.assertIsNone(revoked.data["public_pharmacist_advertising"])
        self.assertIsNone(revoked.data["regional_escalation"])

        replacement = self.membership("CHIEF_ADMIN")
        client.force_authenticate(user=replacement.user)
        self.assertIsNotNone(client.get(path).data["regional_escalation"])
        outsider = make_user("OTHER_STAFF")
        PharmacyAdmin.objects.create(user=outsider, pharmacy=self.north,
                                     admin_level="COMMUNICATION_MANAGER")
        client.force_authenticate(user=outsider)
        switched = client.get(path)
        self.assertEqual(switched.status_code, 200)
        self.assertIs(switched.data["can_edit"], False)
        self.assertIsNone(switched.data["public_pharmacist_advertising"])
        self.assertIsNone(switched.data["regional_escalation"])

    def test_cached_edit_scope_cannot_override_current_actor_eligibility(self):
        from types import SimpleNamespace
        from django.utils import timezone

        membership = self.membership("ORG_ADMIN")
        actor = membership.user
        serializer = PharmacyWithEditSerializer(self.north,
            context={"request": SimpleNamespace(user=actor)})
        self.assertIs(serializer.get_can_edit(self.north), True)
        for changes in ({"is_active": False}, {"role": "EXPLORER"}, {"deleted_at": timezone.now()}):
            with self.subTest(changes=changes):
                actor.is_active, actor.role, actor.deleted_at = True, "ORG_STAFF", None
                for field, value in changes.items():
                    setattr(actor, field, value)
                self.assertIs(serializer.get_can_edit(self.north), False)
                self.assertIsNone(serializer.get_public_pharmacist_advertising(self.north))
                self.assertIsNone(serializer.get_regional_escalation(self.north))
