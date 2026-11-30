"""ON-Q02: pharmacist-community reads need professional verification, not team membership."""
from django.core.cache import caches
from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import BASE, client_for, make_owner_with_pharmacy, make_user
from memberships.models import Membership
from onboarding.models import AhpraCheck, PharmacistOnboarding
from pharmacy_hub.models import PharmacyHubPoll, PharmacyHubPost


HUB = BASE + "hub/"
PROFESSIONAL = {"scope": "platform", "platform_hub": "pharmacist"}


class PharmacistHubReadAuthorizationTests(TestCase):
    def setUp(self):
        for cache in caches.all():
            cache.clear()
        self.user = make_user("PHARMACIST", is_otp_verified=True)
        self.api = client_for(self.user)
        self.owner, self.pharmacy = make_owner_with_pharmacy()
        self.post = PharmacyHubPost.objects.create(
            platform_hub="pharmacist", author_user=self.owner, body="Professional discussion",
        )
        self.poll = PharmacyHubPoll.objects.create(
            platform_hub="pharmacist", created_by=self.owner, question="Professional poll?",
        )

    def profile(self, **values):
        return PharmacistOnboarding.objects.create(
            user=self.user,
            **{"ahpra_number": "PHA0001234567", "ahpra_verified": True, **values},
        )

    def assert_read_status(self, expected):
        # All calls traverse the real URL, view and shared scope resolver.
        responses = [
            self.api.get(HUB + "posts/", PROFESSIONAL),
            self.api.get(HUB + f"posts/{self.post.pk}/"),
            self.api.get(HUB + f"posts/{self.post.pk}/comments/"),
            self.api.get(HUB + "polls/", PROFESSIONAL),
            self.api.get(HUB + f"polls/{self.poll.pk}/"),
            self.api.get(HUB + f"polls/{self.poll.pk}/comments/"),
        ]
        self.assertEqual([response.status_code for response in responses], [expected] * len(responses))
        context = self.api.get(HUB + "context/")
        if expected == 403 and context.status_code == 403:
            # Confirmed suspensions already pause community access in middleware.
            return
        self.assertEqual(context.status_code, 200)
        keys = {item["key"] for item in context.json()["chemisttasker_hubs"]}
        self.assertEqual("pharmacist" in keys, expected == 200)

    def test_email_verified_role_without_professional_profile_cannot_read(self):
        self.assert_read_status(403)

    def test_entered_number_without_verified_evidence_cannot_read(self):
        self.profile(ahpra_verified=False)
        self.assert_read_status(403)

    def test_stale_overall_verified_flag_does_not_replace_professional_verification(self):
        self.profile(verified=True, ahpra_verified=False)
        self.assert_read_status(403)

    def test_verified_flag_without_a_valid_registration_number_cannot_read(self):
        profile = self.profile(verified=True)
        for number in (None, "", "not-an-ahpra-number", "PHA123"):
            with self.subTest(number=number):
                PharmacistOnboarding.objects.filter(pk=profile.pk).update(ahpra_number=number)
                self.assert_read_status(403)

    def test_canonical_ten_digit_number_is_valid_professional_evidence(self):
        self.profile(ahpra_number="0001234567")
        self.assert_read_status(200)

    def test_professional_verification_allows_reads_without_unrelated_onboarding(self):
        profile = self.profile(verified=False)
        self.assertFalse(self.user.is_mobile_verified)
        self.assert_read_status(200)
        # Wider-hub publishing remains a separate existing policy.
        response = self.api.post(HUB + f"posts/{self.post.pk}/comments/", {"body": "Not fully verified"})
        self.assertEqual(response.status_code, 403)
        profile.refresh_from_db()
        self.assertFalse(profile.verified, "Reading must not promote the onboarding profile")

    def test_revocation_is_effective_on_next_request_with_same_authenticated_user(self):
        profile = self.profile(verified=True)
        self.assert_read_status(200)
        PharmacistOnboarding.objects.filter(pk=profile.pk).update(ahpra_verified=False)
        self.assert_read_status(403)

    def test_current_adverse_or_review_result_overrides_stale_verification_flags(self):
        profile = self.profile(verified=True)
        for outcome, register_data in (
            ("rejected", {"registration_status": "Suspended"}),
            ("not_found", {}),
            ("review", {"registration_status": "Registered", "registration_type": "General"}),
            ("verified", {"registration_status": "Registered", "registration_type": "Non-practising"}),
        ):
            with self.subTest(outcome=outcome, register_data=register_data):
                check = AhpraCheck.objects.create(
                    model_name=profile._meta.object_name, object_pk=profile.pk,
                    registration_number=profile.ahpra_number, status="done", outcome=outcome,
                    completed_at=timezone.now(), register_data=register_data,
                )
                try:
                    self.assert_read_status(403)
                finally:
                    check.delete()
        profile.refresh_from_db()
        self.assertTrue(profile.ahpra_verified, "Read checks must not mutate verification records")

    def test_provider_failure_preserves_previously_verified_professional_access(self):
        profile = self.profile()
        AhpraCheck.objects.create(
            model_name=profile._meta.object_name, object_pk=profile.pk,
            registration_number=profile.ahpra_number, status="done", outcome="error",
            completed_at=timezone.now(),
        )
        self.assert_read_status(200)

    def test_current_role_does_not_inherit_an_old_pharmacist_profile(self):
        self.profile(verified=True)
        self.user.role = "OTHER_STAFF"
        self.user.save(update_fields=["role"])
        self.assert_read_status(403)

    def test_public_and_own_team_reads_and_authoring_do_not_require_ahpra(self):
        Membership.objects.create(
            user=self.user, pharmacy=self.pharmacy, role="PHARMACIST", employment_type="FULL_TIME",
            status=Membership.Status.ACCEPTED, is_active=True,
        )
        self.assertEqual(self.api.get(HUB + "posts/", {"scope": "platform", "platform_hub": "public"}).status_code, 200)
        team_scope = {"scope": "pharmacy", "pharmacy_id": self.pharmacy.pk}
        created = self.api.post(HUB + "posts/", {**team_scope, "body": "Private team update"}, format="json")
        self.assertEqual(created.status_code, 201, created.content)
        self.assertEqual(self.api.get(HUB + "posts/", team_scope).status_code, 200)
        self.assertEqual(self.api.get(HUB + f"posts/{created.json()['id']}/").status_code, 200)
        owner_pin = client_for(self.owner).post(HUB + f"posts/{created.json()['id']}/pin/")
        self.assertEqual(owner_pin.status_code, 200, owner_pin.content)
        self.assert_read_status(403)

    def test_fully_verified_pharmacist_can_read_and_comment(self):
        self.user.is_mobile_verified = True
        self.user.save(update_fields=["is_mobile_verified"])
        self.profile(verified=True)
        self.assert_read_status(200)
        response = self.api.post(HUB + f"posts/{self.post.pk}/comments/", {"body": "Verified discussion"})
        self.assertEqual(response.status_code, 201, response.content)
