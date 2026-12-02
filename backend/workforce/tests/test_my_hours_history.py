"""GM-09 Q9: oldest own rows are reachable without changing dashboard clients."""
from datetime import date, timedelta

from django.test import TestCase

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_staff_member
from workforce.models import Timesheet, TimesheetPeriod


class MyHoursHistoryTests(TestCase):
    endpoint = "/api/v1/workforce/my-hours/"

    @classmethod
    def setUpTestData(cls):
        cls.owner, cls.pharmacy = make_owner_with_pharmacy("Synthetic hours A")
        cls.other_owner, cls.other_pharmacy = make_owner_with_pharmacy("Synthetic hours B")
        cls.worker, cls.membership = make_staff_member(cls.pharmacy, role="ASSISTANT")
        start = date(2021, 1, 2)
        periods = TimesheetPeriod.objects.bulk_create([
            TimesheetPeriod(pharmacy=cls.pharmacy, start_date=start + timedelta(days=7*i),
                            end_date=start + timedelta(days=7*i+6), created_by=cls.owner)
            for i in range(110)
        ])
        # An equal start date at another site must be returned exactly once.
        periods.append(TimesheetPeriod.objects.create(pharmacy=cls.other_pharmacy,
            start_date=periods[60].start_date, end_date=periods[60].end_date,
            created_by=cls.other_owner))
        cls.owned = Timesheet.objects.bulk_create([Timesheet(period=p, user=cls.worker) for p in periods])
        cls.foreign = Timesheet.objects.create(period=periods[-1], user=cls.other_owner)

    def test_follow_every_page_without_losing_legacy_compatibility_or_scope(self):
        http = client_for(self.worker)
        recent = http.get(self.endpoint)
        self.assertEqual(recent.status_code, 200, recent.data)
        self.assertIsInstance(recent.data, list)
        self.assertEqual(len(recent.data), 100)
        cursor, seen = None, []
        for count in (50, 50, 11):
            payload = {"history": "1"}
            if cursor:
                payload["cursor"] = cursor
            response = http.get(self.endpoint, payload)
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual(response["Cache-Control"], "private, no-store")
            self.assertEqual(len(response.data["items"]), count)
            seen.extend(item["id"] for item in response.data["items"])
            cursor = response.data["next_cursor"]
        self.assertIsNone(cursor)
        expected = [r.pk for r in sorted(self.owned, key=lambda r: (r.period.start_date, r.pk), reverse=True)]
        self.assertEqual(seen, expected)
        self.assertNotIn(self.foreign.pk, seen)

    def test_cursor_cannot_cross_actor_or_filter_scope_and_malformed_requests_fail_closed(self):
        http = client_for(self.worker)
        initial = http.get(self.endpoint, {"history": "1", "pharmacy_id": self.pharmacy.pk})
        self.assertEqual(initial.status_code, 200)
        cursor = initial.data["next_cursor"]
        for client, payload in (
            (client_for(self.other_owner), {"pharmacy_id": self.pharmacy.pk, "cursor": cursor}),
            (http, {"pharmacy_id": self.other_pharmacy.pk, "cursor": cursor}),
            (http, {"pharmacy_id": self.pharmacy.pk, "cursor": cursor + "b"}),
            (http, {"pharmacy_id": "not-an-id"}),
        ):
            response = client.get(self.endpoint, {"history": "1", **payload})
            self.assertEqual(response.status_code, 400, response.data)
            self.assertNotIn("items", response.data)
        scoped = http.get(self.endpoint, {"history": "1", "pharmacy_id": self.pharmacy.pk, "cursor": cursor})
        self.assertEqual(scoped.status_code, 200, scoped.data)
        self.assertTrue(all(row["pharmacy"]["id"] == self.pharmacy.pk for row in scoped.data["items"]))
        self.assertEqual(client_for().get(self.endpoint, {"history": "1"}).status_code, 401)

    def test_exact_older_link_is_owned_even_for_manager_accounts(self):
        old = self.owned[0]
        for user, listing, ids in (
            (self.worker, old, [old.pk]), (self.worker, self.foreign, []),
            (self.owner, old, []), (self.other_owner, old, []),
        ):
            response = client_for(user).get(self.endpoint, {"history": "1", "timesheet_id": listing.pk})
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual([item["id"] for item in response.data["items"]], ids)
            self.assertIsNone(response.data["next_cursor"])

    def test_worker_detail_flag_denies_scoped_manager_before_rebuilding_foreign_timesheet(self):
        from unittest.mock import patch
        old = self.owned[0]
        detail = f"/api/v1/workforce/timesheets/{old.pk}/"
        with patch("workforce.views.build_timesheet") as rebuild:
            own = client_for(self.worker).get(detail, {"own_only": 1})
            self.assertEqual(own.status_code, 200, own.data)
            self.assertEqual(own.data["id"], old.pk)
            manager_worker_mode = client_for(self.owner).get(detail, {"own_only": 1})
            self.assertEqual(manager_worker_mode.status_code, 404)
            self.assertEqual(manager_worker_mode.data, client_for(self.owner).get(
                "/api/v1/workforce/timesheets/987654321/", {"own_only": 1}).data)
            rebuild.assert_not_called()
        Timesheet.objects.filter(pk=old.pk).update(needs_rebuild=False)
        legitimate_manager = client_for(self.owner).get(detail)
        self.assertEqual(legitimate_manager.status_code, 200, legitimate_manager.data)
        self.assertEqual(legitimate_manager.data["id"], old.pk)
