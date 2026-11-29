"""Characterization of the Ratings API (/api/v1/ratings/)."""
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.test import TestCase
from django.utils import timezone
from unittest.mock import patch
from shifts.models import ShiftOffer, ShiftSlotAssignment
from ratings.policy import qualifies_public_reliability

from ratings.models import Rating, RatingReport
from client_profile.models import Organization, Pharmacy
from users.models import OrganizationMembership
from client_profile.characterization_support import (
    BASE, client_for, make_assignment, make_owner_with_pharmacy, make_staff_member, make_user,
)

URL = BASE + "ratings/"
O2W, W2P = "OWNER_TO_WORKER", "WORKER_TO_PHARMACY"


class RatingsBase(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy()
        self.worker = make_user("PHARMACIST")
        self.stranger = make_user("PHARMACIST")
        self.assignment = self.make_posted_assignment()

    def make_posted_assignment(self, *, day=None, status=ShiftOffer.Status.ACCEPTED, source='PUBLIC', visibility='PLATFORM'):
        shift, slot, assignment = make_assignment(self.pharmacy, self.owner, self.worker, day=day)
        terms = {'source_visibility': visibility, 'booking_source': source,
                 'booking_site': {'timezone': 'Australia/Brisbane'}}
        offer = ShiftOffer.objects.create(shift=shift, slot=slot, user=self.worker,
                                          status=status, engagement_terms_snapshot=terms)
        ShiftSlotAssignment.objects.filter(pk=assignment.pk).update(
            source_offer=offer, engagement_terms_snapshot=terms, is_rostered=True,
        )
        assignment.refresh_from_db()
        return assignment


class RatingsAuthTests(RatingsBase):
    def test_requires_authentication(self):
        c = client_for()
        self.assertIn(c.get(URL + "summary/?target_type=worker&target_id=1").status_code, (401, 403))
        self.assertIn(c.post(URL, {}, format="json").status_code, (401, 403))
        self.assertIn(c.get(URL + "pending/").status_code, (401, 403))


class RatingsCreateTests(RatingsBase):
    def test_future_assignment_does_not_allow_either_rating_direction(self):
        ShiftSlotAssignment.objects.all().delete()
        self.make_posted_assignment(day=timezone.localdate() + timedelta(days=7))
        for user, payload in (
            (self.owner, {"direction": O2W, "ratee_user": self.worker.id}),
            (self.worker, {"direction": W2P, "ratee_pharmacy": self.pharmacy.id}),
        ):
            with self.subTest(direction=payload["direction"]):
                response = client_for(user).post(URL, {**payload, "stars": 5}, format="json")
                self.assertEqual(response.status_code, 403)
        self.assertFalse(Rating.objects.exists())

    def test_staff_unknown_and_unpaid_assignments_do_not_qualify(self):
        self.assignment.delete()
        self.make_posted_assignment(source='STAFF', visibility='FULL_PART_TIME')
        self.make_posted_assignment(status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        make_assignment(self.pharmacy, self.owner, self.worker)
        for user, payload in (
            (self.owner, {"direction": O2W, "ratee_user": self.worker.id}),
            (self.worker, {"direction": W2P, "ratee_pharmacy": self.pharmacy.id}),
        ):
            self.assertEqual(client_for(user).post(URL, {**payload, "stars": 5}, format="json").status_code, 403)
            self.assertEqual(client_for(user).get(URL + "pending/").json(),
                             {"workers_to_rate": [], "pharmacies_to_rate": []})

    def test_same_day_overnight_booking_uses_frozen_local_end(self):
        self.assignment.delete()
        zone = ZoneInfo('Australia/Brisbane')
        day = datetime(2026, 11, 25, tzinfo=zone).date()
        assignment = self.make_posted_assignment(day=day)
        assignment.slot.start_time = time(22)
        assignment.slot.end_time = time(6)
        assignment.slot.save(update_fields=['start_time', 'end_time'])
        payload = {"direction": W2P, "ratee_pharmacy": self.pharmacy.id, "stars": 5}
        with patch('ratings.policy.timezone.now', return_value=datetime(2026, 11, 26, 5, 59, tzinfo=zone)):
            self.assertEqual(client_for(self.worker).post(URL, payload, format="json").status_code, 403)
        with patch('ratings.policy.timezone.now', return_value=datetime(2026, 11, 26, 6, 0, tzinfo=zone)):
            self.assertEqual(client_for(self.worker).post(URL, payload, format="json").status_code, 201)

    def test_public_reliability_uses_frozen_visibility_not_membership(self):
        self.assertTrue(qualifies_public_reliability({'source_visibility': 'PLATFORM', 'booking_source': 'FAVOURITE'}))
        self.assertFalse(qualifies_public_reliability({'source_visibility': 'LOCUM_CASUAL', 'booking_source': 'PUBLIC'}))
        self.assertFalse(qualifies_public_reliability({'source_visibility': 'PLATFORM', 'booking_source': 'STAFF'}))
        self.assertFalse(qualifies_public_reliability({'booking_source': 'PUBLIC'}))

    def test_owner_rates_worker_who_worked_at_their_pharmacy(self):
        res = client_for(self.owner).post(
            URL, {"direction": O2W, "ratee_user": self.worker.id, "stars": 4, "comment": "good"}, format="json")
        self.assertEqual(res.status_code, 201)
        body = res.json()
        self.assertEqual(
            set(body),
            {"id", "direction", "stars", "comment", "rater_user_id", "ratee_user_id", "created_at", "updated_at"})
        # ratee_pharmacy_id is absent (not null) for worker ratings: DRF skips a dotted source whose value is None.
        self.assertEqual((body["stars"], body["ratee_user_id"], body["rater_user_id"]), (4, self.worker.id, self.owner.id))

    def test_rating_again_updates_in_place_with_200(self):
        c = client_for(self.owner)
        c.post(URL, {"direction": O2W, "ratee_user": self.worker.id, "stars": 4}, format="json")
        res = c.post(URL, {"direction": O2W, "ratee_user": self.worker.id, "stars": 2, "comment": "changed"}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(Rating.objects.count(), 1)
        self.assertEqual(Rating.objects.get().stars, 2)

    def test_owner_cannot_rate_worker_without_relationship(self):
        res = client_for(self.owner).post(
            URL, {"direction": O2W, "ratee_user": self.stranger.id, "stars": 5}, format="json")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(Rating.objects.count(), 0)

    def test_worker_rates_pharmacy_they_worked_at(self):
        res = client_for(self.worker).post(
            URL, {"direction": W2P, "ratee_pharmacy": self.pharmacy.id, "stars": 5}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()["ratee_pharmacy_id"], self.pharmacy.id)
        self.assertNotIn("ratee_user_id", res.json())

    def test_stranger_cannot_rate_pharmacy(self):
        res = client_for(self.stranger).post(
            URL, {"direction": W2P, "ratee_pharmacy": self.pharmacy.id, "stars": 5}, format="json")
        self.assertEqual(res.status_code, 403)

    def test_validation_rejects_bad_stars_and_wrong_target_shape(self):
        c = client_for(self.owner)
        self.assertEqual(c.post(URL, {"direction": O2W, "ratee_user": self.worker.id, "stars": 6}, format="json").status_code, 400)
        self.assertEqual(c.post(URL, {"direction": O2W, "ratee_pharmacy": self.pharmacy.id, "stars": 3}, format="json").status_code, 400)


class RatingsReadTests(RatingsBase):
    def setUp(self):
        super().setUp()
        client_for(self.owner).post(URL, {"direction": O2W, "ratee_user": self.worker.id, "stars": 4}, format="json")
        client_for(self.worker).post(URL, {"direction": W2P, "ratee_pharmacy": self.pharmacy.id, "stars": 2}, format="json")

    def test_list_requires_target_params(self):
        self.assertEqual(client_for(self.owner).get(URL).status_code, 400)

    def test_list_by_worker_and_pharmacy(self):
        c = client_for(self.stranger)
        for q, expected in ((f"target_type=worker&target_id={self.worker.id}", 4), (f"target_type=pharmacy&target_id={self.pharmacy.id}", 2)):
            body = c.get(URL + "?" + q).json()
            rows = body["results"] if isinstance(body, dict) else body
            self.assertEqual([r["stars"] for r in rows], [expected], q)

    def test_summary_aggregate_and_validation(self):
        c = client_for(self.stranger)
        body = c.get(URL + f"summary/?target_type=worker&target_id={self.worker.id}").json()
        self.assertEqual((body["average"], body["count"]), (4.0, 1))
        self.assertEqual(c.get(URL + "summary/?target_type=nope&target_id=1").status_code, 400)
        self.assertEqual(c.get(URL + "summary/").status_code, 400)

    def test_mine_requires_params(self):
        self.assertEqual(client_for(self.owner).get(URL + "mine/").status_code, 400)


class PendingRatingsTests(RatingsBase):
    """GET ratings/pending/: whom the user can still rate (workers they managed, pharmacies they worked at)."""

    def test_pending_lists_who_each_side_can_still_rate(self):
        pending = lambda user: client_for(user).get(URL + "pending/").json()  # noqa: E731
        self.assertEqual(pending(self.owner), {"workers_to_rate": [self.worker.id], "pharmacies_to_rate": []})
        self.assertEqual(pending(self.worker), {"workers_to_rate": [], "pharmacies_to_rate": [self.pharmacy.id]})
        self.assertEqual(pending(self.stranger), {"workers_to_rate": [], "pharmacies_to_rate": []})

    def test_pending_drops_who_was_already_rated(self):
        client_for(self.owner).post(URL, {"direction": O2W, "ratee_user": self.worker.id, "stars": 4}, format="json")
        client_for(self.worker).post(URL, {"direction": W2P, "ratee_pharmacy": self.pharmacy.id, "stars": 2}, format="json")
        self.assertEqual(client_for(self.owner).get(URL + "pending/").json()["workers_to_rate"], [])
        self.assertEqual(client_for(self.worker).get(URL + "pending/").json()["pharmacies_to_rate"], [])

    def test_pending_counts_the_org_admin_of_the_pharmacy_organization_only(self):
        org = Organization.objects.create(name="Rating Group")
        Pharmacy.objects.filter(pk=self.pharmacy.pk).update(organization=org)
        admin, region_admin = make_user("ORG_STAFF"), make_user("ORG_STAFF")
        OrganizationMembership.objects.create(user=admin, organization=org, role="ORG_ADMIN")
        OrganizationMembership.objects.create(user=region_admin, organization=org, role="REGION_ADMIN")
        self.assertEqual(client_for(admin).get(URL + "pending/").json()["workers_to_rate"], [self.worker.id])
        self.assertEqual(client_for(region_admin).get(URL + "pending/").json()["workers_to_rate"], [])


class RatingReportTests(RatingsBase):
    def setUp(self):
        super().setUp()
        client_for(self.owner).post(URL, {"direction": O2W, "ratee_user": self.worker.id, "stars": 1}, format="json")
        self.rating = Rating.objects.get()

    def test_only_ratee_can_report(self):
        res = client_for(self.stranger).post(URL + f"{self.rating.id}/report/", {"reason": "a long enough reason"}, format="json")
        self.assertEqual(res.status_code, 403)

    def test_reason_length_rules(self):
        c = client_for(self.worker)
        self.assertEqual(c.post(URL + f"{self.rating.id}/report/", {"reason": "short"}, format="json").status_code, 400)
        self.assertEqual(c.post(URL + f"{self.rating.id}/report/", {"reason": "x" * 2001}, format="json").status_code, 400)

    def test_report_is_created_then_updated_not_duplicated(self):
        c = client_for(self.worker)
        first = c.post(URL + f"{self.rating.id}/report/", {"reason": "this is unfair feedback"}, format="json")
        self.assertEqual(first.status_code, 201)
        self.assertTrue(first.json()["created"])
        self.assertEqual(first.json()["reference"], f"RAT-{first.json()['id']:06d}")
        second = c.post(URL + f"{self.rating.id}/report/", {"reason": "this is still unfair feedback"}, format="json")
        self.assertEqual(second.status_code, 200)
        self.assertFalse(second.json()["created"])
        self.assertEqual(RatingReport.objects.count(), 1)
        self.assertEqual(RatingReport.objects.get().reason, "this is still unfair feedback")


class RepeatWorkFeedbackTests(RatingsBase):
    def test_repeat_answers_are_private_idempotent_and_not_new_stars(self):
        c = client_for(self.owner)
        target = {"target_type": "worker", "target_id": self.worker.id}
        url = URL + "work-again/"
        self.assertEqual(c.get(url, target).json(), {"mode": "initial"})
        first = {"direction": O2W, "ratee_user": self.worker.id, "stars": 4}
        self.assertEqual(c.post(URL, first, format="json").status_code, 201)
        self.assertEqual(c.get(url, target).json(), {"mode": "complete"})
        repeat = self.make_posted_assignment(day=timezone.localdate() - timedelta(days=1))
        # Ensure chronological first and repeat are unambiguous even if fixtures share a date.
        prompt = c.get(url, target).json()
        self.assertEqual(prompt["mode"], "followup")
        self.assertEqual(c.post(URL, {**first, "stars": 2}, format="json").status_code, 409)
        response = {**target, "assignment_id": prompt["assignment_id"], "would_work_again": True}
        self.assertEqual(c.post(url, response, format="json").status_code, 201)
        self.assertEqual(c.post(url, response, format="json").status_code, 200)
        self.assertEqual(c.post(url, {**response, "would_work_again": False}, format="json").status_code, 409)
        self.assertEqual(Rating.objects.get().stars, 4)
        self.assertEqual(c.get(url, target).json(), {"mode": "complete"})
        self.assertEqual(client_for(self.stranger).get(url, target).status_code, 403)
        self.assertEqual(client_for(self.stranger).post(url, response, format="json").status_code, 403)
        totals = client_for(self.stranger).get(URL + "summary/", target).json()
        self.assertEqual((totals["count"], totals["would_work_again_yes"], totals["would_work_again_no"]), (1, 1, 0))

    def test_unpaid_and_internal_repeat_do_not_create_question(self):
        c = client_for(self.worker)
        target = {"target_type": "pharmacy", "target_id": self.pharmacy.id}
        self.assertEqual(c.post(URL, {"direction": W2P, "ratee_pharmacy": self.pharmacy.id, "stars": 5}, format="json").status_code, 201)
        self.make_posted_assignment(status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.make_posted_assignment(source="STAFF", visibility="FULL_PART_TIME")
        self.assertEqual(c.get(URL + "work-again/", target).json(), {"mode": "complete"})
