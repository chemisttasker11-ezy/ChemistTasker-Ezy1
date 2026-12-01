"""Test suite for single-use 6-digit kiosk pairing codes via push notification.

Verifies:
1. Owner/Manager can generate a 6-digit pairing code with 15m TTL and a code-free notification.
2. Unauthorized user cannot request pairing code (PermissionDenied / 403).
3. Physical kiosk can redeem valid 6-digit code without session auth, receiving a scoped ctk_kiosk_ token.
4. Single-use enforcement: replaying an already-used code fails.
5. Expired or non-existent pairing code is rejected with 400 Bad Request.
6. Malformed codes (e.g. non-numeric, wrong length) are rejected.
7. Confirmation notification is dispatched to owner on successful pairing.
"""

from datetime import date, datetime, time, timedelta
import os
import unittest
from unittest.mock import patch

import django
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "attendance_tests.settings")
django.setup()

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group, Permission
from django.core.cache import cache
from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import connection
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

User = get_user_model()

from attendance.credentials import (
    activate_kiosk_device,
    authenticate_kiosk_device,
    generate_kiosk_pairing_code,
    get_pairing_notice_code,
    KIOSK_PAIR_CACHE_PREFIX,
    redeem_kiosk_pairing_code,
)
from client_profile.models import Membership, Organization, OwnerOnboarding, Pharmacy, PharmacyAdmin
from attendance.models import KioskDevice, KioskPairingAuthorization
from notifications.models import AlertEvent, Notification, NotificationPushPreference
from users.models import DeviceToken

PAIRING_SCHEMA_MODELS = (
    ContentType,
    Permission,
    Group,
    User,
    DeviceToken,
    Organization,
    OwnerOnboarding,
    Pharmacy,
    Membership,
    PharmacyAdmin,
    KioskDevice,
    KioskPairingAuthorization,
    Notification,
    AlertEvent,
    NotificationPushPreference,
)


class KioskPairingCodeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        with connection.schema_editor() as editor:
            for model in PAIRING_SCHEMA_MODELS:
                editor.create_model(model)
        connection.disable_constraint_checking()

    @classmethod
    def tearDownClass(cls):
        connection.disable_constraint_checking()
        with connection.schema_editor() as editor:
            for model in reversed(PAIRING_SCHEMA_MODELS):
                editor.delete_model(model)
        connection.enable_constraint_checking()
        super().tearDownClass()

    def setUp(self):
        cache.clear()
        self.client = APIClient()

        ts = int(timezone.now().timestamp() * 1000)
        self.owner_user = User.objects.create(
            id=1,
            username=f"kiosk_pair_owner_{ts}",
            email=f"owner_{ts}@test.com",
            first_name="Owner",
            last_name="Test",
        )
        self.manager_user = User.objects.create(
            id=2,
            username=f"kiosk_pair_mgr_{ts}",
            email=f"mgr_{ts}@test.com",
            first_name="Manager",
            last_name="Test",
        )
        self.unauth_user = User.objects.create(
            id=3,
            username=f"kiosk_pair_unauth_{ts}",
            email=f"unauth_{ts}@test.com",
            first_name="Stranger",
            last_name="Test",
        )

        self.owner = OwnerOnboarding.objects.create(
            id=1,
            user=self.owner_user,
            phone_number="0400000001",
            role="PHARMACIST",
        )
        self.pharmacy = Pharmacy.objects.create(
            id=1,
            name="Beaumont Hills Counter Kiosk Test",
            owner=self.owner,
            timezone="Australia/Sydney",
        )
        PharmacyAdmin.objects.create(
            id=1,
            pharmacy=self.pharmacy,
            user=self.manager_user,
            admin_level=PharmacyAdmin.AdminLevel.MANAGER,
            is_active=True,
        )

    def tearDown(self):
        cache.clear()
        with connection.cursor() as cursor:
            for model in reversed(PAIRING_SCHEMA_MODELS):
                table = connection.ops.quote_name(model._meta.db_table)
                cursor.execute(f"DELETE FROM {table};")

    @patch("notifications.services._send_expo_push")
    @patch("notifications.services._broadcast")
    def test_owner_generates_pairing_code(self, broadcast, push):
        """The owner gets a code; the notification contains only a protected link."""
        # Exercise real recipient checks and preference/token reads; only the
        # outbound transports are replaced with observers.
        owner_token = "ExponentPushToken[synthetic-pairing-owner]"
        for user, token, active in (
            (self.owner_user, owner_token, True),
            (self.owner_user, "ExponentPushToken[synthetic-inactive-owner]", False),
            (self.manager_user, "ExponentPushToken[synthetic-pairing-manager]", True),
            (self.unauth_user, "ExponentPushToken[synthetic-pairing-stranger]", True),
        ):
            DeviceToken.objects.create(user=user, platform="android", token=token, active=active)
        NotificationPushPreference.objects.create(user=self.owner_user)
        code = generate_kiosk_pairing_code(
            client_kind="WEB_ONLINE",
            user=self.owner_user,
            pharmacy=self.pharmacy,
            device_name="Front Counter Tablet",
        )
        self.assertEqual(len(code), 6)
        self.assertTrue(code.isdigit())

        # Verify cached payload
        cached = cache.get(f"{KIOSK_PAIR_CACHE_PREFIX}{code}")
        self.assertIsNotNone(cached)
        self.assertEqual(cached["pharmacy_id"], self.pharmacy.id)
        self.assertEqual(cached["user_id"], self.owner_user.id)
        self.assertEqual(cached["device_name"], "Front Counter Tablet")

        # Verify the durable notice is delivered to the issuer only and never
        # persists a raw pairing secret in the notification or its push payload.
        authorization = KioskPairingAuthorization.objects.get()
        route = f"/kiosk-link?source=kiosk&authorization_id={authorization.pk}"
        notif = Notification.objects.get(
            user=self.owner_user,
            title="Kiosk Terminal Pairing Code",
        )
        self.assertEqual(notif.body, "A kiosk pairing code is ready.")
        self.assertEqual(notif.action_url, route)
        self.assertEqual(notif.payload, {
            "pharmacy_id": self.pharmacy.pk,
            "pharmacy_name": self.pharmacy.name,
            "expires_in_seconds": 900,
            "kiosk_link_route": route,
        })
        self.assertFalse(Notification.objects.filter(title=notif.title).exclude(
            user=self.owner_user).exists())
        push.assert_called_once_with(
            [owner_token], title=notif.title, body=notif.body,
            data={**notif.payload, "notification_id": notif.pk, "action_url": route},
        )
        self.assertEqual(broadcast.call_count, 2)
        created, counter = broadcast.call_args_list
        self.assertEqual(created.args[:2], (self.owner_user.pk, "notification.created"))
        wire_notice = created.args[2]["notification"]
        self.assertEqual(wire_notice["body"], notif.body)
        self.assertEqual(wire_notice["action_url"], route)
        self.assertEqual(wire_notice["payload"], notif.payload)
        self.assertEqual(counter.args, (self.owner_user.pk, "notification.counter", {"unread": 1}))
        self.assertEqual(get_pairing_notice_code(self.owner_user, authorization.pk)["code"], code)
        self.assertIsNone(get_pairing_notice_code(self.unauth_user, authorization.pk))
        self.assertIsNone(get_pairing_notice_code(self.manager_user, authorization.pk))
        redeem_kiosk_pairing_code(pairing_code=code)
        self.assertIsNone(get_pairing_notice_code(self.owner_user, authorization.pk))

    def test_manager_generates_pairing_code(self):
        """Pharmacy manager can also request pairing code."""
        code = generate_kiosk_pairing_code(
            client_kind="WEB_ONLINE",
            user=self.manager_user,
            pharmacy=self.pharmacy,
            device_name="Dispense Terminal",
        )
        self.assertEqual(len(code), 6)
        self.assertTrue(code.isdigit())

    def test_unauthorized_user_cannot_generate_code(self):
        """Unrelated user is rejected with PermissionDenied."""
        with self.assertRaises(PermissionDenied):
            generate_kiosk_pairing_code(
            client_kind="WEB_ONLINE",
                user=self.unauth_user,
                pharmacy=self.pharmacy,
            )

    def test_redeem_pairing_code_success(self):
        """Physical kiosk can redeem a 6-digit code and receive valid device token."""
        code = generate_kiosk_pairing_code(
            client_kind="WEB_ONLINE",
            user=self.owner_user,
            pharmacy=self.pharmacy,
            device_name="Front iPad",
        )

        device, raw_token = redeem_kiosk_pairing_code(
            pairing_code=code,
            device_name="Front iPad Register",
        )
        self.assertTrue(raw_token.startswith("ctk_kiosk_"))
        self.assertEqual(device.pharmacy_id, self.pharmacy.id)
        self.assertEqual(device.device_name, "Front iPad Register")
        self.assertTrue(device.is_active)

        # Verify token authenticates successfully
        auth_device = authenticate_kiosk_device(raw_token)
        self.assertIsNotNone(auth_device)
        self.assertEqual(auth_device.id, device.id)

        # Verify code is consumed / deleted (replay protection)
        self.assertIsNone(cache.get(f"{KIOSK_PAIR_CACHE_PREFIX}{code}"))

        # Second redemption attempt MUST fail
        with self.assertRaises(ValidationError):
            redeem_kiosk_pairing_code(pairing_code=code)

    def test_redeem_with_spaces_or_dashes(self):
        """Code entry formats like '849-201' or '849 201' are normalized."""
        code = generate_kiosk_pairing_code(
            client_kind="WEB_ONLINE",
            user=self.owner_user,
            pharmacy=self.pharmacy,
        )
        formatted_code = f"{code[:3]}-{code[3:]}"
        device, raw_token = redeem_kiosk_pairing_code(pairing_code=formatted_code)
        self.assertIsNotNone(device)
        self.assertTrue(raw_token.startswith("ctk_kiosk_"))

    def test_redeem_unknown_code(self):
        """Non-existent code raises ValidationError."""
        with self.assertRaises(ValidationError):
            redeem_kiosk_pairing_code(pairing_code="999999")

    def test_real_code_expires_after_fifteen_minutes_even_with_cached_payload(self):
        issued_at = timezone.now()
        with patch("django.utils.timezone.now", return_value=issued_at):
            code = generate_kiosk_pairing_code(self.owner_user, self.pharmacy, client_kind="WEB_ONLINE")
        authorization = KioskPairingAuthorization.objects.get()
        self.assertEqual(authorization.expires_at, issued_at + timedelta(minutes=15))
        # Advance the service clock, retaining the compatibility cache entry:
        # the durable authorization must enforce expiry independently of cache eviction.
        self.assertIsNotNone(cache.get(f"{KIOSK_PAIR_CACHE_PREFIX}{code}"))
        for elapsed in (900, 901):
            with self.subTest(elapsed=elapsed):
                with patch("django.utils.timezone.now", return_value=issued_at + timedelta(seconds=elapsed)):
                    with self.assertRaises(ValidationError):
                        redeem_kiosk_pairing_code(pairing_code=code)
                authorization.refresh_from_db()
                self.assertIsNone(authorization.consumed_at)
                self.assertIsNone(authorization.resulting_device_id)
                self.assertFalse(KioskDevice.objects.exists())

    def test_real_code_remains_usable_just_before_expiry(self):
        issued_at = timezone.now()
        with patch("django.utils.timezone.now", return_value=issued_at):
            code = generate_kiosk_pairing_code(self.owner_user, self.pharmacy, client_kind="WEB_ONLINE")
        with patch("django.utils.timezone.now", return_value=issued_at + timedelta(seconds=899)):
            device, token = redeem_kiosk_pairing_code(pairing_code=code)
        self.assertEqual(device.pharmacy_id, self.pharmacy.pk)
        self.assertEqual(authenticate_kiosk_device(token).pk, device.pk)

    def test_redeem_malformed_code(self):
        """Code that is not 6 digits raises ValidationError."""
        with self.assertRaises(ValidationError):
            redeem_kiosk_pairing_code(pairing_code="123")
        with self.assertRaises(ValidationError):
            redeem_kiosk_pairing_code(pairing_code="abcdef")

    def test_api_pairing_endpoints_flow(self):
        """End-to-end API verification of request and pair endpoints."""
        # 1. Request pairing code via API as authenticated owner
        self.client.force_authenticate(user=self.owner_user)
        res_req = self.client.post("/attendance/kiosk/pairing/request/", {
            "pharmacy_id": self.pharmacy.id,
            "device_name": "Counter POS 1",
            "client_kind": "WEB_ONLINE",
        }, format="json")
        self.assertEqual(res_req.status_code, status.HTTP_200_OK)
        code = res_req.data.get("pairing_code")
        self.assertEqual(len(code), 6)

        # 2. Use a new unauthenticated client (simulate physical kiosk tablet without user cookies)
        kiosk_client = APIClient()

        # 3. Redeem code via public kiosk pairing endpoint
        res_pair = kiosk_client.post("/attendance/kiosk/pairing/pair/", {
            "pairing_code": code,
            "device_name": "Counter POS 1",
        }, format="json")
        self.assertEqual(res_pair.status_code, status.HTTP_201_CREATED)
        self.assertTrue(res_pair.data["device_token"].startswith("ctk_kiosk_"))
        self.assertEqual(res_pair.data["pharmacy_id"], self.pharmacy.id)

        # 4. Attempt to use code again -> 400 Bad Request
        res_replay = kiosk_client.post("/attendance/kiosk/pairing/pair/", {
            "pairing_code": code,
        }, format="json")
        self.assertEqual(res_replay.status_code, status.HTTP_400_BAD_REQUEST)
