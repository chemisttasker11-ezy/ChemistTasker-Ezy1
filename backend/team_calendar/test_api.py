"""Characterization of calendar events, work notes and the feed
(/calendar-events/, /work-notes/, /calendar-feed/). Fixed dates only: no test depends on today."""
from datetime import date, timedelta

from django.test import TestCase

from organizations.models import Organization
from team_calendar.models import CalendarEvent, WorkNote, WorkNoteAssignee, WorkNoteCompletion
from client_profile.characterization_support import (
    BASE, client_for, make_owner_with_pharmacy, make_staff_member, make_user,
)

EVENTS = BASE + "calendar-events/"
NOTES = BASE + "work-notes/"
FEED = BASE + "calendar-feed/"


class CalendarBase(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy()
        self.staff, self.staff_membership = make_staff_member(self.pharmacy)
        self.stranger = make_user("PHARMACIST")

    def event(self, **kw):
        data = dict(pharmacy=self.pharmacy, title="Stocktake", date=date(2026, 3, 10), created_by=self.owner)
        data.update(kw)
        return CalendarEvent.objects.create(**data)

    @staticmethod
    def rows(res):
        body = res.json()
        return body["results"] if isinstance(body, dict) and "results" in body else body


class BirthdayTaskPrivacyTests(CalendarBase):
    def test_leap_day_birthday_keeps_the_pharmacy_batch_intact(self):
        from onboarding.models import OtherStaffOnboarding
        from team_calendar.tasks import generate_birthday_events_for_pharmacy

        leap_staff, leap_membership = make_staff_member(self.pharmacy)
        OtherStaffOnboarding.objects.filter(user=leap_staff).update(date_of_birth=date(1992, 2, 29))
        OtherStaffOnboarding.objects.filter(user=self.staff).update(date_of_birth=date(1991, 3, 1))

        for year, february_day in ((2026, 28), (2028, 29)):
            with self.subTest(year=year):
                target = date(year, 2, 27)
                self.assertEqual(generate_birthday_events_for_pharmacy(self.pharmacy.pk, target), 2)
                self.assertSetEqual(
                    set(CalendarEvent.objects.filter(date__year=year).values_list('source_membership_id', 'date')),
                    {(leap_membership.pk, date(year, 2, february_day)),
                     (self.staff_membership.pk, date(year, 3, 1))},
                )

    def test_generated_birthday_is_idempotent_without_private_calendar_data_in_logs(self):
        from onboarding.models import OtherStaffOnboarding
        from team_calendar.models import CalendarChange
        from team_calendar.tasks import generate_birthday_events_for_pharmacy

        birthday = date(1991, 3, 10)
        target = date(2026, 3, 1)
        OtherStaffOnboarding.objects.filter(user=self.staff).update(date_of_birth=birthday)
        with self.assertLogs("team_calendar.tasks", level="INFO") as captured:
            self.assertEqual(generate_birthday_events_for_pharmacy(self.pharmacy.pk, target), 1)
            self.assertEqual(generate_birthday_events_for_pharmacy(self.pharmacy.pk, target), 0)

        event = CalendarEvent.objects.get(source=CalendarEvent.Source.BIRTHDAY)
        self.assertEqual(event.source_membership_id, self.staff_membership.pk)
        self.assertEqual(event.date, birthday.replace(year=target.year))
        self.assertEqual(event.title, f"Birthday: {self.staff.get_full_name()}")
        self.assertEqual(CalendarChange.objects.count(), 1)
        self.assertEqual(len(captured.records), 1)
        rendered = "\n".join(captured.output)
        for private_value in (
            event.date.isoformat(), birthday.isoformat(), self.staff.get_full_name(),
            self.staff.email, f"membership {self.staff_membership.pk}",
        ):
            self.assertNotIn(private_value, rendered)
        self.assertIn(f"event_id={event.pk}", rendered)


class CalendarAuthTests(CalendarBase):
    def test_work_note_create_refuses_foreign_pharmacy_but_accepts_own(self):
        _, foreign = make_owner_with_pharmacy("Foreign notes")
        payload = {"title": "Private note", "date": "2026-03-11"}
        response = client_for(self.staff).post(NOTES, {**payload, "pharmacy": foreign.pk}, format="json")
        self.assertEqual(response.status_code, 403)
        self.assertFalse(WorkNote.objects.exists())
        response = client_for(self.staff).post(NOTES, {**payload, "pharmacy": self.pharmacy.pk}, format="json")
        self.assertEqual(response.status_code, 201, response.data)

    def test_all_three_endpoints_require_authentication(self):
        c = client_for()
        for url in (EVENTS, NOTES, FEED):
            self.assertIn(c.get(url).status_code, (401, 403), url)


class CalendarEventTests(CalendarBase):
    PAYLOAD = {"title": "Team meeting", "date": "2026-03-11"}

    def test_org_only_create_requires_org_admin_not_just_staff_visibility(self):
        from users.models import OrganizationMembership
        org = Organization.objects.create(name="Calendar org", slug="calendar-org-create")
        self.pharmacy.organization = org
        self.pharmacy.save(update_fields=["organization"])
        payload = {**self.PAYLOAD, "organization": org.pk}
        response = client_for(self.staff).post(EVENTS, payload, format="json")
        self.assertEqual(response.status_code, 403)
        self.assertFalse(CalendarEvent.objects.exists())
        OrganizationMembership.objects.create(user=self.stranger, organization=org, role="ORG_ADMIN")
        response = client_for(self.stranger).post(EVENTS, payload, format="json")
        self.assertEqual(response.status_code, 201, response.data)


    def test_create_refuses_mismatched_organization(self):
        foreign = Organization.objects.create(name="Foreign", slug="foreign-calendar")
        res = client_for(self.owner).post(
            EVENTS, {**self.PAYLOAD, "pharmacy": self.pharmacy.id, "organization": foreign.id}, format="json")
        self.assertEqual(res.status_code, 403)
        self.assertFalse(CalendarEvent.objects.exists())

    def test_create_accepts_matching_organization_or_pharmacy_only(self):
        org = Organization.objects.create(name="Managed", slug="managed-calendar")
        self.pharmacy.organization = org
        self.pharmacy.save(update_fields=["organization"])
        for scope in ({"pharmacy": self.pharmacy.id}, {"pharmacy": self.pharmacy.id, "organization": org.id}):
            with self.subTest(scope=scope):
                res = client_for(self.owner).post(EVENTS, {**self.PAYLOAD, **scope}, format="json")
                self.assertEqual(res.status_code, 201)
        self.assertEqual(CalendarEvent.objects.count(), 2)

    def test_owner_creates_manual_event_stamped_with_creator(self):
        res = client_for(self.owner).post(EVENTS, {**self.PAYLOAD, "pharmacy": self.pharmacy.id}, format="json")
        self.assertEqual(res.status_code, 201)
        evt = CalendarEvent.objects.get()
        self.assertEqual((evt.created_by, evt.source), (self.owner, "manual"))
        self.assertFalse(res.json()["is_read_only"])

    def test_client_cannot_choose_source(self):
        client_for(self.owner).post(
            EVENTS, {**self.PAYLOAD, "pharmacy": self.pharmacy.id, "source": "birthday"}, format="json")
        self.assertEqual(CalendarEvent.objects.get().source, "manual")

    def test_ordinary_staff_member_cannot_create(self):
        res = client_for(self.staff).post(EVENTS, {**self.PAYLOAD, "pharmacy": self.pharmacy.id}, format="json")
        self.assertEqual(res.status_code, 403)

    def test_create_needs_pharmacy_or_organization(self):
        res = client_for(self.owner).post(EVENTS, self.PAYLOAD, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("pharmacy", res.json())

    def test_list_scoping(self):
        self.event()
        self.assertEqual(len(self.rows(client_for(self.owner).get(EVENTS))), 1)
        self.assertEqual(len(self.rows(client_for(self.staff).get(EVENTS))), 1)
        self.assertEqual(self.rows(client_for(self.stranger).get(EVENTS)), [])
        self.assertEqual(
            self.rows(client_for(self.stranger).get(EVENTS + f"?pharmacy_id={self.pharmacy.id}")), [])

    def test_birthdays_hidden_from_non_managers_when_filtering_by_pharmacy(self):
        self.event(title="bday", source="birthday")
        self.event(title="manual")
        q = f"?pharmacy_id={self.pharmacy.id}"
        self.assertEqual(sorted(r["title"] for r in self.rows(client_for(self.owner).get(EVENTS + q))), ["bday", "manual"])
        self.assertEqual([r["title"] for r in self.rows(client_for(self.staff).get(EVENTS + q))], ["manual"])

    def test_date_and_source_filters(self):
        self.event(title="mar", date=date(2026, 3, 10))
        self.event(title="apr", date=date(2026, 4, 10))
        got = self.rows(client_for(self.owner).get(EVENTS + "?date_from=2026-04-01&date_to=2026-04-30"))
        self.assertEqual([r["title"] for r in got], ["apr"])

    def test_auto_generated_events_cannot_be_edited_or_deleted(self):
        evt = self.event(source="birthday")
        c = client_for(self.owner)
        self.assertEqual(c.patch(f"{EVENTS}{evt.id}/", {"title": "x"}, format="json").status_code, 403)
        self.assertEqual(c.delete(f"{EVENTS}{evt.id}/").status_code, 403)
        self.assertTrue(CalendarEvent.objects.filter(pk=evt.pk).exists())

    def test_manual_event_update_and_delete_by_manager_only(self):
        evt = self.event()
        self.assertEqual(client_for(self.staff).patch(f"{EVENTS}{evt.id}/", {"title": "x"}, format="json").status_code, 403)
        self.assertEqual(client_for(self.staff).delete(f"{EVENTS}{evt.id}/").status_code, 403)
        self.assertEqual(client_for(self.owner).patch(f"{EVENTS}{evt.id}/", {"title": "new"}, format="json").status_code, 200)
        self.assertEqual(client_for(self.owner).delete(f"{EVENTS}{evt.id}/").status_code, 204)


class WorkNoteTests(CalendarBase):
    PAYLOAD = {"title": "Restock fridge", "date": "2026-03-12"}

    def note(self, **kw):
        data = dict(pharmacy=self.pharmacy, title="n", date=date(2026, 3, 12), created_by=self.owner)
        data.update(kw)
        return WorkNote.objects.create(**data)

    def test_any_active_member_can_create_a_note_but_not_a_stranger(self):
        ok = client_for(self.staff).post(NOTES, {**self.PAYLOAD, "pharmacy": self.pharmacy.id}, format="json")
        self.assertEqual(ok.status_code, 201)
        self.assertEqual(WorkNote.objects.get().created_by, self.staff)
        no = client_for(self.stranger).post(NOTES, {**self.PAYLOAD, "pharmacy": self.pharmacy.id}, format="json")
        self.assertEqual(no.status_code, 403)

    def test_create_requires_pharmacy(self):
        res = client_for(self.owner).post(NOTES, self.PAYLOAD, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("pharmacy", res.json())

    def test_assignees_must_belong_to_the_pharmacy(self):
        other_owner, other_pharmacy = make_owner_with_pharmacy("Other")
        _, foreign = make_staff_member(other_pharmacy)
        res = client_for(self.owner).post(
            NOTES, {**self.PAYLOAD, "pharmacy": self.pharmacy.id, "assignee_membership_ids": [foreign.id]}, format="json")
        self.assertEqual(res.status_code, 400)
        ok = client_for(self.owner).post(
            NOTES, {**self.PAYLOAD, "pharmacy": self.pharmacy.id, "assignee_membership_ids": [self.staff_membership.id]},
            format="json")
        self.assertEqual(ok.status_code, 201)
        self.assertEqual(WorkNoteAssignee.objects.get().membership, self.staff_membership)

    def test_list_scoping_and_assigned_to_me_filter(self):
        mine = self.note(title="mine")
        WorkNoteAssignee.objects.create(work_note=mine, membership=self.staff_membership)
        self.note(title="general", is_general=True)
        self.note(title="not mine")
        self.assertEqual(len(self.rows(client_for(self.staff).get(NOTES))), 3)
        got = self.rows(client_for(self.staff).get(NOTES + "?assigned_to_me=true"))
        self.assertEqual(sorted(r["title"] for r in got), ["general", "mine"])
        self.assertEqual(self.rows(client_for(self.stranger).get(NOTES)), [])

    def test_mark_done_rules(self):
        unassigned = self.note(title="unassigned")
        general = self.note(title="general", is_general=True)
        assigned = self.note(title="assigned")
        WorkNoteAssignee.objects.create(work_note=assigned, membership=self.staff_membership)
        c = client_for(self.staff)
        self.assertEqual(c.post(f"{NOTES}{unassigned.id}/mark_done/").status_code, 403)
        self.assertEqual(c.post(f"{NOTES}{general.id}/mark_done/").status_code, 200)
        self.assertEqual(c.post(f"{NOTES}{assigned.id}/mark_done/").status_code, 200)
        self.assertEqual(WorkNoteCompletion.objects.count(), 2)
        # the pharmacy owner can manage the calendar but has no Membership row, so marking is still refused
        self.assertEqual(client_for(self.owner).post(f"{NOTES}{unassigned.id}/mark_done/").status_code, 403)

    def test_mark_done_needs_active_membership(self):
        n = self.note(is_general=True)
        self.assertEqual(client_for(self.stranger).post(f"{NOTES}{n.id}/mark_done/").status_code, 404)

    def test_mark_done_is_per_occurrence_and_mark_open_reverses_it(self):
        n = self.note(is_general=True, recurrence={"freq": "DAILY"})
        c = client_for(self.staff)
        c.post(f"{NOTES}{n.id}/mark_done/", {"occurrence_date": "2026-03-14"}, format="json")
        c.post(f"{NOTES}{n.id}/mark_done/", {"occurrence_date": "2026-03-14"}, format="json")
        self.assertEqual(WorkNoteCompletion.objects.get().occurrence_date, date(2026, 3, 14))
        c.post(f"{NOTES}{n.id}/mark_open/", {"occurrence_date": "2026-03-14"}, format="json")
        self.assertEqual(WorkNoteCompletion.objects.count(), 0)

    def test_bad_occurrence_date_is_400(self):
        n = self.note(is_general=True)
        res = client_for(self.staff).post(f"{NOTES}{n.id}/mark_done/", {"occurrence_date": "13/03/2026"}, format="json")
        self.assertEqual(res.status_code, 400)


class CalendarFeedTests(CalendarBase):
    def test_feed_shape_and_default_scope(self):
        CalendarEvent.objects.create(pharmacy=self.pharmacy, title="e", date=date(2026, 3, 10))
        WorkNote.objects.create(pharmacy=self.pharmacy, title="n", date=date(2026, 3, 10), is_general=True)
        res = client_for(self.owner).get(FEED + "?date_from=2026-03-01&date_to=2026-03-31")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(set(body), {"events", "work_notes", "date_from", "date_to", "pharmacy_id", "organization_id"})
        self.assertEqual((len(body["events"]), len(body["work_notes"])), (1, 1))
        self.assertEqual((body["date_from"], body["date_to"]), ("2026-03-01", "2026-03-31"))
        self.assertIs(body["events"][0]["is_occurrence"], False)

    def test_feed_outside_range_is_empty(self):
        CalendarEvent.objects.create(pharmacy=self.pharmacy, title="e", date=date(2026, 3, 10))
        body = client_for(self.owner).get(FEED + "?date_from=2026-05-01&date_to=2026-05-31").json()
        self.assertEqual(body["events"], [])

    def test_inaccessible_pharmacy_is_403_with_error_body(self):
        res = client_for(self.stranger).get(FEED + f"?pharmacy_id={self.pharmacy.id}")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.json(), {"error": "Access denied"})

    def test_recurring_event_expands_into_occurrences_with_composite_ids(self):
        evt = CalendarEvent.objects.create(
            pharmacy=self.pharmacy, title="daily", date=date(2026, 3, 10),
            recurrence={"freq": "DAILY", "interval": 1, "until_date": "2026-03-12"})
        body = client_for(self.owner).get(FEED + "?date_from=2026-03-01&date_to=2026-03-31").json()
        ids = [e["id"] for e in body["events"]]
        self.assertEqual(ids, [f"{evt.id}-2026-03-10", f"{evt.id}-2026-03-11", f"{evt.id}-2026-03-12"])
        self.assertTrue(all(e["is_occurrence"] and e["series_id"] == evt.id for e in body["events"]))

    def test_work_note_status_in_feed_reflects_callers_own_completion(self):
        note = WorkNote.objects.create(pharmacy=self.pharmacy, title="n", date=date(2026, 3, 10), is_general=True)
        WorkNoteCompletion.objects.create(
            work_note=note, membership=self.staff_membership, occurrence_date=date(2026, 3, 10), completed_by=self.staff)
        url = FEED + "?date_from=2026-03-01&date_to=2026-03-31"
        self.assertEqual(client_for(self.staff).get(url).json()["work_notes"][0]["status"], "done")
        # the owner has no Membership row, so the stored status (open) is returned untouched
        self.assertEqual(client_for(self.owner).get(url).json()["work_notes"][0]["status"], "open")

    def test_managers_see_who_completed_a_note_ordinary_staff_do_not(self):
        note = WorkNote.objects.create(pharmacy=self.pharmacy, title="n", date=date(2026, 3, 10), is_general=True)
        WorkNoteCompletion.objects.create(
            work_note=note, membership=self.staff_membership, occurrence_date=date(2026, 3, 10), completed_by=self.staff)
        url = FEED + "?date_from=2026-03-01&date_to=2026-03-31"
        self.assertEqual(len(client_for(self.owner).get(url).json()["work_notes"][0]["completed_by"]), 1)
        self.assertNotIn("completed_by", client_for(self.staff).get(url).json()["work_notes"][0])

    def test_malformed_dates_and_ids_are_rejected(self):
        c = client_for(self.owner)
        for query, field, message in (
            ("date_from=garbage", "date_from", "Invalid date format. Use YYYY-MM-DD."),
            ("date_to=2026-02-30", "date_to", "Invalid date format. Use YYYY-MM-DD."),
            ("pharmacy_id=abc", "pharmacy_id", "A valid integer is required."),
            ("organization_id=abc", "organization_id", "A valid integer is required."),
        ):
            with self.subTest(query=query):
                res = c.get(f"{FEED}?{query}")
                self.assertEqual(res.status_code, 400)
                self.assertEqual(res.json(), {field: message})


class CalendarQueryParameterTests(CalendarBase):
    """The event and work-note lists parse the same parameters as the feed."""

    def test_invalid_event_create_query_dates_leave_no_event_or_audit(self):
        from team_calendar.models import CalendarChange

        client = client_for(self.owner)
        client.raise_request_exception = False
        payload = {"pharmacy": self.pharmacy.pk, "title": "Stocktake", "date": "2026-03-10"}
        for field in ("date_from", "date_to", "occurrence_date"):
            with self.subTest(field=field):
                response = client.post(f"{EVENTS}?{field}=2026-02-30", payload, format="json")
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {field: "Invalid date format. Use YYYY-MM-DD."})
                self.assertFalse(CalendarEvent.objects.exists())
                self.assertFalse(CalendarChange.objects.exists())

        response = client.post(EVENTS + "?date_from=2026-3-1", payload, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(CalendarEvent.objects.count(), 1)
        self.assertEqual(CalendarChange.objects.count(), 1)

    def test_malformed_dates_and_ids_are_rejected_by_both_lists(self):
        c = client_for(self.owner)
        for url in (EVENTS, NOTES):
            for query, field, message in (
                ("date_from=garbage", "date_from", "Invalid date format. Use YYYY-MM-DD."),
                ("date_to=2026-13-01", "date_to", "Invalid date format. Use YYYY-MM-DD."),
                ("pharmacy_id=abc", "pharmacy_id", "A valid integer is required."),
            ):
                with self.subTest(url=url, query=query):
                    res = c.get(f"{url}?{query}")
                    self.assertEqual(res.status_code, 400)
                    self.assertEqual(res.json(), {field: message})
        res = c.get(EVENTS + "?organization_id=abc")
        self.assertEqual((res.status_code, res.json()), (400, {"organization_id": "A valid integer is required."}))

    def test_valid_and_empty_parameters_filter_as_before(self):
        march, april = self.event(date=date(2026, 3, 10)), self.event(date=date(2026, 4, 10))
        c = client_for(self.owner)
        ids = lambda url: [row["id"] for row in self.rows(c.get(url))]  # noqa: E731
        self.assertEqual(ids(f"{EVENTS}?pharmacy_id={self.pharmacy.id}&date_from=2026-04-01"), [april.id])
        self.assertEqual(ids(EVENTS + "?date_from=2026-4-1"), [april.id])   # the ORM's DateField form keeps working
        self.assertEqual(ids(EVENTS + "?date_to=2026-03-31&pharmacy_id="), [march.id])   # an empty id is no filter


class CalendarTenantIsolationContracts(TestCase):
    def setUp(self):
        self.owner_a, self.a = make_owner_with_pharmacy("PR200 A")
        self.owner_b, self.b = make_owner_with_pharmacy("PR200 B")
        self.outsider = make_user("PHARMACIST")
        self.day = date.today() + timedelta(days=21)

    def test_b07_event_patch_denies_destination_pharmacy(self):
        event = CalendarEvent.objects.create(
            pharmacy=self.a, title="Private A calendar", date=self.day,
            created_by=self.owner_a,
        )
        response = client_for(self.owner_a).patch(
            f"/api/v1/calendar-events/{event.pk}/",
            {"pharmacy": self.b.pk}, format="json",
        )
        self.assertIn(response.status_code, (400, 403, 404), response.data)
        event.refresh_from_db()
        self.assertEqual(event.pharmacy_id, self.a.pk)

    def test_b07_work_note_patch_denies_destination_pharmacy(self):
        note = WorkNote.objects.create(
            pharmacy=self.a, title="Private A work note", date=self.day,
            created_by=self.owner_a,
        )
        response = client_for(self.owner_a).patch(
            f"/api/v1/work-notes/{note.pk}/",
            {"pharmacy": self.b.pk}, format="json",
        )
        self.assertIn(response.status_code, (400, 403, 404), response.data)
        note.refresh_from_db()
        self.assertEqual(note.pharmacy_id, self.a.pk)

    def test_b06_organization_feed_does_not_expose_sibling_notes(self):
        org = Organization.objects.create(
            name="PR200 Group", slug="pr200-group-for-isolation",
        )
        for pharmacy in (self.a, self.b):
            pharmacy.organization = org
            pharmacy.save(update_fields=["organization"])
        staff, _membership = make_staff_member(self.a)
        WorkNote.objects.create(
            pharmacy=self.b, date=self.day, title="Private sibling note",
            body="Synthetic private note", is_general=True,
            created_by=self.owner_b,
        )
        response = client_for(staff).get(
            f"/api/v1/calendar-feed/?organization_id={org.pk}"
            f"&date_from={self.day.isoformat()}&date_to={self.day.isoformat()}"
        )
        self.assertEqual(response.status_code, 200, response.data)
        titles = [row.get("title") for row in response.data["work_notes"]]
        self.assertNotIn("Private sibling note", titles)


class WorkNoteChecklistTests(CalendarBase):
    def note_with_items(self, **kw):
        from team_calendar.models import WorkNoteChecklistItem
        note = WorkNote.objects.create(pharmacy=self.pharmacy, title="n", date=date(2026, 3, 12), **kw)
        first = WorkNoteChecklistItem.objects.create(work_note=note, label="Count safe", ordering=0)
        second = WorkNoteChecklistItem.objects.create(work_note=note, label="Sign register", ordering=1)
        return note, first, second

    def test_toggle_rules_mirror_mark_done(self):
        unassigned, item, _ = self.note_with_items()
        general, general_item, _ = self.note_with_items(is_general=True)
        assigned, assigned_item, _ = self.note_with_items()
        WorkNoteAssignee.objects.create(work_note=assigned, membership=self.staff_membership)
        c = client_for(self.staff)
        self.assertEqual(c.post(f"{NOTES}{unassigned.id}/checklist/{item.id}/toggle/").status_code, 403)
        self.assertEqual(c.post(f"{NOTES}{general.id}/checklist/{general_item.id}/toggle/", {"checked": True}, format="json").status_code, 200)
        self.assertEqual(c.post(f"{NOTES}{assigned.id}/checklist/{assigned_item.id}/toggle/", {"checked": True}, format="json").status_code, 200)
        from team_calendar.models import WorkNoteChecklistCompletion
        self.assertEqual(WorkNoteChecklistCompletion.objects.count(), 2)
        self.assertEqual(client_for(self.owner).post(f"{NOTES}{general.id}/checklist/{general_item.id}/toggle/").status_code, 403)
        self.assertEqual(client_for(self.stranger).post(f"{NOTES}{general.id}/checklist/{general_item.id}/toggle/").status_code, 404)

    def test_item_from_another_note_is_not_found(self):
        from team_calendar.models import WorkNoteChecklistItem
        first_note, _, _ = self.note_with_items(is_general=True)
        second_note = WorkNote.objects.create(pharmacy=self.pharmacy, title="o", date=date(2026, 3, 12), is_general=True)
        foreign_item = WorkNoteChecklistItem.objects.create(work_note=second_note, label="Other", ordering=0)
        res = client_for(self.staff).post(f"{NOTES}{first_note.id}/checklist/{foreign_item.id}/toggle/")
        self.assertEqual(res.status_code, 404)

    def test_set_checklist_checked_is_per_occurrence_idempotent_and_reversible(self):
        from team_calendar.models import WorkNoteChecklistCompletion
        note, item, _ = self.note_with_items(is_general=True, recurrence={'freq': 'DAILY'})
        c = client_for(self.staff)
        url = f"{NOTES}{note.id}/checklist/{item.id}/toggle/"
        for _ in range(2):
            response = c.post(url, {"occurrence_date": "2026-03-14", "checked": True}, format="json")
            self.assertEqual(response.status_code, 200, response.data)
            self.assertTrue(response.data["checklist_items"][0]["done"])
        row = WorkNoteChecklistCompletion.objects.get()
        self.assertEqual(row.occurrence_date, date(2026, 3, 14))
        self.assertEqual(row.completed_by, self.staff)
        for _ in range(2):
            response = c.post(url, {"occurrence_date": "2026-03-14", "checked": False}, format="json")
            self.assertEqual(response.status_code, 200, response.data)
            self.assertFalse(response.data["checklist_items"][0]["done"])
        self.assertEqual(WorkNoteChecklistCompletion.objects.count(), 0)
        self.assertEqual(c.post(url, {"occurrence_date": "2026-03-14"}, format="json").status_code, 400)

    def test_checklist_rejects_date_outside_one_off_occurrence(self):
        note, item, _ = self.note_with_items(is_general=True)
        response = client_for(self.staff).post(f"{NOTES}{note.id}/checklist/{item.id}/toggle/",
            {"occurrence_date": "2026-03-14", "checked": True}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("occurrence_date", response.data)

    def test_bad_occurrence_date_is_400(self):
        note, item, _ = self.note_with_items(is_general=True)
        res = client_for(self.staff).post(f"{NOTES}{note.id}/checklist/{item.id}/toggle/", {"occurrence_date": "13/03/2026"}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_toggle_writes_checklist_audit_entries(self):
        from team_calendar.models import CalendarChange
        note, item, _ = self.note_with_items(is_general=True)
        c = client_for(self.staff)
        c.post(f"{NOTES}{note.id}/checklist/{item.id}/toggle/", {"checked": True}, format="json")
        c.post(f"{NOTES}{note.id}/checklist/{item.id}/toggle/", {"checked": False}, format="json")
        rows = CalendarChange.objects.filter(entity_type='checklist', entity_id=note.id).order_by('created_at')
        self.assertEqual([row.action for row in rows], ['complete', 'reopen'])
        self.assertEqual(rows[0].before['completed'], False)
        self.assertEqual(rows[0].after['completed'], True)
        self.assertEqual(rows[0].after['item_id'], item.id)

    def test_feed_exposes_per_requester_done_and_manager_names(self):
        note, item, second = self.note_with_items(is_general=True)
        from team_calendar.models import WorkNoteChecklistCompletion
        WorkNoteChecklistCompletion.objects.create(
            item=item, membership=self.staff_membership, occurrence_date=date(2026, 3, 12), completed_by=self.staff)
        url = FEED + "?date_from=2026-03-01&date_to=2026-03-31"
        staff_rows = client_for(self.staff).get(url).json()["work_notes"][0]["checklist_items"]
        self.assertEqual([(row["label"], row["done"]) for row in staff_rows], [("Count safe", True), ("Sign register", False)])
        self.assertNotIn("completed_by", staff_rows[0])
        manager_rows = client_for(self.owner).get(url).json()["work_notes"][0]["checklist_items"]
        self.assertEqual(len(manager_rows[0]["completed_by"]), 1)
        self.assertEqual(manager_rows[1]["completed_by"], [])

    def test_recurring_note_occurrences_carry_their_own_checklist_state(self):
        from team_calendar.models import WorkNoteChecklistCompletion
        note, item, _ = self.note_with_items(is_general=True, recurrence={"freq": "DAILY", "interval": 1, "until_date": "2026-03-13"})
        WorkNoteChecklistCompletion.objects.create(
            item=item, membership=self.staff_membership, occurrence_date=date(2026, 3, 13), completed_by=self.staff)
        rows = client_for(self.staff).get(FEED + "?date_from=2026-03-01&date_to=2026-03-31").json()["work_notes"]
        self.assertEqual(len(rows), 2)
        by_date = {row["date"]: row["checklist_items"][0]["done"] for row in rows}
        self.assertEqual(by_date, {"2026-03-12": False, "2026-03-13": True})
