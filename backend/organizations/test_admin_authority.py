"""Actual OTP/CSRF grant routes and privacy-bounded permanent scope history.

Decision 61 / GM26-Q38. These tests exercise persisted grants and the existing
membership transitions; no provider, payment, notification or live account is used.
"""
import json
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth.models import Permission
from django.core.exceptions import ValidationError
from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone
from django_otp import DEVICE_ID_SESSION_KEY
from django_otp.plugins.otp_totp.models import TOTPDevice

from client_profile.characterization_support import (
    client_for, make_assignment, make_owner_with_pharmacy, make_user,
)
from memberships.models import Membership
from organizations.models import Organization, Pharmacy, PharmacyAdmin
from support.domain_history import public_action, record_domain_action
from support.models import DomainAction
from users.models import OrganizationMembership, User


class AuthorityRouteFixture:
    """Shared real persisted fixture; the PostgreSQL suite imports no TestCase."""

    def setUp(self):
        super().setUp()
        self.staff = make_user("OWNER", is_staff=True, is_superuser=True)
        self.subject = make_user("ORG_STAFF")
        self.owner, self.pharmacy = make_owner_with_pharmacy("Synthetic scope A")
        self.organization = Organization.objects.create(name="Synthetic organisation", slug=uuid4().hex)
        self.pharmacy.organization = self.organization
        self.pharmacy.save(update_fields=["organization"])
        self.second = Pharmacy.objects.create(name="Synthetic scope B", owner=self.pharmacy.owner,
            organization=self.organization, abn="51824753556")
        self.grant = OrganizationMembership.objects.create(user=self.subject, organization=self.organization,
            role="REGION_ADMIN", admin_level="MANAGER", job_title="Private job title", region="Private region")
        self.grant.pharmacies.add(self.pharmacy)
        self.worker = make_user("PHARMACIST")
        self.assignment = PharmacyAdmin.objects.create(user=self.worker, pharmacy=self.pharmacy,
            admin_level="MANAGER", staff_role="PHARMACIST", is_active=True)
        self.export_url = reverse("otpadmin:support_domainaction_export_case")

    def verified_client(self, actor=None, *, otp=True):
        actor = actor or self.staff
        client = Client(enforce_csrf_checks=True)
        client.force_login(actor, backend="django.contrib.auth.backends.ModelBackend")
        if otp:
            device = TOTPDevice.objects.create(user=actor, confirmed=True, name="Synthetic administration")
            session = client.session
            session[DEVICE_ID_SESSION_KEY] = device.persistent_id
            session.save()
        return client

    def url(self, obj, action="change"):
        return reverse(f"otpadmin:{obj._meta.app_label}_{obj._meta.model_name}_{action}", args=[obj.pk])

    def grant_data(self, client, grant=None, **changes):
        grant = grant or self.grant
        page = client.get(self.url(grant))
        self.assertEqual(page.status_code, 200)
        data = {
            "user": grant.user_id, "organization": grant.organization_id,
            "role": grant.role, "admin_level": grant.admin_level,
            "job_title": grant.job_title, "region": grant.region,
            "pharmacies": list(grant.pharmacies.values_list("pk", flat=True)),
            "history_reason": "SUPPORT_CORRECTION",
            "history_version": page.context["adminform"].form.initial["history_version"],
            "csrfmiddlewaretoken": client.cookies["csrftoken"].value, "_save": "Save",
        }
        return {**data, **changes}

    def assignment_data(self, client, **changes):
        page = client.get(self.url(self.assignment))
        self.assertEqual(page.status_code, 200)
        data = {
            "user": self.assignment.user_id, "pharmacy": self.assignment.pharmacy_id,
            "membership": self.assignment.membership_id or "",
            "admin_level": self.assignment.admin_level, "staff_role": self.assignment.staff_role or "",
            "job_title": self.assignment.job_title, "is_active": "on",
            "history_reason": "SUPPORT_CORRECTION",
            "history_version": page.context["adminform"].form.initial["history_version"],
            "csrfmiddlewaretoken": client.cookies["csrftoken"].value, "_save": "Save",
        }
        return {**data, **changes}

    def revoke_data(self, client, obj):
        page = client.get(self.url(obj, "revoke"))
        self.assertEqual(page.status_code, 200)
        return {
            "history_reason": "USER_REQUEST",
            "history_version": page.context["form"].initial["history_version"],
            "csrfmiddlewaretoken": client.cookies["csrftoken"].value,
        }

    def export(self, client, obj, subject):
        self.assertEqual(client.get(self.export_url).status_code, 200)
        return client.post(self.export_url, {
            "target_type": obj._meta.label, "target_reference": obj.pk,
            "subject_reference": subject.pk, "requested_by_account": "on",
            "csrfmiddlewaretoken": client.cookies["csrftoken"].value,
        })

    def assert_original_scope(self):
        self.grant.refresh_from_db()
        self.assertEqual(self.grant.region, "Private region")
        self.assertEqual(list(self.grant.pharmacies.values_list("pk", flat=True)), [self.pharmacy.pk])


class AuthorityHistoryRouteTests(AuthorityRouteFixture, TestCase):
    def test_add_records_actual_selected_pharmacies_after_related_save(self):
        client = self.verified_client()
        subject = make_user("ORG_STAFF")
        url = reverse("otpadmin:users_organizationmembership_add")
        self.assertEqual(client.get(url).status_code, 200)
        response = client.post(url, {
            "user": subject.pk, "organization": self.organization.pk,
            "role": "REGION_ADMIN", "admin_level": "ROSTER_MANAGER",
            "job_title": "Private new title", "region": "Private new region",
            "pharmacies": [self.pharmacy.pk, self.second.pk],
            "history_reason": "USER_REQUEST", "history_version": "",
            "csrfmiddlewaretoken": client.cookies["csrftoken"].value, "_save": "Save",
        })
        self.assertEqual(response.status_code, 302)
        grant = OrganizationMembership.objects.get(user=subject, organization=self.organization)
        row = DomainAction.objects.get(category="authority")
        self.assertEqual(row.target_reference, str(grant.pk))
        self.assertEqual(row.before, {})
        self.assertEqual(row.after["pharmacy_references"], [str(self.pharmacy.pk), str(self.second.pk)])
        self.assertEqual(row.after["admin_level"], "ROSTER_MANAGER")
        self.assertEqual(row.subject_references, [str(subject.pk)])

    def test_change_records_real_m2m_before_after_without_free_text(self):
        client = self.verified_client()
        data = self.grant_data(client, pharmacies=[self.second.pk], region="Changed private region")
        response = client.post(self.url(self.grant), data)
        self.assertEqual(response.status_code, 302)
        row = DomainAction.objects.get(category="authority")
        self.assertEqual(row.before["pharmacy_references"], [str(self.pharmacy.pk)])
        self.assertEqual(row.after["pharmacy_references"], [str(self.second.pk)])
        self.assertIn("pharmacies", row.changed_fields)
        self.assertEqual(row.reason_code, "SUPPORT_CORRECTION")
        self.assertEqual(row.actor_reference, str(self.staff.pk))
        text = json.dumps(row.before) + json.dumps(row.after)
        for private in (self.subject.email, self.staff.email, "Private job title", "Changed private region"):
            self.assertNotIn(private, text)

    def test_missing_reason_renders_verified_otp_form_and_never_writes(self):
        client = self.verified_client()
        data = self.grant_data(client, history_reason="", pharmacies=[self.second.pk])
        response = client.post(self.url(self.grant), data)
        self.assertEqual(response.status_code, 200)
        self.assertIn("history_reason", response.context["adminform"].form.errors)
        self.assertTrue(response.wsgi_request.user.is_verified())
        self.assert_original_scope()
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())

    def test_actual_model_and_revoke_urls_require_otp_and_csrf(self):
        client = self.verified_client(otp=False)
        for url in (self.url(self.grant), self.url(self.grant, "revoke"), self.url(self.assignment)):
            response = client.get(url)
            self.assertEqual(response.status_code, 302)
            self.assertIn("login", response.url)
        client = self.verified_client()
        data = self.grant_data(client, pharmacies=[self.second.pk])
        data.pop("csrfmiddlewaretoken")
        self.assertEqual(client.post(self.url(self.grant), data).status_code, 403)
        revoke = self.revoke_data(client, self.grant)
        revoke.pop("csrfmiddlewaretoken")
        self.assertEqual(client.post(self.url(self.grant, "revoke"), revoke).status_code, 403)
        self.assert_original_scope()
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())

    def test_model_permissions_are_current_and_normal_delete_cannot_bypass_reason(self):
        actor = make_user("ORG_STAFF", is_staff=True)
        meta = OrganizationMembership._meta
        permission = Permission.objects.get(content_type__app_label=meta.app_label,
            codename=f"change_{meta.model_name}")
        actor.user_permissions.add(permission)
        client = self.verified_client(actor)
        data = self.grant_data(client, pharmacies=[self.second.pk])
        self.assertEqual(client.get(self.url(self.grant, "revoke")).status_code, 403)
        actor.user_permissions.clear()
        self.assertEqual(client.post(self.url(self.grant), data).status_code, 403)
        client = self.verified_client()
        self.assertEqual(client.get(self.url(self.grant, "delete")).status_code, 403)
        self.assert_original_scope()

    def test_current_explorer_deleted_and_inactive_staff_cannot_use_grant_routes(self):
        # The site-wide gate now rejects Explorer before the model route, just
        # as it already rejects deleted/inactive staff. The denial is a login
        # redirect rather than the grant mixin's later PermissionDenied.
        for changes, expected in (({"role": "EXPLORER"}, 302),
                                  ({"deleted_at": timezone.now()}, 302),
                                  ({"is_active": False}, 302)):
            with self.subTest(changes=changes):
                User.objects.filter(pk=self.staff.pk).update(role="OWNER", deleted_at=None, is_active=True)
                client = self.verified_client()
                data = self.grant_data(client, pharmacies=[self.second.pk])
                User.objects.filter(pk=self.staff.pk).update(**changes)
                for response in (client.get(self.url(self.grant)), client.post(self.url(self.grant), data),
                                 client.get(self.url(self.grant, "revoke"))):
                    self.assertEqual(response.status_code, expected)
                    self.assertIn('login', response.url)
                self.assert_original_scope()
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())

    def test_canonical_role_level_region_and_foreign_scope_validation_is_preserved(self):
        _, foreign = make_owner_with_pharmacy("Foreign scope")
        client = self.verified_client()
        for changes, field in (({"pharmacies": [foreign.pk]}, "pharmacies"),
                               ({"pharmacies": []}, "pharmacies"),
                               ({"admin_level": "OWNER"}, "admin_level"),
                               ({"region": ""}, "region"),
                               ({"job_title": ""}, "job_title")):
            with self.subTest(changes=changes):
                response = client.post(self.url(self.grant), self.grant_data(client, **changes))
                self.assertEqual(response.status_code, 200)
                self.assertIn(field, response.context["adminform"].form.errors)
                self.assertTrue(response.wsgi_request.user.is_verified())
                self.assert_original_scope()
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())

    def test_stale_m2m_and_duplicate_form_cannot_overwrite_or_duplicate_history(self):
        client = self.verified_client()
        stale = self.grant_data(client, pharmacies=[self.pharmacy.pk, self.second.pk])
        self.grant.pharmacies.set([self.second])
        response = client.post(self.url(self.grant), stale)
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "This record changed. Reload it")
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())
        current = self.grant_data(client, pharmacies=[self.pharmacy.pk], region="Reviewed region")
        self.assertEqual(client.post(self.url(self.grant), current).status_code, 302)
        response = client.post(self.url(self.grant), current)
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "This record changed. Reload it")
        self.assertEqual(DomainAction.objects.filter(category="authority").count(), 1)

    def test_history_failure_rolls_back_scalar_and_actual_m2m_change(self):
        client = self.verified_client()
        data = self.grant_data(client, pharmacies=[self.second.pk], region="Must roll back")
        with patch("support.authority_history.record_domain_action", side_effect=RuntimeError("Synthetic ledger failure")):
            with self.assertRaisesMessage(RuntimeError, "Synthetic ledger failure"):
                client.post(self.url(self.grant), data)
        self.assert_original_scope()
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())

    def test_reasoned_revoke_keeps_history_and_account_export_after_grant_deletion(self):
        client = self.verified_client()
        reference = self.grant.pk
        data = self.revoke_data(client, self.grant)
        response = client.post(self.url(self.grant, "revoke"), {**data, "history_reason": ""})
        self.assertEqual(response.status_code, 200)
        self.assertIn("history_reason", response.context["form"].errors)
        self.assertTrue(response.wsgi_request.user.is_verified())
        self.assertEqual(client.post(self.url(self.grant, "revoke"), data).status_code, 302)
        self.assertFalse(OrganizationMembership.objects.filter(pk=reference).exists())
        row = DomainAction.objects.get(category="authority")
        self.assertEqual(row.target_reference, str(reference))
        self.assertEqual(row.after, {})
        response = self.export(client, self.grant, self.subject)
        self.assertEqual(response.status_code, 200)
        result = response.json()["records"][0]
        self.assertEqual(result["before"]["pharmacy_references"], [str(self.pharmacy.pk)])
        self.assertNotIn("grant_holder_reference", result["before"])
        self.assertTrue({"private", "no-store"}.issubset(set(response["Cache-Control"].split(", "))))
        with self.assertRaises(ValueError):
            row.delete()

    def test_reassignment_exports_only_each_holders_own_scope(self):
        client = self.verified_client()
        other = make_user("ORG_STAFF")
        data = self.grant_data(client, user=other.pk, pharmacies=[self.second.pk], region="Other private region")
        self.assertEqual(client.post(self.url(self.grant), data).status_code, 302)
        row = DomainAction.objects.get(category="authority")
        self.assertEqual(set(row.subject_references), {str(self.subject.pk), str(other.pk)})
        old = self.export(client, self.grant, self.subject).json()["records"][0]
        new = self.export(client, self.grant, other).json()["records"][0]
        self.assertEqual(old["before"]["pharmacy_references"], [str(self.pharmacy.pk)])
        self.assertEqual(old["after"], {})
        self.assertEqual(new["before"], {})
        self.assertEqual(new["after"]["pharmacy_references"], [str(self.second.pk)])
        old_scope = row.before["region_scope_sha256"]
        new_scope = row.after["region_scope_sha256"]
        self.assertNotEqual(old_scope, new_scope)
        self.assertEqual(old["before"]["region_scope_sha256"], old_scope)
        self.assertEqual(new["after"]["region_scope_sha256"], new_scope)
        self.assertNotIn(new_scope, json.dumps(old))
        self.assertNotIn(old_scope, json.dumps(new))
        self.assertNotIn("Other private region", json.dumps(old) + json.dumps(new))
        for item in (old, new):
            self.assertNotIn("grant_holder_reference", json.dumps(item))
            self.assertNotIn("actor_reference", item)
            self.assertNotIn("subject_references", item)
            self.assertNotIn(other.email, json.dumps(item))
        with self.assertRaises(ValidationError):
            public_action(row)
        self.assertEqual(self.export(client, self.grant, make_user()).status_code, 404)

    def test_export_requires_current_domain_permission_and_never_trusts_projected_holder_ids(self):
        from support.case_history import _projected_action
        client = self.verified_client()
        self.assertEqual(client.post(self.url(self.grant), self.grant_data(client, pharmacies=[self.second.pk])).status_code, 302)
        row = DomainAction.objects.get(category="authority")
        value = public_action(row, subject_reference=str(self.subject.pk))
        # Isolate the original identity-injection control from the new digest refusal.
        for snapshot in (value["before"], value["after"]):
            snapshot.pop("region_scope_sha256", None)
        value["after"]["grant_holder_reference"] = str(self.staff.pk)
        with self.assertRaises(ValidationError):
            _projected_action(value)
        self.staff.is_superuser = False
        self.staff.save(update_fields=["is_superuser"])
        self.staff.user_permissions.add(*Permission.objects.filter(content_type__app_label="support",
            codename__in=["view_domainaction", "export_domainaction"]))
        response = self.export(client, self.grant, self.subject)
        self.assertEqual(response.status_code, 403)
        self.assertFalse(DomainAction.objects.filter(category="export").exists())

    def test_legacy_explorer_grant_can_be_revoked_but_no_new_scope_granted(self):
        User.objects.filter(pk=self.subject.pk).update(role="EXPLORER")
        client = self.verified_client()
        response = client.post(self.url(self.grant), self.grant_data(client, pharmacies=[self.pharmacy.pk, self.second.pk]))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Explorer accounts cannot be admins")
        self.assert_original_scope()
        self.assertEqual(client.post(self.url(self.grant, "revoke"),
            self.revoke_data(client, self.grant)).status_code, 302)
        self.assertEqual(DomainAction.objects.get(category="authority").operation, "admin_revoke")

    def test_pharmacy_active_grants_require_current_matching_accepted_membership(self):
        member = Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role="PHARMACIST",
            employment_type="LOCUM", status="PENDING", is_active=False)
        client = self.verified_client()
        response = client.post(self.url(self.assignment), self.assignment_data(client, membership=member.pk))
        self.assertEqual(response.status_code, 200)
        self.assertIn("membership", response.context["adminform"].form.errors)
        member.status, member.is_active = "ACCEPTED", True
        member.save(update_fields=["status", "is_active"])
        data = self.assignment_data(client, membership=member.pk)
        self.assertEqual(client.post(self.url(self.assignment), data).status_code, 302)
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.membership_id, member.pk)
        row = DomainAction.objects.get(category="authority")
        self.assertTrue(row.after["membership_linked"])

    def test_pharmacy_owner_and_foreign_membership_guards_cannot_be_bypassed(self):
        client = self.verified_client()
        wrong = Membership.objects.create(user=make_user("PHARMACIST"), pharmacy=self.pharmacy,
            role="PHARMACIST", employment_type="LOCUM", status="ACCEPTED", is_active=True)
        for changes, field in (({"admin_level": "OWNER"}, "admin_level"), ({"membership": wrong.pk}, "membership")):
            response = client.post(self.url(self.assignment), self.assignment_data(client, **changes))
            self.assertEqual(response.status_code, 200)
            self.assertIn(field, response.context["adminform"].form.errors)
        owner_grant, _ = PharmacyAdmin.objects.get_or_create(user=self.owner, pharmacy=self.pharmacy,
            defaults={"admin_level": "OWNER"})
        self.assertEqual(client.post(self.url(owner_grant, "revoke"),
            self.revoke_data(client, owner_grant)).status_code, 400)
        owner_grant.refresh_from_db()
        self.assertTrue(owner_grant.is_active)
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())

    def pending_assignment(self):
        member = Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role="PHARMACIST",
            employment_type="LOCUM", status="PENDING", is_active=False)
        self.assignment.membership, self.assignment.is_active = member, False
        self.assignment.save(update_fields=["membership", "is_active", "updated_at"])
        return member

    def test_canonical_revoke_rejects_pending_invitation_and_late_accept_cannot_restore_access(self):
        member = self.pending_assignment()
        client = self.verified_client()
        self.assertEqual(client.post(self.url(self.assignment, "revoke"),
            self.revoke_data(client, self.assignment)).status_code, 302)
        member.refresh_from_db()
        self.assignment.refresh_from_db()
        self.assertEqual(member.status, "REJECTED")
        self.assertFalse(member.is_active or self.assignment.is_active)
        self.assertIsNone(self.assignment.membership_id)
        response = client_for(self.worker).post(f"/api/v1/pharmacy-admins/{self.assignment.pk}/accept-invitation/",
            {}, format="json")
        self.assertIn(response.status_code, (400, 404))
        self.assignment.refresh_from_db()
        self.assertFalse(self.assignment.is_active)
        row = DomainAction.objects.get(category="authority")
        self.assertTrue(row.before["membership_linked"])
        self.assertFalse(row.after["membership_linked"])

    def test_canonical_revoke_preserves_accepted_membership_and_confirmed_assignment(self):
        member = Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role="PHARMACIST",
            employment_type="LOCUM", status="ACCEPTED", is_active=True)
        self.assignment.membership = member
        self.assignment.save(update_fields=["membership", "updated_at"])
        _, _, work = make_assignment(self.pharmacy, self.owner, self.worker,
            day=timezone.localdate() + timedelta(days=10))
        client = self.verified_client()
        self.assertEqual(client.post(self.url(self.assignment, "revoke"),
            self.revoke_data(client, self.assignment)).status_code, 302)
        member.refresh_from_db()
        work.refresh_from_db()
        self.assertEqual(member.status, "ACCEPTED")
        self.assertTrue(member.is_active)
        self.assertIsNone(work.cover_released_at)
        self.assertEqual(work.user_id, self.worker.pk)

    def test_pharmacy_audit_failure_rolls_back_invitation_rejection_and_unlink(self):
        member = self.pending_assignment()
        client = self.verified_client()
        data = self.revoke_data(client, self.assignment)
        with patch("support.authority_history.record_domain_action", side_effect=RuntimeError("Synthetic ledger failure")):
            with self.assertRaisesMessage(RuntimeError, "Synthetic ledger failure"):
                client.post(self.url(self.assignment, "revoke"), data)
        member.refresh_from_db()
        self.assignment.refresh_from_db()
        self.assertEqual(member.status, "PENDING")
        self.assertEqual(self.assignment.membership_id, member.pk)
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())

    def test_authority_identifiers_cannot_enter_other_history_categories(self):
        with self.assertRaises(ValidationError):
            record_domain_action(actor=self.staff, category="account", operation="admin_change",
                reason_code="USER_REQUEST", target_type="users.User", target_reference=self.subject.pk,
                subject_references=[self.subject.pk], before={}, after={"grant_holder_reference": str(self.worker.pk)})
        self.assertFalse(DomainAction.objects.exists())

    def test_last_org_admin_cannot_be_revoked_demoted_or_moved_but_nonlast_can(self):
        self.grant.role, self.grant.admin_level = "ORG_ADMIN", "MANAGER"
        self.grant.save(update_fields=["role", "admin_level"])
        self.grant.pharmacies.clear()
        other_org = Organization.objects.create(name="Other synthetic organisation", slug=uuid4().hex)
        client = self.verified_client()
        for changes in ({"role": "REGION_ADMIN", "admin_level": "MANAGER", "pharmacies": [self.pharmacy.pk]},
                        {"organization": other_org.pk, "pharmacies": []}):
            response = client.post(self.url(self.grant), self.grant_data(client, **changes))
            self.assertEqual(response.status_code, 400)
            self.grant.refresh_from_db()
            self.assertEqual(self.grant.role, "ORG_ADMIN")
            self.assertEqual(self.grant.organization_id, self.organization.pk)
        self.assertEqual(client.post(self.url(self.grant, "revoke"),
            self.revoke_data(client, self.grant)).status_code, 400)
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())
        other = OrganizationMembership.objects.create(user=make_user("ORG_STAFF"),
            organization=self.organization, role="ORG_ADMIN", admin_level="MANAGER")
        self.assertEqual(client.post(self.url(self.grant, "revoke"),
            self.revoke_data(client, self.grant)).status_code, 302)
        self.assertTrue(OrganizationMembership.objects.filter(pk=other.pk, role="ORG_ADMIN").exists())
        self.assertEqual(DomainAction.objects.get(category="authority").operation, "admin_revoke")

    def test_original_owner_grant_cannot_be_reassigned_to_an_unprotected_target(self):
        owner_grant, _ = PharmacyAdmin.objects.get_or_create(user=self.owner, pharmacy=self.pharmacy,
            defaults={"admin_level": "OWNER"})
        self.assignment = owner_grant
        other = make_user("PHARMACIST")
        _, foreign = make_owner_with_pharmacy("Other owner")
        client = self.verified_client()
        for changes in ({"user": other.pk, "admin_level": "MANAGER"},
                        {"pharmacy": foreign.pk, "admin_level": "MANAGER"}):
            response = client.post(self.url(self.assignment), self.assignment_data(client, **changes))
            self.assertEqual(response.status_code, 400)
            self.assignment.refresh_from_db()
            self.assertEqual(self.assignment.user_id, self.owner.pk)
            self.assertEqual(self.assignment.pharmacy_id, self.pharmacy.pk)
            self.assertEqual(self.assignment.admin_level, "OWNER")
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())

    def test_inaccessible_subject_cannot_reactivate_but_metadata_and_revoke_remain_available(self):
        from users.models import AccountLifecycle
        self.assignment.is_active = False
        self.assignment.save(update_fields=["is_active", "updated_at"])
        state, _ = AccountLifecycle.objects.get_or_create(user=self.worker)
        client = self.verified_client()
        for flags, lifecycle in (({"is_active": False, "deleted_at": None}, "ACTIVE"),
                                 ({"is_active": True, "deleted_at": timezone.now()}, "ACTIVE"),
                                 ({"is_active": True, "deleted_at": None}, "PAUSED")):
            with self.subTest(flags=flags, lifecycle=lifecycle):
                User.objects.filter(pk=self.worker.pk).update(**flags)
                state.state = lifecycle
                state.save(update_fields=["state"])
                response = client.post(self.url(self.assignment), self.assignment_data(client))
                self.assertEqual(response.status_code, 400)
                self.assignment.refresh_from_db()
                self.assertFalse(self.assignment.is_active)
        data = self.assignment_data(client, is_active="", job_title="Reviewed historical title")
        self.assertEqual(client.post(self.url(self.assignment), data).status_code, 302)
        self.assertEqual(client.post(self.url(self.assignment, "revoke"),
            self.revoke_data(client, self.assignment)).status_code, 302)
        self.assertEqual(DomainAction.objects.filter(category="authority").count(), 2)

    def test_new_grant_to_inactive_subject_is_refused_even_without_a_membership_link(self):
        User.objects.filter(pk=self.worker.pk).update(is_active=False)
        self.assignment.delete()
        client = self.verified_client()
        url = reverse("otpadmin:client_profile_pharmacyadmin_add")
        self.assertEqual(client.get(url).status_code, 200)
        response = client.post(url, {
            "user": self.worker.pk, "pharmacy": self.pharmacy.pk, "membership": "",
            "admin_level": "MANAGER", "staff_role": "PHARMACIST", "job_title": "", "is_active": "on",
            "history_reason": "USER_REQUEST", "history_version": "",
            "csrfmiddlewaretoken": client.cookies["csrftoken"].value, "_save": "Save",
        })
        self.assertEqual(response.status_code, 400)
        self.assertFalse(PharmacyAdmin.objects.filter(user=self.worker, pharmacy=self.pharmacy).exists())
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())


    def test_inaccessible_regional_grant_cannot_change_delegation_region_but_can_update_title(self):
        from users.models import AccountLifecycle
        state, _ = AccountLifecycle.objects.get_or_create(user=self.subject)
        client = self.verified_client()
        for flags, lifecycle in (({"is_active": False, "deleted_at": None}, "ACTIVE"),
                                 ({"is_active": True, "deleted_at": timezone.now()}, "ACTIVE"),
                                 ({"is_active": True, "deleted_at": None}, "PAUSED")):
            with self.subTest(flags=flags, lifecycle=lifecycle):
                User.objects.filter(pk=self.subject.pk).update(**flags)
                state.state = lifecycle
                state.save(update_fields=["state"])
                response = client.post(self.url(self.grant), self.grant_data(client, region="Different delegation"))
                self.assertEqual(response.status_code, 400)
                self.assert_original_scope()
        self.assertFalse(DomainAction.objects.filter(category="authority").exists())
        response = client.post(self.url(self.grant),
            self.grant_data(client, job_title="Reviewed historical title"))
        self.assertEqual(response.status_code, 302)
        self.assert_original_scope()
        self.grant.refresh_from_db()
        self.assertEqual(self.grant.job_title, "Reviewed historical title")
        row = DomainAction.objects.get(category="authority")
        self.assertEqual(row.before, row.after)
        self.assertEqual(row.changed_fields, ["job_title"])


    def test_pharmacy_creator_provenance_ignores_forged_add_and_change_fields(self):
        self.assignment.delete()
        impostor = make_user("OWNER")
        client = self.verified_client()
        add_url = reverse("otpadmin:client_profile_pharmacyadmin_add")
        self.assertEqual(client.get(add_url).status_code, 200)
        response = client.post(add_url, {
            "user": self.worker.pk, "pharmacy": self.pharmacy.pk, "membership": "",
            "admin_level": "MANAGER", "staff_role": "PHARMACIST", "job_title": "", "is_active": "on",
            "created_by": impostor.pk, "history_reason": "USER_REQUEST", "history_version": "",
            "csrfmiddlewaretoken": client.cookies["csrftoken"].value, "_save": "Save",
        })
        self.assertEqual(response.status_code, 302)
        self.assignment = PharmacyAdmin.objects.get(user=self.worker, pharmacy=self.pharmacy)
        self.assertEqual(self.assignment.created_by_id, self.staff.pk)
        response = client.post(self.url(self.assignment),
            self.assignment_data(client, created_by=impostor.pk, job_title="Reviewed title"))
        self.assertEqual(response.status_code, 302)
        self.assignment.refresh_from_db()
        self.assertEqual(self.assignment.created_by_id, self.staff.pk)
        rows = list(DomainAction.objects.filter(category="authority").order_by("occurred_at", "id"))
        self.assertEqual([row.operation for row in rows], ["admin_add", "admin_change"])
        for row in rows:
            self.assertEqual(row.actor_reference, str(self.staff.pk))
            self.assertNotIn("created_by", row.changed_fields)



    def test_region_only_change_records_distinct_scopes_and_shares_no_region_text(self):
        client = self.verified_client()
        response = client.post(self.url(self.grant),
            self.grant_data(client, region="Changed private regional delegation"))
        self.assertEqual(response.status_code, 302)
        row = DomainAction.objects.get(category="authority")
        self.assertEqual(row.changed_fields, ["region"])
        before, after = row.before["region_scope_sha256"], row.after["region_scope_sha256"]
        self.assertRegex(before, r"\A[0-9a-f]{64}\Z")
        self.assertRegex(after, r"\A[0-9a-f]{64}\Z")
        self.assertNotEqual(before, after)
        self.assertEqual({key: value for key, value in row.before.items() if key != "region_scope_sha256"},
                         {key: value for key, value in row.after.items() if key != "region_scope_sha256"})
        response = self.export(client, self.grant, self.subject)
        self.assertEqual(response.status_code, 200)
        item = response.json()["records"][0]
        self.assertEqual(item["before"]["region_scope_sha256"], before)
        self.assertEqual(item["after"]["region_scope_sha256"], after)
        evidence = json.dumps(row.before) + json.dumps(row.after) + json.dumps(item)
        for private in ("Private region", "Changed private regional delegation", self.subject.email):
            self.assertNotIn(private, evidence)
        self.assertNotIn("grant_holder_reference", json.dumps(item))

    def test_region_case_and_outer_spacing_match_but_internal_spacing_changes_scope(self):
        client = self.verified_client()
        self.assertEqual(client.post(self.url(self.grant),
            self.grant_data(client, region="  PRIVATE REGION  ")).status_code, 302)
        first = DomainAction.objects.get(category="authority")
        self.assertEqual(first.before["region_scope_sha256"], first.after["region_scope_sha256"])
        self.grant.refresh_from_db()
        self.assertEqual(client.post(self.url(self.grant),
            self.grant_data(client, region="PRIVATE  REGION")).status_code, 302)
        second = DomainAction.objects.filter(category="authority").exclude(pk=first.pk).get()
        self.assertEqual(second.before["region_scope_sha256"], first.after["region_scope_sha256"])
        self.assertNotEqual(second.before["region_scope_sha256"], second.after["region_scope_sha256"])

    def test_region_fingerprint_is_keyed_organization_scoped_and_only_regional(self):
        from django.contrib import admin
        from django.test import override_settings
        from users.admin import _organization_region_scope_fingerprint
        with override_settings(SECRET_KEY="synthetic-region-history-key-a"):
            value = _organization_region_scope_fingerprint(self.organization.pk, " Private region ")
            self.assertEqual(value, _organization_region_scope_fingerprint(self.organization.pk, "PRIVATE REGION"))
            self.assertNotEqual(value, _organization_region_scope_fingerprint(self.organization.pk + 1, "Private region"))
            self.assertNotEqual(value, _organization_region_scope_fingerprint(self.organization.pk, "Private  region"))
        with override_settings(SECRET_KEY="synthetic-region-history-key-b"):
            self.assertNotEqual(value, _organization_region_scope_fingerprint(self.organization.pk, "Private region"))
        self.grant.role = "CHIEF_ADMIN"
        self.assertNotIn("region_scope_sha256",
            admin.site._registry[OrganizationMembership].history_snapshot(self.grant))

    def test_region_scope_digest_is_finite_authority_only_and_not_a_generic_projection_fact(self):
        from django.contrib import admin
        from support.case_history import _projected_action
        from support.domain_history import CATEGORIES
        values = dict(actor=self.staff, category="authority", operation="admin_change",
            reason_code="USER_REQUEST", target_type=self.grant._meta.label,
            target_reference=self.grant.pk, subject_references=[self.subject.pk], before={})
        for category in sorted(CATEGORIES - {"authority"}):
            with self.subTest(category=category), self.assertRaises(ValidationError):
                record_domain_action(**{**values, "category": category},
                    after={"region_scope_sha256": "a" * 64})
        for invalid in ("a" * 63, "a" * 65, "A" * 64, "Private region", None, 1):
            with self.subTest(digest=invalid), self.assertRaises(ValidationError):
                record_domain_action(**values, after={"region_scope_sha256": invalid})
        self.assertFalse(DomainAction.objects.exists())
        row = record_domain_action(**values,
            after=admin.site._registry[OrganizationMembership].history_snapshot(self.grant))
        item = public_action(row, subject_reference=str(self.subject.pk))
        self.assertEqual(item["after"]["region_scope_sha256"], row.after["region_scope_sha256"])
        self.assertNotIn("grant_holder_reference", item["after"])
        with self.assertRaises(ValidationError):
            _projected_action(item)
        # Existing non-authority projections retain their approved finite facts.
        ordinary = {**item, "before": {}, "after": {"state": "ACTIVE"}}
        self.assertEqual(_projected_action(ordinary)["after"], {"state": "ACTIVE"})
        with self.assertRaises(ValidationError):
            public_action(row, subject_reference=str(self.staff.pk))


class OrganizationInvitationInvariantTests(AuthorityRouteFixture, TestCase):
    """The existing invite endpoint is a role writer when the account already exists."""

    def setUp(self):
        super().setUp()
        self.grant.role = "ORG_ADMIN"
        self.grant.save(update_fields=["role"])
        self.url_invite = "/api/v1/users/invite-org-user/"
        self.data = {
            "email": self.subject.email, "organization": self.organization.pk,
            "role": "REGION_ADMIN", "admin_level": "MANAGER",
            "job_title": "Scoped manager", "region": "Reviewed region",
            "pharmacies": [self.second.pk],
        }

    def test_reinvitation_cannot_demote_the_sole_org_admin_or_schedule_notice(self):
        with self.captureOnCommitCallbacks(execute=False) as callbacks:
            response = client_for(self.subject).post(self.url_invite, self.data, format="json")
        self.assertEqual(response.status_code, 403)
        self.assertEqual(str(response.data["detail"]), "Each organization must retain at least one Org Admin.")
        self.grant.refresh_from_db()
        self.assertEqual(self.grant.role, "ORG_ADMIN")
        self.assertEqual(self.grant.region, "Private region")
        self.assertEqual(list(self.grant.pharmacies.values_list("pk", flat=True)), [self.pharmacy.pk])
        self.assertEqual(callbacks, [])

    def test_reinvitation_can_change_a_nonlast_admin_with_existing_scope_validation(self):
        other = OrganizationMembership.objects.create(user=make_user("ORG_STAFF"),
            organization=self.organization, role="ORG_ADMIN", admin_level="MANAGER")
        with self.captureOnCommitCallbacks(execute=False) as callbacks:
            response = client_for(self.subject).post(self.url_invite, self.data, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.grant.refresh_from_db()
        other.refresh_from_db()
        self.assertEqual(self.grant.role, "REGION_ADMIN")
        self.assertEqual(list(self.grant.pharmacies.values_list("pk", flat=True)), [self.second.pk])
        self.assertEqual(other.role, "ORG_ADMIN")
        self.assertEqual(len(callbacks), 1)

    def test_reinvitation_retaining_last_admin_role_preserves_existing_success_behavior(self):
        with self.captureOnCommitCallbacks(execute=False) as callbacks:
            response = client_for(self.subject).post(self.url_invite,
                {**self.data, "role": "ORG_ADMIN"}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.grant.refresh_from_db()
        self.assertEqual(self.grant.role, "ORG_ADMIN")
        self.assertEqual(self.grant.region, "Reviewed region")
        self.assertEqual(len(callbacks), 1)

    def test_nonmember_cannot_use_reinvitation_even_when_another_admin_exists(self):
        OrganizationMembership.objects.create(user=make_user("ORG_STAFF"),
            organization=self.organization, role="ORG_ADMIN", admin_level="MANAGER")
        with self.captureOnCommitCallbacks(execute=False) as callbacks:
            response = client_for(make_user("ORG_STAFF")).post(self.url_invite, self.data, format="json")
        self.assertEqual(response.status_code, 403)
        self.grant.refresh_from_db()
        self.assertEqual(self.grant.role, "ORG_ADMIN")
        self.assertEqual(callbacks, [])
