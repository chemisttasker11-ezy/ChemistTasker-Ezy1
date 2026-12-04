from datetime import date, datetime, time, timedelta, timezone as dt_timezone
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from django.test import TestCase, override_settings
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from notifications.alerts import deliver_alert_email, emit_alert
from notifications.models import AlertEvent, AlertPreference
from notifications.services import deliver_created_notification
from shifts.booking_amendments import decide_amendment, propose_amendment
from shifts.booking_cancellation import cancellation_preview, request_cancellation
from shifts.emails import worker_offer_url
from shifts.engagement import KIND_INDEPENDENT_CONTRACTOR, KIND_STAFF_EMPLOYMENT, KIND_SHIFT_EMPLOYMENT
from shifts.events import local_path
from shifts.models import Shift, ShiftOffer, ShiftSlot, ShiftSlotAssignment
from shifts.reminders import emit_due_booking_reminders
from users.models import DeviceToken


class BookingReminderTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy()
        self.pharmacy.timezone = "Australia/Sydney"
        self.pharmacy.save(update_fields=["timezone"])
        self.worker = make_user("PHARMACIST")
        # DST begins on 4 Oct. 09:00 AEDT is 22:00 UTC on 3 Oct.
        self.start = datetime(2026, 10, 3, 22, tzinfo=dt_timezone.utc)

    def booking(self, *, kind=KIND_INDEPENDENT_CONTRACTOR, status=ShiftOffer.Status.ACCEPTED,
                visibility="PLATFORM", confirmed_at=None, roster_container=False):
        shift = Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
            role_needed="PHARMACIST", employment_type="LOCUM", visibility=visibility,
            is_roster_container=roster_container)
        slot = ShiftSlot.objects.create(shift=shift, date=date(2026, 10, 4),
            start_time=time(9), end_time=time(17))
        offer = ShiftOffer.objects.create(shift=shift, user=self.worker, slot=slot, status=status)
        assignment = ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date,
            user=self.worker, source_offer=offer, engagement_kind=kind,
            engagement_terms_snapshot={"booking_site": {"timezone": "Australia/Sydney"}})
        ShiftSlotAssignment.objects.filter(pk=assignment.pk).update(
            assigned_at=confirmed_at or self.start - timedelta(days=3))
        assignment.refresh_from_db()
        return assignment

    def run_at(self, instant):
        with patch("shifts.reminders.timezone.now", return_value=instant):
            emit_due_booking_reminders()

    def test_dst_gaps_and_folds_block_exact_details_and_delivery_but_keep_generic_receipts(self):
        from zoneinfo import ZoneInfo

        for zone_name, day, wall in (
            ('Australia/Sydney', date(2026, 10, 4), time(2, 30)),
            ('Australia/Sydney', date(2026, 4, 5), time(2, 30)),
            ('Australia/Lord_Howe', date(2026, 10, 4), time(2, 15)),
            ('Australia/Lord_Howe', date(2026, 4, 5), time(1, 45)),
        ):
            with self.subTest(zone=zone_name, day=day):
                booking = self.booking()
                zone = ZoneInfo(zone_name)
                valid_start = datetime.combine(day, time(9), zone).astimezone(dt_timezone.utc)
                booking.engagement_terms_snapshot = {'booking_site': {'timezone': zone_name}}
                booking.slot.date = day
                booking.slot.save(update_fields=['date'])
                booking.slot_date = day
                booking.assigned_at = valid_start - timedelta(days=3)
                booking.save(update_fields=['slot_date', 'assigned_at', 'engagement_terms_snapshot'])
                self.run_at(valid_start - timedelta(hours=24))
                receipt = AlertEvent.objects.get(event_key=f'reminder:{booking.pk}:initial:24h')

                booking.slot.start_time = wall
                booking.slot.save(update_fields=['start_time'])
                guessed_start = datetime.combine(day, wall, zone).astimezone(dt_timezone.utc)
                now = guessed_start - timedelta(hours=2)
                self.run_at(now)
                self.assertFalse(AlertEvent.objects.filter(event_key=f'reminder:{booking.pk}:initial:2h').exists())
                client = client_for(self.worker)
                url = f'/api/v1/booking-reminders/{booking.pk}/?version=initial'
                self.assertEqual(client.get(url).status_code, 404)
                self.assertEqual(client.get(f'/api/v1/alerts/{receipt.notification_id}/').status_code, 200)
                with patch('shifts.reminders.timezone.now', return_value=guessed_start - timedelta(hours=24)), \
                        patch('notifications.alerts.send_mail') as email:
                    deliver_alert_email(receipt.pk)
                email.assert_not_called()

    def test_repeated_offer_dates_have_distinct_recipient_scoped_destinations(self):
        first = self.booking()
        second = ShiftSlotAssignment.objects.create(
            shift=first.shift, slot=first.slot, slot_date=first.slot_date + timedelta(days=1),
            user=self.worker, source_offer=first.source_offer, engagement_kind=first.engagement_kind,
            engagement_terms_snapshot=first.engagement_terms_snapshot,
        )
        ShiftSlotAssignment.objects.filter(pk=second.pk).update(assigned_at=first.assigned_at)
        self.run_at(self.start - timedelta(hours=24))
        self.run_at(self.start)
        first_event = AlertEvent.objects.get(event_key=f"reminder:{first.pk}:initial:24h")
        second_event = AlertEvent.objects.get(event_key=f"reminder:{second.pk}:initial:24h")
        self.assertNotEqual(first_event.action_url, second_event.action_url)
        worker = client_for(self.worker)
        for booking, event, start in (
            (first, first_event, self.start), (second, second_event, self.start + timedelta(days=1)),
        ):
            with self.subTest(assignment=booking.pk):
                params = parse_qs(urlsplit(event.action_url).query)
                self.assertEqual(params["offer_id"], [str(first.source_offer_id)])
                self.assertEqual(params["reminder_assignment_id"], [str(booking.pk)])
                self.assertEqual(params["reminder_version"], ["initial"])
                url = f"/api/v1/booking-reminders/{booking.pk}/?version=initial"
                result = worker.get(url)
                self.assertEqual(result.status_code, 200, result.data)
                self.assertEqual(result.data, {
                    "assignment_id": booking.pk, "pharmacy_name": self.pharmacy.name,
                    "start_at": start.isoformat(), "timezone": "Australia/Sydney",
                })
                self.assertIn("no-store", result["Cache-Control"])
                self.assertEqual(client_for(self.owner).get(url).status_code, 404)
                inbox = worker.get(f"/api/v1/alerts/{event.notification_id}/")
                self.assertEqual(inbox.data["action_url"], event.action_url)

        DeviceToken.objects.create(user=self.worker, platform="ios", token="ExponentPushToken[reminder-positive]")
        with patch("shifts.reminders.timezone.now", return_value=self.start), \
                patch("notifications.alerts.send_mail", return_value=1) as email, \
                patch("notifications.services._send_expo_push") as push:
            deliver_alert_email(second_event.pk)
            deliver_created_notification(second_event.notification)
        self.assertIn(second_event.action_url, email.call_args.args[1])
        self.assertEqual(push.call_args.kwargs["data"]["action_url"], second_event.action_url)

        AlertEvent.objects.filter(pk=first_event.pk).update(action_url=second_event.action_url)
        self.assertEqual(worker.get(f"/api/v1/alerts/{first_event.notification_id}/").status_code, 404)

    def test_exact_link_rejects_ambiguous_versions_and_inactive_worker(self):
        booking = self.booking()
        endpoint = f"/api/v1/booking-reminders/{booking.pk}/"
        client = client_for(self.worker)
        for query in ("", "?version=", "?version=initial&version=initial", "?version=old"):
            with self.subTest(query=query):
                refused = client.get(endpoint + query)
                self.assertEqual(refused.status_code, 404)
                self.assertEqual(refused["Cache-Control"], "private, no-store")
        self.assertEqual(
            client.get(f"/api/v1/booking-reminders/{2**63}/?version=initial").status_code, 404,
        )
        self.worker.is_active = False
        self.worker.save(update_fields=["is_active"])
        self.assertEqual(client.get(endpoint + "?version=initial").status_code, 404)

    def test_legacy_reminder_receipt_stays_readable_and_is_not_replaced_on_retry(self):
        booking = self.booking()
        key = f"reminder:{booking.pk}:initial:24h"
        old_link = local_path(worker_offer_url(self.worker, booking.shift, booking.source_offer))
        emit_alert(event_key=key, kind="booking_reminder_24h", recipient_ids=[self.worker.pk], action_url=old_link)
        self.run_at(self.start - timedelta(hours=24))
        event = AlertEvent.objects.get(event_key=key)
        self.assertEqual(event.action_url, old_link)
        inbox = client_for(self.worker).get(f"/api/v1/alerts/{event.notification_id}/")
        self.assertEqual(inbox.status_code, 200)
        self.assertEqual(inbox.data["action_url"], old_link)

    def test_sealed_location_and_legacy_same_pharmacy_use_known_zones(self):
        self.pharmacy.timezone = ""
        self.pharmacy.state = "NSW"
        self.pharmacy.postcode = "2000"
        self.pharmacy.save(update_fields=["timezone", "state", "postcode"])
        legacy = self.booking()
        empty_site = self.booking()
        sealed = self.booking()
        broken_hill_start = self.start + timedelta(minutes=30)
        worker = client_for(self.worker)
        for booking, snapshot, zone, start in (
            (legacy, {}, "Australia/Sydney", self.start),
            (empty_site, {"booking_site": {}}, "Australia/Sydney", self.start),
            (sealed, {"booking_site": {"timezone": "invalid", "state": "NSW", "postcode": "2880"}},
             "Australia/Broken_Hill", broken_hill_start),
        ):
            with self.subTest(zone=zone, snapshot=snapshot):
                booking.engagement_terms_snapshot = snapshot
                booking.save(update_fields=["engagement_terms_snapshot"])
                url = f"/api/v1/booking-reminders/{booking.pk}/?version=initial"
                current = worker.get(url)
                self.assertEqual(current.status_code, 200, current.data)
                self.assertEqual(current.data["timezone"], zone)
                self.assertEqual(current.data["start_at"], start.isoformat())
                self.run_at(start - timedelta(hours=24))
                self.assertTrue(AlertEvent.objects.filter(event_key=f"reminder:{booking.pk}:initial:24h").exists())

    @override_settings(TIME_ZONE="Australia/Brisbane")
    def test_unknown_booked_zone_blocks_exact_open_and_delivery_but_retains_generic_receipt(self):
        booking = self.booking()
        legacy = self.booking()
        key = f"reminder:{booking.pk}:initial:24h"
        legacy_key = f"reminder:{legacy.pk}:initial:24h"
        # A nonempty frozen site can no longer borrow either current Sydney or
        # the server default just because its historical location is unknown.
        booking.engagement_terms_snapshot = {"booking_site": {"street_address": "Old synthetic site"}}
        booking.save(update_fields=["engagement_terms_snapshot"])
        instant_if_guessed = self.start + timedelta(hours=1)
        due_if_guessed = instant_if_guessed - timedelta(hours=24)
        client = client_for(self.worker)
        url = f"/api/v1/booking-reminders/{booking.pk}/?version=initial"
        refused = client.get(url)
        self.assertEqual(refused.status_code, 404, refused.data)
        self.assertEqual(refused["Cache-Control"], "private, no-store")
        self.run_at(self.start - timedelta(hours=24))
        self.run_at(due_if_guessed)
        self.assertFalse(AlertEvent.objects.filter(event_key=key).exists())

        # An existing inbox receipt remains authorized, while stale versions,
        # wrong recipients and delivery of this guessed-time receipt stay denied.
        old_link = local_path(worker_offer_url(self.worker, booking.shift, booking.source_offer))
        emit_alert(event_key=key, kind="booking_reminder_24h", recipient_ids=[self.worker.pk], action_url=old_link)
        event = AlertEvent.objects.get(event_key=key)
        inbox = f"/api/v1/alerts/{event.notification_id}/"
        self.assertEqual(client.get(inbox).data["action_url"], old_link)
        self.assertEqual(client_for(self.owner).get(inbox).status_code, 404)
        DeviceToken.objects.create(user=self.worker, platform="ios", token="ExponentPushToken[reminder-unknown-zone]")
        with patch("shifts.reminders.timezone.now", return_value=due_if_guessed), \
                patch("notifications.alerts.send_mail") as email, \
                patch("notifications.services._send_expo_push") as push:
            deliver_alert_email(event.pk)
            deliver_created_notification(event.notification)
        email.assert_not_called()
        push.assert_not_called()
        booking.engagement_terms_snapshot["reminder_schedule"] = {"version": "amended"}
        booking.save(update_fields=["engagement_terms_snapshot"])
        self.assertEqual(client.get(inbox).status_code, 404)

        legacy.engagement_terms_snapshot = {}
        legacy.save(update_fields=["engagement_terms_snapshot"])
        self.pharmacy.timezone = ""
        self.pharmacy.state = ""
        self.pharmacy.postcode = ""
        self.pharmacy.save(update_fields=["timezone", "state", "postcode"])
        self.run_at(due_if_guessed)
        # This specific legacy date had an earlier authorized 24h receipt while
        # current Sydney was known; the versioned destination is now unavailable
        # and no second due window may start from a guessed UTC instant.
        self.assertTrue(AlertEvent.objects.filter(event_key=legacy_key).exists())
        self.run_at(instant_if_guessed - timedelta(hours=2))
        self.assertFalse(AlertEvent.objects.filter(event_key=f"reminder:{legacy.pk}:initial:2h").exists())
        self.assertEqual(client.get(f"/api/v1/booking-reminders/{legacy.pk}/?version=initial").status_code, 404)

    def test_unpublished_occurrence_stops_dispatch_and_opening(self):
        booking = self.booking()
        due = self.start - timedelta(hours=24)
        self.run_at(due)
        event = AlertEvent.objects.get()
        ShiftSlot.objects.filter(pk=booking.slot_id).update(unpublished_at=due)

        self.run_at(self.start - timedelta(hours=2))
        self.assertEqual(AlertEvent.objects.count(), 1)
        with patch("shifts.reminders.timezone.now", return_value=due), \
                patch("notifications.alerts.send_mail") as email:
            deliver_alert_email(event.pk)
        email.assert_not_called()
        client = client_for(self.worker)
        self.assertEqual(client.get(f"/api/v1/alerts/{event.notification_id}/").status_code, 404)
        self.assertEqual(client.get(f"/api/v1/booking-reminders/{booking.pk}/?version=initial").status_code, 404)

    def test_dst_windows_once_and_only_for_confirmed_outside_relationship(self):
        outside = self.booking()
        group = self.booking(kind=KIND_SHIFT_EMPLOYMENT, visibility="OWNER_CHAIN")
        favourite = self.booking(visibility="LOCUM_CASUAL")
        self.booking(kind=KIND_STAFF_EMPLOYMENT)
        self.booking(kind=KIND_STAFF_EMPLOYMENT, visibility="FULL_PART_TIME")
        self.booking(status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.run_at(self.start - timedelta(hours=24, seconds=1))
        self.assertFalse(AlertEvent.objects.exists())
        self.pharmacy.timezone = "Australia/Perth"
        self.pharmacy.save(update_fields=["timezone"])
        for _ in range(2):
            self.run_at(self.start - timedelta(hours=24))
        self.assertEqual(AlertEvent.objects.count(), 3)
        self.assertSetEqual(set(AlertEvent.objects.values_list("event_key", flat=True)),
            {f"reminder:{a.pk}:initial:24h" for a in (outside, group, favourite)})
        for _ in range(2):
            self.run_at(self.start - timedelta(hours=2))
        self.assertEqual(AlertEvent.objects.count(), 6)
        self.assertEqual(set(AlertEvent.objects.values_list("user_id", flat=True)), {self.worker.pk})
        self.run_at(self.start)
        self.assertEqual(AlertEvent.objects.count(), 6)

    def test_whole_post_reminder_uses_the_matching_frozen_occurrence_not_edited_slot(self):
        booking = self.booking()
        self.assertIsNone(booking.source_offer.offered_start_time)
        snapshot = booking.engagement_terms_snapshot
        snapshot["occurrences"] = [
            {"slot_id": booking.slot_id, "date": "2026-10-05", "start_time": "07:00:00"},
            {"slot_id": booking.slot_id, "date": "2026-10-04", "start_time": "09:00:00"},
        ]
        booking.engagement_terms_snapshot = snapshot
        booking.save(update_fields=["engagement_terms_snapshot"])
        # A synthetic mutation simulates later slot drift; the confirmed
        # occurrence's accepted time, not the current listing, is authoritative.
        ShiftSlot.objects.filter(pk=booking.slot_id).update(start_time=time(8))
        self.run_at(self.start - timedelta(hours=26))
        self.run_at(self.start - timedelta(hours=25))
        self.assertFalse(AlertEvent.objects.exists())
        self.run_at(self.start - timedelta(hours=24))
        self.assertEqual(AlertEvent.objects.get().event_key, f"reminder:{booking.pk}:initial:24h")
        self.run_at(self.start - timedelta(hours=3))
        self.assertEqual(AlertEvent.objects.count(), 1)
        self.run_at(self.start - timedelta(hours=2))
        self.assertEqual(AlertEvent.objects.count(), 2)

    def test_snapshot_with_no_matching_occurrence_does_not_guess_a_schedule(self):
        booking = self.booking()
        snapshot = booking.engagement_terms_snapshot
        snapshot["occurrences"] = [
            {"slot_id": booking.slot_id, "date": "2026-10-05", "start_time": "09:00:00"},
        ]
        booking.engagement_terms_snapshot = snapshot
        booking.save(update_fields=["engagement_terms_snapshot"])
        self.run_at(self.start - timedelta(hours=24))
        self.assertFalse(AlertEvent.objects.exists())

    def test_internal_roster_container_never_sends_posted_reminders(self):
        booking = self.booking(roster_container=True)
        # Legacy rows can carry outside engagement kinds; the actual roster
        # container still belongs to the roster-publication notification flow.
        from shifts.reminders import reminder_due
        self.assertIsNone(reminder_due(booking, self.start - timedelta(hours=24)))
        self.run_at(self.start - timedelta(hours=24))
        self.run_at(self.start - timedelta(hours=2))
        self.assertFalse(AlertEvent.objects.exists())

    def test_explicit_empty_or_invalid_occurrences_do_not_use_legacy_fallback(self):
        for occurrences in ([], None, [None], {"slot_id": 1}):
            with self.subTest(occurrences=occurrences):
                booking = self.booking()
                booking.engagement_terms_snapshot["occurrences"] = occurrences
                booking.save(update_fields=["engagement_terms_snapshot"])
        self.run_at(self.start - timedelta(hours=24))
        self.run_at(self.start - timedelta(hours=2))
        self.assertFalse(AlertEvent.objects.exists())

    def test_malformed_frozen_snapshot_does_not_guess_or_abort_other_bookings(self):
        from shifts.reminders import reminder_due
        for snapshot in (
            [], "invalid", {"booking_site": []},
            {"agreed_booking_changes": []},
            {"agreed_booking_changes": {"start_time": "25:00:00"}},
            {"agreed_booking_changes": {"start_time": None}},
            {"reminder_schedule": []},
            {"reminder_schedule": {"version": []}},
            {"reminder_schedule": {"confirmed_at": None}},
            {"reminder_schedule": {"confirmed_at": "2026-02-31T00:00:00Z"}},
        ):
            with self.subTest(snapshot=snapshot):
                booking = self.booking()
                booking.engagement_terms_snapshot = snapshot
                booking.save(update_fields=["engagement_terms_snapshot"])
                self.assertIsNone(reminder_due(booking, self.start - timedelta(hours=24)))
        good = self.booking()
        invalid_occurrence = self.booking()
        invalid_occurrence.engagement_terms_snapshot["occurrences"] = [
            {"slot_id": invalid_occurrence.slot_id, "date": "2026-10-04", "start_time": "25:00:00"},
        ]
        invalid_occurrence.save(update_fields=["engagement_terms_snapshot"])
        self.assertIsNone(reminder_due(invalid_occurrence, self.start - timedelta(hours=24)))
        self.run_at(self.start - timedelta(hours=24))
        self.assertEqual(list(AlertEvent.objects.values_list("event_key", flat=True)),
                         [f"reminder:{good.pk}:initial:24h"])

    def test_late_confirmation_and_cancellation_skip_stale_reminders(self):
        late = self.booking(confirmed_at=self.start - timedelta(hours=8))
        cancelled = self.booking()
        cancelled.delete()
        self.run_at(self.start - timedelta(hours=7))
        self.assertFalse(AlertEvent.objects.exists())
        self.run_at(self.start - timedelta(hours=1))
        self.assertEqual(AlertEvent.objects.get().event_key, f"reminder:{late.pk}:initial:2h")

    def test_optional_channel_preferences_and_accepted_start_version(self):
        booking = self.booking()
        AlertPreference.objects.create(user=self.worker, category="reminders", app_enabled=False, email_enabled=False)
        self.run_at(self.start - timedelta(hours=24))
        event = AlertEvent.objects.get()
        self.assertIsNone(event.notification)
        self.assertEqual(event.email_status, "skipped")
        snapshot = booking.engagement_terms_snapshot
        snapshot["agreed_booking_changes"] = {"start_time": "10:00:00", "notes": "Revised"}
        snapshot["reminder_schedule"] = {"version": "schedule-two",
                                         "confirmed_at": (self.start - timedelta(hours=25)).isoformat()}
        booking.engagement_terms_snapshot = snapshot
        booking.save(update_fields=["engagement_terms_snapshot"])
        self.run_at(self.start - timedelta(hours=23))
        self.assertTrue(AlertEvent.objects.filter(event_key=f"reminder:{booking.pk}:schedule-two:24h").exists())
        snapshot["agreed_booking_changes"]["notes"] = "Notes only"
        booking.save(update_fields=["engagement_terms_snapshot"])
        self.run_at(self.start - timedelta(hours=22))
        self.assertEqual(AlertEvent.objects.count(), 2)

    def test_queued_reminder_is_revoked_when_booking_is_cancelled_before_dispatch(self):
        booking = self.booking()
        booking.unit_rate = "60.00"
        booking.engagement_terms_snapshot["booking_source"] = "PUBLIC"
        booking.save(update_fields=["unit_rate", "engagement_terms_snapshot"])
        queued_at = self.start - timedelta(hours=24)
        self.run_at(queued_at)
        reminder = AlertEvent.objects.get()
        alert_url = f"/api/v1/alerts/{reminder.notification_id}/"
        client = client_for(self.worker)
        dispatch_at = queued_at + timedelta(minutes=1)
        with patch("shifts.reminders.timezone.now", return_value=dispatch_at):
            self.assertEqual(client.get(alert_url).status_code, 200)
            occurrence_url = f"/api/v1/booking-reminders/{booking.pk}/?version=initial"
            self.assertEqual(client.get(occurrence_url).status_code, 200)
            preview = cancellation_preview(self.owner, shift_id=booking.shift_id,
                                           assignment_ids=[booking.pk], now=dispatch_at)
            request_cancellation(self.owner, shift_id=booking.shift_id, assignment_ids=[booking.pk],
                                 request_key=uuid4(), preview_token=preview["preview_token"],
                                 reason="Cancelled before dispatch", now=dispatch_at)
            with patch("notifications.alerts.send_mail") as send, \
                    patch("notifications.services._broadcast") as broadcast, \
                    patch("notifications.services._send_expo_push") as push:
                deliver_alert_email(reminder.pk)
                deliver_created_notification(reminder.notification)
            send.assert_not_called()
            broadcast.assert_not_called()
            push.assert_not_called()
            self.assertEqual(client.get(alert_url).status_code, 404)
            self.assertEqual(client.get(occurrence_url).status_code, 404)
        self.assertEqual(AlertEvent.objects.get(pk=reminder.pk).email_status, "skipped")

    def test_accepted_new_start_revokes_old_reminder_and_delivers_new_schedule_once(self):
        booking = self.booking()
        offer = booking.source_offer
        offer.engagement_terms_snapshot = {"booking_occurrence_ids": [f"{booking.slot_id}:{booking.slot_date}"]}
        offer.save(update_fields=["engagement_terms_snapshot"])
        queued_at = self.start - timedelta(hours=24)
        self.run_at(queued_at)
        old = AlertEvent.objects.get()
        with patch("shifts.reminders.timezone.now", return_value=queued_at + timedelta(minutes=1)):
            terms = propose_amendment(offer=offer, actor=self.owner, assignment_id=booking.pk,
                                      requested={"start_time": "10:00"})
            version = terms["proposal"]["version"]
            decide_amendment(offer=offer, actor=self.worker, assignment_id=booking.pk,
                             version=version, decision="accept")

        self.run_at(queued_at + timedelta(hours=1))
        new = AlertEvent.objects.get(event_key=f"reminder:{booking.pk}:{version}:24h")
        client = client_for(self.worker)
        occurrence_url = f"/api/v1/booking-reminders/{booking.pk}/?version="
        self.assertEqual(client.get(occurrence_url + "initial").status_code, 404)
        current = client.get(occurrence_url + version)
        self.assertEqual(current.status_code, 200)
        self.assertEqual(current.data["start_at"], (self.start + timedelta(hours=1)).isoformat())
        with patch("shifts.reminders.timezone.now", return_value=queued_at + timedelta(hours=1, minutes=1)), \
                patch("notifications.alerts.send_mail", return_value=1) as send:
            deliver_alert_email(old.pk)
            send.assert_not_called()
            deliver_alert_email(new.pk)
            deliver_alert_email(new.pk)
        send.assert_called_once()
        self.assertEqual(send.call_args.args[-1], [self.worker.email])
        old.refresh_from_db()
        new.refresh_from_db()
        self.assertEqual((old.email_status, new.email_status), ("skipped", "sent"))

    def test_expired_delivery_window_preserves_current_inbox_receipt(self):
        self.booking()
        self.run_at(self.start - timedelta(hours=24))
        reminder = AlertEvent.objects.get()
        alert_url = f"/api/v1/alerts/{reminder.notification_id}/"
        client = client_for(self.worker)
        with patch("shifts.reminders.timezone.now", return_value=self.start - timedelta(hours=2)), \
                patch("notifications.alerts.send_mail") as send, \
                patch("notifications.services._broadcast") as broadcast:
            self.assertEqual(client.get(alert_url).status_code, 200)
            deliver_alert_email(reminder.pk)
            deliver_created_notification(reminder.notification)
        send.assert_not_called()
        broadcast.assert_not_called()
        self.assertEqual(AlertEvent.objects.get(pk=reminder.pk).email_status, "skipped")
        with patch("shifts.reminders.timezone.now", return_value=self.start + timedelta(minutes=1)):
            self.assertEqual(client.get(alert_url).status_code, 200)
