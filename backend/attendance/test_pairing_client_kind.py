"""GM26-Q45 / B63: authorization cannot be downgraded to a proof-free client."""
import base64
import uuid
from unittest.mock import patch

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from django.core.cache.backends.locmem import LocMemCache
from django.core.exceptions import ValidationError
from django.test import TestCase

from attendance import credentials
from attendance.models import KioskDevice, KioskPairingAuthorization
from client_profile.characterization_support import make_owner_with_pharmacy, client_for, make_user


class PairingClientKindTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy("Pairing kind test")
        notices = patch("notifications.services.notify_users")
        notices.start(); self.addCleanup(notices.stop)
        budget = patch.object(credentials, "security_cache", LocMemCache(self.id(), {}))
        budget.start(); self.addCleanup(budget.stop)

    def proof(self, code):
        private = Ed25519PrivateKey.generate()
        attempt = uuid.uuid4()
        public = private.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        # Public protocol message, independently composed instead of using the verifier helper.
        message = f"{credentials.PAIRING_RECOVERY_CONTEXT}|{attempt}|{code}".encode()
        return dict(platform="windows", client_attempt_id=str(attempt),
                    public_signing_key=base64.b64encode(public).decode(),
                    proof_signature=base64.b64encode(private.sign(message)).decode())

    def test_native_authorization_cannot_be_redeemed_by_unproved_web_client(self):
        code = credentials.generate_kiosk_pairing_code(self.owner, self.pharmacy)
        for platform in ("", "web", "android", "unknown"):
            with self.subTest(platform=platform), self.assertRaises(ValidationError):
                credentials.redeem_kiosk_pairing_code(code, platform=platform)
        authorization = KioskPairingAuthorization.objects.get()
        self.assertIsNone(authorization.consumed_at)
        self.assertFalse(KioskDevice.objects.exists())
        device, token = credentials.redeem_kiosk_pairing_code(code, **self.proof(code))
        self.assertEqual(device.client_kind, "NATIVE_OFFLINE")
        self.assertTrue(token.startswith("ctk_kiosk_"))

    def test_web_authorization_cannot_be_upgraded_to_native(self):
        code = credentials.generate_kiosk_pairing_code(self.owner, self.pharmacy, client_kind="WEB_ONLINE")
        self.assertEqual(KioskPairingAuthorization.objects.get().allowed_client_kind, "WEB_ONLINE")
        with self.assertRaises(ValidationError):
            credentials.redeem_kiosk_pairing_code(code, **self.proof(code))
        self.assertFalse(KioskDevice.objects.exists())
        device, _ = credentials.redeem_kiosk_pairing_code(code, platform="web")
        self.assertEqual(device.client_kind, "WEB_ONLINE")

    def test_authenticated_manager_selects_target_independently_of_requesting_client(self):
        for platform, kind in [("web", "NATIVE_OFFLINE"), ("mobile", "WEB_ONLINE")]:
            with self.subTest(platform=platform):
                response = client_for(self.owner).post("/api/v1/attendance/kiosk/pairing/request/", {
                    "pharmacy_id": self.pharmacy.pk, "device_name": "Synthetic counter", "client_kind": kind,
                }, format="json", HTTP_X_CLIENT_PLATFORM=platform)
                self.assertEqual(response.status_code, 200, response.data)
                self.assertEqual(response.data["client_kind"], kind)
                authorization = KioskPairingAuthorization.objects.latest("pk")
                self.assertEqual(authorization.allowed_client_kind, kind)
                notice = credentials.get_pairing_notice_code(self.owner, authorization.pk)
                self.assertEqual(notice["client_kind"], kind)
                code = response.data["pairing_code"]
                device, _ = credentials.redeem_kiosk_pairing_code(code, **(self.proof(code) if kind == "NATIVE_OFFLINE" else {}))
                self.assertEqual(device.client_kind, kind)

    def test_invalid_target_is_refused_without_authorization_or_device(self):
        response = client_for(self.owner).post("/api/v1/attendance/kiosk/pairing/request/", {
            "pharmacy_id": self.pharmacy.pk, "client_kind": "ANY_DEVICE",
        }, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertFalse(KioskPairingAuthorization.objects.exists())
        self.assertFalse(KioskDevice.objects.exists())

    def test_native_recovery_keeps_one_device_and_rejects_web_replay(self):
        code = credentials.generate_kiosk_pairing_code(self.owner, self.pharmacy)
        proof = self.proof(code)
        first, original_token = credentials.redeem_kiosk_pairing_code(code, **proof)
        with self.assertRaises(ValidationError):
            credentials.redeem_kiosk_pairing_code(code, platform="web")
        self.assertIsNotNone(credentials.authenticate_kiosk_device(original_token))
        recovered, recovered_token = credentials.redeem_kiosk_pairing_code(code, **proof)
        self.assertEqual(first.pk, recovered.pk)
        self.assertEqual(KioskDevice.objects.count(), 1)
        self.assertIsNone(credentials.authenticate_kiosk_device(original_token))
        self.assertEqual(credentials.authenticate_kiosk_device(recovered_token).pk, first.pk)
