"""Actual OTP/CSRF foundation forms and privacy-bounded permanent evidence."""
import json
from datetime import date, timedelta
from unittest.mock import patch
from uuid import uuid4

from django.core.exceptions import ValidationError
from django.db import transaction
from django.test import TestCase
from django.urls import reverse

from client_profile.characterization_support import client_for, make_assignment, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from organizations import foundation_history
from organizations.models import Chain, Organization, Pharmacy, PharmacyAdmin, PharmacyClaim
from organizations.test_admin_authority import AuthorityRouteFixture
from support.domain_history import public_action, record_domain_action, safe_snapshot
from support.models import DomainAction


class FoundationRouteFixture(AuthorityRouteFixture):
    def setUp(self):
        super().setUp()
        self.pharmacy.state = "NSW"
        self.pharmacy.timezone = "Australia/Sydney"
        self.pharmacy.save(update_fields=["state", "timezone"])
        self.chain = Chain.objects.create(owner=self.pharmacy.owner, organization=self.organization,
            name="Private chain name", primary_contact_email="private-chain@example.test")
        self.chain.pharmacies.add(self.pharmacy)
        self.other_owner, self.other_pharmacy = make_owner_with_pharmacy("Other owner's private pharmacy")

    def foundation_data(self, client, obj, **changes):
        page = client.get(self.url(obj))
        self.assertEqual(page.status_code, 200)
        if isinstance(obj, Organization):
            data = {"name": obj.name, "slug": obj.slug, "about": obj.about or ""}
        elif isinstance(obj, Pharmacy):
            data = {"name": obj.name, "owner": obj.owner_id or "", "organization": obj.organization_id or "",
                "state": obj.state or "", "abn": obj.abn or "", "email": obj.email or "",
                "marketplace_approval_number": obj.marketplace_approval_number,
                "marketplace_business_phone": obj.marketplace_business_phone,
                "marketplace_review_status": obj.marketplace_review_status, "marketplace_review_note": obj.marketplace_review_note}
        else:
            data = {"name": obj.name, "owner": obj.owner_id or "", "organization": obj.organization_id or "",
                "primary_contact_email": obj.primary_contact_email, "subscription_plan": obj.subscription_plan,
                "pharmacies": list(obj.pharmacies.values_list("pk", flat=True))}
            if obj.is_active:
                data["is_active"] = "on"
        return {**data, "history_reason": "SUPPORT_CORRECTION",
            "history_version": page.context["adminform"].form.initial.get("history_version", ""),
            "csrfmiddlewaretoken": client.cookies["csrftoken"].value, "_save": "Save", **changes}

    def assert_saved(self, response):
        errors = response.context["adminform"].form.errors if response.context and "adminform" in response.context else response.content[:400]
        self.assertEqual(response.status_code, 302, errors)


class FoundationHistoryRouteTests(FoundationRouteFixture, TestCase):
    def test_missing_reason_renders_each_verified_form_without_writing(self):
        client = self.verified_client()
        for obj in [self.organization, self.pharmacy, self.chain]:
            with self.subTest(model=obj._meta.label):
                old_name = obj.name
                response = client.post(self.url(obj), self.foundation_data(client, obj, name="Must not change", history_reason=""))
                self.assertEqual(response.status_code, 200)
                self.assertIn("history_reason", response.context["adminform"].form.errors)
                self.assertTrue(response.wsgi_request.user.is_verified())
                obj.refresh_from_db()
                self.assertEqual(obj.name, old_name)
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_all_foundation_routes_require_otp_csrf_and_current_platform_authority(self):
        for obj in [self.organization, self.pharmacy, self.chain]:
            unverified = self.verified_client(otp=False)
            self.assertEqual(unverified.get(self.url(obj)).status_code, 302)
            client = self.verified_client()
            data = self.foundation_data(client, obj, name="Not CSRF authorized")
            data.pop("csrfmiddlewaretoken")
            self.assertEqual(client.post(self.url(obj), data).status_code, 403)
        explorer = make_user("EXPLORER", is_staff=True, is_superuser=True)
        for obj in [self.organization, self.pharmacy, self.chain]:
            response = self.verified_client(explorer).get(self.url(obj))
            self.assertEqual(response.status_code, 302)
            self.assertIn("login", response.url)
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_organization_correction_records_internal_facts_without_names_or_owner_claims(self):
        client = self.verified_client()
        data = self.foundation_data(client, self.organization, name="Corrected private organization", about="Private support explanation")
        self.assert_saved(client.post(self.url(self.organization), data))
        row = DomainAction.objects.get(category="foundation")
        self.assertEqual(row.before, {"foundation_kind": "ORGANIZATION", "organization_reference": str(self.organization.pk)})
        self.assertEqual(row.after, row.before)
        self.assertEqual(row.subject_references, [])
        self.assertEqual(row.changed_fields, ["about", "name"])
        with self.assertRaises(ValidationError):
            public_action(row, subject_reference=self.owner.pk)

    def test_chain_change_records_actual_m2m_and_private_fields_only_as_field_names(self):
        client = self.verified_client()
        data = self.foundation_data(client, self.chain, name="Corrected private chain", pharmacies=[self.second.pk])
        self.assert_saved(client.post(self.url(self.chain), data))
        row = DomainAction.objects.get(category="foundation")
        self.assertEqual(row.before["pharmacy_references"], [str(self.pharmacy.pk)])
        self.assertEqual(row.after["pharmacy_references"], [str(self.second.pk)])
        self.assertEqual(row.after["foundation_kind"], "CHAIN")
        self.assertEqual(row.after["owner_reference"], str(self.owner.pk))
        self.assertIn("pharmacies", row.changed_fields)
        for value in ("Corrected private chain", "Private chain name", self.chain.primary_contact_email, self.owner.email):
            self.assertNotIn(value, json.dumps(row.before) + json.dumps(row.after))

    def test_actual_chain_add_accepts_an_owner_account_with_manager_profile_and_audits_related_scope(self):
        client = self.verified_client()
        url = reverse("otpadmin:client_profile_chain_add")
        self.assertEqual(client.get(url).status_code, 200)
        self.assertEqual(self.pharmacy.owner.role, "MANAGER")
        third = Pharmacy.objects.create(name="Additional owner site", owner=self.pharmacy.owner,
                                        organization=self.organization)
        response = client.post(url, {"name": "New private chain", "owner": self.pharmacy.owner_id,
            "organization": self.organization.pk, "primary_contact_email": "new-chain@example.test", "subscription_plan": "Basic",
            "pharmacies": [self.second.pk, third.pk], "is_active": "on", "history_reason": "USER_REQUEST", "history_version": "",
            "csrfmiddlewaretoken": client.cookies["csrftoken"].value, "_save": "Save"})
        self.assert_saved(response)
        row = DomainAction.objects.get(category="foundation")
        self.assertEqual(row.before, {})
        self.assertEqual(row.after["pharmacy_references"], [str(self.second.pk), str(third.pk)])

    def test_reactivating_owner_chain_never_grants_a_conflicting_pharmacy_link(self):
        client = self.verified_client()
        inactive = Chain.objects.create(owner=self.pharmacy.owner, name="Archived link",
                                        primary_contact_email="archive@example.test", is_active=False)
        inactive.pharmacies.add(self.pharmacy)
        response = client.post(self.url(inactive), self.foundation_data(client, inactive, is_active="on"))
        self.assertContains(response, "only one active owner chain", status_code=400)
        inactive.refresh_from_db()
        self.assertFalse(inactive.is_active)
        self.assertQuerySetEqual(inactive.pharmacies.all(), [self.pharmacy])
        self.assertQuerySetEqual(self.chain.pharmacies.all(), [self.pharmacy])
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_pharmacy_owner_correction_does_not_activate_two_stale_chain_links(self):
        client = self.verified_client()
        stale = [Chain.objects.create(owner=self.other_pharmacy.owner, name=f"Stale chain {num}")
                 for num in range(2)]
        for chain in stale:
            chain.pharmacies.add(self.pharmacy)
        response = client.post(self.url(self.pharmacy), self.foundation_data(
            client, self.pharmacy, owner=self.other_pharmacy.owner_id))
        self.assertContains(response, "only one active owner chain", status_code=400)
        self.pharmacy.refresh_from_db()
        self.assertEqual(self.pharmacy.owner.user_id, self.owner.pk)
        self.assertEqual(set(self.pharmacy.chains.values_list("pk", flat=True)),
                         {self.chain.pk, *(chain.pk for chain in stale)})
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_actual_organization_and_pharmacy_adds_record_the_created_foundation(self):
        client = self.verified_client()
        for model, data in ((Organization, {"name": "New private organization", "slug": uuid4().hex}),
                            (Pharmacy, {"name": "New private pharmacy", "owner": self.pharmacy.owner_id,
                                "organization": self.organization.pk, "state": "NSW", "abn": "51824753556"})):
            url = reverse(f"otpadmin:client_profile_{model._meta.model_name}_add")
            self.assertEqual(client.get(url).status_code, 200)
            self.assert_saved(client.post(url, {**data, "history_reason": "USER_REQUEST", "history_version": "",
                "csrfmiddlewaretoken": client.cookies["csrftoken"].value, "_save": "Save"}))
            row = DomainAction.objects.get(category="foundation", target_type=model._meta.label)
            self.assertEqual(row.operation, "admin_add"); self.assertEqual(row.before, {})
            obj = model.objects.get(pk=row.target_reference)
            self.assertEqual(row.after["foundation_kind"], model._meta.model_name.upper())
            self.assertEqual(row.subject_references, [str(self.owner.pk)] if model is Pharmacy else [])
            self.assertNotIn(obj.name, json.dumps(row.after))

    def test_foreign_chain_pharmacy_scope_is_refused_without_partial_scalar_write(self):
        client = self.verified_client()
        data = self.foundation_data(client, self.chain, name="Must not commit", pharmacies=[self.other_pharmacy.pk])
        response = client.post(self.url(self.chain), data)
        self.assertEqual(response.status_code, 400)
        self.assertContains(response, "Every selected pharmacy", status_code=400)
        self.chain.refresh_from_db()
        self.assertEqual(self.chain.name, "Private chain name")
        self.assertEqual(list(self.chain.pharmacies.values_list("pk", flat=True)), [self.pharmacy.pk])
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_organization_owned_chain_requires_its_current_organization_scope(self):
        self.chain.owner = None
        self.chain.save(update_fields=["owner"])
        client = self.verified_client()
        self.assert_saved(client.post(self.url(self.chain), self.foundation_data(client, self.chain, pharmacies=[self.second.pk])))
        row = DomainAction.objects.get(category="foundation")
        self.assertIsNone(row.after["owner_reference"])
        self.assertEqual(row.subject_references, [])
        response = client.post(self.url(self.chain), self.foundation_data(client, self.chain, pharmacies=[self.other_pharmacy.pk]))
        self.assertEqual(response.status_code, 400)
        self.assertEqual(DomainAction.objects.filter(category="foundation").count(), 1)

    def test_existing_owner_admin_access_cannot_be_silently_left_or_revoked_by_transfer(self):
        owner_grant = PharmacyAdmin.objects.create(pharmacy=self.pharmacy, user=self.owner, admin_level="OWNER", is_active=True)
        client = self.verified_client()
        response = client.post(self.url(self.pharmacy), self.foundation_data(client, self.pharmacy, owner=self.other_pharmacy.owner_id))
        self.assertContains(response, "existing OWNER administration grant", status_code=400)
        self.pharmacy.refresh_from_db(); owner_grant.refresh_from_db()
        self.assertEqual(self.pharmacy.owner.user_id, self.owner.pk)
        self.assertTrue(owner_grant.is_active)
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_proposed_owner_pending_membership_is_not_accepted_or_activated_by_transfer(self):
        member = Membership.objects.create(pharmacy=self.pharmacy, user=self.other_owner, status="PENDING", is_active=False)
        client = self.verified_client()
        response = client.post(self.url(self.pharmacy), self.foundation_data(client, self.pharmacy, owner=self.other_pharmacy.owner_id))
        self.assertContains(response, "pending or inactive membership", status_code=400)
        self.pharmacy.refresh_from_db(); member.refresh_from_db()
        self.assertEqual(self.pharmacy.owner.user_id, self.owner.pk)
        self.assertEqual(member.status, "PENDING"); self.assertFalse(member.is_active)
        self.assertFalse(PharmacyAdmin.objects.filter(pharmacy=self.pharmacy, user=self.other_owner).exists())

    def test_legacy_owner_grant_for_a_third_account_must_also_be_resolved(self):
        legacy = make_user("OWNER")
        grant = PharmacyAdmin.objects.create(pharmacy=self.pharmacy, user=legacy, admin_level="OWNER", is_active=True)
        client = self.verified_client()
        response = client.post(self.url(self.pharmacy), self.foundation_data(client, self.pharmacy, owner=self.other_pharmacy.owner_id))
        self.assertContains(response, "existing OWNER administration grant", status_code=400)
        grant.refresh_from_db(); self.pharmacy.refresh_from_db()
        self.assertTrue(grant.is_active)
        self.assertEqual(self.pharmacy.owner.user_id, self.owner.pk)
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_active_claims_are_resolved_through_claim_review_not_foundation_reassignment(self):
        other = Organization.objects.create(name="Other private organization", slug=uuid4().hex)
        claim = PharmacyClaim.objects.create(pharmacy=self.pharmacy, organization=self.organization, requested_by=self.staff)
        client = self.verified_client()
        for status in ["PENDING", "ACCEPTED"]:
            claim.status = status; claim.save(update_fields=["status"])
            response = client.post(self.url(self.pharmacy), self.foundation_data(client, self.pharmacy, organization=other.pk))
            self.assertContains(response, "claim review", status_code=400)
            self.pharmacy.refresh_from_db(); claim.refresh_from_db()
            self.assertEqual(self.pharmacy.organization_id, self.organization.pk); self.assertEqual(claim.status, status)
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_clean_owner_correction_preserves_accepted_membership_and_scopes_each_owners_export(self):
        member = Membership.objects.create(pharmacy=self.pharmacy, user=self.other_owner, status="ACCEPTED", is_active=True)
        client = self.verified_client()
        self.assert_saved(client.post(self.url(self.pharmacy), self.foundation_data(client, self.pharmacy, owner=self.other_pharmacy.owner_id)))
        member.refresh_from_db(); self.assertEqual(member.status, "ACCEPTED"); self.assertTrue(member.is_active)
        row = DomainAction.objects.get(category="foundation")
        self.assertEqual(set(row.subject_references), {str(self.owner.pk), str(self.other_owner.pk)})
        before = self.export(client, self.pharmacy, self.owner)
        after = self.export(client, self.pharmacy, self.other_owner)
        self.assertEqual((before.status_code, after.status_code), (200, 200))
        before_data, after_data = json.loads(before.content), json.loads(after.content)
        self.assertEqual(before_data["records"][0]["after"], {})
        self.assertEqual(after_data["records"][0]["before"], {})
        self.assertNotIn("owner_reference", json.dumps(before_data) + json.dumps(after_data))
        self.assertEqual(self.export(client, self.pharmacy, self.worker).status_code, 404)

    def test_transferred_chain_scope_never_appears_in_the_other_owners_export(self):
        client = self.verified_client()
        self.assert_saved(client.post(self.url(self.chain), self.foundation_data(client, self.chain,
            owner=self.other_pharmacy.owner_id, pharmacies=[self.other_pharmacy.pk])))
        row = DomainAction.objects.get(category="foundation")
        before = public_action(row, subject_reference=self.owner.pk)
        after = public_action(row, subject_reference=self.other_owner.pk)
        self.assertEqual(before["before"]["pharmacy_references"], [str(self.pharmacy.pk)])
        self.assertEqual(before["after"], {})
        self.assertEqual(after["before"], {})
        self.assertEqual(after["after"]["pharmacy_references"], [str(self.other_pharmacy.pk)])

    def test_stale_scalar_or_m2m_form_does_not_overwrite_a_newer_foundation(self):
        client = self.verified_client()
        for obj in [self.organization, self.pharmacy, self.chain]:
            with self.subTest(model=obj._meta.label):
                data = self.foundation_data(client, obj, name="Stale form must not win")
                type(obj).objects.filter(pk=obj.pk).update(name="Concurrent current name")
                if isinstance(obj, Chain): obj.pharmacies.add(self.second)
                response = client.post(self.url(obj), data)
                self.assertEqual(response.status_code, 200)
                self.assertIn("changed", str(response.context["adminform"].form.non_field_errors()))
                obj.refresh_from_db(); self.assertEqual(obj.name, "Concurrent current name")
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_history_failure_rolls_back_chain_scalar_and_real_m2m_changes(self):
        client = self.verified_client()
        data = self.foundation_data(client, self.chain, name="Must roll back", pharmacies=[self.second.pk])
        with patch.object(foundation_history, "record_domain_action", side_effect=RuntimeError("Synthetic ledger interruption")):
            with self.assertRaisesMessage(RuntimeError, "Synthetic ledger interruption"):
                client.post(self.url(self.chain), data)
        self.chain.refresh_from_db()
        self.assertEqual(self.chain.name, "Private chain name")
        self.assertEqual(list(self.chain.pharmacies.values_list("pk", flat=True)), [self.pharmacy.pk])
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_history_failure_rolls_back_booking_freeze_and_queued_marketplace_notice(self):
        _, _, assignment = make_assignment(self.pharmacy, self.owner, self.worker, day=date.today() + timedelta(days=10))
        original_terms = assignment.engagement_terms_snapshot
        client = self.verified_client()
        data = self.foundation_data(client, self.pharmacy, state="VIC", marketplace_review_status="REJECTED",
            marketplace_review_note="Synthetic private review reason")
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            with patch.object(foundation_history, "record_domain_action", side_effect=RuntimeError("Synthetic ledger interruption")):
                with self.assertRaisesMessage(RuntimeError, "Synthetic ledger interruption"):
                    client.post(self.url(self.pharmacy), data)
        assignment.refresh_from_db(); self.pharmacy.refresh_from_db()
        self.assertEqual(self.pharmacy.state, "NSW")
        self.assertEqual(self.pharmacy.marketplace_review_status, "")
        self.assertEqual(assignment.engagement_terms_snapshot, original_terms)
        self.assertEqual(callbacks, [])
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_pharmacy_address_correction_keeps_frozen_booking_site_and_records_only_allowed_facts(self):
        _, _, assignment = make_assignment(self.pharmacy, self.owner, self.worker, day=date.today() + timedelta(days=10))
        client = self.verified_client()
        self.assert_saved(client.post(self.url(self.pharmacy), self.foundation_data(client, self.pharmacy, state="VIC")))
        assignment.refresh_from_db(); self.pharmacy.refresh_from_db()
        self.assertEqual(self.pharmacy.state, "VIC")
        self.assertEqual(assignment.engagement_terms_snapshot["booking_site"]["state"], "NSW")
        row = DomainAction.objects.get(category="foundation")
        self.assertEqual(row.after["foundation_kind"], "PHARMACY")
        self.assertNotIn("state", row.after); self.assertEqual(row.changed_fields, ["state"])

    def test_marketplace_approval_checks_the_proposed_address_in_the_same_form(self):
        owner = self.pharmacy.owner
        owner.gov_id_verified = True; owner.save(update_fields=["gov_id_verified"])
        Pharmacy.objects.filter(pk=self.pharmacy.pk).update(abn_verified=True, street_address="Synthetic street",
            suburb="Synthetic suburb", postcode="2000", email="synthetic@example.test")
        self.pharmacy.refresh_from_db()
        client = self.verified_client()
        data = self.foundation_data(client, self.pharmacy, state="", marketplace_review_status="APPROVED",
            marketplace_approval_number="synthetic-approval", marketplace_business_phone="0400000000")
        response = client.post(self.url(self.pharmacy), data)
        self.assertContains(response, "pharmacy address", status_code=200)
        self.pharmacy.refresh_from_db()
        self.assertEqual(self.pharmacy.state, "NSW")
        self.assertEqual(self.pharmacy.marketplace_review_status, "")
        self.assertFalse(DomainAction.objects.filter(category="foundation").exists())

    def test_marketplace_reviewer_must_approve_current_details_explicitly(self):
        site = self.pharmacy
        site.owner.gov_id_verified = True
        site.owner.save(update_fields=["gov_id_verified"])
        site.verified = site.abn_verified = True
        site.marketplace_review_status = "APPROVED"
        site.marketplace_reviewed_by = self.owner
        site.street_address, site.suburb, site.postcode = "Suite 2, 15 Main Road", "Synthetic suburb", "2000"
        site.email, site.marketplace_business_phone = "shop@example.test", "0730000000"
        site.marketplace_approval_number = "synthetic-approval"
        site.save()
        client = self.verified_client()
        url = self.url(site)
        api_url = f"/api/v1/pharmacies/{site.pk}/"

        with patch("notifications.services.notify_users") as notify:
            with self.captureOnCommitCallbacks(execute=True):
                move = client_for(self.owner).patch(api_url, {"street_address": "Suite 8, 15 Main Road"}, format="json")
            self.assertEqual(move.status_code, 200, move.data)
            site.refresh_from_db()
            pending = site.marketplace_rereview_required_at
            page = client.get(url)
            self.assertContains(page, "Suite 8, 15 Main Road")
            stale = self.foundation_data(client, site, confirm_marketplace_rereview="on")
            later_contact = client_for(self.owner).patch(api_url, {"phone": "0730000001"}, format="json")
            self.assertEqual(later_contact.status_code, 200, later_contact.data)
            response = client.post(url, stale)
            self.assertContains(response, "Reload", status_code=200)
            self.assertTrue(response.context["adminform"].form.non_field_errors())
            site.refresh_from_db()
            self.assertEqual(site.marketplace_rereview_required_at, pending)
            self.assertEqual(site.marketplace_reviewed_by_id, self.owner.pk)

            with self.captureOnCommitCallbacks(execute=True):
                self.assert_saved(client.post(url, self.foundation_data(client, site, marketplace_review_note="No review yet")))
            site.refresh_from_db()
            self.assertEqual(site.marketplace_rereview_required_at, pending)

            mixed = client.post(url, self.foundation_data(client, site, confirm_marketplace_rereview="on",
                email="not-yet-reviewed@example.test"))
            self.assertContains(mixed, "Save the changed business details", status_code=400)
            site.refresh_from_db()
            self.assertEqual(site.email, "shop@example.test")
            self.assertEqual(site.marketplace_rereview_required_at, pending)

            notify.reset_mock()
            with self.captureOnCommitCallbacks(execute=True):
                self.assert_saved(client.post(url, self.foundation_data(client, site,
                    confirm_marketplace_rereview="on", marketplace_review_note="Reviewed current details")))
            site.refresh_from_db()
            self.assertIsNone(site.marketplace_rereview_required_at)
            self.assertTrue(site.verified)
            self.assertEqual(site.marketplace_reviewed_by_id, self.staff.pk)
            self.assertIsNotNone(site.marketplace_reviewed_at)
            notify.assert_called_once()
            self.assertEqual(notify.call_args.args[0], [self.owner.pk])
            self.assertEqual(notify.call_args.kwargs["title"], "Marketplace review decision")
            self.assertTrue(any("marketplace_rereview_required_at" in row.changed_fields
                for row in DomainAction.objects.filter(category="foundation")))

    def test_scoped_admin_abn_correction_keeps_prior_marketplace_decision_pending_fresh_review(self):
        site = self.pharmacy
        site.owner.gov_id_verified = True
        site.owner.save(update_fields=["gov_id_verified"])
        site.verified = site.abn_verified = site.abn_entity_confirmed = True
        site.abn_entity_name = "Prior Entity"
        site.marketplace_review_status = "APPROVED"
        site.marketplace_reviewed_by = self.owner
        site.street_address, site.suburb, site.postcode = "1 Main Road", "Synthetic suburb", "2000"
        site.email, site.marketplace_business_phone = "shop@example.test", "0730000000"
        site.marketplace_approval_number = "synthetic-approval"
        site.save()
        client = self.verified_client()
        url = self.url(site)

        with patch("notifications.services.notify_users") as notify, self.captureOnCommitCallbacks(execute=True):
            self.assert_saved(client.post(url, self.foundation_data(client, site, abn="12345678901")))
        site.refresh_from_db()
        self.assertIsNotNone(site.marketplace_rereview_required_at)
        self.assertEqual((site.abn, site.abn_verified, site.abn_entity_name), ("12345678901", False, None))
        self.assertTrue(site.verified)
        self.assertEqual(site.marketplace_reviewed_by_id, self.owner.pk)
        notify.assert_called_once()
        response = client.post(url, self.foundation_data(client, site, confirm_marketplace_rereview="on"))
        self.assertContains(response, "confirmed business number", status_code=400)
        site.refresh_from_db()
        self.assertIsNotNone(site.marketplace_rereview_required_at)

    def test_generic_delete_remains_unavailable_for_all_foundations(self):
        client = self.verified_client()
        for obj in [self.organization, self.pharmacy, self.chain]:
            self.assertEqual(client.get(self.url(obj, "delete")).status_code, 403)
            self.assertTrue(type(obj).objects.filter(pk=obj.pk).exists())

    def test_foundation_schema_rejects_private_fields_and_grant_labels(self):
        for value in [{"owner_reference": "name@example.test"}, {"owner_reference": "0"}, {"owner_reference": True},
                      {"owner_reference": "١٢"}, {"foundation_kind": "PHARMACY_ADMIN"},
                      {"marketplace_review_state": "Free text"}, {"name": "Private pharmacy"}]:
            with self.assertRaises(ValidationError): safe_snapshot(value)
        with transaction.atomic(), self.assertRaises(ValidationError):
            record_domain_action(actor=self.staff, category="account", operation="admin_change", reason_code="USER_REQUEST",
                target_type=self.pharmacy._meta.label, target_reference=self.pharmacy.pk, subject_references=[self.owner.pk],
                before={}, after={"foundation_kind": "PHARMACY", "owner_reference": str(self.owner.pk)})
        with transaction.atomic(), self.assertRaises(ValidationError):
            record_domain_action(actor=self.staff, category="foundation", operation="admin_change", reason_code="USER_REQUEST",
                target_type=self.pharmacy._meta.label, target_reference=self.pharmacy.pk, subject_references=[self.owner.pk],
                before={}, after={"grant_kind": "PHARMACY_ADMIN", "owner_reference": str(self.owner.pk)})

    def test_claim_projection_labels_only_bounded_owner_claim_actions_as_owner(self):
        from organizations.foundation_facts import foundation_snapshot
        from support.case_history import _projected_action
        for operation, actor in (("claim_accept", "pharmacy_owner"), ("claim_reject", "pharmacy_owner"),
                                 ("admin_change", "platform_support")):
            row = DomainAction.objects.create(actor_reference=str(self.owner.pk), category="foundation", operation=operation,
                reason_code="USER_REQUEST", target_type=self.pharmacy._meta.label, target_reference=str(self.pharmacy.pk),
                subject_references=[str(self.owner.pk)], before=foundation_snapshot(self.pharmacy), after=foundation_snapshot(self.pharmacy),
                event_key="synthetic:" + uuid4().hex)
            public = public_action(row, subject_reference=self.owner.pk)
            self.assertEqual(public["actor"], actor)
            self.assertEqual(_projected_action(public), public)
            self.assertNotIn("owner_reference", json.dumps(public))
