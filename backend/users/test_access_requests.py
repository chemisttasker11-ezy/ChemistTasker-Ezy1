"""Access requests remain support messages and never confer authority."""
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from memberships.models import Membership
from users.models import ContactMessage, OrganizationMembership


class AccessRequestContactTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = get_user_model().objects.create_user(
            email="access-request@example.test", password="synthetic-only-password",
            role="EXPLORER", is_otp_verified=True, is_mobile_verified=True,
        )
        self.other = get_user_model().objects.create_user(
            email="other-request@example.test", password="synthetic-only-password", role="OWNER",
        )
        self.client = APIClient()
        self.payload = {
            "name": "Access requester", "email": self.user.email,
            "subject": "Access request", "message": "Please review my access to the pharmacy roster.",
            "source": "web",
        }

    @patch("users.api_account.deliver_email_best_effort")
    @patch("users.api_account.verify_recaptcha")
    def test_signed_in_requests_record_current_user_without_granting_authority(self, captcha, delivery):
        self.client.force_authenticate(self.user)
        before = (Membership.objects.count(), OrganizationMembership.objects.count())
        for source in ("web", "mobile"):
            with self.subTest(source=source):
                with self.captureOnCommitCallbacks(execute=True):
                    response = self.client.post("/api/v1/users/contact/", {
                        **self.payload, "source": source,
                        "user": self.other.pk, "role": "OWNER", "permissions": ["MANAGE_ROSTER"],
                    }, format="json")
                self.assertEqual(response.status_code, 201, response.data)
                receipt = ContactMessage.objects.latest("id")
                self.assertEqual(receipt.user_id, self.user.pk)
                self.assertEqual(receipt.source, source)
        self.user.refresh_from_db()
        self.assertEqual(self.user.role, "EXPLORER")
        self.assertFalse(self.user.is_staff)
        self.assertFalse(self.user.is_superuser)
        self.assertFalse(self.user.user_permissions.exists())
        self.assertEqual((Membership.objects.count(), OrganizationMembership.objects.count()), before)
        captcha.assert_not_called()
        self.assertEqual(delivery.call_count, 2)

    @patch("users.api_account.deliver_email_best_effort")
    @patch("users.api_account.verify_recaptcha", return_value=False)
    def test_anonymous_request_without_valid_verification_does_not_create_receipt(self, captcha, delivery):
        for token in (None, "invalid-synthetic-token"):
            payload = dict(self.payload)
            if token:
                payload["captcha_token"] = token
            response = self.client.post("/api/v1/users/contact/", payload, format="json")
            self.assertEqual(response.status_code, 400)
        self.assertFalse(ContactMessage.objects.exists())
        delivery.assert_not_called()

    @patch("users.api_account.deliver_email_best_effort")
    def test_invalid_contact_fields_are_rejected_without_creating_receipt(self, delivery):
        self.client.force_authenticate(self.user)
        response = self.client.post("/api/v1/users/contact/", {
            **self.payload, "email": "invalid", "source": "public-next",
        }, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("source", response.data)
        self.assertIn("email", response.data)
        self.assertFalse(ContactMessage.objects.exists())
        delivery.assert_not_called()
