"""Organization API grant writes share the existing parent and User mutexes.

These are real HTTP requests against synthetic accounts. PostgreSQL controls
pause the real retained-admin policy after its read, never replace the lock,
and observe the second request's SQL before releasing the first transaction.
"""
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.db import close_old_connections, connection, connections, transaction
from django.test import TestCase, TransactionTestCase

from client_profile.characterization_support import client_for, make_user
from organizations.models import Organization, Pharmacy
from organizations.test_admin_authority import AuthorityRouteFixture
from support.models import DomainAction
from users import api_organizations
from users.authority_lock import lock_authority_users
from users.models import OrganizationMembership, User


class OrganizationAPIAdminFixture(AuthorityRouteFixture):
    def setUp(self):
        super().setUp()
        self.grant.role = "ORG_ADMIN"
        self.grant.save(update_fields=["role"])
        self.other = make_user("ORG_STAFF")
        self.other_grant = OrganizationMembership.objects.create(
            user=self.other, organization=self.organization,
            role="ORG_ADMIN", admin_level="MANAGER",
        )

    def membership_url(self, grant):
        return f"/api/v1/users/organization-memberships/{grant.pk}/"

    def demote(self, kind, actor, grant):
        data = {"role": "CHIEF_ADMIN", "admin_level": "MANAGER", "job_title": "Synthetic delegate"}
        client = client_for(actor)
        if kind == "invite":
            return client.post("/api/v1/users/invite-org-user/", {
                **data, "email": actor.email, "organization": self.organization.pk, "pharmacies": [],
            }, format="json")
        return client.patch(self.membership_url(grant), data, format="json")


class OrganizationAdminAPIContractTests(OrganizationAPIAdminFixture, TestCase):
    def test_invalid_or_foreign_scope_keeps_serializer_refusal_without_a_write(self):
        foreign = Organization.objects.create(name="Unrelated synthetic organization", slug=uuid4().hex)
        other_pharmacy = Pharmacy.objects.create(name="Unrelated scope", organization=foreign,
            owner=self.pharmacy.owner, abn="51824753556")
        for ids in ([other_pharmacy.pk], [max(self.second.pk, other_pharmacy.pk) + 1000], ["bad-id"], "not-a-list"):
            with self.subTest(pharmacy_ids=ids):
                response = client_for(self.other).patch(self.membership_url(self.grant), {
                    "job_title": "Must not be saved", "pharmacy_ids": ids,
                }, format="json")
                self.assertEqual(response.status_code, 400)
                self.assertIn("pharmacy_ids", response.data)
                self.grant.refresh_from_db()
                self.assertEqual(self.grant.job_title, "Private job title")
                self.assertEqual(list(self.grant.pharmacies.values_list("pk", flat=True)), [self.pharmacy.pk])

    def test_existing_self_delete_refusal_remains_403(self):
        response = client_for(self.subject).delete(self.membership_url(self.grant))
        self.assertEqual(response.status_code, 403)
        self.assertTrue(OrganizationMembership.objects.filter(pk=self.grant.pk).exists())

    def test_unrelated_actor_cannot_obtain_or_change_membership(self):
        response = client_for(make_user("ORG_STAFF")).patch(self.membership_url(self.grant), {
            "job_title": "Must not be saved",
        }, format="json")
        self.assertEqual(response.status_code, 404)
        self.grant.refresh_from_db()
        self.assertEqual(self.grant.job_title, "Private job title")

    def test_new_invitation_still_creates_one_exact_account_and_one_grant(self):
        email = f"synthetic-{uuid4().hex}@example.com"
        with patch.object(api_organizations, "deliver_email_best_effort") as delivery, \
                self.captureOnCommitCallbacks(execute=True):
            response = client_for(self.other).post("/api/v1/users/invite-org-user/", {
                "email": email, "organization": self.organization.pk, "role": "CHIEF_ADMIN",
                "admin_level": "MANAGER", "job_title": "Synthetic invite", "pharmacies": [],
            }, format="json")
        self.assertEqual(response.status_code, 201)
        invitee = User.objects.get(email=email)
        self.assertEqual(invitee.role, "ORG_STAFF")
        self.assertFalse(invitee.has_usable_password())
        self.assertEqual(OrganizationMembership.objects.filter(
            user=invitee, organization=self.organization, role="CHIEF_ADMIN").count(), 1)
        delivery.assert_called_once()
        self.assertEqual(delivery.call_args.kwargs["user_id"], invitee.pk)


@skipUnless(connection.vendor == "postgresql", "Real PostgreSQL organization API contention")
class OrganizationAdminAPIPostgresTests(OrganizationAPIAdminFixture, TransactionTestCase):
    def invoke(self, operation, attempted):
        close_old_connections()

        def observe(execute, sql, params, many, context):
            if (f'FROM "{Organization._meta.db_table}"' in sql
                    and ("FOR UPDATE" in sql or "FOR NO KEY UPDATE" in sql)):
                attempted.set()
            return execute(sql, params, many, context)

        try:
            with connection.execute_wrapper(observe):
                response = operation()
                return response.status_code, getattr(response, "data", None)
        finally:
            connections.close_all()

    def assert_serialized_demotion(self, first_kind, second_kind, *, retain_third=False, delete_first=False):
        third = None
        if retain_third:
            third = OrganizationMembership.objects.create(user=make_user("ORG_STAFF"),
                organization=self.organization, role="ORG_ADMIN", admin_level="MANAGER")
        read, release, attempted = Event(), Event(), Event()
        original = api_organizations.ensure_org_admin_retained

        def pause_after_real_count(current, **kwargs):
            result = original(current, **kwargs)
            if current is not None and current.pk == self.grant.pk:
                read.set()
                if not release.wait(10):
                    raise AssertionError("Synthetic retained-admin read release deadline exceeded")
            return result

        def first_request():
            if delete_first:
                return client_for(self.other).delete(self.membership_url(self.grant))
            return self.demote(first_kind, self.subject, self.grant)

        with patch.object(api_organizations, "ensure_org_admin_retained", side_effect=pause_after_real_count), \
                patch.object(api_organizations, "deliver_email_best_effort") as delivery, \
                ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(self.invoke, first_request, Event())
            try:
                self.assertTrue(read.wait(5))
                second = pool.submit(self.invoke,
                    lambda: self.demote(second_kind, self.other, self.other_grant), attempted)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(second.done())
                # Both requests are real, but no uncommitted role change is visible.
                self.assertEqual(OrganizationMembership.objects.filter(
                    organization=self.organization, role="ORG_ADMIN").count(), 3 if third else 2)
            finally:
                release.set()
            first_status, _ = first.result(timeout=15)
            second_status, second_data = second.result(timeout=15)

        self.assertEqual(first_status, 204 if delete_first else (201 if first_kind == "invite" else 200))
        self.assertEqual(second_status, (201 if second_kind == "invite" else 200) if third else 403)
        self.other_grant.refresh_from_db()
        self.assertEqual(self.other_grant.role, "CHIEF_ADMIN" if third else "ORG_ADMIN")
        if not third:
            self.assertIn("retain at least one Org Admin", str(second_data))
            self.assertEqual(self.other_grant.job_title, "")
        if delete_first:
            self.assertFalse(OrganizationMembership.objects.filter(pk=self.grant.pk).exists())
        else:
            self.grant.refresh_from_db()
            self.assertEqual(self.grant.role, "CHIEF_ADMIN")
        self.assertEqual(list(OrganizationMembership.objects.filter(
            organization=self.organization, role="ORG_ADMIN").values_list("pk", flat=True)),
            [third.pk if third else self.other_grant.pk])
        successful_invites = int(first_kind == "invite" and not delete_first) + int(second_kind == "invite" and bool(third))
        self.assertEqual(delivery.call_count, successful_invites)

    def test_two_membership_self_demotions_retain_one_admin(self):
        self.assert_serialized_demotion("patch", "patch")

    def test_two_invitation_self_demotions_retain_one_admin(self):
        self.assert_serialized_demotion("invite", "invite")

    def test_membership_then_invitation_self_demotion_retain_one_admin(self):
        self.assert_serialized_demotion("patch", "invite")

    def test_invitation_then_membership_self_demotion_retain_one_admin(self):
        self.assert_serialized_demotion("invite", "patch")

    def test_two_valid_demotions_still_succeed_when_a_third_admin_remains(self):
        self.assert_serialized_demotion("patch", "invite", retain_third=True)

    def test_api_delete_then_other_admin_self_demotion_retain_one_admin(self):
        self.assert_serialized_demotion("patch", "patch", delete_first=True)

    def test_api_update_refuses_target_reparented_by_actual_admin_while_waiting(self):
        new_org = Organization.objects.create(name="Synthetic moved organization", slug=uuid4().hex)
        OrganizationMembership.objects.create(user=self.other, organization=new_org,
            role="ORG_ADMIN", admin_level="MANAGER")
        client = self.verified_client()
        data = self.grant_data(client, organization=new_org.pk, pharmacies=[])
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Organization.objects.select_for_update(no_key=True).get(pk=self.organization.pk)
                future = pool.submit(self.invoke, lambda: client_for(self.other).patch(
                    self.membership_url(self.grant), {"job_title": "Stale API write"}, format="json"), attempted)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                self.assertEqual(client.post(self.url(self.grant), data).status_code, 302)
            status_code, _ = future.result(timeout=15)
        self.assertEqual(status_code, 409)
        self.grant.refresh_from_db()
        self.assertEqual(self.grant.organization_id, new_org.pk)
        self.assertEqual(self.grant.job_title, "Private job title")
        self.assertEqual(DomainAction.objects.get(category="authority").operation, "admin_change")

    def test_api_update_refuses_target_reassigned_by_actual_admin_while_waiting(self):
        replacement = make_user("ORG_STAFF")
        client = self.verified_client()
        data = self.grant_data(client, user=replacement.pk)
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Organization.objects.select_for_update(no_key=True).get(pk=self.organization.pk)
                future = pool.submit(self.invoke, lambda: client_for(self.other).patch(
                    self.membership_url(self.grant), {"job_title": "Stale API write"}, format="json"), attempted)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                self.assertEqual(client.post(self.url(self.grant), data).status_code, 302)
            status_code, _ = future.result(timeout=15)
        self.assertEqual(status_code, 409)
        self.grant.refresh_from_db()
        self.assertEqual(self.grant.user_id, replacement.pk)
        self.assertEqual(self.grant.job_title, "Private job title")
        self.assertEqual(DomainAction.objects.get(category="authority").operation, "admin_change")

    def test_invitation_refuses_replaced_membership_instead_of_recreating_stale_access(self):
        replacement = make_user("ORG_STAFF")
        client = self.verified_client()
        data = self.grant_data(client, user=replacement.pk)
        attempted = Event()
        with patch.object(api_organizations, "deliver_email_best_effort") as delivery, \
                ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Organization.objects.select_for_update(no_key=True).get(pk=self.organization.pk)
                future = pool.submit(self.invoke, lambda: client_for(self.other).post(
                    "/api/v1/users/invite-org-user/", {
                        "email": self.subject.email, "organization": self.organization.pk,
                        "role": "CHIEF_ADMIN", "admin_level": "MANAGER", "job_title": "Stale invitation",
                        "pharmacies": [],
                    }, format="json"), attempted)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                self.assertEqual(client.post(self.url(self.grant), data).status_code, 302)
            status_code, _ = future.result(timeout=15)
        self.assertEqual(status_code, 409)
        self.assertFalse(OrganizationMembership.objects.filter(
            user=self.subject, organization=self.organization).exists())
        self.grant.refresh_from_db()
        self.assertEqual(self.grant.user_id, replacement.pk)
        delivery.assert_not_called()
        self.assertEqual(DomainAction.objects.get(category="authority").operation, "admin_change")

    def test_invitation_refuses_email_identity_replacement_after_parent_wait(self):
        attempted = Event()
        email = self.subject.email
        with patch.object(api_organizations, "deliver_email_best_effort") as delivery, \
                ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Organization.objects.select_for_update(no_key=True).get(pk=self.organization.pk)
                future = pool.submit(self.invoke, lambda: client_for(self.other).post(
                    "/api/v1/users/invite-org-user/", {
                        "email": email, "organization": self.organization.pk, "role": "CHIEF_ADMIN",
                        "admin_level": "MANAGER", "job_title": "Stale identity", "pharmacies": [],
                    }, format="json"), attempted)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                lock_authority_users([self.subject.pk])
                User.objects.filter(pk=self.subject.pk).update(email=f"removed-{uuid4().hex}@example.com")
                replacement = User.objects.create_user(email=email, password="test-pass", role="ORG_STAFF")
            status_code, _ = future.result(timeout=15)
        self.assertEqual(status_code, 409)
        self.grant.refresh_from_db()
        self.assertEqual(self.grant.role, "ORG_ADMIN")
        self.assertFalse(OrganizationMembership.objects.filter(
            user=replacement, organization=self.organization).exists())
        delivery.assert_not_called()

    def test_update_refuses_previously_foreign_pharmacy_reparented_during_wait(self):
        foreign = Organization.objects.create(name="Synthetic former organization", slug=uuid4().hex)
        moving = Pharmacy.objects.create(name="Synthetic moving pharmacy", organization=foreign,
            owner=self.pharmacy.owner, abn="51824753556")
        client = self.verified_client()
        page = client.get(self.url(moving))
        self.assertEqual(page.status_code, 200)
        admin_data = {
            "name": moving.name, "owner": moving.owner_id, "organization": self.organization.pk,
            "state": moving.state or "", "abn": moving.abn or "", "email": moving.email or "",
            "marketplace_approval_number": "", "marketplace_business_phone": "",
            "marketplace_review_status": "", "marketplace_review_note": "",
            "history_reason": "SUPPORT_CORRECTION",
            "history_version": page.context["adminform"].form.initial["history_version"],
            "csrfmiddlewaretoken": client.cookies["csrftoken"].value, "_save": "Save",
        }
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Organization.objects.select_for_update(no_key=True).get(pk=self.organization.pk)
                future = pool.submit(self.invoke, lambda: client_for(self.other).patch(
                    self.membership_url(self.grant), {
                        "job_title": "Must not admit an unlocked pharmacy", "pharmacy_ids": [moving.pk],
                    }, format="json"), attempted)
                # The API filtered the then-foreign ID before this real parent wait.
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
                response = client.post(self.url(moving), admin_data)
                errors = response.context["adminform"].form.errors if response.context else None
                self.assertEqual(response.status_code, 302, errors)
            status_code, _ = future.result(timeout=15)
        self.assertEqual(status_code, 409)
        moving.refresh_from_db()
        self.assertEqual(moving.organization_id, self.organization.pk)
        action = DomainAction.objects.get(category="foundation", target_reference=str(moving.pk))
        self.assertEqual(action.reason_code, "SUPPORT_CORRECTION")
        self.assertEqual(action.before["organization_reference"], str(foreign.pk))
        self.assertEqual(action.after["organization_reference"], str(self.organization.pk))
        self.grant.refresh_from_db()
        self.assertEqual(self.grant.job_title, "Private job title")
        self.assertEqual(list(self.grant.pharmacies.values_list("pk", flat=True)), [self.pharmacy.pk])
        self.assertFalse(DomainAction.objects.filter(category="authority",
            target_type=self.grant._meta.label, target_reference=str(self.grant.pk)).exists())

    def test_update_accepts_requested_pharmacy_already_covered_before_parent_wait(self):
        attempted = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Organization.objects.select_for_update(no_key=True).get(pk=self.organization.pk)
                future = pool.submit(self.invoke, lambda: client_for(self.other).patch(
                    self.membership_url(self.grant), {
                        "job_title": "Reviewed pharmacy scope", "pharmacy_ids": [self.second.pk],
                    }, format="json"), attempted)
                self.assertTrue(attempted.wait(5))
                self.assertFalse(future.done())
            status_code, _ = future.result(timeout=15)
        self.assertEqual(status_code, 200)
        self.grant.refresh_from_db()
        self.assertEqual(self.grant.job_title, "Reviewed pharmacy scope")
        self.assertEqual(list(self.grant.pharmacies.values_list("pk", flat=True)), [self.second.pk])
