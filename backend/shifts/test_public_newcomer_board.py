"""Public newcomer browsing keeps role filters and excludes internal roster containers."""
from datetime import date, time, timedelta
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from organizations.proprietor_test_support import verified_publication_proprietor
from onboarding.models import ExplorerOnboarding
from shifts.models import Shift, ShiftInterest, ShiftSlot


class PublicNewcomerBoardTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy("Public newcomer board")
        verified_publication_proprietor(self.pharmacy, self.owner)
        self.explorer = make_user("EXPLORER")
        ExplorerOnboarding.objects.create(user=self.explorer, verified=True)
        self.newcomer = self.shift("EXPLORER")
        self.pharmacist = self.shift("PHARMACIST")
        self.slotless = self.shift("EXPLORER", slotless=True)
        self.roster = self.shift("EXPLORER", roster=True)
        self.roster_slotless = self.shift("EXPLORER", roster=True, slotless=True)

    def shift(self, role, *, roster=False, slotless=False, **kwargs):
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            role_needed=role, visibility="PLATFORM", is_roster_container=roster,
            employment_type="FULL_TIME" if slotless else "LOCUM",
            rate_type="FLEXIBLE" if role == "PHARMACIST" else None,
            **({"min_hourly_rate": "25.00", "max_hourly_rate": "30.00"} if slotless and not roster else {}), **kwargs)
        if not slotless:
            ShiftSlot.objects.create(shift=shift, date=date.today() + timedelta(days=30),
                start_time=time(9), end_time=time(17), rate="80.00")
        return shift

    def board(self, actor=None, **params):
        response = client_for(actor).get("/api/v1/public-job-board/", params)
        self.assertEqual(response.status_code, 200, getattr(response, "data", None))
        return response.data

    def test_public_browsing_includes_ordinary_roles_and_excludes_both_roster_shapes(self):
        data = self.board()
        self.assertEqual(data["count"], 3)
        self.assertEqual({row["id"] for row in data["results"]}, {self.newcomer.pk, self.pharmacist.pk, self.slotless.pk})

    def test_explicit_newcomer_filter_uses_explorer_code_and_preserves_slotless_advert(self):
        data = self.board(roles=["EXPLORER"])
        self.assertEqual(data["count"], 2)
        self.assertEqual({row["id"] for row in data["results"]}, {self.newcomer.pk, self.slotless.pk})
        self.assertTrue(all(row["role_needed"] == "EXPLORER" for row in data["results"]))

    def test_repeated_role_filters_are_a_union_and_unknown_role_does_not_expand_results(self):
        self.assertEqual(self.board(roles=["EXPLORER", "PHARMACIST"])["count"], 3)
        self.assertEqual(self.board(roles=["NEW_TO_PHARMACY"])["count"], 0)
        self.assertEqual(self.board(roles=["UNKNOWN_ROLE"])["count"], 0)

    def test_signed_in_explorer_can_browse_clinical_roles_without_application_permission(self):
        data = self.board(self.explorer, roles=["PHARMACIST"])
        self.assertEqual([row["id"] for row in data["results"]], [self.pharmacist.pk])
        self.assertIs(data["results"][0]["can_apply"], False)

    def test_no_actor_can_turn_internal_roster_rows_into_public_adverts(self):
        for actor in [None, self.explorer, self.owner]:
            with self.subTest(actor=getattr(actor, "role", "anonymous")):
                ids = {row["id"] for row in self.board(actor)["results"]}
                self.assertNotIn(self.roster.pk, ids)
                self.assertNotIn(self.roster_slotless.pk, ids)

    def test_hidden_withdrawn_dedicated_and_private_posts_remain_excluded(self):
        hidden = self.shift("EXPLORER", public_hidden_at=timezone.now())
        withdrawn = self.shift("EXPLORER", withdrawn_at=timezone.now())
        dedicated = self.shift("EXPLORER", dedicated_user=self.explorer)
        private = self.shift("EXPLORER")
        Shift.objects.filter(pk=private.pk).update(visibility="FULL_PART_TIME")
        ids = {row["id"] for row in self.board(roles=["EXPLORER"])["results"]}
        self.assertTrue({hidden.pk, withdrawn.pk, dedicated.pk, private.pk}.isdisjoint(ids))
        self.assertIn(self.newcomer.pk, ids)

    @patch("shifts.interest.async_task")
    @patch("shifts.interest.notify_shift_managers")
    def test_verified_explorer_can_apply_only_for_the_permitted_newcomer_role(self, _notify, _task):
        client = client_for(self.explorer)
        allowed = client.post(f"/api/v1/public-shifts/{self.newcomer.pk}/express_interest/", {}, format="json")
        self.assertEqual(allowed.status_code, 201, getattr(allowed, "data", None))
        self.assertTrue(ShiftInterest.objects.filter(shift=self.newcomer, user=self.explorer).exists())
        denied = client.post(f"/api/v1/public-shifts/{self.pharmacist.pk}/express_interest/", {}, format="json")
        self.assertIn(denied.status_code, (403, 404))
        self.assertFalse(ShiftInterest.objects.filter(shift=self.pharmacist, user=self.explorer).exists())
