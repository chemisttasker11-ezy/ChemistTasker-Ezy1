"""GM26-Q41: prove actual wording/version, explicit consent and account isolation."""
from copy import deepcopy
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as ModelValidationError
from django.db import IntegrityError, transaction
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from users.legal import current_legal_versions, document_digest, legal_manifest
from users.models import LegalAgreement

User = get_user_model()
BASE = "/api/v1/users/"


@override_settings(AXES_ENABLED=False)
class LegalAgreementTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="legal-owner@example.test", role="PHARMACIST")
        self.other = User.objects.create_user(email="legal-other@example.test", role="PHARMACIST")
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def accept(self, versions=None, **extra):
        return self.client.post(BASE + "legal/agreements/", {
            "accepted": True, "legal_versions": versions or current_legal_versions(), **extra,
        }, format="json")

    def test_public_versions_contain_the_complete_published_wording(self):
        response = APIClient().get(BASE + "legal/documents/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, legal_manifest())
        # These pin the existing wording. A wording change needs a new version;
        # it must not rewrite what existing receipts identify as agreed.
        expected = {
            "terms-of-service": ("2025-06-15.1", "0ccee3f2d283fa2cea271e018b33fb5516abfa5efea77c2db455eb1e436b8f44", 10),
            "privacy-policy": ("2026-01-15.1", "d21d1c77ee4dca1b00eb90c49a0dc375718711a70165bf5f0a1fae78af62a7af", 13),
        }
        for key, (version, digest, count) in expected.items():
            document = response.data[key]["versions"][version]
            self.assertEqual(document_digest(document), digest)
            self.assertEqual(len(document["sections"]), count)
            self.assertTrue(all(section["blocks"] for section in document["sections"]))

    def test_legacy_signup_does_not_invent_versioned_agreement(self):
        User.objects.filter(pk=self.user.pk).update(accepted_terms=True)
        response = self.client.get(BASE + "legal/agreements/")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["requires_acceptance"])
        self.assertEqual(response.data["agreements"], [])
        self.assertEqual(response["Cache-Control"], "no-store")

    def test_explicit_acceptance_and_replay_preserve_exact_original_evidence(self):
        response = self.accept()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(response.data["requires_acceptance"])
        before = list(LegalAgreement.objects.filter(user=self.user).values())
        self.assertEqual(len(before), 2)
        for record in before:
            self.assertEqual(record["content_sha256"], document_digest(record["document_snapshot"]))
            self.assertEqual(record["source"], "account")
        self.assertEqual(self.accept().status_code, 200)
        self.assertEqual(list(LegalAgreement.objects.filter(user=self.user).values()), before)

    def test_current_versions_and_explicit_yes_are_required(self):
        for payload in ({"accepted": False, "legal_versions": current_legal_versions()},
                        {"accepted": True}, {"accepted": True, "legal_versions": {}},
                        {"accepted": True, "legal_versions": {"terms-of-service": "old"}}):
            with self.subTest(payload=payload):
                response = self.client.post(BASE + "legal/agreements/", payload, format="json")
                self.assertEqual(response.status_code, 400, response.data)
                self.assertFalse(LegalAgreement.objects.exists())

    def test_post_and_history_always_belong_to_current_authenticated_user(self):
        response = self.accept(user_id=self.other.pk, user=self.other.pk, accepted_at="1999-01-01")
        self.assertEqual(response.status_code, 200)
        self.assertFalse(LegalAgreement.objects.filter(user=self.other).exists())
        self.client.force_authenticate(self.other)
        response = self.client.get(BASE + f"legal/agreements/?user={self.user.pk}")
        self.assertEqual(response.data["agreements"], [])
        self.assertTrue(response.data["requires_acceptance"])
        self.assertIn(APIClient().get(BASE + "legal/agreements/").status_code, (401, 403))
        self.assertIn(APIClient().post(BASE + "legal/agreements/", {}, format="json").status_code, (401, 403))

    def test_new_wording_requires_new_explicit_agreement_and_preserves_history(self):
        original = current_legal_versions()
        self.assertEqual(self.accept().status_code, 200)
        before = list(LegalAgreement.objects.values())
        updated = deepcopy(legal_manifest())
        updated["terms-of-service"]["current"] = "2026-11-30.1"
        updated["terms-of-service"]["versions"]["2026-11-30.1"] = {
            "title": "Synthetic changed terms", "effective_date": "2026-11-30", "sections": [],
        }
        with patch("users.legal.legal_manifest", return_value=updated):
            self.assertTrue(self.client.get(BASE + "legal/agreements/").data["requires_acceptance"])
            self.assertEqual(self.accept(original).status_code, 400)
            self.assertEqual(self.accept().status_code, 200)
            self.assertFalse(self.client.get(BASE + "legal/agreements/").data["requires_acceptance"])
        self.assertEqual(LegalAgreement.objects.count(), 3)
        self.assertEqual(list(LegalAgreement.objects.filter(pk__in=[r["id"] for r in before]).values()), before)

    def test_changed_content_under_an_existing_version_cannot_replace_receipt(self):
        self.accept()
        updated = deepcopy(legal_manifest())
        item = updated["terms-of-service"]
        item["versions"][item["current"]]["title"] = "Tampered same version"
        before = list(LegalAgreement.objects.values())
        with patch("users.legal.legal_manifest", return_value=updated):
            self.assertEqual(self.accept().status_code, 400)
            status = self.client.get(BASE + "legal/agreements/")
            self.assertEqual(status.status_code, 400)
            self.assertNotIn("requires_acceptance", status.data)
            self.assertIn("unavailable", str(status.data))
        self.assertEqual(list(LegalAgreement.objects.values()), before)

    def test_saved_receipt_is_readonly_and_duplicate_version_is_database_protected(self):
        self.accept()
        record = LegalAgreement.objects.first()
        record.version = "changed"
        with self.assertRaises(ModelValidationError):
            record.save()
        with self.assertRaises(ModelValidationError):
            record.delete()
        original = LegalAgreement.objects.first()
        with self.assertRaises(IntegrityError), transaction.atomic():
            LegalAgreement.objects.create(
                user=original.user, document=original.document, version=original.version,
                content_sha256=original.content_sha256, document_snapshot=original.document_snapshot,
                source="account",
            )

    def register(self, **extra):
        data = {"email": "new-legal@example.test", "password": "CorrectPassword123!",
                "confirm_password": "CorrectPassword123!", "role": "PHARMACIST",
                "accepted_terms": True, "captcha_token": "synthetic", **extra}
        with patch("users.api_auth.verify_recaptcha", return_value=True), patch("users.api_auth.send_async_email"):
            return APIClient().post(BASE + "register/", data, format="json")

    def test_signup_records_only_the_explicitly_presented_versions(self):
        response = self.register(legal_versions=current_legal_versions())
        self.assertEqual(response.status_code, 201, response.data)
        user = User.objects.get(email="new-legal@example.test")
        self.assertTrue(user.accepted_terms)
        self.assertIsNotNone(user.accepted_terms_at)
        self.assertEqual(user.legal_agreements.count(), 2)
        self.assertEqual(set(user.legal_agreements.values_list("source", flat=True)), {"registration"})

    def test_signup_without_versions_does_not_create_account_or_guess_consent(self):
        response = self.register()
        self.assertEqual(response.status_code, 400)
        self.assertFalse(User.objects.filter(email="new-legal@example.test").exists())

    def test_agreement_write_failure_rolls_back_new_account(self):
        with patch("users.serializers.record_legal_agreements", side_effect=IntegrityError("synthetic")):
            with self.assertRaises(IntegrityError):
                self.register(legal_versions=current_legal_versions())
        self.assertFalse(User.objects.filter(email="new-legal@example.test").exists())
