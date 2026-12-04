"""What the shift actions do: interest, profile reveal, offers, counter offers, rejection, sharing, manual
assignment, escalation and member status.

The tests drive the real endpoints and assert the response, the rows written, the in-app notifications and the
e-mails queued. E-mails are captured at Celery's send_task, so the assertions hold wherever the code that queues them
lives.
"""
import logging
from contextlib import contextmanager
from datetime import date, datetime, time, timedelta, timezone as dt_timezone
from decimal import Decimal
from unittest import mock

from django.template.loader import render_to_string
from django.test import TestCase, TransactionTestCase, override_settings
from django.db import close_old_connections, connection, transaction
from unittest import skipUnless
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from django.utils import timezone

from client_profile.characterization_support import (
    client_for, make_owner_with_pharmacy, make_staff_member, make_user, make_verified_pharmacist,
)
from memberships.models import Membership
from notifications.models import AlertEvent, Notification
from onboarding.models import PharmacistOnboarding
from organizations.models import Chain, Organization, Pharmacy
from organizations.timezone import get_pharmacy_timezone
from workforce.models import RosterPeriod
from shifts.models import (
    Shift,
    ShiftCounterOffer,
    ShiftCounterOfferSlot,
    ShiftInterest,
    ShiftOffer,
    ShiftProfileAccessAudit,
    ShiftRejection,
    ShiftSlot,
    ShiftSlotAssignment,
)

API = "/api/v1/"
DAY = date.today() + timedelta(days=10)


def booking_terms_for_contract(*, shift, user, offer=None):
    """Isolate commercial terms, not the occurrence selection or booking guard."""
    from shifts.engagement import offer_occurrence_terms
    return {"acceptance_required": False, "occurrences": offer_occurrence_terms(shift, offer)}


def confirm_free_booking(owner, offer):
    """Manager explicitly confirms an accepted posted offer before launch."""
    body = {"offer_ids": [offer.pk], "confirmation_method": "pre_live"}
    with mock.patch("billing.posted_trial.is_billing_active", return_value=False), \
            mock.patch("billing.views.get_billing_state_for_account", return_value="PRE_LIVE"):
        return client_for(owner).post(f"{API}billing/charge-fulfillment/{offer.shift_id}/", body, format="json")


@contextmanager
def queued_emails():
    sent = []

    def record(name, args=None, kwargs=None, **options):
        kwargs = kwargs or {}
        sent.append({
            "task": name,
            "template": kwargs.get("template_name"),
            "to": list(kwargs.get("recipient_list") or []),
            "subject": kwargs.get("subject"),
            "context": kwargs.get("context"),
        })

    with override_settings(CELERY_TASK_ALWAYS_EAGER=False), mock.patch("celery.app.base.Celery.send_task", side_effect=record):
        yield sent


def notifications_for(user, kind=None):
    rows = Notification.objects.filter(user=user).order_by("id")
    if kind:
        rows = [row for row in rows if (row.payload or {}).get("notification_kind") == kind]
    return list(rows)


class ShiftActionFixture(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy("Action Pharmacy")
        from organizations.proprietor_test_support import verified_publication_proprietor
        verified_publication_proprietor(self.pharmacy, self.owner)
        self.pharmacy.abn_verified = True
        self.pharmacy.save(update_fields=["abn_verified"])
        self.owner_client = client_for(self.owner)

    def worker(self, employment_type="LOCUM", verified=True):
        user = make_user("PHARMACIST", mobile_number="0411111111")
        PharmacistOnboarding.objects.create(user=user, verified=verified, short_bio="Bio", rate_preference={})
        if employment_type:
            Membership.objects.create(
                user=user, pharmacy=self.pharmacy, role="PHARMACIST", employment_type=employment_type,
                status=Membership.Status.ACCEPTED, is_active=True,
            )
        return user

    def shift(self, *, single_user_only=True, slots=1, visibility="LOCUM_CASUAL", **extra):
        shift = Shift.objects.create(
            pharmacy=self.pharmacy, created_by=self.owner, role_needed="PHARMACIST", employment_type="LOCUM",
            visibility=visibility, single_user_only=single_user_only, **extra,
        )
        for index in range(slots):
            ShiftSlot.objects.create(
                shift=shift, date=DAY + timedelta(days=index), start_time=time(9, 0), end_time=time(17, 0),
                rate=Decimal("60.00"),
            )
        return shift

    def post(self, user, path, data=None):
        with queued_emails() as sent:
            response = client_for(user).post(f"{API}{path}", data or {}, format="json")
        return response, sent


class PharmacyAnonymityTests(ShiftActionFixture):
    def setUp(self):
        super().setUp()
        self.pharmacy.street_address = "15 Secret Street"
        self.pharmacy.suburb = "Brisbane"
        self.pharmacy.email = "secret-pharmacy@example.com"
        self.pharmacy.marketplace_business_phone = "0730000000"
        self.pharmacy.services = ["VACCINATION"]
        self.pharmacy.software = ["FRED"]
        self.pharmacy.save(update_fields=["street_address", "suburb", "email", "marketplace_business_phone",
                                         "services", "software"])
        self.candidate = self.worker(employment_type=None)
        PharmacistOnboarding.objects.filter(user=self.candidate).update(
            payment_preference="ABN", abn="53004085616", abn_verified=True, abn_entity_confirmed=True,
        )
        self.shift_post = self.shift(visibility="PLATFORM", post_anonymously=True, fixed_rate=Decimal("70"))
        self.client = client_for(self.candidate)

    def test_unbooked_offer_api_retains_canonical_context_without_pharmacy_identity(self):
        self.pharmacy.services = ["vaccination", self.pharmacy.name, {"name": self.pharmacy.name}, "FRED"]
        self.pharmacy.software = ["WinIFRED", self.pharmacy.email, ["FRED"], None, "VACCINATION"]
        self.pharmacy.save(update_fields=["services", "software"])
        offer = ShiftOffer.objects.create(shift=self.shift_post, user=self.candidate, offered_rate=Decimal("70"))

        response = self.client.get(f"{API}shift-offers/{offer.pk}/")
        self.assertEqual(response.status_code, 200, response.data)
        detail = response.data["shift_detail"]["pharmacy_detail"]
        self.assertEqual(detail["name"], "Anonymous Pharmacy")
        for field in ("street_address", "email", "phone", "abn", "logo", "latitude", "longitude",
                      "google_place_id", "owner", "proprietor", "marketplace_business_phone"):
            self.assertNotIn(field, detail)
        for private_value in (self.pharmacy.name, self.pharmacy.street_address, self.pharmacy.email,
                              self.pharmacy.marketplace_business_phone):
            self.assertNotIn(private_value, str(detail))
        self.assertEqual(detail.get("services"), ["VACCINATION"])
        self.assertEqual(detail.get("software"), ["FRED"])
        self.assertFalse(self.shift_post.slot_assignments.exists())
        self.pharmacy.refresh_from_db()
        self.assertIn(self.pharmacy.name, self.pharmacy.services)
        self.assertIn(self.pharmacy.email, self.pharmacy.software)

    def assert_delivery_identity(self, worker, kind, sent, name):
        [notice] = notifications_for(worker, kind)
        [email] = [item for item in sent if item["to"] == [worker.email]]
        self.assertEqual(notice.payload["pharmacy_name"], name)
        self.assertEqual(email["context"]["pharmacy_name"], name)
        for content in (notice.title, notice.body, notice.payload, email):
            if name != self.pharmacy.name:
                self.assertNotIn(self.pharmacy.name, str(content))
            self.assertNotIn(self.pharmacy.street_address, str(content))
            self.assertNotIn(self.pharmacy.email, str(content))

    def test_terms_and_snapshot_stay_masked_until_the_worker_is_booked(self):
        from billing.utils import BILLING_STATE_PAYMENT_REQUIRED
        from notifications.models import AlertEvent

        PharmacistOnboarding.objects.filter(user=self.candidate).update(
            gov_id_verified=True, indemnity_certificate='test-cover.pdf', indemnity_expiry=DAY + timedelta(days=30),
        )
        shift = self.shift_post
        offer = ShiftOffer.objects.create(shift=shift, user=self.candidate, offered_rate=Decimal("70"))
        url = f"{API}shift-offers/{offer.id}/"
        masked = self.client.get(url)
        self.assertEqual(masked.status_code, 200, masked.data)
        preview = masked.data["engagement_terms_preview"]
        self.assertEqual(preview["pharmacy_name"], "Anonymous Pharmacy")
        self.assertIsNone(preview.get("pharmacy_abn"))
        detail = masked.data["shift_detail"]
        self.assertEqual(detail["pharmacy_detail"]["name"], preview["pharmacy_name"])
        self.assertIn("Brisbane", detail["ui_address_line"])
        for field in ("abn", "email", "street_address", "logo"):
            self.assertNotIn(field, detail["pharmacy_detail"])
        self.assertEqual(detail["pharmacy_detail"].get("services"), ["VACCINATION"])
        self.assertEqual(detail["pharmacy_detail"].get("software"), ["FRED"])

        with mock.patch("billing.utils.get_billing_state_for_pharmacy", return_value=BILLING_STATE_PAYMENT_REQUIRED), \
                queued_emails() as sent, self.captureOnCommitCallbacks(execute=True):
            accepted = self.client.post(url + "accept/", {
                "terms_version": preview["terms_version"],
                "engagement_terms_accepted": True,
                "independent_contractor_status_confirmed": True,
            }, format="json")
        self.assertEqual(accepted.status_code, 200, accepted.data)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.assertTrue(AlertEvent.objects.filter(user=self.owner, kind='acceptance_awaiting_payment',
                                                  event_key=f'offer:{offer.pk}:accepted').exists())
        self.assertFalse(AlertEvent.objects.filter(user=self.candidate, kind='booking_confirmed').exists())
        self.assertFalse(notifications_for(self.candidate, 'shift_confirmed'))
        for content in sent:
            if self.candidate.email in content['to']:
                self.assertNotIn(self.pharmacy.name, str(content))
                self.assertNotIn(self.pharmacy.street_address, str(content))
        self.assertEqual(offer.engagement_terms_snapshot["pharmacy_name"], self.pharmacy.name)
        self.assertEqual(offer.engagement_terms_snapshot["pharmacy_abn"], "51 824 753 556")
        awaiting_payment = self.client.get(url).data
        snapshot = awaiting_payment["engagement_terms_snapshot"]
        self.assertEqual(snapshot["pharmacy_name"], "Anonymous Pharmacy")
        self.assertIsNone(snapshot.get("pharmacy_abn"))
        self.assertEqual(awaiting_payment["shift_detail"]["pharmacy_detail"]["name"], "Anonymous Pharmacy")
        self.assertEqual(awaiting_payment["shift_detail"]["pharmacy_detail"].get("services"), ["VACCINATION"])
        self.assertEqual(awaiting_payment["shift_detail"]["pharmacy_detail"].get("software"), ["FRED"])
        for field in ("abn", "email", "phone", "street_address", "logo", "latitude", "longitude"):
            self.assertNotIn(field, awaiting_payment["shift_detail"]["pharmacy_detail"])
        owner_view = self.owner_client.get(url).data
        self.assertEqual(owner_view["engagement_terms_snapshot"], offer.engagement_terms_snapshot)
        self.assertEqual(owner_view["shift_detail"]["pharmacy_detail"]["name"], self.pharmacy.name)

        with mock.patch('notifications.alerts.queue_alert_email') as queued, \
                self.captureOnCommitCallbacks(execute=True):
            response = confirm_free_booking(self.owner, offer)
        self.assertEqual(response.status_code, 200, response.data)
        confirmation = AlertEvent.objects.get(user=self.candidate, kind='booking_confirmed')
        self.assertIn(confirmation.pk, [call.args[0] for call in queued.call_args_list])
        self.assertIsNotNone(confirmation.notification_id)
        booked = self.client.get(url).data
        self.assertEqual(booked["shift_detail"]["pharmacy_detail"]["name"], self.pharmacy.name)
        self.assertEqual(booked["shift_detail"]["pharmacy_detail"]["services"], ["VACCINATION"])
        self.assertEqual(booked["shift_detail"]["pharmacy_detail"]["software"], ["FRED"])
        self.assertIn(self.pharmacy.street_address, booked["shift_detail"]["ui_address_line"])
        self.assertEqual(booked["engagement_terms_preview"]["pharmacy_name"], self.pharmacy.name)
        self.assertEqual(booked["engagement_terms_preview"]["pharmacy_abn"], "51 824 753 556")
        self.assertEqual(booked["engagement_terms_snapshot"], offer.engagement_terms_snapshot)

    def test_unbooked_terms_on_named_shift_keep_the_pharmacy_identity(self):
        shift = self.shift(visibility="PLATFORM", fixed_rate=Decimal("70"))
        offer = ShiftOffer.objects.create(shift=shift, user=self.candidate, offered_rate=Decimal("70"))
        preview = self.client.get(f"{API}shift-offers/{offer.id}/").data["engagement_terms_preview"]
        self.assertEqual(preview["pharmacy_name"], self.pharmacy.name)
        self.assertEqual(preview["pharmacy_abn"], "51 824 753 556")

    def test_offer_and_buzz_deadline_uses_pharmacy_date_and_zone_not_active_default(self):
        from shifts.emails import build_shift_offer_context

        expires = datetime(2026, 12, 1, 16, tzinfo=dt_timezone.utc)
        with timezone.override("America/Los_Angeles"):
            for zone, anonymous, time_and_label in (
                ("Australia/Brisbane", False, "2:00 AM (AEST)"),
                ("Australia/Sydney", False, "3:00 AM (AEDT)"),
                ("Australia/Broken_Hill", True, "2:30 AM (pharmacy local time)"),
            ):
                with self.subTest(zone=zone):
                    self.pharmacy.timezone = zone
                    self.pharmacy.save(update_fields=["timezone"])
                    shift = self.shift(visibility="PLATFORM", post_anonymously=anonymous, fixed_rate=Decimal("70"))
                    offer = ShiftOffer.objects.create(shift=shift, user=self.candidate, expires_at=expires)
                    contexts = {"shift_offer": build_shift_offer_context(shift, offer, recipient=self.candidate)}
                    with mock.patch("shifts.offers.timezone.now", return_value=expires - timedelta(hours=1)):
                        response, queued = self.post(self.owner, f"shift-offers/{offer.pk}/buzz/")
                    self.assertEqual(response.status_code, 200, response.data)
                    contexts["shift_offer_buzz"] = next(row["context"] for row in queued
                                                       if row["template"] == "emails/shift_offer_buzz.html")
                    for stem, context in contexts.items():
                        for ext in ("html", "txt"):
                            body = render_to_string(f"emails/{stem}.{ext}", context)
                            self.assertIn(f"2 December, 2026 at {time_and_label}", body)
                            if anonymous:
                                self.assertNotIn("Broken_Hill", body)
                                self.assertNotIn(self.pharmacy.name, body)
                    offer.refresh_from_db()
                    self.assertEqual(offer.expires_at, expires)

    def test_unresolved_or_legacy_queued_deadline_prompts_reader_to_open_offer(self):
        from shifts.emails import build_shift_offer_context

        self.pharmacy.timezone = "invalid"
        self.pharmacy.state = ""
        self.pharmacy.postcode = ""
        self.pharmacy.save(update_fields=["timezone", "state", "postcode"])
        expires = datetime(2026, 12, 1, 16, tzinfo=dt_timezone.utc)
        shift = self.shift(visibility="PLATFORM", fixed_rate=Decimal("70"))
        offer = ShiftOffer.objects.create(shift=shift, user=self.candidate, expires_at=expires)
        current = build_shift_offer_context(shift, offer, recipient=self.candidate)
        self.assertIsNone(current["expires_at_display"])
        for context in (current, {"expires_at": expires}):
            for stem in ("shift_offer", "shift_offer_buzz"):
                for ext in ("html", "txt"):
                    with self.subTest(stem=stem, ext=ext):
                        body = render_to_string(f"emails/{stem}.{ext}", context)
                        self.assertIn("Open the offer to see when you need to confirm.", body)
                        self.assertNotIn("Confirm by:", body)

    def test_reveal_offer_and_reminder_mask_the_name_in_notices_and_emails(self):
        shift = self.shift_post
        worker = self.candidate
        ShiftInterest.objects.create(shift=shift, user=worker)
        with self.captureOnCommitCallbacks(execute=True):
            response, sent = self.post(self.owner, f"shifts/{shift.id}/reveal_profile/", {"user_id": worker.id})
        self.assertEqual(response.status_code, 200, response.data)
        self.assert_delivery_identity(worker, "shift_profile_revealed", sent, "Anonymous Pharmacy")
        with queued_emails() as sent, self.captureOnCommitCallbacks(execute=True):
            response = self.owner_client.post(f"{API}shifts/{shift.id}/accept_user/", {"user_id": worker.id})
        self.assertEqual(response.status_code, 200, response.data)
        self.assert_delivery_identity(worker, "shift_offer_received", sent, "Anonymous Pharmacy")
        response, sent = self.post(self.owner, f"shift-offers/{response.data['offer_id']}/buzz/")
        self.assertEqual(response.status_code, 200, response.data)
        self.assert_delivery_identity(worker, "shift_offer_buzz", sent, "Anonymous Pharmacy")

    def test_edits_mask_only_unbooked_workers_on_anonymous_shifts(self):
        for anonymous in (True, False):
            with self.subTest(anonymous=anonymous):
                shift = self.shift_post if anonymous else self.shift(visibility="PLATFORM")
                unbooked = self.worker(employment_type=None)
                booked = self.worker(employment_type=None)
                slot = shift.slots.get()
                ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date, user=booked)
                ShiftInterest.objects.create(shift=shift, user=unbooked)
                ShiftInterest.objects.create(shift=shift, user=booked)
                with queued_emails() as sent, self.captureOnCommitCallbacks(execute=True):
                    response = self.owner_client.patch(f"{API}shifts/{shift.id}/", {"description": "Edited"}, format="json")
                self.assertEqual(response.status_code, 200, response.data)
                self.assert_delivery_identity(booked, "shift_updated", sent, self.pharmacy.name)
                self.assert_delivery_identity(
                    unbooked, "shift_updated", sent, "Anonymous Pharmacy" if anonymous else self.pharmacy.name,
                )

    def test_filled_notices_mask_the_loser_and_reveal_the_pharmacy_to_the_winner(self):
        from notifications.models import AlertEvent
        from shifts.engagement import offer_occurrence_terms

        shift = self.shift_post
        other_shift = self.shift(visibility="PLATFORM")
        other_slot = other_shift.slots.get()
        ShiftSlotAssignment.objects.create(
            shift=other_shift, slot=other_slot, slot_date=other_slot.date, user=self.candidate,
        )
        interest = ShiftInterest.objects.create(shift=shift, user=self.candidate)
        winner = self.worker(employment_type=None)
        PharmacistOnboarding.objects.filter(user=winner).update(
            gov_id_verified=True, indemnity_certificate='test-cover.pdf', indemnity_expiry=DAY + timedelta(days=30),
        )
        offer = ShiftOffer.objects.create(shift=shift, user=winner, offered_rate=Decimal("70"),
                                         status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        offer.engagement_terms_snapshot = {
            'booking_occurrence_ids': [f'{row["slot_id"]}:{row["date"]}'
                                       for row in offer_occurrence_terms(shift, offer)],
        }
        offer.save(update_fields=['engagement_terms_snapshot'])
        with mock.patch('notifications.alerts.queue_alert_email') as queued, \
                self.captureOnCommitCallbacks(execute=True):
            response = confirm_free_booking(self.owner, offer)
        self.assertEqual(response.status_code, 200, response.data)
        lost = AlertEvent.objects.get(user=self.candidate, kind='application_not_selected',
                                      event_key=f'application:{interest.pk}:not-selected')
        won = AlertEvent.objects.get(user=winner, kind='booking_confirmed')
        self.assertIn(lost.pk, [c.args[0] for c in queued.call_args_list])
        self.assertIn(won.pk, [c.args[0] for c in queued.call_args_list])
        self.assertFalse(notifications_for(self.candidate, 'shift_not_selected_after_payment'))
        self.assertFalse(notifications_for(winner, 'shift_payment_finalized_worker'))
        for notice in (lost.notification, won.notification):
            for value in (self.pharmacy.name, self.pharmacy.street_address, self.pharmacy.email):
                self.assertNotIn(value, str((notice.title, notice.body, notice.payload)))
        booked = client_for(winner).get(f"{API}shift-offers/{offer.pk}/")
        self.assertEqual(booked.status_code, 200)
        self.assertEqual(booked.data["shift_detail"]["pharmacy_detail"]["name"], self.pharmacy.name)
        self.assertEqual(shift.slot_assignments.get().user_id, winner.pk)

    def test_counter_offer_responses_mask_notices_and_emails(self):
        shift = self.shift_post
        slot = shift.slots.get()
        for action, kind in (("accept", "shift_counter_offer_accepted"), ("reject", "shift_counter_offer_declined")):
            with self.subTest(action=action):
                worker = self.worker(employment_type=None)
                counter = ShiftCounterOffer.objects.create(shift=shift, user=worker)
                ShiftCounterOfferSlot.objects.create(
                    offer=counter, slot=slot, slot_date=slot.date, proposed_start_time=slot.start_time,
                    proposed_end_time=slot.end_time, proposed_rate=Decimal("75"),
                )
                with queued_emails() as sent, self.captureOnCommitCallbacks(execute=True):
                    response = self.owner_client.post(
                        f"{API}shifts/{shift.id}/counter-offers/{counter.id}/{action}/", {}, format="json",
                    )
                self.assertEqual(response.status_code, 200, response.data)
                self.assert_delivery_identity(worker, kind, sent, "Anonymous Pharmacy")

    def test_dedicated_offer_masks_the_notice_and_email(self):
        from shifts.assignment import offer_dedicated_shift

        with queued_emails() as sent, self.captureOnCommitCallbacks(execute=True):
            offer_dedicated_shift(self.shift_post, self.candidate)
        self.assert_delivery_identity(self.candidate, "shift_offer_received", sent, "Anonymous Pharmacy")


class CancellationWageContracts(ShiftActionFixture):
    def test_day_and_overnight_cancellation_cannot_use_legacy_platform_charge(self):
        # PR184 NOPEN + GM16-Q14/GM17-Q05: cancellation uses M8 case/invoice,
        # never this former competing Stripe penalty engine. M8 tests the wages.
        from billing.models import FulfillmentCheckout, ShiftPayment
        from invoicing.models import Invoice
        from datetime import datetime
        worker = self.worker()
        shift = self.shift()
        slot = shift.slots.get()
        ShiftSlotAssignment.objects.create(
            shift=shift, slot=slot, slot_date=slot.date, user=worker, unit_rate=Decimal("65.00"),
        )
        for start, end in ((time(9), time(17)), (time(22), time(6))):
            with self.subTest(start=start, end=end):
                slot.start_time, slot.end_time = start, end
                slot.save(update_fields=["start_time", "end_time"])
                now = timezone.make_aware(datetime.combine(slot.date, start)) - timedelta(hours=6)
                with mock.patch("django.utils.timezone.now", return_value=now), mock.patch("billing.stripe_support.stripe.checkout.Session.create") as checkout:
                    checkout.return_value.url = "https://checkout.example.test/cancellation"
                    response = self.owner_client.post(f"{API}billing/charge-penalty/{shift.pk}/", {}, format="json")
                self.assertEqual(response.status_code, 409, response.data)
                self.assertEqual(response.data["code"], "canonical_cancellation_required")
                self.assertEqual(response.data["cancellation_url"], f"/dashboard/booking-cancellations?shift_id={shift.pk}")
                checkout.assert_not_called()
                self.assertFalse(ShiftPayment.objects.exists())
                self.assertFalse(FulfillmentCheckout.objects.exists())
                self.assertFalse(Invoice.objects.exists())
                self.assertEqual(shift.slot_assignments.count(), 1)


class ExpressInterestTests(ShiftActionFixture):
    def test_member_interest_notifies_managers_once(self):
        worker = self.worker()
        shift = self.shift()

        response, sent = self.post(worker, f"shifts/{shift.id}/express_interest/")
        self.assertEqual(response.status_code, 201, response.data)
        interest = ShiftInterest.objects.get(shift=shift, user=worker)
        self.assertEqual((response.data["id"], response.data["slot"]), (interest.id, None))
        [notice] = notifications_for(self.owner, "shift_interest")
        self.assertEqual(notice.title, "New member shift interest")
        self.assertTrue(notice.body.startswith(f"{worker.get_full_name()} expressed interest in 1 slot(s) at Action Pharmacy."))
        self.assertEqual(
            [(e["template"], e["to"], e["subject"]) for e in sent],
            [("emails/shift_member_interest.html", [self.owner.email], "New interest in your shift at Action Pharmacy")],
        )

        again, sent_again = self.post(worker, f"shifts/{shift.id}/express_interest/")
        self.assertEqual(again.status_code, 200)
        self.assertEqual(sent_again, [])
        self.assertEqual(len(notifications_for(self.owner, "shift_interest")), 1)

    def test_multi_slot_interest_payloads(self):
        worker = self.worker()
        shift = self.shift(single_user_only=False, slots=2)
        first, second = shift.slots.order_by("id")

        response, sent = self.post(worker, f"shifts/{shift.id}/express_interest/", {"slot_ids": [first.id, second.id]})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(sorted(item["slot"] for item in response.data), [first.id, second.id])
        self.assertEqual(len(sent), 1)
        [notice] = notifications_for(self.owner, "shift_interest")
        self.assertEqual(notice.payload["slot_ids"], [first.id, second.id])
        self.assertEqual(notice.payload["slot_id"], first.id)

        cases = {
            "not a list": ({"slot_ids": "x"}, "slot_ids must be a list."),
            "unknown slot": ({"slot_ids": [999999]}, "Invalid slot_id(s): [999999]"),
            "bad value": ({"slotId": "abc"}, "Invalid slot_id: abc"),
            "empty list": ({"slot_ids": []}, "slot_ids cannot be empty."),
        }
        for label, (payload, detail) in cases.items():
            with self.subTest(label):
                refused, _ = self.post(worker, f"shifts/{shift.id}/express_interest/", payload)
                self.assertEqual(refused.status_code, 400)
                self.assertEqual(refused.data["detail"], detail)

        shift_level, _ = self.post(worker, f"shifts/{shift.id}/express_interest/")
        self.assertEqual(shift_level.status_code, 201)
        self.assertIsNone(shift_level.data["slot"])

    def test_public_shift_requires_verified_onboarding(self):
        shift = self.shift(visibility="PLATFORM")
        no_onboarding = make_user("PHARMACIST")
        unverified = self.worker(employment_type=None, verified=False)
        verified = self.worker(employment_type=None, verified=True)

        response, _ = self.post(no_onboarding, f"public-shifts/{shift.id}/express_interest/")
        self.assertEqual((response.status_code, response.data["detail"]), (
            400, "Please complete your pharmacist onboarding before applying for public shifts."))
        response, _ = self.post(unverified, f"public-shifts/{shift.id}/express_interest/")
        self.assertEqual((response.status_code, response.data["detail"]), (
            403, "Verify your profile (email and mobile, plus AHPRA for pharmacists and interns) before applying for public shifts."))
        response, sent = self.post(verified, f"public-shifts/{shift.id}/express_interest/")
        self.assertEqual(response.status_code, 201)
        [notice] = notifications_for(self.owner, "shift_interest")
        self.assertEqual(notice.title, "New public shift interest")
        self.assertTrue(notice.body.startswith("A candidate expressed interest"))
        self.assertEqual([e["template"] for e in sent], ["emails/shift_interest.html"])

    def test_public_interest_requires_verification_even_for_own_employee(self):
        # Decision 70 (29 Nov): a public post uses public eligibility even
        # for direct staff. Keep the internal membership exemption separately.
        for employment in ("LOCUM", "FULL_TIME"):
            for verified in (False, True):
                worker = self.worker(employment_type=employment, verified=verified)
                for anonymous in (False, True):
                    with self.subTest(employment=employment, verified=verified, anonymous=anonymous):
                        shift = self.shift(visibility="PLATFORM", post_anonymously=anonymous)
                        response, _ = self.post(worker, f"public-shifts/{shift.id}/express_interest/")
                        self.assertEqual(response.status_code, 201 if verified else 403, response.data)
                        self.assertEqual(ShiftInterest.objects.filter(shift=shift, user=worker).exists(), verified)
        staff = self.worker(employment_type="FULL_TIME", verified=False)
        internal = self.shift(visibility="FULL_PART_TIME")
        response, _ = self.post(staff, f"shifts/{internal.id}/express_interest/")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(ShiftInterest.objects.filter(shift=internal, user=staff).exists())

    def test_unknown_shift_is_not_found(self):
        response, _ = self.post(self.worker(), "shifts/999999/express_interest/")
        self.assertEqual(response.status_code, 404)


class RevealProfileTests(ShiftActionFixture):
    def test_first_reveal_counts_notifies_and_audits(self):
        worker = self.worker()
        shift = self.shift(reveal_quota=1)
        interest = ShiftInterest.objects.create(shift=shift, slot=None, user=worker)

        response, sent = self.post(self.owner, f"shifts/{shift.id}/reveal_profile/", {"user_id": worker.id})
        self.assertEqual(response.status_code, 200, response.data)
        # Owner decision: a revealed candidate shows the work profile, never contact details or the CV.
        self.assertTrue({"id", "first_name", "last_name", "profile_photo", "short_bio", "skills", "role_label",
                         "verified", "ahpra_verified", "rate_preference"} <= set(response.data))
        self.assertFalse({"email", "phone_number", "resume"} & set(response.data))
        self.assertEqual((response.data["id"], response.data["short_bio"]), (worker.id, "Bio"))
        shift.refresh_from_db()
        interest.refresh_from_db()
        self.assertEqual(shift.reveal_count, 1)
        self.assertTrue(shift.revealed_users.filter(pk=worker.pk).exists())
        self.assertTrue(interest.revealed)
        self.assertEqual(ShiftProfileAccessAudit.objects.filter(
            shift=shift, target_user=worker, actor=self.owner,
            action=ShiftProfileAccessAudit.Action.REVEAL_PROFILE).count(), 1)
        [notice] = notifications_for(worker, "shift_profile_revealed")
        self.assertEqual(notice.title, "Profile revealed: Action Pharmacy")
        self.assertEqual([(e["template"], e["to"]) for e in sent], [("emails/shift_reveal.html", [worker.email])])

        again, sent_again = self.post(self.owner, f"shifts/{shift.id}/reveal_profile/", {"user_id": worker.id})
        self.assertEqual(again.status_code, 200)
        self.assertEqual(sent_again, [])
        shift.refresh_from_db()
        self.assertEqual(shift.reveal_count, 1)
        self.assertEqual(len(notifications_for(worker, "shift_profile_revealed")), 1)
        self.assertEqual(ShiftProfileAccessAudit.objects.filter(shift=shift, target_user=worker).count(), 2)

        other = self.worker()
        ShiftInterest.objects.create(shift=shift, slot=None, user=other)
        over_quota, _ = self.post(self.owner, f"shifts/{shift.id}/reveal_profile/", {"user_id": other.id})
        self.assertEqual((over_quota.status_code, over_quota.data["detail"]), (403, "Reveal quota exceeded."))

    def test_revealed_platform_interest_lists_work_profile_without_contacts(self):
        worker = self.worker()
        shift = self.shift(visibility="PLATFORM")
        ShiftInterest.objects.create(shift=shift, slot=None, user=worker, revealed=True)
        response = client_for(self.owner).get(f"{API}shift-interests/?shift={shift.id}")
        self.assertEqual(response.status_code, 200, response.data)
        rows = response.data.get("results", response.data)
        detail = rows[0]["user_detail"]
        self.assertEqual((detail["id"], detail["short_bio"]), (worker.id, "Bio"))
        self.assertIn("skills", detail)
        self.assertFalse({"email", "phone_number", "resume"} & set(detail))

    def test_platform_counteroffer_uses_revealed_work_profile_and_keeps_anonymity(self):
        worker = self.worker()
        shift = self.shift(visibility="PLATFORM")
        offer = ShiftCounterOffer.objects.create(shift=shift, user=worker)
        ShiftCounterOfferSlot.objects.create(offer=offer, slot=shift.slots.first(), proposed_start_time=time(9), proposed_end_time=time(17))
        interest = ShiftInterest.objects.create(shift=shift, user=worker, revealed=False)
        endpoint = f"{API}shifts/{shift.id}/counter-offers/"
        response = client_for(self.owner).get(endpoint)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertIsNone(response.data[0]["user_detail"])

        revealed, _ = self.post(self.owner, f"shifts/{shift.id}/reveal_profile/", {"user_id": worker.id})
        self.assertEqual(revealed.status_code, 200, revealed.data)
        listed = client_for(self.owner).get(endpoint)
        detail = listed.data[0]["user_detail"]
        interest.refresh_from_db()
        from shifts.serializers import ShiftInterestSerializer
        self.assertEqual(detail, ShiftInterestSerializer(interest).data["user_detail"])
        self.assertEqual(detail["role_label"], "Pharmacist")
        self.assertTrue({"skills", "verified", "rate_preference"} <= set(detail))
        self.assertFalse({"email", "phone_number", "resume"} & set(detail))
        batch = client_for(self.owner).get(f"{API}shifts/counter-offers-batch/?shift_ids={shift.id}")
        self.assertEqual(batch.data[str(shift.id)][0]["user_detail"], detail)

        # Network contracts are preserved; this change is bounded to PLATFORM reviews.
        network = self.shift()
        network_offer = ShiftCounterOffer.objects.create(shift=network, user=worker)
        ShiftCounterOfferSlot.objects.create(offer=network_offer, slot=network.slots.first(), proposed_start_time=time(9), proposed_end_time=time(17))
        network_detail = client_for(self.owner).get(f"{API}shifts/{network.id}/counter-offers/").data[0]["user_detail"]
        self.assertEqual(network_detail["email"], worker.email)

    def test_reveal_refusals(self):
        worker = self.worker()
        single = self.shift()
        response, _ = self.post(self.owner, f"shifts/{single.id}/reveal_profile/", {})
        self.assertEqual((response.status_code, response.data["detail"]), (400, "user_id is required."))
        response, _ = self.post(self.owner, f"shifts/{single.id}/reveal_profile/", {"user_id": worker.id})
        self.assertEqual((response.status_code, response.data["detail"]), (
            404, "No ShiftInterest matches the given query."))
        multi = self.shift(single_user_only=False, slots=2)
        response, _ = self.post(self.owner, f"shifts/{multi.id}/reveal_profile/", {"user_id": worker.id})
        self.assertEqual(response.status_code, 404)

    def test_multi_slot_reveal_falls_back_to_shift_level_interest(self):
        worker = self.worker()
        shift = self.shift(single_user_only=False, slots=2)
        slot = shift.slots.order_by("id").first()
        interest = ShiftInterest.objects.create(shift=shift, slot=None, user=worker)
        response, _ = self.post(self.owner, f"shifts/{shift.id}/reveal_profile/", {"user_id": worker.id, "slot_id": slot.id})
        self.assertEqual(response.status_code, 200)
        interest.refresh_from_db()
        self.assertTrue(interest.revealed)
        self.assertEqual(ShiftProfileAccessAudit.objects.get(shift=shift).slot, slot)


class AcceptUserTests(ShiftActionFixture):
    def test_offer_is_created_once_and_refreshed(self):
        worker = self.worker()
        shift = self.shift(fixed_rate=Decimal("70.00"))
        before = timezone.now()

        with queued_emails() as sent, self.captureOnCommitCallbacks(execute=True):
            response = self.owner_client.post(
                f"{API}shifts/{shift.id}/accept_user/", {"user_id": worker.id}, format="json",
            )
        self.assertEqual(response.status_code, 200, response.data)
        offer = ShiftOffer.objects.get(shift=shift, user=worker)
        self.assertEqual(response.data, {"status": f"Offer sent to {worker.get_full_name()}.", "offer_id": offer.id})
        self.assertEqual((offer.status, offer.slot_id, offer.offered_rate), (ShiftOffer.Status.PENDING, None, Decimal("70.00")))
        self.assertIsNone(offer.offered_slot_date)
        self.assertGreaterEqual(offer.expires_at, before + timedelta(hours=48))
        [notice] = notifications_for(worker, "shift_offer_received")
        self.assertEqual(notice.payload["offer_id"], offer.id)
        self.assertEqual([(e["template"], e["subject"]) for e in sent], [("emails/shift_offer.html", "You have a new shift offer")])

        again, sent_again = self.post(self.owner, f"shifts/{shift.id}/accept_user/", {"user_id": worker.id})
        self.assertEqual(again.data, {
            "status": "Offer is already pending candidate confirmation.",
            "offer_id": offer.id,
            "worker_confirmation_required": True,
        })
        self.assertEqual(sent_again, [])

        offer.expires_at = timezone.now() - timedelta(minutes=1)
        offer.save(update_fields=["expires_at"])
        renewed, _ = self.post(self.owner, f"shifts/{shift.id}/accept_user/", {"user_id": worker.id})
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.EXPIRED)
        self.assertNotEqual(renewed.data["offer_id"], offer.id)

    def test_cannot_send_dated_offer_at_occurrence_start_but_future_recurrence_remains_open(self):
        worker = self.worker()
        shift = self.shift(single_user_only=False, slots=1)
        slot = shift.slots.get()
        future_date = slot.date + timedelta(days=7)
        slot.is_recurring = True
        slot.recurring_days = [(slot.date.weekday() + 1) % 7]
        slot.recurring_end_date = future_date
        slot.save(update_fields=['is_recurring', 'recurring_days', 'recurring_end_date'])
        start = datetime.combine(slot.date, slot.start_time, get_pharmacy_timezone(shift.pharmacy))
        route = f'shifts/{shift.id}/accept_user/'
        request = {'user_id': worker.id, 'slot_id': slot.id}

        with mock.patch('shifts.assignment.timezone.now', return_value=start):
            refused, sent = self.post(self.owner, route, {**request, 'slot_date': str(slot.date)})
            self.assertEqual(refused.status_code, 400, refused.data)
            self.assertEqual(sent, [])
            self.assertFalse(shift.offers.exists())
            self.assertFalse(notifications_for(worker, 'shift_offer_received'))
            malformed, _ = self.post(self.owner, route, {**request, 'slot_date': future_date.strftime('%d/%m/%Y')})
            self.assertEqual(malformed.status_code, 400, malformed.data)
            inactive, _ = self.post(self.owner, route, {**request, 'slot_date': str(future_date + timedelta(days=1))})
            self.assertEqual(inactive.status_code, 400, inactive.data)
            self.assertFalse(shift.offers.exists())
            future, _ = self.post(self.owner, route, {**request, 'slot_date': str(future_date)})

        self.assertEqual(future.status_code, 200, future.data)
        accepted_date_offer = ShiftOffer.objects.get(shift=shift, user=worker)
        self.assertEqual(accepted_date_offer.offered_slot_date, future_date)
        self.assertEqual(accepted_date_offer.expires_at, start + timedelta(hours=48))
        # An older client without slot_date intentionally selects the base
        # occurrence; it must not relabel the already stored later offer.
        with mock.patch('shifts.assignment.timezone.now', return_value=start - timedelta(hours=1)):
            legacy, _ = self.post(self.owner, route, request)
        self.assertEqual(legacy.status_code, 200, legacy.data)
        self.assertNotEqual(legacy.data['offer_id'], accepted_date_offer.pk)
        accepted_date_offer.refresh_from_db()
        self.assertEqual(accepted_date_offer.offered_slot_date, future_date)
        self.assertEqual(ShiftOffer.objects.get(pk=legacy.data['offer_id']).offered_slot_date, slot.date)

    def test_dated_offer_refresh_shortens_expiry_but_does_not_reopen_time_window(self):
        worker = self.worker()
        shift = self.shift(single_user_only=False, slots=1)
        slot = shift.slots.get()
        zone = get_pharmacy_timezone(shift.pharmacy)
        start = datetime.combine(slot.date, slot.start_time, zone)
        pending = ShiftOffer.objects.create(shift=shift, user=worker, slot=slot,
            offered_start_time=time(11), expires_at=start + timedelta(hours=2))
        route = f'shifts/{shift.id}/accept_user/'
        request = {'user_id': worker.id, 'slot_id': slot.id, 'slot_date': str(slot.date)}

        with mock.patch('shifts.assignment.timezone.now', return_value=start - timedelta(hours=4)):
            first, sent = self.post(self.owner, route, request)
            self.assertEqual(first.status_code, 200, first.data)
            self.assertEqual(first.data['offer_id'], pending.pk)
            self.assertEqual(sent, [])
            pending.refresh_from_db()
            self.assertEqual(pending.expires_at, start)
            pending.expires_at = start - timedelta(hours=2)
            pending.save(update_fields=['expires_at'])
            again, sent = self.post(self.owner, route, request)

        self.assertEqual(again.status_code, 200, again.data)
        self.assertEqual(again.data['offer_id'], pending.pk)
        self.assertEqual(sent, [])
        pending.refresh_from_db()
        self.assertEqual(pending.expires_at, start - timedelta(hours=2))
        self.assertEqual(shift.offers.count(), 1)

    def test_multi_slot_offer_picks_the_unassigned_slot(self):
        worker = self.worker()
        other = self.worker()
        shift = self.shift(single_user_only=False, slots=2)
        first, second = shift.slots.order_by("id")
        ShiftSlotAssignment.objects.create(shift=shift, slot=first, slot_date=first.date, user=other)

        response, _ = self.post(self.owner, f"shifts/{shift.id}/accept_user/", {"user_id": worker.id})
        self.assertEqual(response.status_code, 200, response.data)
        offer = ShiftOffer.objects.get(pk=response.data["offer_id"])
        self.assertEqual((offer.slot_id, offer.offered_slot_date, offer.offered_rate), (second.id, second.date, Decimal("60.00")))

        locked, _ = self.post(self.owner, f"shifts/{shift.id}/accept_user/", {"user_id": worker.id, "slot_id": str(first.id)})
        self.assertEqual((locked.status_code, locked.data["detail"]), (400, "This slot is already locked or awaiting payment."))

    def test_single_user_shift_locked_by_an_assignment(self):
        worker = self.worker()
        shift = self.shift()
        slot = shift.slots.get()
        ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date, user=self.worker())
        response, _ = self.post(self.owner, f"shifts/{shift.id}/accept_user/", {"user_id": worker.id})
        self.assertEqual((response.status_code, response.data["detail"]), (400, "This shift is already locked or awaiting payment."))
        self.assertFalse(shift.offers.exists())
        missing, _ = self.post(self.owner, f"shifts/{shift.id}/accept_user/", {})
        self.assertEqual((missing.status_code, missing.data["detail"]), (400, "user_id is required"))
        # An additional future recurrence is genuinely open despite the booked first day.
        slot.is_recurring = True
        slot.recurring_days = list(range(7))
        slot.recurring_end_date = slot.date + timedelta(days=1)
        slot.save(update_fields=["is_recurring", "recurring_days", "recurring_end_date"])
        available, _ = self.post(self.owner, f"shifts/{shift.id}/accept_user/", {"user_id": worker.id})
        self.assertEqual(available.status_code, 200, available.data)

    def test_posted_whole_shift_with_only_elapsed_unbooked_occurrences_refuses_offer(self):
        worker = self.worker()
        shift = self.shift()
        slot = shift.slots.get()
        ShiftSlot.objects.filter(pk=slot.pk).update(date=timezone.localdate() - timedelta(days=2))
        response, _ = self.post(self.owner, f"shifts/{shift.id}/accept_user/", {"user_id": worker.id})
        self.assertEqual((response.status_code, response.data["detail"]),
                         (400, "This shift is already locked or awaiting payment."))
        self.assertFalse(shift.offers.exists())

    def test_posted_whole_shift_with_open_dates_can_receive_competing_offers(self):
        shift = self.shift(slots=2)
        first, second = shift.slots.order_by("id")
        ShiftSlotAssignment.objects.create(shift=shift, slot=first, slot_date=first.date, user=self.worker())
        for worker in (self.worker(), self.worker()):
            response, _ = self.post(self.owner, f"shifts/{shift.id}/accept_user/", {"user_id": worker.id})
            self.assertEqual(response.status_code, 200, response.data)
            offer = ShiftOffer.objects.get(pk=response.data["offer_id"])
            self.assertEqual(offer.status, ShiftOffer.Status.PENDING)
        self.assertEqual(shift.slot_assignments.count(), 1)
        self.assertFalse(shift.slot_assignments.filter(slot=second).exists())

    def test_a_worker_cannot_send_offers(self):
        worker = self.worker()
        shift = self.shift()
        response, _ = self.post(worker, f"shifts/{shift.id}/accept_user/", {"user_id": worker.id})
        self.assertEqual(response.status_code, 403)
        self.assertFalse(ShiftOffer.objects.exists())


class CounterOfferTests(ShiftActionFixture):
    def submit(self, worker, shift, slot, rate="75.00"):
        payload = {"slots": [{
            "slot_id": slot.id, "slot_date": str(slot.date), "proposed_start_time": "09:00:00",
            "proposed_end_time": "17:00:00", "proposed_rate": rate,
        }], "message": "Can do"}
        # intentional (replay plan task 2): counter-offer notifications are sent on commit
        with queued_emails() as sent, self.captureOnCommitCallbacks(execute=True):
            response = client_for(worker).post(f"{API}shifts/{shift.id}/counter-offers/", payload, format="json")
        return response, sent

    def test_unverified_workers_can_receive_only_chain_and_organization_offers(self):
        org = Organization.objects.create(name="Booking organization")
        self.pharmacy.organization = org
        self.pharmacy.save(update_fields=["organization"])
        sibling = Pharmacy.objects.create(name="Sibling", owner=self.pharmacy.owner, organization=org)
        chain = Chain.objects.create(name="Booking chain", owner=self.pharmacy.owner)
        chain.pharmacies.add(self.pharmacy, sibling)
        worker = self.worker(employment_type="LOCUM", verified=False)
        Membership.objects.create(user=worker, pharmacy=sibling, role="PHARMACIST", employment_type="FULL_TIME")

        for visibility in ("LOCUM_CASUAL", "OWNER_CHAIN", "ORG_CHAIN", "PLATFORM"):
            with self.subTest(visibility=visibility):
                shift = self.shift(single_user_only=False, visibility=visibility, rate_type="FLEXIBLE")
                slot = shift.slots.get()
                interest, _ = self.post(worker, f"shifts/{shift.id}/express_interest/", {"slot_id": slot.id})
                self.assertEqual(interest.status_code, 403, interest.data)
                submitted, _ = self.submit(worker, shift, slot)
                self.assertEqual(submitted.status_code, 403, submitted.data)
                self.assertFalse(ShiftInterest.objects.filter(shift=shift).exists())
                self.assertFalse(ShiftCounterOffer.objects.filter(shift=shift).exists())

                with mock.patch("onboarding.verification.state.queue_public_recheck") as recheck, \
                        queued_emails(), self.captureOnCommitCallbacks(execute=True):
                    offered = self.owner_client.post(f"{API}shifts/{shift.id}/accept_user/",
                                                     {"user_id": worker.id, "slot_id": slot.id}, format="json")
                chain_offer = visibility in ("OWNER_CHAIN", "ORG_CHAIN")
                notices = AlertEvent.objects.filter(
                    user=self.owner, kind="credential_problem",
                    event_key=f"booking-credential:{shift.pk}:{worker.pk}:pharmacy:{shift.pharmacy_id}",
                )
                if chain_offer:
                    self.assertEqual(offered.status_code, 200, offered.data)
                    credentials = {"ok": False, "code": "booking_onboarding_required"}
                    self.assertEqual(offered.data["worker_credentials"], credentials)
                    recheck.assert_called_once_with(worker)
                    notice = notices.get()
                    self.assertEqual(notice.email_status, 'pending')
                    self.assertIn(worker.get_full_name(), notice.notification.body)
                    self.assertIn(shift.pharmacy.name, notice.notification.body)
                else:
                    self.assertEqual((offered.status_code, offered.data.get("code")), (403, "candidate_ahpra_ineligible"))
                counter = ShiftCounterOffer.objects.create(shift=shift, user=worker)
                ShiftCounterOfferSlot.objects.create(offer=counter, slot=slot, slot_date=slot.date, proposed_start_time=time(9),
                                                     proposed_end_time=time(17), proposed_rate=Decimal("75"))
                accepted, _ = self.post(self.owner, f"shifts/{shift.id}/counter-offers/{counter.id}/accept/")
                counter.refresh_from_db()
                if chain_offer:
                    self.assertEqual(accepted.status_code, 200, accepted.data)
                    self.assertEqual(counter.status, ShiftCounterOffer.Status.ACCEPTED)
                    self.assertEqual(accepted.data["offer_ids"], [offered.data["offer_id"]])
                    self.assertEqual(notices.count(), 1)

                    offer = ShiftOffer.objects.get(pk=offered.data["offer_id"])
                    with mock.patch("shifts.engagement.build_shift_engagement_terms", side_effect=booking_terms_for_contract), \
                            mock.patch("billing.utils.get_billing_state_for_pharmacy", return_value="FREE"):
                        confirmed, _ = self.post(worker, f"shift-offers/{offer.pk}/accept/")
                    self.assertEqual(confirmed.status_code, 200, confirmed.data)
                    offer.refresh_from_db()
                    self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
                    self.assertFalse(shift.slot_assignments.exists())
                    booked = confirm_free_booking(self.owner, offer)
                    self.assertEqual(booked.status_code, 200, booked.data)
                    assignment = ShiftSlotAssignment.objects.get(shift=shift, slot=slot)
                    self.assertEqual((assignment.user_id, assignment.source_offer_id), (worker.pk, offer.pk))
                    self.assertEqual(notices.count(), 1)
                    assignment.delete()  # the next tier books the same hours
                else:
                    self.assertEqual((accepted.status_code, accepted.data.get("code")), (403, "candidate_ahpra_ineligible"))
                    self.assertEqual(counter.status, ShiftCounterOffer.Status.PENDING)
                    self.assertFalse(ShiftOffer.objects.filter(shift=shift).exists())
                    self.assertFalse(notices.exists())

    def test_group_exception_requires_current_membership_at_send_and_accept(self):
        org = Organization.objects.create(name="Booking organization")
        self.pharmacy.organization = org
        self.pharmacy.save(update_fields=["organization"])
        sibling = Pharmacy.objects.create(name="Sibling", owner=self.pharmacy.owner, organization=org)
        same_owner = Pharmacy.objects.create(name="Outside chain", owner=self.pharmacy.owner)
        chain = Chain.objects.create(name="Booking chain", owner=self.pharmacy.owner)
        chain.pharmacies.add(self.pharmacy, sibling)
        worker = self.worker(employment_type=None, verified=False)
        Membership.objects.create(user=worker, pharmacy=same_owner, role="PHARMACIST", employment_type="FULL_TIME")
        for visibility in ("OWNER_CHAIN", "ORG_CHAIN"):
            with self.subTest(visibility=visibility):
                shift = self.shift(visibility=visibility)
                send = f"shifts/{shift.pk}/accept_user/"
                refused, _ = self.post(self.owner, send, {"user_id": worker.pk})
                self.assertEqual((refused.status_code, refused.data["code"]), (403, "candidate_ahpra_ineligible"))
                membership = Membership.objects.create(
                    user=worker, pharmacy=sibling, role="PHARMACIST", employment_type="FULL_TIME",
                )
                offered, _ = self.post(self.owner, send, {"user_id": worker.pk})
                self.assertEqual(offered.status_code, 200, offered.data)
                membership.delete()
                response, _ = self.post(worker, f'shift-offers/{offered.data["offer_id"]}/accept/')
                self.assertEqual(response.status_code, 403, response.data)
                self.assertFalse(shift.slot_assignments.exists())

    def test_public_counteroffer_preserves_onboarding_outcomes_with_enforcement_on_or_off(self):
        for enforcement in (True, False):
            with self.subTest(enforcement=enforcement), override_settings(AHPRA_ENFORCEMENT_ENABLED=enforcement):
                shift = self.shift(single_user_only=False, visibility="PLATFORM", rate_type="FLEXIBLE")
                slot = shift.slots.get()
                cases = [
                    ("missing", make_user("PHARMACIST"), 400,
                     "Please complete your pharmacist onboarding before applying for public shifts."),
                    ("unverified", self.worker(employment_type=None, verified=False), 403,
                     "Verify your profile (email and mobile, plus AHPRA for pharmacists and interns) before applying for public shifts."),
                    ("verified", self.worker(employment_type=None, verified=True), 201, None),
                ]
                for profile_state, worker, expected_status, detail in cases:
                    with self.subTest(profile=profile_state):
                        response, sent = self.submit(worker, shift, slot)
                        self.assertEqual(response.status_code, expected_status, response.data)
                        if detail:
                            self.assertEqual(response.data["detail"], detail)
                            self.assertFalse(ShiftCounterOffer.objects.filter(shift=shift, user=worker).exists())
                            self.assertEqual(sent, [])
                        else:
                            counter = ShiftCounterOffer.objects.get(shift=shift, user=worker)
                            self.assertEqual((response.data["id"], counter.status), (counter.pk, ShiftCounterOffer.Status.PENDING))
                self.assertFalse(ShiftOffer.objects.filter(shift=shift).exists())
                self.assertFalse(ShiftSlotAssignment.objects.filter(shift=shift).exists())

    def test_submit_records_interest_and_notifies_managers(self):
        worker = self.worker()
        shift = self.shift(single_user_only=False, slots=2, rate_type="FLEXIBLE")
        slot = shift.slots.order_by("id").first()

        response, sent = self.submit(worker, shift, slot)
        self.assertEqual(response.status_code, 201, response.data)
        offer = ShiftCounterOffer.objects.get(shift=shift, user=worker)
        self.assertEqual(response.data["id"], offer.id)
        self.assertEqual(offer.status, ShiftCounterOffer.Status.PENDING)
        self.assertTrue(ShiftInterest.objects.filter(shift=shift, slot=slot, user=worker).exists())
        [notice] = notifications_for(self.owner, "shift_counter_offer_received")
        self.assertEqual((notice.title, notice.payload["slot_ids"], notice.payload["slot_id"]),
                         ("New counter offer: Action Pharmacy", [slot.id], slot.id))
        self.assertTrue(notice.body.startswith(f"{worker.get_full_name()} sent a counter offer"))
        self.assertEqual([(e["template"], e["to"]) for e in sent], [("emails/shift_counter_offer.html", [self.owner.email])])

        listed = client_for(self.owner).get(f"{API}shifts/{shift.id}/counter-offers/")
        self.assertEqual([item["id"] for item in listed.data], [offer.id])
        batch = client_for(self.owner).get(f"{API}shifts/counter-offers-batch/?shift_ids={shift.id},{shift.id}")
        self.assertEqual([item["id"] for item in batch.data[str(shift.id)]], [offer.id])
        bad_batch = client_for(self.owner).get(f"{API}shifts/counter-offers-batch/?shift_ids=x")
        self.assertEqual(bad_batch.status_code, 400)

    def test_batch_lists_only_counter_offers_the_caller_may_see(self):
        # O4 N2: the Shift Centres load every visible shift's counter offers in one batch request.
        worker = self.worker()
        own = self.shift(single_user_only=False, slots=1, rate_type="FLEXIBLE")
        own_offer = ShiftCounterOffer.objects.create(shift=own, user=worker)
        ShiftCounterOfferSlot.objects.create(offer=own_offer, slot=own.slots.first(), proposed_start_time=time(9), proposed_end_time=time(17))
        other_owner, other_pharmacy = make_owner_with_pharmacy("Other Pharmacy")
        other = Shift.objects.create(pharmacy=other_pharmacy, created_by=other_owner, role_needed="PHARMACIST",
                                     employment_type="LOCUM", visibility="LOCUM_CASUAL", single_user_only=False)
        other_slot = ShiftSlot.objects.create(shift=other, date=DAY, start_time=time(9), end_time=time(17), rate=Decimal("60.00"))
        other_offer = ShiftCounterOffer.objects.create(shift=other, user=worker)
        ShiftCounterOfferSlot.objects.create(offer=other_offer, slot=other_slot, proposed_start_time=time(9), proposed_end_time=time(17))
        url = f"{API}shifts/counter-offers-batch/?shift_ids={own.id},{other.id}"

        batch = client_for(self.owner).get(url)
        self.assertEqual(batch.status_code, 200, batch.data)
        self.assertEqual([item["id"] for item in batch.data[str(own.id)]], [own_offer.id])
        # Another owner's shift id in the list never returns its offers.
        self.assertEqual(batch.data.get(str(other.id), []), [])
        mirrored = client_for(other_owner).get(url).data
        self.assertEqual([item["id"] for item in mirrored[str(other.id)]], [other_offer.id])
        self.assertEqual(mirrored.get(str(own.id), []), [])
        # The worker sees their own offers on both shifts.
        mine = client_for(worker).get(url).data
        self.assertEqual(([i["id"] for i in mine[str(own.id)]], [i["id"] for i in mine[str(other.id)]]), ([own_offer.id], [other_offer.id]))

    def test_accept_turns_the_counter_offer_into_a_worker_offer(self):
        worker = self.worker()
        shift = self.shift(single_user_only=False, slots=2, rate_type="FLEXIBLE")
        slot = shift.slots.order_by("id").first()
        self.submit(worker, shift, slot)
        counter = ShiftCounterOffer.objects.get()

        with queued_emails() as sent, self.captureOnCommitCallbacks(execute=True):
            response = self.owner_client.post(
                f"{API}shifts/{shift.id}/counter-offers/{counter.id}/accept/", {}, format="json",
            )
        self.assertEqual(response.status_code, 200, response.data)
        generated = ShiftOffer.objects.get(shift=shift, user=worker)
        self.assertEqual(response.data, {
            "detail": "Offer sent for candidate confirmation.",
            "offer_ids": [generated.id],
            "assignment_ids": [],
            "payment_required": False,
            "payment_status": shift.payment_status,
            "worker_confirmation_required": True,
        })
        counter.refresh_from_db()
        self.assertEqual((counter.status, counter.decided_by_id), (ShiftCounterOffer.Status.ACCEPTED, self.owner.id))
        self.assertEqual((generated.slot_id, generated.offered_rate, generated.counter_offer_id, generated.status),
                         (slot.id, Decimal("75.00"), counter.id, ShiftOffer.Status.PENDING))
        [notice] = notifications_for(worker, "shift_counter_offer_accepted")
        self.assertEqual(notice.payload["generated_offer_ids"], [generated.id])
        self.assertEqual([e["template"] for e in sent], ["emails/shift_counter_offer_accepted.html"])

        rejected_after, _ = self.post(self.owner, f"shifts/{shift.id}/counter-offers/{counter.id}/reject/")
        self.assertEqual((rejected_after.status_code, rejected_after.data["detail"]), (400, "Counter offer is not pending."))

    def test_counter_cannot_generate_offer_after_its_effective_proposed_start(self):
        worker = self.worker()
        shift = self.shift(single_user_only=False, slots=2, rate_type='FLEXIBLE', flexible_timing=True)
        slot = shift.slots.order_by('id').first()
        slot.start_time = time(10)
        slot.save(update_fields=['start_time'])
        submitted, _ = self.submit(worker, shift, slot)
        self.assertEqual(submitted.status_code, 201, submitted.data)
        counter = ShiftCounterOffer.objects.get()
        now = datetime.combine(slot.date, time(9, 30), get_pharmacy_timezone(shift.pharmacy))

        with mock.patch('shifts.counter_offers.timezone.now', return_value=now):
            refused, sent = self.post(self.owner, f'shifts/{shift.id}/counter-offers/{counter.id}/accept/')

        self.assertEqual(refused.status_code, 400, refused.data)
        self.assertEqual(sent, [])
        self.assertFalse(shift.offers.exists())
        self.assertFalse(notifications_for(worker, 'shift_counter_offer_accepted'))
        counter.refresh_from_db()
        self.assertEqual(counter.status, ShiftCounterOffer.Status.PENDING)

    def test_pending_offer_updated_by_counter_cannot_expire_after_earlier_proposed_start(self):
        worker = self.worker()
        shift = self.shift(single_user_only=False, slots=2, rate_type='FLEXIBLE', flexible_timing=True)
        slot = shift.slots.order_by('id').first()
        slot.start_time = time(10)
        slot.save(update_fields=['start_time'])
        zone = get_pharmacy_timezone(shift.pharmacy)
        original_end = datetime.combine(slot.date, time(10), zone)
        expected_end = datetime.combine(slot.date, time(9), zone)
        pending = ShiftOffer.objects.create(shift=shift, user=worker, slot=slot,
            offered_slot_date=slot.date, offered_start_time=slot.start_time, expires_at=original_end)
        submitted, _ = self.submit(worker, shift, slot)
        self.assertEqual(submitted.status_code, 201, submitted.data)
        counter = ShiftCounterOffer.objects.get()

        with mock.patch('shifts.counter_offers.timezone.now', return_value=expected_end - timedelta(hours=1)):
            response, _ = self.post(self.owner, f'shifts/{shift.id}/counter-offers/{counter.id}/accept/')

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['offer_ids'], [pending.pk])
        pending.refresh_from_db()
        self.assertEqual(pending.expires_at, expected_end)
        self.assertEqual(pending.offered_start_time, time(9))
        self.assertEqual(shift.offers.count(), 1)
        self.assertFalse(shift.slot_assignments.exists())

    def test_accept_does_not_log_the_request_payload(self):
        worker = self.worker()
        shift = self.shift(single_user_only=False, slots=2, rate_type="FLEXIBLE")
        slot = shift.slots.order_by("id").first()
        self.submit(worker, shift, slot)
        counter = ShiftCounterOffer.objects.get()
        marker = "payload-marker-7f3a"
        with mock.patch.object(logging.Logger, "_log") as emitted:
            response, _ = self.post(self.owner, f"shifts/{shift.id}/counter-offers/{counter.id}/accept/",
                                    {"note": marker})
        self.assertEqual(response.status_code, 200)
        logged = [str(call) for call in emitted.call_args_list if call.args and call.args[0] >= logging.WARNING]
        self.assertFalse([line for line in logged if marker in line or "counter_offer_accept" in line], logged)

    def test_reject_and_refusals(self):
        worker = self.worker()
        shift = self.shift(single_user_only=False, slots=2, rate_type="FLEXIBLE")
        slot = shift.slots.order_by("id").first()
        self.submit(worker, shift, slot)
        counter = ShiftCounterOffer.objects.get()

        by_worker, _ = self.post(worker, f"shifts/{shift.id}/counter-offers/{counter.id}/accept/")
        self.assertEqual(by_worker.status_code, 403)

        response, sent = self.post(self.owner, f"shifts/{shift.id}/counter-offers/{counter.id}/reject/")
        self.assertEqual((response.status_code, response.data), (200, {"detail": "Counter offer rejected."}))
        counter.refresh_from_db()
        self.assertEqual(counter.status, ShiftCounterOffer.Status.REJECTED)
        [notice] = notifications_for(worker, "shift_counter_offer_declined")
        self.assertEqual(notice.payload["slot_ids"], [slot.id])
        self.assertEqual([e["template"] for e in sent], ["emails/shift_counter_offer_rejected.html"])

        accept_rejected, _ = self.post(self.owner, f"shifts/{shift.id}/counter-offers/{counter.id}/accept/",
                                       {"slot_id": slot.id})
        self.assertEqual((accept_rejected.status_code, accept_rejected.data["detail"]), (400, "Counter offer has been rejected."))
        self.assertFalse(ShiftOffer.objects.exists())

    def test_accept_refuses_a_taken_slot(self):
        worker = self.worker()
        shift = self.shift(single_user_only=False, slots=2, rate_type="FLEXIBLE")
        slot = shift.slots.order_by("id").first()
        self.submit(worker, shift, slot)
        counter = ShiftCounterOffer.objects.get()
        ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date, user=self.worker())
        response, _ = self.post(self.owner, f"shifts/{shift.id}/counter-offers/{counter.id}/accept/")
        self.assertEqual((response.status_code, response.data["detail"]), (400, "One or more slots are no longer available."))
        counter.refresh_from_db()
        self.assertEqual(counter.status, ShiftCounterOffer.Status.PENDING)
        self.assertEqual(ShiftCounterOfferSlot.objects.filter(offer=counter).count(), 1)


@override_settings(CELERY_TASK_ALWAYS_EAGER=False)
class OfferNotificationCommitTests(TransactionTestCase):
    """Offer rows and their in-app notice commit before either external transport is attempted."""

    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy("Offer notification pharmacy")
        self.owner_client = client_for(self.owner)
        self.worker = make_user("PHARMACIST", mobile_number="0411111111")
        PharmacistOnboarding.objects.create(user=self.worker, verified=True, short_bio="Bio", rate_preference={})
        Membership.objects.create(
            user=self.worker, pharmacy=self.pharmacy, role="PHARMACIST", employment_type="LOCUM",
            status=Membership.Status.ACCEPTED, is_active=True,
        )

    def request_case(self, kind):
        shift = Shift.objects.create(
            pharmacy=self.pharmacy, created_by=self.owner, role_needed="PHARMACIST", employment_type="LOCUM",
            visibility="LOCUM_CASUAL", single_user_only=False, rate_type="FLEXIBLE",
        )
        slot = ShiftSlot.objects.create(
            shift=shift, date=DAY, start_time=time(9), end_time=time(17), rate=Decimal("70.00"),
        )
        if kind == "counteroffer":
            counter = ShiftCounterOffer.objects.create(shift=shift, user=self.worker, message="Can do")
            ShiftCounterOfferSlot.objects.create(
                offer=counter, slot=slot, slot_date=DAY, proposed_start_time=time(9),
                proposed_end_time=time(17), proposed_rate=Decimal("75.00"),
            )
            return shift, counter, f"{API}shifts/{shift.id}/counter-offers/{counter.id}/accept/", {"slot_id": slot.id}
        return shift, None, f"{API}shifts/{shift.id}/accept_user/", {"user_id": self.worker.id, "slot_id": slot.id}

    def committed_offer(self, shift, counter):
        offer = ShiftOffer.objects.get(shift=shift, user=self.worker)
        self.assertEqual(offer.status, ShiftOffer.Status.PENDING)
        self.assertFalse(ShiftSlotAssignment.objects.filter(shift=shift).exists())
        if counter:
            counter.refresh_from_db()
            self.assertEqual(counter.status, ShiftCounterOffer.Status.ACCEPTED)
        return offer

    def test_announcements_wait_for_outer_commit(self):
        for kind in ("offer", "counteroffer"):
            with self.subTest(kind=kind):
                shift, counter, path, data = self.request_case(kind)
                with mock.patch("notifications.services._deliver_notification") as deliver, \
                        mock.patch("celery.app.base.Celery.send_task") as enqueue:
                    with transaction.atomic():
                        response = self.owner_client.post(path, data, format="json")
                        self.assertEqual(response.status_code, 200, response.data)
                        offer = self.committed_offer(shift, counter)
                        notice = Notification.objects.get(user=self.worker, payload__shift_id=shift.id)
                        deliver.assert_not_called()
                        enqueue.assert_not_called()
                    deliver.assert_called_once()
                    self.assertEqual(deliver.call_args.args[0].pk, notice.pk)
                    enqueue.assert_called_once()
                    self.assertEqual(enqueue.call_args.args[0], "users.tasks.send_email_task")
                    email = enqueue.call_args.kwargs["kwargs"]
                    expected_template = "emails/shift_counter_offer_accepted.html" if counter else "emails/shift_offer.html"
                    self.assertEqual(email["template_name"], expected_template)
                    self.assertEqual(email["recipient_list"], [self.worker.email])
                    self.assertIn(f"offer_id={offer.id}", email["context"]["shift_link"])
                self.assertTrue(Notification.objects.filter(pk=notice.pk).exists())

    def test_rollback_discards_offer_notice_and_external_callbacks(self):
        for kind in ("offer", "counteroffer"):
            with self.subTest(kind=kind):
                shift, counter, path, data = self.request_case(kind)
                with mock.patch("notifications.services._deliver_notification") as deliver, \
                        mock.patch("celery.app.base.Celery.send_task") as enqueue:
                    with self.assertRaisesMessage(RuntimeError, "later business failure"):
                        with transaction.atomic():
                            response = self.owner_client.post(path, data, format="json")
                            self.assertEqual(response.status_code, 200, response.data)
                            self.assertTrue(Notification.objects.filter(user=self.worker, payload__shift_id=shift.id).exists())
                            raise RuntimeError("later business failure")
                    self.assertFalse(ShiftOffer.objects.filter(shift=shift).exists())
                    self.assertFalse(Notification.objects.filter(user=self.worker, payload__shift_id=shift.id).exists())
                    if counter:
                        counter.refresh_from_db()
                        self.assertEqual(counter.status, ShiftCounterOffer.Status.PENDING)
                    deliver.assert_not_called()
                    enqueue.assert_not_called()

    def test_notification_outage_keeps_committed_offer_and_email_attempt(self):
        for kind in ("offer", "counteroffer"):
            with self.subTest(kind=kind):
                shift, counter, path, data = self.request_case(kind)
                with mock.patch("notifications.services._deliver_notification", side_effect=RuntimeError("notification offline")) as deliver, \
                        mock.patch("celery.app.base.Celery.send_task") as enqueue, \
                        self.assertLogs("django.db.backends.base", level="ERROR") as logged:
                    response = self.owner_client.post(path, data, format="json")
                self.assertEqual(response.status_code, 200, response.data)
                self.committed_offer(shift, counter)
                self.assertEqual(Notification.objects.filter(user=self.worker, payload__shift_id=shift.id).count(), 1)
                deliver.assert_called_once()
                enqueue.assert_called_once()
                self.assertTrue(any("notification offline" in record.getMessage() and record.exc_info for record in logged.records))

    def test_queue_outage_keeps_committed_offer_and_notice(self):
        for kind in ("offer", "counteroffer"):
            with self.subTest(kind=kind):
                shift, counter, path, data = self.request_case(kind)
                with mock.patch("notifications.services._deliver_notification") as deliver, \
                        mock.patch("celery.app.base.Celery.send_task", side_effect=RuntimeError("queue offline")) as enqueue, \
                        self.assertLogs("django.db.backends.base", level="ERROR") as logged:
                    response = self.owner_client.post(path, data, format="json")
                self.assertEqual(response.status_code, 200, response.data)
                self.committed_offer(shift, counter)
                self.assertEqual(Notification.objects.filter(user=self.worker, payload__shift_id=shift.id).count(), 1)
                deliver.assert_called_once()
                enqueue.assert_called_once()
                self.assertTrue(any("queue offline" in record.getMessage() and record.exc_info for record in logged.records))

    def test_repeated_requests_preserve_existing_offer_and_announcement_behavior(self):
        for kind in ("offer", "counteroffer"):
            with self.subTest(kind=kind):
                shift, counter, path, data = self.request_case(kind)
                with mock.patch("notifications.services._deliver_notification") as deliver, \
                        mock.patch("celery.app.base.Celery.send_task") as enqueue:
                    first = self.owner_client.post(path, data, format="json")
                    repeated = self.owner_client.post(path, data, format="json")
                self.assertEqual(first.status_code, 200, first.data)
                self.assertEqual(repeated.status_code, 200, repeated.data)
                offer = self.committed_offer(shift, counter)
                id_field = "offer_ids" if counter else "offer_id"
                expected_id = [offer.id] if counter else offer.id
                self.assertEqual(first.data[id_field], expected_id)
                self.assertEqual(repeated.data[id_field], expected_id)
                # Counteroffer reacceptance currently announces its refreshed offer; ordinary pending offers do not.
                expected_attempts = 2 if counter else 1
                self.assertEqual(deliver.call_count, expected_attempts)
                self.assertEqual(enqueue.call_count, expected_attempts)


class RejectShiftTests(ShiftActionFixture):
    def test_whole_shift_rejection_prompts_escalation_once(self):
        worker = self.worker()
        shift = self.shift(single_user_only=False, slots=2)

        with self.captureOnCommitCallbacks() as on_commit:
            response, sent = self.post(worker, f"shifts/{shift.id}/reject/")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(ShiftRejection.objects.filter(shift=shift, user=worker).count(), 2)
        self.assertEqual(len(response.data), 2)
        self.assertEqual([(e["template"], e["to"]) for e in sent], [("emails/shift_rejected.html", [self.owner.email])])
        self.assertEqual(len(on_commit), 1)  # the e-mail's own in-app notification is dispatched after commit
        self.assertEqual(sent[0]["subject"], f"Shift Update: {worker.get_full_name()} has declined your shift")

        again, sent_again = self.post(worker, f"shifts/{shift.id}/reject/")
        self.assertEqual(again.status_code, 200)
        self.assertEqual(sent_again, [])

    def test_single_user_rejection_and_refusals(self):
        worker = self.worker()
        single = self.shift()
        response, _ = self.post(worker, f"shifts/{single.id}/reject/")
        self.assertEqual(response.status_code, 201)
        self.assertIsNone(ShiftRejection.objects.get(shift=single).slot)

        multi = self.shift(single_user_only=False, slots=1)
        slot = multi.slots.get()
        cases = {
            "not a list": ({"slot_ids": 5}, "slot_ids must be a list."),
            "bad value": ({"slot_id": "x"}, "Invalid slot_id: x"),
            "unknown slot": ({"slot_ids": [999999]}, "Invalid slot_id(s): [999999]"),
            "bad date": ({"slot_id": slot.id, "slot_date": "10/10/2030"}, "Invalid slot_date format, use YYYY-MM-DD"),
        }
        for label, (payload, detail) in cases.items():
            with self.subTest(label):
                refused, _ = self.post(worker, f"shifts/{multi.id}/reject/", payload)
                self.assertEqual((refused.status_code, refused.data["detail"]), (400, detail))

        slotless = self.shift(single_user_only=False, slots=0)
        refused, _ = self.post(worker, f"shifts/{slotless.id}/reject/")
        self.assertEqual((refused.status_code, refused.data["detail"]), (400, "No slots are available to reject."))


class ShareAndEscalateTests(ShiftActionFixture):
    def test_share_link_requires_platform_visibility(self):
        shift = self.shift()
        response, _ = self.post(self.owner, f"shifts/{shift.id}/generate-share-link/")
        self.assertEqual((response.status_code, response.data["detail"]), (
            400, "You must escalate this shift to platform level before it can be shared."))
        shift.visibility = "PLATFORM"
        shift.save(update_fields=["visibility"])
        old_token = shift.share_token
        response, _ = self.post(self.owner, f"shifts/{shift.id}/generate-share-link/")
        shift.refresh_from_db()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, {"share_token": str(shift.share_token)})
        self.assertNotEqual(shift.share_token, old_token)

    def test_manual_escalation(self):
        shift = self.shift(visibility="FULL_PART_TIME")
        response, _ = self.post(self.owner, f"shifts/{shift.id}/escalate/")
        shift.refresh_from_db()
        self.assertEqual((response.status_code, response.data["detail"]), (200, "Shift escalated to LOCUM_CASUAL."))
        self.assertEqual(shift.visibility, "LOCUM_CASUAL")
        self.assertIsNotNone(shift.escalate_to_locum_casual)

        invalid, _ = self.post(self.owner, f"shifts/{shift.id}/escalate/", {"target_visibility": "NOPE"})
        self.assertEqual(invalid.status_code, 400)
        self.assertTrue(invalid.data["detail"].startswith("Invalid target_visibility. Must be one of"))
        backwards, _ = self.post(self.owner, f"shifts/{shift.id}/escalate/", {"target_visibility": "FULL_PART_TIME"})
        self.assertEqual(backwards.data["detail"], "Shift is already at or above that visibility level.")
        to_top, _ = self.post(self.owner, f"shifts/{shift.id}/escalate/", {"target_visibility": "PLATFORM"})
        self.assertEqual(to_top.data["detail"], "Shift escalated to PLATFORM.")
        beyond, _ = self.post(self.owner, f"shifts/{shift.id}/escalate/")
        self.assertEqual(beyond.data["detail"], "Already at the highest escalation level.")


class ManualAssignTests(ShiftActionFixture):
    def test_malformed_slot_date_and_published_roster_are_refused(self):
        # Regression: a JSON slot_date used to reach ShiftSlotAssignment.save() as a string and crash the
        # published-roster guard, and a published roster week raised a server error instead of a refusal.
        staff = self.worker("FULL_TIME")
        shift = self.shift(single_user_only=False, slots=1)
        slot = shift.slots.get()
        bad, _ = self.post(self.owner, f"shifts/{shift.id}/manual-assign/",
                           {"user_id": staff.id, "assignments": [{"slot_id": slot.id, "slot_date": "10/10/2030"}]})
        self.assertEqual((bad.status_code, bad.data["detail"]), (400, "Invalid slot_date format, use YYYY-MM-DD"))

        RosterPeriod.objects.create(
            pharmacy=self.pharmacy, week_start=slot.date - timedelta(days=slot.date.weekday()),
            status=RosterPeriod.Status.PUBLISHED,
        )
        published, _ = self.post(self.owner, f"shifts/{shift.id}/manual-assign/",
                                 {"user_id": staff.id, "assignments": [{"slot_id": slot.id, "slot_date": str(slot.date)}]})
        self.assertEqual(published.status_code, 400)
        self.assertIn("published roster", str(published.data))
        self.assertFalse(ShiftSlotAssignment.objects.exists())

    def test_direct_staff_are_rostered_and_notified(self):
        staff = self.worker("FULL_TIME")
        shift = self.shift(single_user_only=False, slots=2)
        first, second = shift.slots.order_by("id")
        payload = {"user_id": staff.id, "assignments": [
            {"slot_id": first.id, "slot_date": str(first.date)},
            {"slot_id": second.id},  # skipped: no date
        ]}
        response, _ = self.post(self.owner, f"shifts/{shift.id}/manual-assign/", payload)
        self.assertEqual(response.status_code, 200, response.data)
        assignment = ShiftSlotAssignment.objects.get(shift=shift)
        self.assertEqual(response.data, {
            "detail": f"1 slot(s) rostered for {staff.get_full_name()}",
            "assignment_ids": [assignment.id],
        })
        self.assertEqual((assignment.user_id, assignment.slot_id, assignment.is_rostered, assignment.unit_rate),
                         (staff.id, first.id, True, Decimal("0.00")))
        self.assertEqual(assignment.rate_reason, {"source": "Rostered manual assign"})
        [notice] = notifications_for(staff, "shift_assigned")
        self.assertEqual(notice.payload["assignment_ids"], [assignment.id])

        again, _ = self.post(self.owner, f"shifts/{shift.id}/manual-assign/", payload)
        self.assertEqual(again.data["assignment_ids"], [assignment.id])
        self.assertEqual(ShiftSlotAssignment.objects.filter(shift=shift).count(), 1)

    def test_inactive_former_staff_cannot_be_manually_rostered(self):
        staff = self.worker("FULL_TIME")
        Membership.objects.filter(user=staff, pharmacy=self.pharmacy).update(
            is_active=False,
            status=Membership.Status.LEFT,
        )
        shift = self.shift(single_user_only=False, slots=1)
        slot = shift.slots.get()
        response, _ = self.post(
            self.owner,
            f"shifts/{shift.id}/manual-assign/",
            {"user_id": staff.id, "assignments": [{"slot_id": slot.id, "slot_date": str(slot.date)}]},
        )
        self.assertEqual(response.status_code, 400)
        self.assertTrue(response.data["detail"].startswith(
            "Only direct full-time, part-time or casual pharmacy staff"
        ))
        self.assertFalse(ShiftSlotAssignment.objects.filter(shift=shift).exists())

    def test_manual_assign_rolls_back_earlier_slots_when_a_later_slot_is_locked(self):
        staff = self.worker("FULL_TIME")
        shift = self.shift(single_user_only=False, slots=2)
        first, second = shift.slots.order_by("id")
        second.date = first.date + timedelta(days=7)
        second.save(update_fields=["date"])

        RosterPeriod.objects.create(
            pharmacy=self.pharmacy,
            week_start=second.date - timedelta(days=second.date.weekday()),
            status=RosterPeriod.Status.PUBLISHED,
        )
        response, _ = self.post(
            self.owner,
            f"shifts/{shift.id}/manual-assign/",
            {
                "user_id": staff.id,
                "assignments": [
                    {"slot_id": first.id, "slot_date": str(first.date)},
                    {"slot_id": second.id, "slot_date": str(second.date)},
                ],
            },
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("published roster", str(response.data))
        self.assertFalse(
            ShiftSlotAssignment.objects.filter(shift=shift).exists(),
            "manual assignment must be all-or-nothing across the submitted slot list",
        )

    def test_refusals(self):
        shift = self.shift(single_user_only=False, slots=1)
        locum = self.worker("LOCUM")
        response, _ = self.post(self.owner, f"shifts/{shift.id}/manual-assign/", {"user_id": locum.id, "assignments": []})
        self.assertEqual(response.status_code, 400)
        self.assertTrue(response.data["detail"].startswith("Only direct full-time, part-time or casual pharmacy staff"))
        missing, _ = self.post(self.owner, f"shifts/{shift.id}/manual-assign/", {"assignments": []})
        self.assertEqual((missing.status_code, missing.data["detail"]), (400, "user_id and assignments list are required."))
        by_worker, _ = self.post(locum, f"shifts/{shift.id}/manual-assign/", {"user_id": locum.id, "assignments": []})
        self.assertEqual(by_worker.status_code, 403)


class MemberStatusTests(ShiftActionFixture):
    def test_statuses_for_each_member(self):
        shift = self.shift(visibility="FULL_PART_TIME")
        interested, rejected, assigned, offered, silent = (self.worker("FULL_TIME") for _ in range(5))
        ShiftInterest.objects.create(shift=shift, slot=None, user=interested)
        ShiftRejection.objects.create(shift=shift, slot=None, user=rejected)
        slot = shift.slots.get()
        ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=slot.date, user=assigned)
        offer = ShiftOffer.objects.create(shift=shift, user=offered, offered_rate=Decimal("61.00"),
                                          expires_at=timezone.now() + timedelta(hours=1))

        response = client_for(self.owner).get(f"{API}shifts/{shift.id}/member_status/")
        self.assertEqual(response.status_code, 200)
        rows = {row["user_id"]: row for row in response.data}
        self.assertEqual({user: rows[user.id]["status"] for user in (interested, rejected, assigned, offered, silent)}, {
            interested: "interested", rejected: "rejected", assigned: "accepted", offered: "no_response",
            silent: "no_response",
        })
        self.assertEqual(set(rows[silent.id]), {
            "user_id", "name", "employment_type", "role", "status", "is_member", "membership_id", "pharmacy_id",
            "pharmacy_name", "organization_id", "organization_name", "visibility_level", "pending_confirmation",
            "pending_offer_id", "pending_confirmation_counter_offer", "awaiting_payment", "awaiting_payment_offer_id",
            "awaiting_payment_counter_offer", "user_detail",
        })
        # Members and favourites carry their work profile for the review dialog, never a CV.
        self.assertIn("skills", rows[silent.id]["user_detail"])
        self.assertNotIn("resume", rows[silent.id]["user_detail"])
        pending = rows[offered.id]
        self.assertEqual((pending["pending_confirmation"], pending["pending_offer_id"]), (True, offer.id))
        synthetic = pending["pending_confirmation_counter_offer"]
        self.assertEqual((synthetic["id"], synthetic["status"], synthetic["slots"][0]["proposed_rate"]),
                         (None, "ACCEPTED", Decimal("61.00")))
        self.assertEqual(rows[silent.id]["visibility_level"], "FULL_PART_TIME")

        locum_view = client_for(self.owner).get(f"{API}shifts/{shift.id}/member_status/?visibility=LOCUM_CASUAL")
        self.assertEqual(locum_view.data, [])

    def test_member_status_refusals(self):
        public = self.shift(visibility="PLATFORM")
        response = client_for(self.owner).get(f"{API}shifts/{public.id}/member_status/")
        self.assertEqual(response.status_code, 400)
        self.assertTrue(response.data["detail"].startswith("Member status is not applicable for Public shifts"))
        multi = self.shift(single_user_only=False, slots=2)
        response = client_for(self.owner).get(f"{API}shifts/{multi.id}/member_status/")
        self.assertEqual((response.status_code, response.data["detail"]), (
            400, "slot_id is required for multi-slot shifts via this endpoint."))


class ShiftTenantIsolationContracts(TestCase):
    def setUp(self):
        self.owner_a, self.a = make_owner_with_pharmacy("PR200 A")
        self.owner_b, self.b = make_owner_with_pharmacy("PR200 B")
        self.outsider = make_user("PHARMACIST")
        self.day = date.today() + timedelta(days=21)

    def test_f04_private_staff_member_status_denies_external_shift_viewer(self):
        shift = Shift.objects.create(
            pharmacy=self.b, created_by=self.owner_b,
            role_needed="PHARMACIST", employment_type="LOCUM",
            visibility="PLATFORM", single_user_only=True,
        )
        member, _membership = make_staff_member(self.b, role="PHARMACIST")
        outsider = client_for(self.outsider)
        response = outsider.get(
            f"/api/v1/shifts/{shift.pk}/member_status/?visibility=FULL_PART_TIME"
        )
        self.assertIn(response.status_code, (403, 404), response.data)
        manager_response = client_for(self.owner_b).get(
            f"/api/v1/shifts/{shift.pk}/member_status/?visibility=FULL_PART_TIME"
        )
        self.assertEqual(manager_response.status_code, 200, manager_response.data)

    def test_f04_shift_patch_denies_cross_tenant_and_paid_override(self):
        shift = Shift.objects.create(
            pharmacy=self.a, created_by=self.owner_a,
            role_needed="PHARMACIST", employment_type="LOCUM",
            visibility="LOCUM_CASUAL", payment_status="PENDING",
        )
        client = client_for(self.owner_a)
        client.raise_request_exception = False
        response = client.patch(
            f"/api/v1/shifts/{shift.pk}/",
            {"pharmacy": self.b.pk, "payment_status": "PAID"}, format="json",
        )
        self.assertIn(response.status_code, (400, 403, 404), response.data)
        shift.refresh_from_db()
        self.assertEqual(shift.pharmacy_id, self.a.pk)
        self.assertEqual(shift.payment_status, "PENDING")


class BookingSafetyTests(ShiftActionFixture):
    def offer(self, shift, worker, **extra):
        slot = shift.slots.first() if not shift.single_user_only else None
        return ShiftOffer.objects.create(shift=shift, slot=slot, user=worker, **extra)

    def accept(self, offer, payment=True):
        from billing.utils import BILLING_STATE_PAYMENT_REQUIRED
        with mock.patch('shifts.engagement.build_shift_engagement_terms', side_effect=booking_terms_for_contract), \
                mock.patch('billing.utils.get_billing_state_for_pharmacy',
                           return_value=BILLING_STATE_PAYMENT_REQUIRED if payment else 'FREE'), \
                mock.patch('shifts.offers.notify_shift_users'), mock.patch('shifts.offers.async_task'), \
                mock.patch('shifts.offers.send_shift_payment_finalized_notifications'), \
                self.captureOnCommitCallbacks(execute=True):
            return client_for(offer.user).post(f'{API}shift-offers/{offer.id}/accept/', {}, format='json')

    def test_expired_offer_pages_order_by_update_and_id_within_the_current_worker(self):
        from shifts.offers import ShiftOfferViewSet

        worker = self.worker(employment_type=None, verified=True)
        other_worker = self.worker(employment_type=None, verified=True)
        shift = self.shift(single_user_only=False, slots=4)
        slots = list(shift.slots.order_by('pk'))
        owned = ShiftOffer.objects.bulk_create([
            ShiftOffer(user=worker, shift=shift, slot=slot, status=ShiftOffer.Status.EXPIRED) for slot in slots
        ])
        now = timezone.now()
        ShiftOffer.objects.filter(pk__in=[offer.pk for offer in owned[:3]]).update(updated_at=now)
        # The highest ID is the oldest edit, so reversing IDs alone is wrong.
        ShiftOffer.objects.filter(pk=owned[-1].pk).update(updated_at=now - timedelta(hours=1))
        ShiftOffer.objects.create(user=other_worker, shift=shift, slot=slots[0], status=ShiftOffer.Status.EXPIRED)

        client = client_for(worker)
        with mock.patch.object(ShiftOfferViewSet.pagination_class, 'page_size', 2), \
                mock.patch('shifts.engagement.build_shift_engagement_terms', return_value={}):
            first = client.get(f'{API}shift-offers/', {'status': 'EXPIRED', 'page': 1})
            second = client.get(f'{API}shift-offers/', {'status': 'EXPIRED', 'page': 2})
        self.assertEqual((first.status_code, second.status_code), (200, 200))
        self.assertEqual(first.data['count'], 4)
        self.assertEqual([item['id'] for item in first.data['results']], [owned[2].pk, owned[1].pk])
        self.assertEqual([item['id'] for item in second.data['results']], [owned[0].pk, owned[3].pk])
        self.assertIsNone(second.data['next'])

    def test_accept_freezes_payment_window_without_reserving_posted_work(self):
        shift = self.shift(single_user_only=False)
        worker = self.worker(employment_type=None, verified=True)
        slot = shift.slots.first()
        slot.date = timezone.localdate() + timedelta(days=3)
        slot.save(update_fields=['date'])
        offer = self.offer(shift, worker, offered_slot_date=slot.date)
        now = timezone.now()
        with mock.patch('django.utils.timezone.now', return_value=now):
            response = self.accept(offer)
        self.assertEqual(response.status_code, 200, response.data)
        offer.refresh_from_db()
        self.assertEqual(offer.pay_by_at, now + timedelta(hours=48))
        from shifts.assignment import slot_locked_for_shift_offer
        self.assertFalse(slot_locked_for_shift_offer(shift=shift, slot=slot))
        self.assertFalse(shift.slot_assignments.exists())
        self.assertFalse(shift.fulfillment_checkouts.exists())

    def offer_preview(self, offer, viewer):
        with mock.patch('shifts.engagement.build_shift_engagement_terms', side_effect=booking_terms_for_contract):
            return client_for(viewer).get(f'{API}shift-offers/{offer.pk}/')

    def test_q22_warns_only_the_worker_and_allows_posted_intent_without_assigning(self):
        worker = self.worker()
        first = self.offer(self.shift(), worker)
        self.assertEqual(self.accept(first, payment=False).status_code, 200)
        response = confirm_free_booking(self.owner, first)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(first.slot_assignments.exists())
        offer = self.offer(self.shift(), worker)

        worker_preview = self.offer_preview(offer, worker)
        self.assertEqual(worker_preview.status_code, 200, worker_preview.data)
        terms = worker_preview.data['engagement_terms_preview']
        self.assertIs(terms['schedule_overlap_warning'], True)
        from shifts.engagement import shift_engagement_terms_version
        with mock.patch('shifts.engagement.build_shift_engagement_terms', side_effect=booking_terms_for_contract) as build:
            canonical = build(shift=offer.shift, user=offer.user, offer=offer)
        self.assertEqual(terms['terms_version'], shift_engagement_terms_version(canonical))
        listing = client_for(worker).get(f'{API}shift-offers/?status=PENDING')
        self.assertEqual(listing.status_code, 200, listing.data)
        offers = listing.data.get('results', []) if isinstance(listing.data, dict) else listing.data
        pending = next(row for row in offers if row['id'] == offer.pk)
        self.assertNotIn('schedule_overlap_warning', pending['engagement_terms_preview'] or {})
        manager_preview = self.offer_preview(offer, self.owner)
        self.assertEqual(manager_preview.status_code, 200, manager_preview.data)
        self.assertNotIn('schedule_overlap_warning', manager_preview.data['engagement_terms_preview'] or {})
        unrelated = self.offer_preview(offer, self.worker())
        self.assertEqual(unrelated.status_code, 404, unrelated.data)

        response = self.accept(offer)

        self.assertEqual(response.status_code, 200, response.data)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.assertNotIn('schedule_overlap_warning', offer.engagement_terms_snapshot)
        self.assertFalse(offer.slot_assignments.exists())
        self.assertFalse(offer.shift.fulfillment_checkouts.exists())
        fee_preview = client_for(self.owner).post(f'{API}billing/charge-fulfillment/{offer.shift_id}/preview/',
            {'offer_ids': [offer.pk]}, format='json')
        self.assertIn(fee_preview.status_code, (400, 409), fee_preview.data)
        self.assertEqual(fee_preview.data['code'], 'worker_booking_overlap')
        self.assertEqual(fee_preview.data['detail'], 'This booking overlaps another item in the worker’s schedule.')
        refused = confirm_free_booking(self.owner, offer)
        self.assertIn(refused.status_code, (400, 409), refused.data)
        self.assertEqual(refused.data['code'], 'worker_booking_overlap')
        self.assertEqual(refused.data['detail'], 'This booking overlaps another item in the worker’s schedule.')
        self.assertFalse(offer.slot_assignments.exists())

    def test_q22_warns_about_other_unpaid_intent_but_not_expired_or_released_work(self):
        worker = self.worker()
        held = self.offer(self.shift(), worker)
        self.assertEqual(self.accept(held).status_code, 200)
        offer = self.offer(self.shift(), worker)
        preview = self.offer_preview(offer, worker)
        self.assertEqual(preview.status_code, 200, preview.data)
        self.assertIs(preview.data['engagement_terms_preview']['schedule_overlap_warning'], True)
        held.status = ShiftOffer.Status.EXPIRED
        held.save(update_fields=['status'])
        slot = held.shift.slots.first()
        ShiftSlotAssignment.objects.create(
            shift=held.shift, slot=slot, slot_date=slot.date, user=worker, cover_released_at=timezone.now(),
        )
        preview = self.offer_preview(offer, worker)
        self.assertEqual(preview.status_code, 200, preview.data)
        self.assertIs(preview.data['engagement_terms_preview']['schedule_overlap_warning'], False)

    def test_q22_hard_confirmation_uses_frozen_assignment_hours_not_slot_template(self):
        from billing.platform_invoice_test_support import configure_platform_invoice_contract

        configure_platform_invoice_contract(self)
        self.owner.date_joined = timezone.now() - timedelta(days=120)
        self.owner.save(update_fields=['date_joined'])
        worker = self.worker()
        assigned_shift = self.shift(is_roster_container=True)
        slot = assigned_shift.slots.first()
        slot.start_time, slot.end_time = time(22), time(23)
        slot.save(update_fields=['start_time', 'end_time'])
        ShiftSlotAssignment.objects.create(shift=assigned_shift, slot=slot, slot_date=slot.date, user=worker,
            is_rostered=True, engagement_terms_snapshot={
                'occurrences': [{'slot_id': slot.pk, 'date': str(slot.date),
                                 'start_time': '10:00:00', 'end_time': '12:00:00'}],
            })
        offer = self.offer(self.shift(), worker)

        self.assertIs(self.offer_preview(offer, worker).data['engagement_terms_preview']['schedule_overlap_warning'], True)
        self.assertEqual(self.accept(offer).status_code, 200)
        refused = confirm_free_booking(self.owner, offer)
        self.assertEqual(refused.status_code, 400, refused.data)
        self.assertEqual(refused.data['code'], 'worker_booking_overlap')
        self.assertFalse(offer.slot_assignments.exists())
        with (mock.patch('billing.posted_trial.is_billing_active', return_value=True),
                mock.patch('billing.views.get_billing_state_for_account', return_value='PAYMENT_REQUIRED'),
                mock.patch('billing.stripe_support.stripe.checkout.Session.create') as provider):
            paid = client_for(self.owner).post(f'{API}billing/charge-fulfillment/{offer.shift_id}/',
                {'offer_ids': [offer.pk]}, format='json')
        self.assertEqual(paid.status_code, 400, paid.data)
        self.assertEqual(paid.data['code'], 'worker_booking_overlap')
        self.assertFalse(offer.shift.fulfillment_checkouts.exists())
        provider.assert_not_called()

    def test_q22_posted_intent_still_rejects_an_overlapping_selection(self):
        shift = self.shift(slots=2)
        shift.slots.update(date=DAY)
        offer = self.offer(shift, self.worker())

        response = self.accept(offer)

        self.assertIn(response.status_code, (400, 409), response.data)
        self.assertEqual(response.data['code'], 'worker_booking_overlap')
        self.assertEqual(response.data['detail'], 'The selected shifts overlap each other.')
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.PENDING)
        self.assertFalse(offer.slot_assignments.exists())

    def test_bl12_finalization_rechecks_for_a_roster_assignment_after_acceptance(self):
        from rest_framework.exceptions import ValidationError
        from shifts.finalize import finalize_shift_offer

        worker = self.worker()
        offer = self.offer(self.shift(), worker)
        self.assertEqual(self.accept(offer).status_code, 200)
        other = self.shift()
        slot = other.slots.get()
        ShiftSlotAssignment.objects.create(
            shift=other, slot=slot, slot_date=slot.date, user=worker, is_rostered=True,
        )

        with self.assertRaisesMessage(ValidationError, 'This booking overlaps another item in the worker’s schedule.'):
            finalize_shift_offer(offer)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.assertFalse(offer.shift.slot_assignments.exists())

    def test_bl12_posted_acceptance_does_not_hold_worker_but_confirmation_checks_overlap(self):
        worker = self.worker()
        held = self.offer(self.shift(), worker)
        second = self.offer(self.shift(), worker)
        self.assertEqual(self.accept(held).status_code, 200)
        self.assertEqual(self.accept(second, payment=False).status_code, 200)
        self.assertFalse(held.slot_assignments.exists())
        self.assertFalse(second.slot_assignments.exists())
        response = confirm_free_booking(self.owner, held)
        self.assertEqual(response.status_code, 200, response.data)
        refused = confirm_free_booking(self.owner, second)
        self.assertIn(refused.status_code, (400, 409), refused.data)
        self.assertEqual(refused.data['code'], 'worker_booking_overlap')
        self.assertEqual(refused.data['detail'], 'This booking overlaps another item in the worker’s schedule.')
        self.assertEqual(held.slot_assignments.count(), 1)
        self.assertFalse(second.slot_assignments.exists())
        held.refresh_from_db()
        self.assertEqual(held.status, ShiftOffer.Status.ACCEPTED)
        self.assertEqual(ShiftSlotAssignment.objects.get(user=worker).source_offer_id, held.pk)

    def test_bl12_internal_roster_still_rejects_an_overlapping_unpaid_hold(self):
        worker = self.worker()
        held = self.offer(self.shift(is_roster_container=True), worker)
        self.assertEqual(self.accept(held).status_code, 200)
        second = self.offer(self.shift(is_roster_container=True), worker)
        refused = self.accept(second, payment=False)
        self.assertIn(refused.status_code, (400, 409), refused.data)
        self.assertEqual(refused.data['code'], 'worker_booking_overlap')
        held.refresh_from_db()
        second.refresh_from_db()
        self.assertEqual(held.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.assertEqual(second.status, ShiftOffer.Status.PENDING)

    def test_finalization_rejects_a_pricing_error_without_assigning(self):
        from rest_framework.exceptions import ValidationError
        from shifts.finalize import finalize_shift_offer

        offer = self.offer(self.shift(), self.worker(), status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        with mock.patch('shifts.finalize.get_locked_rate_for_slot', return_value=(Decimal('0'), {'error': 'missing wage'})):
            with self.assertRaises(ValidationError) as refusal:
                finalize_shift_offer(offer)
        self.assertEqual(refusal.exception.detail['code'], 'booking_rate_unavailable')
        self.assertFalse(offer.slot_assignments.exists())
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)

    def test_finalization_accepts_intentional_timesheet_only_zero(self):
        from shifts.finalize import finalize_shift_offer

        offer = self.offer(
            self.shift(is_roster_container=True, visibility='FULL_PART_TIME'),
            self.worker(employment_type='FULL_TIME'),
            status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
            engagement_kind='STAFF_EMPLOYMENT', settlement_channel='TIMESHEET_ONLY',
        )
        reason = {'source': 'StaffEmployment', 'settlement_channel': 'TIMESHEET_ONLY'}
        with mock.patch('shifts.finalize.get_locked_rate_for_slot', return_value=(Decimal('0'), reason)) as pricing:
            finalize_shift_offer(offer)
        self.assertEqual(pricing.call_args.kwargs['staff_terms']['settlement_channel'], 'TIMESHEET_ONLY')
        assignment = offer.slot_assignments.get()
        self.assertEqual((assignment.unit_rate, assignment.rate_reason), (Decimal('0'), reason))
        self.assertEqual((assignment.engagement_kind, assignment.settlement_channel),
                         ('STAFF_EMPLOYMENT', 'TIMESHEET_ONLY'))

    def test_finalization_does_not_treat_a_pricing_reason_as_staff_authority(self):
        from rest_framework.exceptions import ValidationError
        from shifts.finalize import finalize_shift_offer

        offer = self.offer(self.shift(), self.worker(), status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        reason = {'source': 'StaffEmployment', 'settlement_channel': 'TIMESHEET_ONLY'}
        with mock.patch('shifts.finalize.get_locked_rate_for_slot', return_value=(Decimal('0'), reason)):
            with self.assertRaises(ValidationError) as refusal:
                finalize_shift_offer(offer)
        self.assertIn('50.00', str(refusal.exception.detail['agreed_rate']))
        self.assertFalse(offer.slot_assignments.exists())
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)

    def test_bl12_touching_edges_are_allowed(self):
        worker = self.worker()
        first = self.offer(self.shift(), worker)
        self.assertEqual(self.accept(first, payment=False).status_code, 200)
        response = confirm_free_booking(self.owner, first)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(first.slot_assignments.exists())
        second = self.offer(self.shift(), worker)
        second.shift.slots.update(start_time=time(17), end_time=time(19))

        response = self.accept(second, payment=False)

        self.assertEqual(response.status_code, 200, response.data)

    def test_bl12_cancelled_assignment_and_inactive_offers_are_ignored(self):
        worker = self.worker()
        booked = self.offer(self.shift(), worker)
        self.assertEqual(self.accept(booked, payment=False).status_code, 200)
        response = confirm_free_booking(self.owner, booked)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(booked.slot_assignments.exists())
        booked.slot_assignments.get().delete()
        for state in (ShiftOffer.Status.EXPIRED, ShiftOffer.Status.DECLINED):
            self.offer(self.shift(), worker, status=state)
        response = self.accept(self.offer(self.shift(), worker), payment=False)

        self.assertEqual(response.status_code, 200, response.data)

    def test_bl12_accept_compares_overnight_work_in_absolute_time(self):
        worker = self.worker()
        self.pharmacy.timezone = 'Australia/Perth'
        self.pharmacy.save(update_fields=['timezone'])
        overnight = self.shift(single_user_only=False)
        overnight.slots.update(start_time=time(22), end_time=time(6))
        # The negotiated Perth end of 07:00 is 09:00 in Brisbane.
        held = self.offer(overnight, worker, offered_end_time=time(7), offered_slot_date=DAY)
        self.assertEqual(self.accept(held).status_code, 200)
        response = confirm_free_booking(self.owner, held)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(held.slot_assignments.exists())
        _, other_pharmacy = make_owner_with_pharmacy('Brisbane overlap')
        other_pharmacy.timezone = 'Australia/Brisbane'
        other_pharmacy.save(update_fields=['timezone'])
        second = self.shift()
        Shift.objects.filter(pk=second.pk).update(pharmacy=other_pharmacy)
        second.slots.update(date=DAY + timedelta(days=1), start_time=time(8, 30), end_time=time(10))

        offer = self.offer(second, worker)
        self.assertIs(self.offer_preview(offer, worker).data['engagement_terms_preview']['schedule_overlap_warning'], True)
        self.assertEqual(self.accept(offer).status_code, 200)
        from rest_framework.exceptions import ValidationError
        from shifts.finalize import finalize_shift_offer
        with self.assertRaisesMessage(ValidationError, 'This booking overlaps another item in the worker’s schedule.'):
            finalize_shift_offer(offer)
        self.assertFalse(offer.slot_assignments.exists())

    def test_bl12_accept_and_finalization_lock_the_worker_row(self):
        from shifts.booking import lock_booking_workers
        from shifts.finalize import finalize_shift_offer

        worker = self.worker()
        offer = self.offer(self.shift(), worker)
        users = type(worker).objects
        expected_participants = {self.owner.pk, worker.pk}

        def assert_booking_mutex(worker_ids):
            # Eager post-commit email delivery also locks its current recipient.
            # Keep the exact assertion on the real booking mutex, so a later
            # delivery lock cannot satisfy a missing booking-participant lock.
            with mock.patch.object(users, 'select_for_update', wraps=users.select_for_update) as lock:
                lock_booking_workers(worker_ids)
                lock.assert_called_once_with(no_key=True)

        with mock.patch('shifts.booking.lock_booking_workers', side_effect=assert_booking_mutex) as booking_lock:
            self.assertEqual(self.accept(offer).status_code, 200)
            booking_lock.assert_called_once_with(expected_participants)
            booking_lock.reset_mock()
            self.assertEqual(len(finalize_shift_offer(offer)[0]), 1)
            booking_lock.assert_called_once_with(expected_participants)

    def test_offer_terms_version_requires_reviewed_snapshot_and_preserves_pending_on_stale(self):
        """D2: missing and changed terms cannot reserve work; unchanged reviewed terms still can."""
        from shifts.engagement import shift_engagement_terms_version
        from billing.utils import BILLING_STATE_PAYMENT_REQUIRED

        shift = self.shift(single_user_only=False)
        worker = self.worker(employment_type=None, verified=True)
        offer = self.offer(shift, worker, offered_slot_date=shift.slots.first().date)
        terms = {
            "version": 1, "acceptance_required": True,
            "engagement_kind": "INDEPENDENT_CONTRACTOR",
            "settlement_channel": "INVOICE", "payment_preference": "ABN",
            "occurrences": [{"slot_id": offer.slot_id, "date": str(offer.offered_slot_date),
                              "start_time": str(offer.slot.start_time), "end_time": str(offer.slot.end_time),
                              "agreed_rate": "60.00"}],
        }
        reviewed_version = shift_engagement_terms_version(terms)
        payload = {
            "engagement_terms_accepted": True,
            "independent_contractor_status_confirmed": True,
        }
        with mock.patch("shifts.engagement.build_shift_engagement_terms", side_effect=lambda **_kw: dict(terms)), \
             mock.patch("billing.utils.get_billing_state_for_pharmacy", return_value=BILLING_STATE_PAYMENT_REQUIRED), \
             mock.patch("shifts.offers.notify_shift_users"), mock.patch("shifts.offers.async_task"), \
             mock.patch("shifts.offers.send_shift_payment_finalized_notifications"):
            client = client_for(worker)
            shown = client.get(f"{API}shift-offers/{offer.pk}/")
            self.assertEqual(shown.status_code, 200, shown.data)
            self.assertEqual(shown.data["engagement_terms_preview"]["terms_version"], reviewed_version)
            for rejected in (payload, {**payload, "terms_version": "outdated"}):
                response = client.post(f"{API}shift-offers/{offer.pk}/accept/", rejected, format="json")
                self.assertEqual((response.status_code, response.data.get("code")), (409, "TERMS_CHANGED"))
                offer.refresh_from_db()
                self.assertEqual(offer.status, ShiftOffer.Status.PENDING)
                self.assertIsNone(offer.engagement_terms_accepted_at)
                self.assertFalse(ShiftSlotAssignment.objects.filter(shift=shift).exists())

            # The worker saw the old rate; server offer terms now show a different rate.
            terms["occurrences"][0]["agreed_rate"] = "75.00"
            changed = client.post(f"{API}shift-offers/{offer.pk}/accept/",
                                  {**payload, "terms_version": reviewed_version}, format="json")
            self.assertEqual((changed.status_code, changed.data.get("code")), (409, "TERMS_CHANGED"))
            offer.refresh_from_db()
            self.assertEqual(offer.status, ShiftOffer.Status.PENDING)

            accepted = client.post(
                f"{API}shift-offers/{offer.pk}/accept/",
                {**payload, "terms_version": shift_engagement_terms_version(terms)}, format="json",
            )
            self.assertEqual(accepted.status_code, 200, accepted.data)
            offer.refresh_from_db()
            self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
            self.assertIsNotNone(offer.engagement_terms_accepted_at)
            self.assertEqual(offer.engagement_terms_snapshot["occurrences"][0]["agreed_rate"], "75.00")

    def test_worker_offer_preview_keeps_tax_unconfirmed_and_base_separate_for_scheduled_occurrences(self):
        from shifts.engagement import shift_engagement_terms_version

        shift = self.shift(super_percent=Decimal('12.00'))
        worker = self.worker(employment_type=None, verified=True)
        offer = self.offer(shift, worker)
        terms = {
            'acceptance_required': True, 'engagement_kind': 'INDEPENDENT_CONTRACTOR',
            'payment_preference': 'ABN', 'gst_registered': True,
            'booking_site': {'timezone': 'Australia/Brisbane'},
            'occurrences': [
                {'date': '2027-01-10', 'start_time': '09:00:00', 'end_time': '17:00:00',
                 'unpaid_break_minutes': 30, 'agreed_rate': '70.00'},
                {'date': '2027-01-11', 'start_time': '22:00:00', 'end_time': '02:00:00',
                 'unpaid_break_minutes': 0, 'agreed_rate': '80.00'},
            ],
        }
        client = client_for(worker)
        with mock.patch('shifts.engagement.build_shift_engagement_terms', return_value=terms):
            result = client.get(f'{API}shift-offers/{offer.pk}/')
            self.assertEqual(result.status_code, 200, result.data)
            preview = result.data['engagement_terms_preview']
            self.assertEqual(preview['terms_version'], shift_engagement_terms_version(terms))
            baseline = {
                'currency': 'AUD', 'scheduled_base_cents': 84500, 'gst_status': 'UNCONFIRMED',
                'super_status': 'UNCONFIRMED', 'status': 'ESTIMATED',
            }
            self.assertEqual(preview['income_estimate'], baseline)
            terms['gst_registered'] = False
            preview = client.get(f'{API}shift-offers/{offer.pk}/').data['engagement_terms_preview']
            self.assertEqual(preview['income_estimate'], baseline)
            terms.update(payment_preference='TFN', engagement_kind='SHIFT_EMPLOYMENT')
            preview = client.get(f'{API}shift-offers/{offer.pk}/').data['engagement_terms_preview']
            self.assertEqual(preview['income_estimate'], {
                **baseline, 'gst_status': 'NOT_APPLICABLE', 'scheduled_payment_cents': 84500,
            })
            terms['occurrences'][0]['agreed_rate'] = None
            preview = client.get(f'{API}shift-offers/{offer.pk}/').data['engagement_terms_preview']
            self.assertEqual(preview['income_estimate'], {
                **baseline, 'scheduled_base_cents': None, 'gst_status': 'NOT_APPLICABLE',
                'status': 'UNAVAILABLE',
            })
            self.assertNotIn('blocked', preview)

    def test_public_accept_preserves_onboarding_outcomes_with_enforcement_on_or_off(self):
        for enforcement in (True, False):
            with self.subTest(enforcement=enforcement), override_settings(AHPRA_ENFORCEMENT_ENABLED=enforcement):
                cases = [
                    ("missing", make_user("PHARMACIST"), 400,
                     "Please complete your pharmacist onboarding before applying for public shifts."),
                    ("unverified", self.worker(employment_type=None, verified=False), 403,
                     "Verify your profile (email and mobile, plus AHPRA for pharmacists and interns) before applying for public shifts."),
                    ("verified", self.worker(employment_type=None, verified=True), 200, None),
                ]
                for profile_state, worker, expected_status, detail in cases:
                    with self.subTest(profile=profile_state):
                        shift = self.shift(single_user_only=False, visibility="PLATFORM")
                        offer = self.offer(shift, worker)
                        response = self.accept(offer)
                        self.assertEqual(response.status_code, expected_status, response.data)
                        offer.refresh_from_db()
                        if detail:
                            self.assertEqual(response.data["detail"], detail)
                            self.assertEqual(offer.status, ShiftOffer.Status.PENDING)
                            self.assertIsNone(offer.engagement_terms_accepted_at)
                        else:
                            self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
                        self.assertFalse(ShiftSlotAssignment.objects.filter(shift=shift).exists())

    def test_non_public_offer_acceptance_refuses_unverified_favourite(self):
        shift = self.shift(visibility="LOCUM_CASUAL")
        offer = self.offer(shift, self.worker(verified=False))
        response = self.accept(offer)
        self.assertEqual(response.status_code, 403, response.data)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.PENDING)
        self.assertFalse(ShiftSlotAssignment.objects.filter(shift=shift).exists())

    def test_delayed_fulfillment_rechecks_worker_verification(self):
        from rest_framework.exceptions import ValidationError
        from shifts.finalize import finalize_shift_offer

        shift = self.shift(visibility="LOCUM_CASUAL")
        worker = self.worker()
        offer = self.offer(shift, worker)
        self.assertEqual(self.accept(offer).status_code, 200)
        PharmacistOnboarding.objects.filter(user=worker).update(verified=False)

        with self.assertRaises(ValidationError) as refused:
            finalize_shift_offer(offer)

        self.assertEqual(refused.exception.detail['code'], 'candidate_ahpra_ineligible')
        self.assertEqual(refused.exception.detail['detail'], "This worker can't be booked right now.")
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        self.assertFalse(ShiftSlotAssignment.objects.filter(shift=shift).exists())

    def test_group_fulfillment_assigns_unverified_worker_and_notifies_manager(self):
        from shifts.finalize import finalize_shift_offer

        shift = self.shift(visibility="OWNER_CHAIN")
        worker = self.worker(verified=False)
        sibling = Pharmacy.objects.create(name="Sibling", owner=self.pharmacy.owner)
        chain = Chain.objects.create(name="Booking chain", owner=self.pharmacy.owner)
        chain.pharmacies.add(self.pharmacy, sibling)
        Membership.objects.create(user=worker, pharmacy=sibling, role="PHARMACIST", employment_type="FULL_TIME")
        offer = self.offer(shift, worker, status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)

        assignment_ids, _ = finalize_shift_offer(offer)

        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED)
        assignment = ShiftSlotAssignment.objects.get(shift=shift, user=worker, source_offer=offer)
        self.assertEqual(assignment_ids, [assignment.pk])
        notice = AlertEvent.objects.get(user=self.owner, kind="credential_problem",
            event_key=f"booking-credential:{shift.pk}:{worker.pk}:pharmacy:{shift.pharmacy_id}")
        self.assertEqual(notice.email_status, 'pending')
        self.assertIn(worker.get_full_name(), notice.notification.body)
        self.assertIn(shift.pharmacy.name, notice.notification.body)

    def test_b54_posted_offers_can_both_be_accepted_only_one_confirmed(self):
        for payment in (True, False):
            with self.subTest(payment=payment):
                shift = self.shift(single_user_only=False)
                first = self.offer(shift, self.worker())
                second = self.offer(shift, self.worker())
                self.assertEqual(self.accept(first, payment).status_code, 200)
                self.assertEqual(self.accept(second, payment).status_code, 200)
                self.assertFalse(shift.slot_assignments.exists())
                confirmed = confirm_free_booking(self.owner, first)
                self.assertEqual(confirmed.status_code, 200, confirmed.data)
                refused = confirm_free_booking(self.owner, second)
                self.assertIn(refused.status_code, (400, 409), refused.data)
                first.refresh_from_db()
                second.refresh_from_db()
                self.assertEqual(first.status, ShiftOffer.Status.ACCEPTED)
                self.assertEqual(second.status, ShiftOffer.Status.EXPIRED)
                self.assertEqual(shift.slot_assignments.get().source_offer_id, first.pk)

    def test_b54_a_different_occurrence_remains_available(self):
        shift = self.shift(single_user_only=False, slots=2)
        first, second = shift.slots.order_by('id')
        reserved = self.offer(shift, self.worker(), status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
                              offered_slot_date=first.date)
        offer = ShiftOffer.objects.create(shift=shift, slot=second, user=self.worker(), offered_slot_date=second.date)
        self.assertEqual(self.accept(offer).status_code, 200)
        reserved.refresh_from_db()
        self.assertEqual(reserved.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)

    def test_b54_another_date_of_the_same_recurring_slot_remains_available(self):
        shift = self.shift(single_user_only=False)
        slot = shift.slots.get()
        slot.is_recurring = True
        slot.recurring_days = list(range(7))
        slot.recurring_end_date = slot.date + timedelta(days=7)
        slot.save()
        reserved = self.offer(shift, self.worker(), status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
                              offered_slot_date=slot.date)
        next_date = self.offer(shift, self.worker(), offered_slot_date=slot.date + timedelta(days=7))
        self.assertEqual(self.accept(next_date).status_code, 200)
        reserved.refresh_from_db()
        self.assertEqual(reserved.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)

    def test_b54_posted_occurrences_are_independently_booked_after_manager_confirmation(self):
        shift = self.shift(single_user_only=True, slots=3)
        worker, other = self.worker(), self.worker()
        slots = list(shift.slots.order_by('id'))
        offers = [ShiftOffer.objects.create(shift=shift, user=candidate, slot=slot, offered_slot_date=slot.date)
                  for candidate, slot in zip((worker, other, worker), slots)]
        for offer in offers:
            self.assertEqual(self.accept(offer).status_code, 200)
            offer.refresh_from_db()
            self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
            self.assertEqual(offer.engagement_terms_snapshot['booking_occurrence_ids'],
                             [f'{offer.slot_id}:{offer.offered_slot_date}'])
        self.assertFalse(shift.slot_assignments.exists())
        for offer in offers:
            response = confirm_free_booking(self.owner, offer)
            self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(dict(shift.slot_assignments.values_list('slot_id', 'user_id')),
                         {slots[0].pk: worker.pk, slots[1].pk: other.pk, slots[2].pk: worker.pk})

    def test_b54_finalization_refuses_a_losing_offer_and_is_idempotent_for_the_winner(self):
        from shifts.finalize import finalize_shift_offer
        from rest_framework.exceptions import ValidationError
        shift = self.shift(single_user_only=False)
        winner = self.offer(shift, self.worker(), offered_rate=Decimal('70'))
        loser = self.offer(shift, self.worker(), offered_rate=Decimal('70'))
        with mock.patch('shifts.finalize.get_locked_rate_for_slot', return_value=(Decimal('70'), {})):
            self.assertEqual(len(finalize_shift_offer(winner)[0]), 1)
            self.assertEqual(finalize_shift_offer(winner)[0], [])
            with self.assertRaises(ValidationError):
                finalize_shift_offer(loser)
        loser.refresh_from_db()
        self.assertEqual(loser.status, ShiftOffer.Status.PENDING)

    def test_b20_interest_and_rejection_cannot_be_moved_to_another_shift_or_slot(self):
        worker = self.worker()
        shift, other = self.shift(single_user_only=False), self.shift(single_user_only=False)
        for model, endpoint in [(ShiftInterest, 'shift-interests'), (ShiftRejection, 'shift-rejections')]:
            row = model.objects.create(shift=shift, slot=shift.slots.get(), user=worker)
            response = client_for(worker).patch(f'{API}{endpoint}/{row.id}/',
                                               {'shift': other.id, 'slot': other.slots.get().id}, format='json')
            self.assertIn(response.status_code, (400, 405), response.data)
            row.refresh_from_db()
            self.assertEqual((row.shift_id, row.slot_id), (shift.id, shift.slots.get().id))
            self.assertEqual(client_for(worker).get(f'{API}{endpoint}/?shift={shift.id}').status_code, 200)
            action = 'express_interest' if model is ShiftInterest else 'reject'
            legitimate, _ = self.post(worker, f'shifts/{shift.id}/{action}/', {'slot_id': row.slot_id})
            self.assertIn(legitimate.status_code, (200, 201), legitimate.data)

    def test_b67_generic_offer_delete_is_disabled_but_pending_decline_works(self):
        worker = self.worker()
        shift = self.shift()
        for user in (worker, self.owner):
            offer = self.offer(shift, worker, status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
            response = client_for(user).delete(f'{API}shift-offers/{offer.id}/')
            self.assertEqual(response.status_code, 405)
            self.assertTrue(ShiftOffer.objects.filter(pk=offer.pk).exists())
        pending = self.offer(shift, worker)
        response, _ = self.post(worker, f'shift-offers/{pending.id}/decline/')
        self.assertEqual(response.status_code, 200, response.data)

    def test_f01_n2_pending_payment_blocks_terms_and_slot_replacement(self):
        worker = self.worker()
        shift = self.shift(single_user_only=False)
        offer = self.offer(shift, worker, status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        slot = shift.slots.get()
        for payload in ({'role_needed': 'PHARMACIST', 'fixed_rate': '999.00'}, {'slots': []}):
            response = self.owner_client.patch(f'{API}shifts/{shift.id}/', payload, format='json')
            self.assertEqual(response.status_code, 400, response.data)
            self.assertIn('awaiting payment', str(response.data))
            self.assertTrue(shift.slots.filter(pk=slot.pk).exists())
            offer.refresh_from_db()
            self.assertEqual(offer.slot_id, slot.id)
        # A description-only edit (2c omits unchanged slots) keeps the offer awaiting payment.
        with mock.patch('shifts.posting.send_shift_updated_notifications'), self.captureOnCommitCallbacks(execute=True):
            response = self.owner_client.patch(f'{API}shifts/{shift.id}/', {'description': 'Different duties'}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        offer.refresh_from_db()
        self.assertEqual((offer.status, offer.slot_id), (ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT, slot.id))
        self.assertTrue(shift.slots.filter(pk=slot.pk).exists())

    def test_b71_notification_outage_does_not_fail_confirmation(self):
        from billing.utils import BILLING_STATE_PAYMENT_REQUIRED
        from notifications.models import AlertEvent
        for broken in (False, True):
            offer = self.offer(self.shift(), self.worker())
            with mock.patch('shifts.engagement.build_shift_engagement_terms', side_effect=booking_terms_for_contract), \
                    mock.patch('billing.utils.get_billing_state_for_pharmacy', return_value=BILLING_STATE_PAYMENT_REQUIRED), \
                    mock.patch('notifications.alerts.deliver_created_notification',
                               side_effect=RuntimeError('offline') if broken else None) as notice, \
                    mock.patch('notifications.alerts.queue_alert_email'), self.captureOnCommitCallbacks(execute=True):
                response = client_for(offer.user).post(f'{API}shift-offers/{offer.id}/accept/', {}, format='json')
            self.assertEqual(response.status_code, 200, response.data)
            offer.refresh_from_db()
            self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
            self.assertTrue(notice.called)
            self.assertTrue(AlertEvent.objects.filter(user=self.owner, event_key=f'offer:{offer.pk}:accepted',
                                                      kind='acceptance_awaiting_payment', notification__isnull=False).exists())
            self.assertFalse(offer.slot_assignments.exists())

    def test_acceptance_email_queue_failure_still_attempts_other_manager_confirmation(self):
        from billing.utils import BILLING_STATE_PAYMENT_REQUIRED
        from notifications.models import AlertEvent
        from organizations.models import PharmacyAdmin

        manager = make_user('OWNER')
        PharmacyAdmin.objects.create(pharmacy=self.pharmacy, user=manager, admin_level=PharmacyAdmin.AdminLevel.OWNER)
        offer = self.offer(self.shift(), self.worker())
        with mock.patch('shifts.engagement.build_shift_engagement_terms', side_effect=booking_terms_for_contract), \
                mock.patch('billing.utils.get_billing_state_for_pharmacy', return_value=BILLING_STATE_PAYMENT_REQUIRED), \
                mock.patch('notifications.alerts.queue_alert_email', side_effect=[RuntimeError('queue offline'), None]) as email, \
                self.captureOnCommitCallbacks(execute=True):
            response = client_for(offer.user).post(f'{API}shift-offers/{offer.pk}/accept/', {}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT)
        events = AlertEvent.objects.filter(event_key=f'offer:{offer.pk}:accepted', kind='acceptance_awaiting_payment')
        self.assertCountEqual(events.values_list('user_id', flat=True), [self.owner.pk, manager.pk])
        self.assertCountEqual([c.args[0] for c in email.call_args_list], list(events.values_list('pk', flat=True)))
        self.assertTrue(all(e.email_status == 'pending' for e in events))
        self.assertFalse(offer.slot_assignments.exists())

    def test_c020_n1_f05_n3_wrong_role_cannot_be_rostered_offered_or_confirmed(self):
        from onboarding.models import OtherStaffOnboarding
        technician = make_user('OTHER_STAFF')
        OtherStaffOnboarding.objects.create(user=technician, role_type='TECHNICIAN', verified=True)
        Membership.objects.create(user=technician, pharmacy=self.pharmacy, role='TECHNICIAN',
                                  employment_type='FULL_TIME', status=Membership.Status.ACCEPTED, is_active=True)
        pharmacist = self.worker('FULL_TIME')
        for worker, expected in ((technician, 400), (pharmacist, 200)):
            shift = self.shift(single_user_only=False)
            slot = shift.slots.get()
            for action, payload in [('accept_user', {'user_id': worker.id, 'slot_id': slot.id}),
                                    ('manual-assign', {'user_id': worker.id, 'assignments': [
                                        {'slot_id': slot.id, 'slot_date': str(slot.date)}]})]:
                response, _ = self.post(self.owner, f'shifts/{shift.id}/{action}/', payload)
                self.assertEqual(response.status_code, expected, response.data)
            offer_shift = self.shift(single_user_only=False)
            offer_shift.slots.update(date=slot.date + timedelta(days=1))
            offer = self.offer(offer_shift, worker)
            self.assertEqual(self.accept(offer).status_code, expected)

    def test_f05_n1_explorer_requires_verification_to_apply(self):
        from onboarding.models import ExplorerOnboarding
        worker = make_user('EXPLORER')
        profile = ExplorerOnboarding.objects.create(user=worker, verified=False)
        shift = self.shift(visibility='PLATFORM')
        shift.role_needed = 'EXPLORER'
        shift.save(update_fields=['role_needed'])
        response, _ = self.post(worker, f'public-shifts/{shift.id}/express_interest/')
        self.assertEqual(response.status_code, 403, response.data)
        self.assertFalse(shift.interests.exists())
        counter_payload = {'slots': [{'slot_id': shift.slots.get().id, 'proposed_start_time': '09:00:00',
                                     'proposed_end_time': '17:00:00', 'proposed_rate': '60.00'}]}
        response, _ = self.post(worker, f'public-shifts/{shift.id}/counter-offers/', counter_payload)
        self.assertEqual(response.status_code, 403, response.data)
        self.assertFalse(shift.counter_offers.exists())
        profile.verified = True
        profile.save(update_fields=['verified'])
        response, _ = self.post(worker, f'public-shifts/{shift.id}/express_interest/')
        self.assertEqual(response.status_code, 201, response.data)
        response, _ = self.post(worker, f'public-shifts/{shift.id}/counter-offers/', counter_payload)
        self.assertEqual(response.status_code, 201, response.data)

    def test_c020_n5_slotless_counteroffer_acceptance(self):
        worker = self.worker()
        shift = self.shift(slots=0)
        shift.employment_type = 'FULL_TIME'
        shift.min_hourly_rate = Decimal('40.00')
        shift.max_hourly_rate = Decimal('50.00')
        shift.save(update_fields=['employment_type', 'min_hourly_rate', 'max_hourly_rate'])
        counter = ShiftCounterOffer.objects.create(shift=shift, user=worker)
        ShiftCounterOfferSlot.objects.create(offer=counter, proposed_start_time=time(10),
                                             proposed_end_time=time(14), proposed_rate=Decimal('70'))
        outsider = self.worker()
        refused, _ = self.post(outsider, f'shifts/{shift.id}/counter-offers/{counter.id}/accept/')
        self.assertIn(refused.status_code, (403, 404))
        response, _ = self.post(self.owner, f'shifts/{shift.id}/counter-offers/{counter.id}/accept/')
        self.assertEqual(response.status_code, 200, response.data)
        offer = ShiftOffer.objects.get(counter_offer=counter)
        self.assertEqual((offer.slot_id, offer.offered_slot_date, offer.offered_start_time,
                          offer.offered_end_time, offer.offered_rate), (None, None, time(10), time(14), Decimal('70')))

    def test_c020_n6_finalization_books_only_the_accepted_occurrence(self):
        from shifts.finalize import finalize_shift_offer
        from rest_framework.exceptions import ValidationError
        worker = self.worker()
        shift = self.shift(single_user_only=False)
        slot = shift.slots.get()
        slot.is_recurring = True
        slot.recurring_days = [(slot.date.weekday() + 1) % 7]
        slot.recurring_end_date = slot.date + timedelta(days=14)
        slot.save()
        offer = self.offer(shift, worker, offered_slot_date=slot.date + timedelta(days=7), offered_rate=Decimal('70'))
        with mock.patch('shifts.finalize.get_locked_rate_for_slot', return_value=(Decimal('70'), {})):
            ids, _ = finalize_shift_offer(offer)
        self.assertEqual(list(ShiftSlotAssignment.objects.filter(id__in=ids).values_list('slot_date', flat=True)),
                         [offer.offered_slot_date])
        self.assertEqual(ShiftSlotAssignment.objects.filter(shift=shift).count(), 1)
        offer.offered_slot_date = slot.date + timedelta(days=21)
        offer.save(update_fields=['offered_slot_date'])
        with self.assertRaises(ValidationError):
            finalize_shift_offer(offer)
        self.assertEqual(ShiftSlotAssignment.objects.filter(shift=shift).count(), 1)

    def test_c020_n6_whole_shift_offer_still_books_every_recurring_date(self):
        from shifts.engagement import offer_occurrence_terms
        from shifts.finalize import finalize_shift_offer
        shift = self.shift()
        slot = shift.slots.get()
        slot.is_recurring = True
        slot.recurring_days = list(range(7))
        slot.recurring_end_date = slot.date + timedelta(days=2)
        slot.save()
        offer = self.offer(shift, self.worker(), engagement_terms_snapshot={'occurrences': offer_occurrence_terms(shift)})
        with mock.patch('shifts.finalize.get_locked_rate_for_slot', return_value=(Decimal('70'), {})):
            ids, _ = finalize_shift_offer(offer)
        self.assertEqual(len(ids), 3)

    def test_c041_n1_partial_counteroffer_stays_actionable_until_all_dates_are_offered(self):
        worker = self.worker()
        shift = self.shift(single_user_only=False, slots=2)
        counter = ShiftCounterOffer.objects.create(shift=shift, user=worker)
        slots = list(shift.slots.order_by('id'))
        for slot in slots:
            ShiftCounterOfferSlot.objects.create(offer=counter, slot=slot, slot_date=slot.date,
                                                 proposed_start_time=time(9), proposed_end_time=time(17))
        for index, slot in enumerate(slots):
            response, _ = self.post(self.owner, f'shifts/{shift.id}/counter-offers/{counter.id}/accept/', {'slot_id': slot.id})
            self.assertEqual(response.status_code, 200, response.data)
            listed = self.owner_client.get(f'{API}shifts/{shift.id}/counter-offers/')
            self.assertEqual([row['id'] for row in listed.data], [counter.id] if index == 0 else [])
            if index == 0:
                self.assertEqual([entry['slot']['id'] for entry in listed.data[0]['slots']], [slots[1].id])
        self.assertEqual(ShiftOffer.objects.filter(counter_offer=counter).count(), 2)


@skipUnless(connection.vendor == 'postgresql', 'Requires PostgreSQL row locks')
class OfferConfirmationRaceTests(TransactionTestCase):
    def test_finalization_commits_when_bulk_roster_reports_a_retryable_lock_conflict(self):
        self._assert_finalization_commits_when_roster_conflicts('bulk')

    def test_finalization_commits_when_slot_patch_reports_a_retryable_lock_conflict(self):
        self._assert_finalization_commits_when_roster_conflicts('slot_patch')

    def _assert_finalization_commits_when_roster_conflicts(self, route):
        from threading import Event
        from time import sleep
        from billing.utils import BILLING_STATE_FREE_TRIAL
        from workforce.models import RosterRevisionState

        owner, pharmacy = make_owner_with_pharmacy('Booking and roster lock order')
        staff_worker, offered_worker = make_user('PHARMACIST'), make_verified_pharmacist()
        Membership.objects.create(
            user=staff_worker, pharmacy=pharmacy, role='PHARMACIST', employment_type='FULL_TIME',
            status=Membership.Status.ACCEPTED, is_active=True,
        )
        period = RosterPeriod.objects.create(
            pharmacy=pharmacy, created_by=owner, week_start=DAY - timedelta(days=DAY.weekday()),
        )
        shift = Shift.objects.create(
            pharmacy=pharmacy, created_by=owner, role_needed='PHARMACIST',
            employment_type='LOCUM', visibility='LOCUM_CASUAL', single_user_only=False, is_roster_container=True,
        )
        slot = ShiftSlot.objects.create(
            shift=shift, date=DAY, start_time=time(9), end_time=time(17), rate=70, roster_period=period,
        )
        other_shift = (Shift.objects.create(pharmacy=pharmacy, created_by=owner, role_needed='PHARMACIST')
                       if route == 'bulk' else shift)
        other_slot = ShiftSlot.objects.create(
            shift=other_shift, date=DAY, start_time=time(7), end_time=time(8), roster_period=period,
        )
        prior_assignment = ShiftSlotAssignment.objects.create(
            shift=other_shift, slot=other_slot, slot_date=DAY, user=offered_worker, is_rostered=True,
        )
        revision = RosterRevisionState.objects.get(period=period)
        original_revision = revision.draft_revision
        revision.validated_revision = original_revision
        revision.save(update_fields=['validated_revision'])
        offer = ShiftOffer.objects.create(shift=shift, slot=slot, user=offered_worker, offered_slot_date=DAY)
        offer_locked, roster_attempted, roster_finished = Event(), Event(), Event()
        pids, bodies = {}, {}

        def release_offer_after_roster_conflicts(*args, **kwargs):
            with connection.cursor() as cursor:
                cursor.execute('SELECT pg_backend_pid()')
                pids['offer'] = cursor.fetchone()[0]
            offer_locked.set()
            self.assertTrue(roster_attempted.wait(timeout=10))
            for _ in range(200):
                if roster_finished.is_set():
                    return BILLING_STATE_FREE_TRIAL
                with connection.cursor() as cursor:
                    cursor.execute('SELECT pg_blocking_pids(%s)', [pids['roster']])
                    if pids['offer'] in cursor.fetchone()[0]:
                        # On the old implementation, release into the actual Period/Shift
                        # deadlock rather than letting the test synchronization hide it.
                        return BILLING_STATE_FREE_TRIAL
                sleep(0.025)
            self.fail('Roster write did not contend with the finalization transaction.')

        def request_as(user_id, path, body, is_roster=False):
            close_old_connections()
            try:
                client = client_for(User.objects.get(pk=user_id))
                client.raise_request_exception = False
                if not is_roster:
                    return client.post(path, body, format='json').status_code
                self.assertTrue(offer_locked.wait(timeout=10))
                with connection.cursor() as cursor:
                    cursor.execute('SELECT pg_backend_pid()')
                    pids['roster'] = cursor.fetchone()[0]

                def observe_shift_lock(execute, sql, params, many, context):
                    # The booking holds the shift and the worker: the roster edit meets whichever it locks first.
                    if any(f'FROM "{table}"' in sql for table in ('client_profile_shift', 'users_user')) and 'UPDATE NOWAIT' in sql.upper():
                        roster_attempted.set()
                    return execute(sql, params, many, context)

                with connection.execute_wrapper(observe_shift_lock):
                    request = client.post if route == 'bulk' else client.patch
                    response = request(path, body, format='json')
                    bodies['roster'] = response.content.decode()
                    roster_finished.set()
                    return response.status_code
            finally:
                close_old_connections()

        path, body = (
            (f'{API}attendance/roster/bulk-edit/', {
                'period_id': period.pk,
                'operations': [{'action': 'assign_worker', 'slot_id': slot.pk, 'user_id': staff_worker.pk}],
            }) if route == 'bulk' else
            (f'{API}roster-shifts/{shift.pk}/', {'slots': [{'id': slot.pk, 'start_time': '10:00:00'}]})
        )
        with mock.patch('billing.utils.get_billing_state_for_pharmacy', side_effect=release_offer_after_roster_conflicts), \
                mock.patch('shifts.engagement.build_shift_engagement_terms', side_effect=booking_terms_for_contract), \
                mock.patch('shifts.offers.notify_shift_users'), mock.patch('shifts.offers.async_task'), \
                mock.patch('shifts.offers.send_shift_payment_finalized_notifications'), \
                ThreadPoolExecutor(max_workers=2) as pool:
            accepted = pool.submit(request_as, offered_worker.pk, f'{API}shift-offers/{offer.pk}/accept/', {})
            rostered = pool.submit(request_as, owner.pk, path, body, True)
            results = (accepted.result(timeout=20), rostered.result(timeout=20))

        self.assertEqual(results, (200, 400), results)
        self.assertIn('Refresh and retry the roster change.', bodies['roster'])
        assigned = ShiftSlotAssignment.objects.get(slot=slot, slot_date=DAY)
        self.assertEqual((assigned.user_id, assigned.source_offer_id), (offered_worker.pk, offer.pk))
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED)
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=prior_assignment.pk, user=offered_worker).exists())
        slot.refresh_from_db()
        self.assertEqual(slot.start_time, time(9))
        revision.refresh_from_db()
        self.assertGreater(revision.draft_revision, original_revision)
        self.assertIsNone(revision.validated_revision)

    def test_manual_assignment_commits_when_finalization_waits_for_its_locks(self):
        self._assert_assignment_commits_when_finalization_waits('manual')

    def test_bulk_assignment_commits_when_finalization_waits_for_its_locks(self):
        self._assert_assignment_commits_when_finalization_waits('bulk')

    def _assert_assignment_commits_when_finalization_waits(self, route):
        from threading import Event
        from time import sleep
        from billing.utils import BILLING_STATE_FREE_TRIAL
        from shifts.assignment import guard_roster_assignment as real_guard
        from shifts.offers import ShiftOfferViewSet

        owner, pharmacy = make_owner_with_pharmacy('Assignment lock order')
        shift = Shift.objects.create(
            pharmacy=pharmacy, created_by=owner, role_needed='PHARMACIST',
            employment_type='LOCUM', visibility='LOCUM_CASUAL', single_user_only=False,
        )
        slot = ShiftSlot.objects.create(shift=shift, date=DAY, start_time=time(9), end_time=time(17), rate=70)
        if route == 'bulk':
            period = RosterPeriod.objects.create(
                pharmacy=pharmacy, created_by=owner, week_start=DAY - timedelta(days=DAY.weekday()),
            )
            slot.roster_period = period
            slot.save(update_fields=['roster_period'])
        staff_worker, offered_worker = make_user('PHARMACIST'), make_verified_pharmacist()
        Membership.objects.create(
            user=staff_worker, pharmacy=pharmacy, role='PHARMACIST', employment_type='FULL_TIME',
            status=Membership.Status.ACCEPTED, is_active=True,
        )
        offer = ShiftOffer.objects.create(shift=shift, slot=slot, user=offered_worker, offered_slot_date=DAY)
        manual_locked, offer_read = Event(), Event()
        pids = {}
        original_get = ShiftOfferViewSet.get_object

        def read_offer_after_manual_lock(view):
            self.assertTrue(manual_locked.wait(timeout=10))
            row = original_get(view)
            with connection.cursor() as cursor:
                cursor.execute('SELECT pg_backend_pid()')
                pids['offer'] = cursor.fetchone()[0]
            offer_read.set()
            return row

        def guard_until_finalization_waits(**kwargs):
            real_guard(**kwargs)
            with connection.cursor() as cursor:
                cursor.execute('SELECT pg_backend_pid()')
                pids['manual'] = cursor.fetchone()[0]
            manual_locked.set()
            self.assertTrue(offer_read.wait(timeout=10))
            # Observe real PostgreSQL contention before allowing the assignment insert/commit.
            # With the former Slot -> Shift-FK order this forced a deadlock against finalization's Shift -> Slot.
            for _ in range(200):
                with connection.cursor() as cursor:
                    cursor.execute('SELECT pg_blocking_pids(%s)', [pids['offer']])
                    blockers = cursor.fetchone()[0]
                if pids['manual'] in blockers:
                    return
                sleep(0.025)
            self.fail('Finalization never contended on the manual assignment transaction.')

        def request_as(user_id, path, body):
            close_old_connections()
            try:
                client = client_for(User.objects.get(pk=user_id))
                client.raise_request_exception = False
                return client.post(path, body, format='json').status_code
            finally:
                close_old_connections()

        guard_path = ('workforce.roster.bulk_edit.guard_roster_assignment' if route == 'bulk'
                      else 'shifts.assignment.guard_roster_assignment')
        path, body = (
            (f'{API}attendance/roster/bulk-edit/', {
                'period_id': period.pk,
                'operations': [{'action': 'assign_worker', 'slot_id': slot.pk, 'user_id': staff_worker.pk}],
            }) if route == 'bulk' else
            (f'{API}shifts/{shift.pk}/manual-assign/', {
                'user_id': staff_worker.pk, 'assignments': [{'slot_id': slot.pk, 'slot_date': str(DAY)}],
            })
        )
        with mock.patch.object(ShiftOfferViewSet, 'get_object', read_offer_after_manual_lock), \
                mock.patch(guard_path, side_effect=guard_until_finalization_waits), \
                mock.patch('shifts.engagement.build_shift_engagement_terms', side_effect=booking_terms_for_contract), \
                mock.patch('billing.utils.get_billing_state_for_pharmacy', return_value=BILLING_STATE_FREE_TRIAL), \
                mock.patch('shifts.assignment.notify_shift_users'), mock.patch('shifts.offers.notify_shift_users'), \
                mock.patch('shifts.offers.async_task'), \
                mock.patch('shifts.offers.send_shift_payment_finalized_notifications'), \
                ThreadPoolExecutor(max_workers=2) as pool:
            manual = pool.submit(request_as, owner.pk, path, body)
            accepted = pool.submit(request_as, offered_worker.pk, f'{API}shift-offers/{offer.pk}/accept/', {})
            results = (manual.result(timeout=20), accepted.result(timeout=20))

        self.assertEqual(results, (200, 400), results)
        row = ShiftSlotAssignment.objects.get(slot=slot, slot_date=DAY)
        self.assertEqual(row.user_id, staff_worker.pk)
        self.assertIsNone(row.source_offer_id)
        offer.refresh_from_db()
        self.assertEqual(offer.status, ShiftOffer.Status.PENDING)

    def test_finalize_and_manual_assignment_serialize_on_the_same_occurrence(self):
        from billing.utils import BILLING_STATE_FREE_TRIAL
        from shifts.assignment import roster_direct_staff as real_roster_direct_staff
        from shifts.offers import ShiftOfferViewSet

        owner, pharmacy = make_owner_with_pharmacy('Finalize versus manual assignment')
        shift = Shift.objects.create(
            pharmacy=pharmacy,
            created_by=owner,
            role_needed='PHARMACIST',
            employment_type='LOCUM',
            visibility='LOCUM_CASUAL',
            single_user_only=False,
            is_roster_container=True,
        )
        slot = ShiftSlot.objects.create(
            shift=shift,
            date=DAY,
            start_time=time(9),
            end_time=time(17),
            rate=Decimal('70'),
        )
        offered_worker = make_verified_pharmacist()
        offer = ShiftOffer.objects.create(
            shift=shift,
            slot=slot,
            user=offered_worker,
            offered_slot_date=DAY,
        )
        staff_worker = make_user('PHARMACIST')
        Membership.objects.create(
            user=staff_worker,
            pharmacy=pharmacy,
            role='PHARMACIST',
            employment_type='FULL_TIME',
            status=Membership.Status.ACCEPTED,
            is_active=True,
        )

        barrier = Barrier(2)
        original_get = ShiftOfferViewSet.get_object

        def read_offer_together(view):
            row = original_get(view)
            barrier.wait(timeout=15)
            return row

        def roster_together(*, shift, candidate, assignments):
            barrier.wait(timeout=15)
            return real_roster_direct_staff(
                shift=shift,
                candidate=candidate,
                assignments=assignments,
            )

        def accept_offer():
            close_old_connections()
            try:
                return client_for(User.objects.get(pk=offered_worker.pk)).post(
                    f'{API}shift-offers/{offer.pk}/accept/',
                    {},
                    format='json',
                ).status_code
            finally:
                close_old_connections()

        def manual_assign():
            close_old_connections()
            try:
                return client_for(User.objects.get(pk=owner.pk)).post(
                    f'{API}shifts/{shift.pk}/manual-assign/',
                    {
                        'user_id': staff_worker.pk,
                        'assignments': [{'slot_id': slot.pk, 'slot_date': str(DAY)}],
                    },
                    format='json',
                ).status_code
            finally:
                close_old_connections()

        with mock.patch.object(ShiftOfferViewSet, 'get_object', read_offer_together), \
                mock.patch('shifts.base.roster_direct_staff', side_effect=roster_together), \
                mock.patch('shifts.engagement.build_shift_engagement_terms', side_effect=booking_terms_for_contract), \
                mock.patch('billing.utils.get_billing_state_for_pharmacy', return_value=BILLING_STATE_FREE_TRIAL), \
                mock.patch('shifts.offers.notify_shift_users'), mock.patch('shifts.offers.async_task'), \
                mock.patch('shifts.offers.send_shift_payment_finalized_notifications'), \
                ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda fn: fn(), (accept_offer, manual_assign)))

        self.assertEqual(sorted(results), [200, 400], results)
        assignments = list(ShiftSlotAssignment.objects.filter(slot=slot, slot_date=DAY))
        self.assertEqual(len(assignments), 1)
        self.assertIn(assignments[0].user_id, {offered_worker.pk, staff_worker.pk})
        offer.refresh_from_db()
        if assignments[0].user_id == offered_worker.pk:
            self.assertEqual(assignments[0].source_offer_id, offer.pk)
            self.assertEqual(offer.status, ShiftOffer.Status.ACCEPTED)
        else:
            self.assertIsNone(assignments[0].source_offer_id)
            self.assertEqual(offer.status, ShiftOffer.Status.PENDING)

    def test_b54_only_one_simultaneous_worker_reserves_or_books_the_occurrence(self):
        from billing.utils import BILLING_STATE_PAYMENT_REQUIRED
        from shifts.offers import ShiftOfferViewSet
        for payment in (True, False):
            owner, pharmacy = make_owner_with_pharmacy('Race pharmacy')
            shift = Shift.objects.create(pharmacy=pharmacy, created_by=owner, role_needed='PHARMACIST',
                                         employment_type='LOCUM', visibility='LOCUM_CASUAL', single_user_only=False)
            slot = ShiftSlot.objects.create(shift=shift, date=DAY, start_time=time(9), end_time=time(17), rate=Decimal('70'))
            workers = [make_verified_pharmacist() for _ in range(2)]
            offers = [ShiftOffer.objects.create(shift=shift, slot=slot, user=worker, offered_slot_date=DAY) for worker in workers]
            barrier = Barrier(2)
            original_get = ShiftOfferViewSet.get_object

            def read_pending_together(view):
                offer = original_get(view)
                barrier.wait(timeout=15)
                return offer

            def confirm(offer):
                close_old_connections()
                try:
                    return client_for(offer.user).post(f'{API}shift-offers/{offer.id}/accept/', {}, format='json').status_code
                finally:
                    close_old_connections()

            with mock.patch.object(ShiftOfferViewSet, 'get_object', read_pending_together), \
                    mock.patch('shifts.engagement.build_shift_engagement_terms', side_effect=booking_terms_for_contract), \
                    mock.patch('billing.utils.get_billing_state_for_pharmacy',
                               return_value=BILLING_STATE_PAYMENT_REQUIRED if payment else 'FREE'), \
                    mock.patch('shifts.offers.notify_shift_users'), mock.patch('shifts.offers.async_task'), \
                    mock.patch('shifts.offers.send_shift_payment_finalized_notifications'), \
                    ThreadPoolExecutor(max_workers=2) as pool:
                results = list(pool.map(confirm, offers))
            self.assertEqual(sorted(results), [200, 200])
            self.assertEqual(shift.offers.filter(status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT).count(), 2)
            self.assertEqual(shift.slot_assignments.count(), 0)

            manager_barrier = Barrier(2)
            def manager_confirm(offer):
                close_old_connections()
                try:
                    manager_barrier.wait(timeout=15)
                    return confirm_free_booking(User.objects.get(pk=owner.pk), offer).status_code
                finally:
                    close_old_connections()
            with ThreadPoolExecutor(max_workers=2) as pool:
                results = list(pool.map(manager_confirm, offers))
            self.assertEqual(results.count(200), 1, results)
            self.assertTrue(all(code in (200, 400, 409) for code in results), results)
            self.assertEqual(shift.offers.filter(status=ShiftOffer.Status.ACCEPTED).count(), 1)
            self.assertEqual(shift.offers.filter(status=ShiftOffer.Status.EXPIRED).count(), 1)
            assignment = shift.slot_assignments.get()
            self.assertEqual(assignment.source_offer.status, ShiftOffer.Status.ACCEPTED)

# ============================================================================
# B21 / B55: Worker cover request scope & unlinked concurrency contracts
# ============================================================================
from unittest import skipUnless
from django.db import close_old_connections, connection
from django.test import TransactionTestCase
from shifts.models import WorkerShiftRequest
from users.models import User

WORKER_REQUEST_URL = API + "worker-shift-requests/"


class CoverRequestScopeTests(TestCase):
    def setUp(self):
        self.owner_a, self.pharmacy_a = make_owner_with_pharmacy("Cover A")
        self.owner_b, self.pharmacy_b = make_owner_with_pharmacy("Cover B")
        self.worker, _ = make_staff_member(self.pharmacy_b, role="ASSISTANT")
        self.day = timezone.localdate() + timedelta(days=14)
        from client_profile.characterization_support import make_assignment
        _, _, self.assignment = make_assignment(self.pharmacy_b, self.owner_b, self.worker, day=self.day)

    def payload(self, pharmacy, assignment):
        return {"pharmacy": pharmacy.pk, "shift": assignment.pk, "role": "ASSISTANT",
                "slot_date": self.day.isoformat(), "start_time": "09:00", "end_time": "17:00"}

    def test_request_cannot_point_at_an_assignment_in_another_pharmacy(self):
        with mock.patch("shifts.worker_requests.async_task"):
            res = client_for(self.worker).post(WORKER_REQUEST_URL, self.payload(self.pharmacy_a, self.assignment), format="json")
        self.assertEqual(res.status_code, 400, res.data)
        self.assertFalse(WorkerShiftRequest.objects.exists())

    def test_request_cannot_point_at_someone_elses_assignment(self):
        other, _ = make_staff_member(self.pharmacy_b, role="ASSISTANT")
        with mock.patch("shifts.worker_requests.async_task"):
            res = client_for(other).post(WORKER_REQUEST_URL, self.payload(self.pharmacy_b, self.assignment), format="json")
        self.assertEqual(res.status_code, 400, res.data)
        self.assertFalse(WorkerShiftRequest.objects.exists())

    def test_foreign_manager_cannot_release_the_assignment(self):
        req = WorkerShiftRequest.objects.create(
            pharmacy=self.pharmacy_a, requested_by=self.worker, shift=self.assignment, role="ASSISTANT",
            slot_date=self.day, start_time=time(9), end_time=time(17))
        with mock.patch("shifts.worker_requests.async_task"):
            res = client_for(self.owner_a).post(f"{WORKER_REQUEST_URL}{req.pk}/approve/")
        self.assertEqual(res.status_code, 400, res.data)
        self.assertTrue(ShiftSlotAssignment.objects.filter(pk=self.assignment.pk).exists())

    def test_own_assignment_request_is_accepted(self):
        with mock.patch("shifts.worker_requests.async_task"):
            res = client_for(self.worker).post(WORKER_REQUEST_URL, self.payload(self.pharmacy_b, self.assignment), format="json")
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(WorkerShiftRequest.objects.get().shift_id, self.assignment.pk)


class UnlinkedCoverFixture:
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy("Unlinked Cover")
        self.worker, _ = make_staff_member(self.pharmacy, role="ASSISTANT")
        self.req = WorkerShiftRequest.objects.create(
            pharmacy=self.pharmacy, requested_by=self.worker, role="ASSISTANT",
            slot_date=timezone.localdate() + timedelta(days=7), start_time=time(9), end_time=time(17))


class UnlinkedCoverApprovalTests(UnlinkedCoverFixture, TestCase):
    def test_single_approval_publishes_one_vacancy_and_replay_is_refused(self):
        with mock.patch("shifts.worker_requests.async_task") as task:
            first = client_for(self.owner).post(f"{WORKER_REQUEST_URL}{self.req.pk}/approve/")
            replay = client_for(self.owner).post(f"{WORKER_REQUEST_URL}{self.req.pk}/approve/")
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(replay.status_code, 400, replay.data)
        self.assertEqual(Shift.objects.filter(pharmacy=self.pharmacy).count(), 1)
        self.assertEqual(task.call_count, 1)


@skipUnless(connection.vendor == "postgresql", "Requires independent PostgreSQL transactions and row locks.")
class UnlinkedCoverApprovalPostgresTests(UnlinkedCoverFixture, TransactionTestCase):
    def test_concurrent_approvals_publish_one_vacancy(self):
        from shifts import worker_requests

        barrier = Barrier(2)
        canonical_dispatch = worker_requests.async_task
        permissions = worker_requests.WorkerShiftRequestViewSet._assert_decider_permissions

        def synchronized_permissions(view, req):
            permissions(view, req)
            # Align the initial checks before either request takes the row
            # lock. Approval rechecks current permission after acquiring it;
            # that second check must not wait for the blocked opponent.
            if not getattr(view, '_initial_permissions_synchronized', False):
                view._initial_permissions_synchronized = True
                barrier.wait(timeout=10)

        def approve():
            close_old_connections()
            try:
                manager = User.objects.get(pk=self.owner.pk)
                return client_for(manager).post(f"{WORKER_REQUEST_URL}{self.req.pk}/approve/").status_code
            finally:
                connection.close()

        # These are process-wide attributes: overlapping per-thread patches
        # can restore the other thread's mock and leak it into later tests.
        # Keep one patch owner until both independent DB connections finish.
        with mock.patch.object(worker_requests, "async_task") as dispatch, mock.patch.object(
            worker_requests.WorkerShiftRequestViewSet, "_assert_decider_permissions", synchronized_permissions,
        ), ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(approve) for _ in range(2)]
            outcomes = [future.result(timeout=30) for future in futures]
        self.assertEqual(sorted(outcomes), [200, 400])
        self.assertEqual(dispatch.call_count, 1)
        self.assertIs(worker_requests.async_task, canonical_dispatch)
        self.assertIs(worker_requests.WorkerShiftRequestViewSet._assert_decider_permissions, permissions)
        self.assertEqual(Shift.objects.filter(pharmacy=self.pharmacy).count(), 1)
        self.req.refresh_from_db()
        self.assertEqual(self.req.status, "AUTO_PUBLISHED")
