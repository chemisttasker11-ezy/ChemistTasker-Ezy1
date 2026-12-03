"""Successful synthetic ABR lookups use each actual onboarding model schema."""
from datetime import date
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import make_owner_with_pharmacy, make_user
from onboarding.models import OtherStaffOnboarding, PharmacistOnboarding
from onboarding.tasks import verify_abn_task


ABN = "51824753556"
ABR_HTML = """
<div itemtype="http://schema.org/LocalBusiness"><table><tbody>
<tr><th>Entity name:</th><td><span itemprop="legalName">SYNTHETIC QA PHARMACY</span></td></tr>
<tr><th>ABN status:</th><td>Active from 20 Nov 2025</td></tr>
<tr><th>Entity type:</th><td>Australian Private Company</td></tr>
<tr><th>Goods &amp; Services Tax (GST):</th><td>Registered from 21 November 2025</td></tr>
</tbody></table></div>
"""


class AbnVerificationModelContracts(TestCase):
    def lookup(self, profile):
        with patch("onboarding.tasks.abn_lookup", return_value=("fallback", ABR_HTML)) as abr:
            verify_abn_task.run(
                type(profile).__name__, profile.pk, ABN, "Synthetic", "QA", "qa@example.invalid",
                note_field="abn_verification_note",
            )
        abr.assert_called_once_with(ABN)
        profile.refresh_from_db()
        self.assertEqual(profile.abn_entity_name, "SYNTHETIC QA PHARMACY")
        self.assertEqual(profile.abn_entity_type, "Australian Private Company")
        self.assertEqual(profile.abn_status, "Active from 20 Nov 2025")
        self.assertTrue(profile.abn_gst_registered)
        self.assertEqual(profile.abn_gst_from, date(2025, 11, 21))
        self.assertIsNotNone(profile.abn_last_checked)
        self.assertIn("Review the details below", profile.abn_verification_note)

    def test_pharmacy_success_has_no_worker_marker_and_does_not_change_marketplace_review(self):
        owner, pharmacy = make_owner_with_pharmacy()
        reviewed_at = timezone.now()
        pharmacy.verified = True
        pharmacy.marketplace_review_status = "APPROVED"
        pharmacy.marketplace_reviewed_at = reviewed_at
        pharmacy.marketplace_reviewed_by = owner
        pharmacy.marketplace_rereview_required_at = reviewed_at
        pharmacy.save()

        self.lookup(pharmacy)
        self.assertFalse(pharmacy.abn_verified)
        self.assertFalse(hasattr(pharmacy, "abn_details_for"))
        self.assertTrue(pharmacy.verified)
        self.assertEqual(pharmacy.marketplace_review_status, "APPROVED")
        self.assertEqual(pharmacy.marketplace_reviewed_at, reviewed_at)
        self.assertEqual(pharmacy.marketplace_reviewed_by_id, owner.pk)

        pharmacy.abn_entity_confirmed = True
        pharmacy.save(update_fields=["abn_entity_confirmed"])
        self.lookup(pharmacy)
        self.assertTrue(pharmacy.abn_verified)
        self.assertEqual(pharmacy.marketplace_rereview_required_at, reviewed_at)

    def test_worker_success_preserves_persisted_looked_up_number_binding(self):
        for model, user_role, attrs in (
            (PharmacistOnboarding, "PHARMACIST", {}),
            (OtherStaffOnboarding, "OTHER_STAFF", {"role_type": "ASSISTANT"}),
        ):
            with self.subTest(model=model.__name__):
                profile = model.objects.create(user=make_user(user_role), abn=ABN,
                    abn_details_for="11111111111", **attrs)
                self.lookup(profile)
                self.assertEqual(profile.abn_details_for, ABN)
                self.assertFalse(profile.abn_verified)
