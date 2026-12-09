from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.tokens import default_token_generator
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from rest_framework.test import APIClient

from users.api_passwords import password_link_tokens


@override_settings(PASSWORD_RESET_LINK_SECONDS=3600, PASSWORD_RESET_TIMEOUT=7 * 86400)
class PasswordResetLinkCheckTests(TestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.client = APIClient()
        self.url = reverse("api_v1:password_reset_link_check")

    def user(self, name, *, invited=False, active=True, verified=True):
        return get_user_model().objects.create_user(
            email=f"{name}@example.test",
            password=None if invited else "DisposableOld12!",
            role="PHARMACIST",
            is_active=active,
            is_otp_verified=verified and not invited,
        )

    def link(self, user, age=0, *, now=None):
        now = now or password_link_tokens._now()
        with patch.object(default_token_generator, "_now", return_value=now - timedelta(seconds=age)):
            token = default_token_generator.make_token(user)
        return {"uid": urlsafe_base64_encode(force_bytes(user.pk)), "token": token}

    def check(self, body, valid):
        response = self.client.post(self.url, body, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"valid": valid})
        self.assertIn("no-store", response.headers.get("Cache-Control", ""))
        self.assertFalse(response.cookies)

    def test_normal_and_invitation_links_keep_their_distinct_expiry_windows(self):
        now = password_link_tokens._now()
        verified = self.user("verified")
        invited = self.user("invited", invited=True)
        with patch.object(password_link_tokens, "_now", return_value=now):
            for user, ages in (
                (verified, [(3600, True), (3601, False)]),
                (invited, [(7 * 86400, True), (7 * 86400 + 1, False)]),
            ):
                for age, valid in ages:
                    with self.subTest(age=age, valid=valid):
                        self.check(self.link(user, age, now=now), valid)

    def test_one_generic_negative_for_unavailable_links(self):
        inactive = self.user("inactive", active=False)
        unverified = self.user("unverified", verified=False)
        deleted = self.user("deleted")
        deleted_link = self.link(deleted)
        deleted.delete()
        verified = self.user("verified")
        for body in (
            {}, ["incomplete"], {"uid": "invalid", "token": "incomplete"},
            self.link(inactive), self.link(unverified), deleted_link, self.link(verified, 3601),
        ):
            self.check(body, False)

    def test_check_is_read_only_and_submission_still_consumes_the_link(self):
        invited = self.user("invited", invited=True)
        pair = self.link(invited)
        original = invited.password, invited.is_otp_verified
        with (
            patch("users.api_passwords.send_async_email") as send,
            patch("users.api_passwords.membership_services") as membership,
            patch("users.api_passwords._revoke_user_tokens") as revoke_tokens,
            patch("users.api_passwords._revoke_user_sessions") as revoke_sessions,
        ):
            self.check(pair, True)
            self.check(pair, True)
            send.assert_not_called()
            membership.assert_not_called()
            revoke_tokens.assert_not_called()
            revoke_sessions.assert_not_called()
            invited.refresh_from_db()
            self.assertEqual((invited.password, invited.is_otp_verified), original)

            response = self.client.post(
                reverse("api_v1:password_reset_confirm_api"),
                {**pair, "new_password1": "DisposableUpdated36!", "new_password2": "DisposableUpdated36!"},
                format="json",
            )
            self.assertEqual(response.status_code, 200)
            membership.return_value.activate_first_password_invites.assert_called_once()
            revoke_tokens.assert_called_once()
            revoke_sessions.assert_called_once()
            self.check(pair, False)
            invited.refresh_from_db()
            self.assertTrue(invited.is_otp_verified)
            self.assertTrue(invited.check_password("DisposableUpdated36!"))

    def test_preflight_does_not_reserve_eligibility_past_expiry(self):
        now = password_link_tokens._now()
        user = self.user("verified")
        pair = self.link(user, 3600, now=now)
        with patch.object(password_link_tokens, "_now", return_value=now):
            self.check(pair, True)
        with patch.object(password_link_tokens, "_now", return_value=now + timedelta(seconds=1)):
            response = self.client.post(
                reverse("api_v1:password_reset_confirm_api"),
                {**pair, "new_password1": "DisposableUpdated36!", "new_password2": "DisposableUpdated36!"},
                format="json",
            )
        self.assertEqual(response.status_code, 400)
        user.refresh_from_db()
        self.assertTrue(user.check_password("DisposableOld12!"))

    def test_check_has_its_own_rate_limit_and_does_not_send_email(self):
        for _ in range(10):
            self.check({}, False)
        limited = self.client.post(self.url, {}, format="json")
        self.assertEqual(limited.status_code, 429)
        self.assertIn("no-store", limited.headers.get("Cache-Control", ""))
        with patch("users.api_passwords.send_async_email") as send:
            request = self.client.post(
                reverse("api_v1:password-reset-request"),
                {"email": "missing@example.test"},
                format="json",
            )
        self.assertEqual(request.status_code, 200)
        send.assert_not_called()
