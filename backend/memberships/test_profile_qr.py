"""Real HTTP journeys: profile discovery is never membership consent or authority."""
from datetime import date
from unittest import mock
from uuid import uuid4

from django.core.cache import cache
from django.test import TestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership, MembershipApplication, MembershipInviteLink
from memberships.profile_qr_models import ProfileQRCode, ProfileQRActionReceipt
from memberships.test_membership_workflows_contract import captured_work
from notifications.models import Notification
from onboarding.models import OtherStaffOnboarding, PharmacistOnboarding
from organizations.models import Organization, PharmacyAdmin
from users.models import AccountLifecycle, OrganizationMembership


API = "/api/v1/profile-qr/"


class ProfileQRTests(TestCase):
    def setUp(self):
        cache.clear()
        self.owner, self.pharmacy = make_owner_with_pharmacy("QR Pharmacy")
        self.other_owner, self.other_pharmacy = make_owner_with_pharmacy("Other Pharmacy")
        self.worker = make_user("PHARMACIST", username="worker-profile", mobile_number="0412345678")
        PharmacistOnboarding.objects.create(user=self.worker, date_of_birth=date(1990, 4, 5))

    def call(self, user, action="", data=None, method="post"):
        with captured_work(self) as work:
            response = getattr(client_for(user), method)(API + action, data or {}, format="json")
        return response, work

    def code(self, user, kind="worker", pharmacies=None):
        response, _ = self.call(user, data={"kind": kind})
        self.assertEqual(response.status_code, 200, response.data)
        if pharmacies is not None:
            response, _ = self.call(user, data={"kind": kind, "pharmacy_ids": pharmacies}, method="patch")
            self.assertEqual(response.status_code, 200, response.data)
        return response.data["token"]

    def action(self, token, **extra):
        return {"token": token, "pharmacy_id": self.pharmacy.pk, "request_id": str(uuid4()), **extra}

    def test_own_read_is_pure_and_explicit_creation_is_stable_across_sessions(self):
        response, _ = self.call(self.worker, method="get")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertIsNone(response.data["token"])
        self.assertFalse(ProfileQRCode.objects.exists())
        token = self.code(self.worker)
        self.assertEqual(self.code(self.worker), token)
        later, _ = self.call(self.worker, method="get")
        self.assertEqual(later.data["token"], token)
        self.assertEqual(later["Cache-Control"], "private, no-store")
        self.assertEqual(ProfileQRCode.objects.filter(user=self.worker).count(), 1)

    def test_owner_scan_targets_exact_worker_and_preserves_acceptance_and_notification(self):
        token = self.code(self.worker)
        resolved, _ = self.call(self.owner, "resolve/", {"token": token})
        self.assertEqual(resolved.status_code, 200, resolved.data)
        self.assertEqual(resolved.data["profile"]["display_name"], self.worker.get_full_name())
        self.assertEqual([p["id"] for p in resolved.data["pharmacies"]], [self.pharmacy.pk])
        self.assertFalse(Membership.objects.filter(user=self.worker).exists())
        data = self.action(token)
        invited, work = self.call(self.owner, "invite/", data)
        self.assertEqual(invited.status_code, 200, invited.data)
        membership = Membership.objects.get(pk=invited.data["id"])
        self.assertEqual((membership.user_id, membership.pharmacy_id, membership.status, membership.is_active,
                          membership.employment_type), (self.worker.pk, self.pharmacy.pk, "PENDING", False, "LOCUM"))
        self.assertEqual(work["emails"], [("emails/pharmacy_invite_existing_user.html", (self.worker.email,))])
        self.assertEqual(Notification.objects.filter(user=self.worker, title="Invitation to join QR Pharmacy").count(), 1)
        stranger = make_user("PHARMACIST")
        refused = client_for(stranger).post(f"/api/v1/my-memberships/{membership.pk}/accept/", {}, format="json")
        self.assertIn(refused.status_code, (400, 404))
        with captured_work(self):
            accepted = client_for(self.worker).post(f"/api/v1/my-memberships/{membership.pk}/accept/", {}, format="json")
        self.assertEqual(accepted.status_code, 200, accepted.data)
        membership.refresh_from_db()
        self.assertEqual((membership.status, membership.is_active, membership.staff_category), ("ACCEPTED", True, "FAVORITE_STAFF"))

    def test_worker_scan_submits_canonical_application_and_owner_approval_creates_favourite(self):
        token = self.code(self.owner, "pharmacy", [self.pharmacy.pk])
        resolved, _ = self.call(self.worker, "resolve/", {"token": token})
        self.assertEqual(resolved.status_code, 200, resolved.data)
        self.assertEqual([p["id"] for p in resolved.data["pharmacies"]], [self.pharmacy.pk])
        applied, work = self.call(self.worker, "apply/", self.action(token, application={}))
        self.assertEqual(applied.status_code, 200, applied.data)
        application = MembershipApplication.objects.get(pk=applied.data["id"])
        self.assertEqual((application.submitted_by_id, application.email, application.role, application.category,
                          application.status), (self.worker.pk, self.worker.email, "PHARMACIST", "LOCUM_CASUAL", "PENDING"))
        self.assertFalse(Membership.objects.filter(user=self.worker).exists())
        self.assertFalse(application.invite_link.is_active)
        self.assertIn(("client_profile.tasks.email_membership_application_submitted", (application.pk,)), work["tasks"])
        with captured_work(self):
            approval = client_for(self.owner).post(f"/api/v1/membership-applications/{application.pk}/approve/", {}, format="json")
        self.assertEqual(approval.status_code, 200, approval.data)
        member = Membership.objects.get(pk=approval.data["membership_id"])
        self.assertEqual((member.user_id, member.status, member.is_active, member.staff_category),
                         (self.worker.pk, "ACCEPTED", True, "FAVORITE_STAFF"))

    def test_invitation_replay_after_rejection_never_reinvites_or_repeats_notifications(self):
        data = self.action(self.code(self.worker))
        first, _ = self.call(self.owner, "invite/", data)
        self.assertEqual(first.status_code, 200, first.data)
        with captured_work(self):
            rejected = client_for(self.worker).post(f"/api/v1/my-memberships/{first.data['id']}/reject/", {}, format="json")
        self.assertEqual(rejected.status_code, 200, rejected.data)
        replay, work = self.call(self.owner, "invite/", data)
        self.assertEqual(replay.data, {**first.data, "replayed": True})
        self.assertEqual(work["emails"], [])
        self.assertEqual(Membership.objects.get(pk=first.data["id"]).status, "REJECTED")
        self.assertEqual(Membership.objects.filter(user=self.worker).count(), 1)

    def test_application_replay_after_rejection_never_reapplies(self):
        token = self.code(self.owner, "pharmacy", [self.pharmacy.pk])
        data = self.action(token, application={})
        first, _ = self.call(self.worker, "apply/", data)
        self.assertEqual(first.status_code, 200, first.data)
        with captured_work(self):
            rejected = client_for(self.owner).post(f"/api/v1/membership-applications/{first.data['id']}/reject/", {}, format="json")
        self.assertEqual(rejected.status_code, 200, rejected.data)
        replay, work = self.call(self.worker, "apply/", data)
        self.assertEqual(replay.data, {**first.data, "replayed": True})
        self.assertEqual(work["tasks"], [])
        self.assertEqual(MembershipApplication.objects.count(), 1)
        self.assertEqual(MembershipApplication.objects.get().status, "REJECTED")

    def test_changed_request_id_payload_is_a_conflict_without_new_application(self):
        token = self.code(self.owner, "pharmacy", [self.pharmacy.pk])
        data = self.action(token, application={})
        first, _ = self.call(self.worker, "apply/", data)
        self.assertEqual(first.status_code, 200, first.data)
        changed, _ = self.call(self.worker, "apply/", {**data, "application": {"pharmacist_award_level": "PHARMACIST"}})
        self.assertEqual((changed.status_code, changed.data["code"]), (409, "profile_qr_request_changed"))
        self.assertEqual(MembershipApplication.objects.count(), 1)

    def test_different_request_ids_reuse_identical_pending_application_and_invitation(self):
        worker_token = self.code(self.worker)
        one, _ = self.call(self.owner, "invite/", self.action(worker_token))
        two, work = self.call(self.owner, "invite/", self.action(worker_token))
        self.assertEqual(one.status_code, 200, one.data)
        self.assertEqual(two.data["id"], one.data["id"])
        self.assertEqual(work["emails"], [])
        worker2 = make_user("PHARMACIST", username="second", mobile_number="0400111222")
        PharmacistOnboarding.objects.create(user=worker2, date_of_birth=date(1992, 3, 4))
        owner_token = self.code(self.owner, "pharmacy", [self.pharmacy.pk])
        one, _ = self.call(worker2, "apply/", self.action(owner_token, application={}))
        two, work = self.call(worker2, "apply/", self.action(owner_token, application={}))
        self.assertEqual(one.status_code, 200, one.data)
        self.assertEqual(two.data["id"], one.data["id"])
        self.assertEqual(work["tasks"], [])
        self.assertEqual(MembershipApplication.objects.count(), 1)

    def test_new_request_with_changed_application_preserves_the_submitted_record(self):
        token = self.code(self.owner, "pharmacy", [self.pharmacy.pk])
        first, _ = self.call(self.worker, "apply/", self.action(token, application={}))
        self.assertEqual(first.status_code, 200, first.data)
        before = MembershipApplication.objects.get().submitted_snapshot
        changed, _ = self.call(self.worker, "apply/", self.action(token, application={"pharmacist_award_level": "PHARMACIST"}))
        self.assertEqual(changed.status_code, 409, changed.data)
        self.assertEqual(MembershipApplication.objects.get().submitted_snapshot, before)

    def test_owner_must_choose_pharmacies_and_cannot_expose_another_owners_pharmacy(self):
        token = self.code(self.owner, "pharmacy")
        response, _ = self.call(self.worker, "resolve/", {"token": token})
        self.assertEqual(response.status_code, 403)
        invalid, _ = self.call(self.owner, data={"kind": "pharmacy", "pharmacy_ids": [self.other_pharmacy.pk]}, method="patch")
        self.assertEqual(invalid.status_code, 400)
        self.assertFalse(ProfileQRCode.objects.get(user=self.owner).pharmacies.exists())
        self.code(self.owner, "pharmacy", [self.pharmacy.pk])
        cross_scope, _ = self.call(self.worker, "apply/", self.action(token, pharmacy_id=self.other_pharmacy.pk))
        self.assertEqual(cross_scope.status_code, 403)
        self.assertFalse(MembershipApplication.objects.exists())

    def test_worker_code_cannot_be_used_to_invite_into_unrelated_pharmacy(self):
        token = self.code(self.worker)
        response, _ = self.call(self.owner, "invite/", self.action(token, pharmacy_id=self.other_pharmacy.pk))
        self.assertEqual(response.status_code, 403)
        self.assertFalse(Membership.objects.filter(user=self.worker).exists())

    def test_rotated_disabled_paused_and_deleted_profiles_are_unresolvable_and_unusable(self):
        token = self.code(self.worker)
        rotated, _ = self.call(self.worker, "rotate/", {"kind": "worker"})
        self.assertEqual(rotated.status_code, 200, rotated.data)
        self.assertNotEqual(rotated.data["token"], token)
        self.assertEqual(self.call(self.owner, "resolve/", {"token": token})[0].status_code, 404)
        token = rotated.data["token"]
        self.call(self.worker, data={"kind": "worker", "enabled": False}, method="patch")
        self.assertEqual(self.call(self.owner, "invite/", self.action(token))[0].status_code, 404)
        self.call(self.worker, data={"kind": "worker", "enabled": True}, method="patch")
        state = AccountLifecycle.objects.create(user=self.worker, state=AccountLifecycle.State.PAUSED)
        self.assertEqual(self.call(self.owner, "resolve/", {"token": token})[0].status_code, 404)
        state.delete()
        self.worker.is_active = False
        self.worker.save(update_fields=["is_active"])
        self.assertEqual(self.call(self.owner, "resolve/", {"token": token})[0].status_code, 404)

    def test_existing_receipt_does_not_bypass_revocation(self):
        data = self.action(self.code(self.worker))
        first, _ = self.call(self.owner, "invite/", data)
        self.assertEqual(first.status_code, 200, first.data)
        self.call(self.worker, "rotate/", {"kind": "worker"})
        replay, _ = self.call(self.owner, "invite/", data)
        self.assertEqual(replay.status_code, 404)
        self.assertEqual(ProfileQRActionReceipt.objects.count(), 1)

    def test_self_explorer_anonymous_and_worker_to_worker_scans_are_refused(self):
        token = self.code(self.worker)
        self.assertEqual(self.call(self.worker, "resolve/", {"token": token})[0].status_code, 400)
        self.assertEqual(self.call(make_user("PHARMACIST"), "resolve/", {"token": token})[0].status_code, 403)
        self.assertIn(self.call(None, "resolve/", {"token": token})[0].status_code, (401, 403))
        explorer = make_user("EXPLORER")
        self.assertEqual(self.call(explorer, data={"kind": "worker"})[0].status_code, 403)
        self.assertEqual(self.call(explorer, "resolve/", {"token": token})[0].status_code, 403)

    def test_under_18_identity_uses_first_name_and_never_exposes_private_details(self):
        worker = make_user("OTHER_STAFF", first_name="Sam", last_name="Private", mobile_number="0400111000")
        today = date.today()
        OtherStaffOnboarding.objects.create(user=worker, role_type="ASSISTANT", date_of_birth=date(today.year - 16, 1, 1))
        token = self.code(worker)
        response, _ = self.call(self.owner, "resolve/", {"token": token})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["profile"], {"display_name": "Sam", "role": "ASSISTANT"})
        body = str(response.data)
        for private in (worker.email, worker.mobile_number, "Private", "date_of_birth", "user_id", "payment", "referee"):
            self.assertNotIn(private, body)

    def test_scoped_manager_resolution_and_actions_honor_current_revocation(self):
        manager = make_user("OWNER")
        admin = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, admin_level="MANAGER", is_active=True)
        token = self.code(manager, "pharmacy", [self.pharmacy.pk])
        admin.is_active = False
        admin.save(update_fields=["is_active"])
        resolve, _ = self.call(self.worker, "resolve/", {"token": token})
        apply, _ = self.call(self.worker, "apply/", self.action(token))
        self.assertEqual((resolve.status_code, apply.status_code), (403, 403))
        self.assertFalse(MembershipApplication.objects.exists())
        own, _ = self.call(manager, method="get")
        self.assertEqual(own.status_code, 200, own.data)
        self.assertFalse(own.data["enabled"])

    def test_existing_qr_invitation_preserves_canonical_acceptance_after_manager_scope_removal(self):
        manager = make_user("OWNER")
        admin = PharmacyAdmin.objects.create(user=manager, pharmacy=self.pharmacy, admin_level="MANAGER", is_active=True)
        response, _ = self.call(manager, "invite/", self.action(self.code(self.worker)))
        self.assertEqual(response.status_code, 200, response.data)
        admin.is_active = False
        admin.save(update_fields=["is_active"])
        with captured_work(self):
            accepted = client_for(self.worker).post(f"/api/v1/my-memberships/{response.data['id']}/accept/", {}, format="json")
        self.assertEqual(accepted.status_code, 200, accepted.data)
        membership = Membership.objects.get(pk=response.data["id"])
        self.assertEqual((membership.status, membership.is_active), ("ACCEPTED", True))
        self.assertFalse(Notification.objects.filter(user=manager).exists())

    def test_organization_scoped_manager_sees_only_permitted_pharmacy(self):
        org = Organization.objects.create(name="QR Organisation")
        for pharmacy in (self.pharmacy, self.other_pharmacy):
            pharmacy.organization = org
            pharmacy.save(update_fields=["organization"])
        manager = make_user("ORG_ADMIN")
        membership = OrganizationMembership.objects.create(user=manager, organization=org, role="REGION_ADMIN")
        membership.pharmacies.set([self.pharmacy])
        response, _ = self.call(manager, method="get")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual([row["id"] for row in response.data["eligible_pharmacies"]], [self.pharmacy.pk])

    def test_application_missing_identity_uses_canonical_required_field_validation(self):
        token = self.code(self.owner, "pharmacy", [self.pharmacy.pk])
        bare = make_user("PHARMACIST")
        refused, _ = self.call(bare, "apply/", self.action(token))
        self.assertEqual(refused.status_code, 400, refused.data)
        self.assertFalse(MembershipApplication.objects.exists())
        self.assertFalse(MembershipInviteLink.objects.exists())
        response, _ = self.call(bare, "apply/", self.action(token, application={
            "username": "complete-me", "mobile_number": "0422333444", "date_of_birth": "1991-02-03"}))
        self.assertEqual(response.status_code, 200, response.data)

    def test_application_respects_the_existing_membership_limit_at_intake(self):
        token = self.code(self.owner, "pharmacy", [self.pharmacy.pk])
        for index in range(3):
            _, pharmacy = make_owner_with_pharmacy(f"Existing favourite {index}")
            Membership.objects.create(user=self.worker, pharmacy=pharmacy, role="PHARMACIST", employment_type="LOCUM")
        refused, _ = self.call(self.worker, "apply/", self.action(token))
        self.assertEqual(refused.status_code, 400, refused.data)
        self.assertIn("3 pharmacies", refused.data["detail"])
        self.assertFalse(MembershipApplication.objects.exists())
        self.assertFalse(MembershipInviteLink.objects.exists())

    def test_client_cannot_override_identity_role_membership_or_activation(self):
        token = self.code(self.worker)
        for extra in ({"email": "victim@example.test"}, {"role": "PHARMACIST"}, {"activate_immediately": True}, {"user_id": self.worker.pk}):
            response, _ = self.call(self.owner, "invite/", self.action(token, **extra))
            self.assertEqual(response.status_code, 400, response.data)
        owner_token = self.code(self.owner, "pharmacy", [self.pharmacy.pk])
        response, _ = self.call(self.worker, "apply/", self.action(owner_token, application={"email": self.other_owner.email}))
        self.assertEqual(response.status_code, 400)
        self.assertFalse(MembershipApplication.objects.exists())

    def test_receipt_contains_only_digest_and_result_and_rolls_back_with_the_action(self):
        data = self.action(self.code(self.worker))
        with mock.patch("memberships.profile_qr_actions.save_receipt", side_effect=RuntimeError("synthetic receipt failure")):
            with self.assertRaises(RuntimeError):
                self.call(self.owner, "invite/", data)
        self.assertFalse(Membership.objects.filter(user=self.worker).exists())
        self.assertFalse(ProfileQRActionReceipt.objects.exists())
        self.assertFalse(Notification.objects.filter(user=self.worker).exists())
        response, _ = self.call(self.owner, "invite/", data)
        self.assertEqual(response.status_code, 200, response.data)
        receipt = ProfileQRActionReceipt.objects.values().get()
        self.assertEqual(len(receipt["request_digest"]), 64)
        self.assertNotIn(self.worker.email, str(receipt))
        self.assertNotIn(data["token"], str(receipt))

    def test_invalid_tokens_and_request_ids_are_validation_errors(self):
        for token in ("", "../../users/1", "https://evil.test/profile", None):
            response, _ = self.call(self.owner, "resolve/", {"token": token})
            self.assertEqual(response.status_code, 400)
        token = self.code(self.worker)
        self.assertEqual(self.call(self.owner, "invite/", self.action(token, request_id="reuse"))[0].status_code, 400)
        self.assertEqual(self.call(self.owner, "invite/", self.action(token, pharmacy_id=True))[0].status_code, 400)
        duplicate = client_for(self.worker).get(API + "?kind=worker&kind=pharmacy")
        self.assertEqual(duplicate.status_code, 400)

    def test_authenticated_application_approval_cannot_follow_reassigned_email(self):
        token = self.code(self.owner, "pharmacy", [self.pharmacy.pk])
        applied, _ = self.call(self.worker, "apply/", self.action(token))
        self.assertEqual(applied.status_code, 200, applied.data)
        old_email = self.worker.email
        self.worker.email = "changed-qr-worker@example.test"
        self.worker.save(update_fields=["email"])
        stranger = make_user("PHARMACIST")
        stranger.email = old_email
        stranger.save(update_fields=["email"])
        with captured_work(self):
            approval = client_for(self.owner).post(
                f"/api/v1/membership-applications/{applied.data['id']}/approve/", {}, format="json")
        self.assertEqual(approval.status_code, 400, approval.data)
        self.assertFalse(Membership.objects.filter(user__in=[self.worker, stranger]).exists())
        self.assertEqual(MembershipApplication.objects.get().status, "PENDING")

    def test_existing_membership_refusal_rolls_back_internal_link(self):
        token = self.code(self.owner, "pharmacy", [self.pharmacy.pk])
        Membership.objects.create(user=self.worker, pharmacy=self.pharmacy, role="PHARMACIST", employment_type="LOCUM")
        response, _ = self.call(self.worker, "apply/", self.action(token))
        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(MembershipInviteLink.objects.exists())
        self.assertFalse(MembershipApplication.objects.exists())
        self.assertFalse(ProfileQRActionReceipt.objects.exists())

    def test_account_erasure_removes_codes_and_consumed_request_keys(self):
        from memberships.profile_qr import erase_profile_qr_data

        self.code(self.owner, "pharmacy", [self.pharmacy.pk])
        response, _ = self.call(self.owner, "invite/", self.action(self.code(self.worker)))
        self.assertEqual(response.status_code, 200, response.data)
        erase_profile_qr_data(self.owner)
        self.assertFalse(ProfileQRCode.objects.filter(user=self.owner).exists())
        self.assertFalse(ProfileQRActionReceipt.objects.filter(actor=self.owner).exists())
        self.assertTrue(ProfileQRCode.objects.filter(user=self.worker).exists())

    def test_canonical_application_refusal_returns_original_status_without_orphan(self):
        from memberships.applications import ApplicationRefused

        token = self.code(self.owner, "pharmacy", [self.pharmacy.pk])
        with mock.patch("memberships.profile_qr_actions.submit_application", side_effect=ApplicationRefused({"detail": "Unavailable"}, 410)):
            response, _ = self.call(self.worker, "apply/", self.action(token))
        self.assertEqual((response.status_code, response.data), (410, {"detail": "Unavailable"}))
        self.assertFalse(MembershipInviteLink.objects.exists())

    def test_other_staff_qr_uses_shift_hero_and_existing_decline_workflow(self):
        worker = make_user("OTHER_STAFF")
        OtherStaffOnboarding.objects.create(user=worker, role_type="TECHNICIAN")
        token = self.code(worker)
        response, _ = self.call(self.owner, "invite/", self.action(token))
        self.assertEqual(response.status_code, 200, response.data)
        membership = Membership.objects.get(pk=response.data["id"])
        self.assertEqual((membership.role, membership.employment_type), ("TECHNICIAN", "SHIFT_HERO"))
        with captured_work(self):
            declined = client_for(worker).post(f"/api/v1/my-memberships/{membership.pk}/reject/", {}, format="json")
        self.assertEqual(declined.status_code, 200, declined.data)
        membership.refresh_from_db()
        self.assertEqual((membership.status, membership.is_active), ("REJECTED", False))
