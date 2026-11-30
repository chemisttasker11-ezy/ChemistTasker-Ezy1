"""Public authorship keeps cheap denials independent from onboarding startup."""
import os
from pathlib import Path
import subprocess
import sys
from textwrap import dedent

from django.contrib.auth import get_user_model
from django.core.cache import caches
from django.test import SimpleTestCase, TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from public_hub.models import Article


class CommunityDependencyTests(SimpleTestCase):
    def test_legacy_editorial_entry_point_loads_the_real_application_registry(self):
        result = subprocess.run(
            [sys.executable, "-c", dedent("""
                import django
                django.setup()
                from django.apps import apps
                from django.conf import settings
                from onboarding.verification.community import can_publish_community
                from django.contrib.auth.models import AnonymousUser
                for label in ('onboarding', 'notifications', 'shifts', 'public_hub'):
                    assert apps.get_app_config(label)
                assert settings.AUTH_USER_MODEL == 'users.User'
                assert settings.PUBLIC_COMMUNITY_ENABLED is True
                assert can_publish_community(AnonymousUser()) is False
            """)],
            cwd=Path(__file__).resolve().parents[1],
            env={**os.environ, 'DJANGO_SETTINGS_MODULE': 'public_hub.integration_settings'},
            text=True, capture_output=True, timeout=90,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_ineligible_accounts_do_not_import_onboarding_or_qualification_registry(self):
        # A fresh interpreter exposes import-time dependencies even when the main
        # Django test process has already installed every production application.
        env = {key: value for key, value in os.environ.items() if key != "DJANGO_SETTINGS_MODULE"}
        result = subprocess.run(
            [sys.executable, "-c", dedent("""
                import sys
                from types import SimpleNamespace
                from onboarding.verification.community import can_publish_community
                for account in (
                    None,
                    SimpleNamespace(is_authenticated=False),
                    SimpleNamespace(is_authenticated=True, is_active=False),
                    SimpleNamespace(is_authenticated=True, is_active=True, is_otp_verified=False),
                ):
                    assert can_publish_community(account) is False
                for dependency in (
                    'onboarding.models',
                    'onboarding.services.work_profile',
                    'onboarding.verification.policy',
                    'onboarding.services.skill_identity.registry',
                ):
                    assert dependency not in sys.modules, dependency
            """)],
            cwd=Path(__file__).resolve().parents[1],
            env=env, text=True, capture_output=True, timeout=20,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


class CommunityCapabilityTests(TestCase):
    def setUp(self):
        for cache in caches.all():
            cache.clear()
        self.user = get_user_model().objects.create_user(
            username="community-capability", email="community@example.test", password="contract-password",
            role="PHARMACIST", is_otp_verified=True, is_mobile_verified=True,
        )
        self.api = APIClient()
        self.api.force_authenticate(self.user)
        self.article = Article.objects.create(
            title="Verification contract", slug="verification-contract", kind="blog", topic="practice",
            excerpt="Synthetic discussion.", body="Synthetic discussion.", status="published",
            published_at=timezone.now(),
        )
        self.url = f"/api/v1/public-hub/articles/{self.article.slug}/"

    def test_email_verified_without_profile_may_read_and_react_but_cannot_publish(self):
        response = self.api.get(self.url)
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.data["can_post"])
        self.assertEqual(self.api.put(self.url + "reaction/", {"kind": "like"}).status_code, 200)
        self.assertEqual(self.api.post(self.url + "comments/", {"body": "Denied"}).status_code, 403)

    def test_profile_revocation_removes_advertised_and_effective_authorship_immediately(self):
        from onboarding.models import PharmacistOnboarding
        profile = PharmacistOnboarding.objects.create(user=self.user, verified=True, ahpra_verified=True)
        self.assertTrue(self.api.get(self.url).data["can_post"])
        self.assertEqual(self.api.post(self.url + "comments/", {"body": "Allowed"}).status_code, 201)
        PharmacistOnboarding.objects.filter(pk=profile.pk).update(verified=False)
        self.assertFalse(self.api.get(self.url).data["can_post"])
        self.assertEqual(self.api.post(self.url + "comments/", {"body": "Revoked"}).status_code, 403)
        self.assertEqual(self.article.comments.count(), 1)

    def test_current_suspension_denies_authorship_despite_stale_verified_flag(self):
        from onboarding.models import AhpraCheck, PharmacistOnboarding
        from onboarding.verification.community import can_publish_community
        profile = PharmacistOnboarding.objects.create(
            user=self.user, verified=True, ahpra_verified=True, ahpra_number="PHA0001234567",
        )
        self.assertTrue(can_publish_community(self.user))
        AhpraCheck.objects.create(
            model_name=profile._meta.object_name, object_pk=profile.pk,
            registration_number="PHA0001234567", status="done", outcome="rejected",
            completed_at=timezone.now(), register_data={"registration_status": "Suspended"},
        )
        self.assertFalse(can_publish_community(self.user))
        profile.refresh_from_db()
        self.assertTrue(profile.verified, "A capability read must not mutate stored verification evidence")

    def test_inactive_account_never_gains_authorship_from_verified_profile(self):
        from onboarding.models import PharmacistOnboarding
        from onboarding.verification.community import can_publish_community
        PharmacistOnboarding.objects.create(user=self.user, verified=True, ahpra_verified=True)
        self.user.is_active = False
        with self.assertNumQueries(0):
            self.assertFalse(can_publish_community(self.user))
