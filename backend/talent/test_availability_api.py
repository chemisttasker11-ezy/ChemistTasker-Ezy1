"""Characterization of the availability API (/api/v1/user-availability/)."""
from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from talent.models import UserAvailability
from client_profile.characterization_support import BASE, client_for, make_user

URL = BASE + "user-availability/"
FIELDS = {"id", "date", "start_time", "end_time", "is_all_day", "is_unavailable", "is_recurring", "recurring_days",
          "recurring_end_date", "notify_new_shifts", "notes", "updated_at"}


class AvailabilityTests(TestCase):
    def setUp(self):
        self.user = make_user("PHARMACIST")
        self.other = make_user("PHARMACIST")
        self.payload = {"date": str(timezone.localdate() + timedelta(days=7)),
                        "start_time": "09:00:00", "end_time": "17:00:00", "notes": "free"}

    def test_requires_authentication(self):
        self.assertIn(client_for().get(URL).status_code, (401, 403))
        self.assertIn(client_for().post(URL, self.payload, format="json").status_code, (401, 403))

    def test_create_binds_to_request_user_and_returns_exact_fields(self):
        res = client_for(self.user).post(URL, self.payload, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(set(res.json()), FIELDS)
        row = UserAvailability.objects.get()
        self.assertEqual(row.user, self.user)
        self.assertFalse(res.data['is_unavailable'])
        # This is the canonical version required by offline update/delete replay.
        version = parse_datetime(res.json()["updated_at"])
        self.assertIsNotNone(version)
        self.assertTrue(timezone.is_aware(version))
        self.assertEqual(version, row.updated_at)

    def test_updated_at_version_is_generated_by_server_for_create_and_update(self):
        client = client_for(self.user)
        forged = "2000-01-01T00:00:00Z"
        created = client.post(URL, {**self.payload, "updated_at": forged}, format="json")
        self.assertEqual(created.status_code, 201, created.data)
        row = UserAvailability.objects.get()
        self.assertNotEqual(parse_datetime(created.data["updated_at"]), parse_datetime(forged))
        self.assertEqual(parse_datetime(created.data["updated_at"]), row.updated_at)
        changed = client.patch(f"{URL}{row.pk}/", {"notes": "Reviewed", "updated_at": forged}, format="json")
        self.assertEqual(changed.status_code, 200, changed.data)
        self.assertEqual(set(changed.data), FIELDS)
        row.refresh_from_db()
        self.assertEqual(parse_datetime(changed.data["updated_at"]), row.updated_at)
        self.assertNotEqual(parse_datetime(changed.data["updated_at"]), parse_datetime(forged))

    def test_user_cannot_set_another_user_via_payload(self):
        client_for(self.user).post(URL, {**self.payload, "user": self.other.id}, format="json")
        self.assertEqual(UserAvailability.objects.get().user, self.user)

    def test_list_is_scoped_to_own_rows(self):
        client_for(self.user).post(URL, self.payload, format="json")
        client_for(self.other).post(URL, {**self.payload, "notes": "theirs"}, format="json")
        body = client_for(self.user).get(URL).json()
        rows = body["results"] if isinstance(body, dict) else body
        self.assertEqual([r["notes"] for r in rows], ["free"])

    def test_other_users_row_is_404_for_read_update_delete(self):
        client_for(self.other).post(URL, self.payload, format="json")
        pk = UserAvailability.objects.get().pk
        c = client_for(self.user)
        self.assertEqual(c.get(f"{URL}{pk}/").status_code, 404)
        self.assertEqual(c.patch(f"{URL}{pk}/", {"notes": "x"}, format="json").status_code, 404)
        self.assertEqual(c.delete(f"{URL}{pk}/").status_code, 404)
        self.assertEqual(UserAvailability.objects.count(), 1)

    def test_owner_can_update_and_delete(self):
        c = client_for(self.user)
        pk = c.post(URL, self.payload, format="json").json()["id"]
        self.assertEqual(c.patch(f"{URL}{pk}/", {"notes": "changed"}, format="json").json()["notes"], "changed")
        self.assertEqual(c.delete(f"{URL}{pk}/").status_code, 204)
        self.assertEqual(UserAvailability.objects.count(), 0)

    def test_missing_required_fields_is_400(self):
        self.assertEqual(client_for(self.user).post(URL, {"notes": "x"}, format="json").status_code, 400)
