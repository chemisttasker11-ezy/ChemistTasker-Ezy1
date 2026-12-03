import json
from copy import deepcopy
from datetime import datetime, time, timedelta
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.http import QueryDict
from django.test import SimpleTestCase, TestCase
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from notifications.models import Notification
from organizations.pharmacy_profile import record_marketplace_review, validate_marketplace_review
from organizations.serializers import PharmacySerializer, anonymize_pharmacy_detail
from shifts.models import Shift, ShiftSlot, ShiftSlotAssignment


class PharmacyProfileContractTests(SimpleTestCase):
    def test_anonymous_context_keeps_only_canonical_service_and_software_codes(self):
        detail = {
            'id': 1, 'name': 'Private Pharmacy', 'street_address': '15 Private Street',
            'email': 'private@example.test', 'phone': '0730000000',
            'latitude': '-27.4', 'longitude': '153.0', 'google_place_id': 'private-place',
            'owner': {'email': 'owner@example.test'}, 'proprietor': {'name': 'Private Owner'},
            'abn': '12345678901', 'logo': '/private/logo.png', 'suburb': 'Brisbane',
            'state': 'QLD', 'postcode': '4000', 'timezone': 'Australia/Brisbane',
            'script_volume_weekday': 'BUSY', 'script_volume_weekend': 'QUIET',
            'services': ['vaccination', 'VACCINATION', 'FRED', 'Private Pharmacy', {'name': 'Private Owner'}],
            'software': ['WinIFRED', 'FRED', 'MYPAK', 'VACCINATION', 'private@example.test', ['FRED'], None],
        }
        original = deepcopy(detail)
        self.assertEqual(anonymize_pharmacy_detail(detail), {
            'id': 1, 'name': 'Anonymous Pharmacy', 'suburb': 'Brisbane',
            'state': 'QLD', 'postcode': '4000', 'timezone': 'Australia/Brisbane',
            'script_volume_weekday': 'BUSY', 'script_volume_weekend': 'QUIET',
            'services': ['VACCINATION'], 'software': ['FRED', 'MYPAK'],
        })
        self.assertEqual(detail, original)

    def test_anonymous_context_safely_discards_malformed_and_free_text_values(self):
        for value in (None, True, 42, {'name': 'Private Pharmacy'}, 'Private Pharmacy',
                      'private@example.test', '["FRED"', '"FRED"', [['FRED'], {'name': 'Private Owner'}]):
            with self.subTest(value=value):
                self.assertEqual(anonymize_pharmacy_detail({
                    'id': 1, 'name': 'Private Pharmacy', 'services': value, 'software': value,
                }), {'id': 1, 'name': 'Anonymous Pharmacy', 'suburb': None, 'services': [], 'software': []})

    def test_anonymous_context_normalizes_legacy_json_arrays_without_adding_absent_fields(self):
        self.assertEqual(anonymize_pharmacy_detail({
            'id': 1, 'name': 'Private Pharmacy',
            'services': json.dumps(['vaccination', 'Private Pharmacy']),
            'software': json.dumps(['WinIFRED', 'private@example.test']),
        }), {'id': 1, 'name': 'Anonymous Pharmacy', 'suburb': None,
             'services': ['VACCINATION'], 'software': ['FRED']})
        self.assertEqual(anonymize_pharmacy_detail({'name': 'Private Pharmacy'}),
                         {'id': None, 'name': 'Anonymous Pharmacy', 'suburb': None})

    def test_pharmacy_context_accepts_multipart_json(self):
        form = QueryDict('', mutable=True)
        form.update({'software': json.dumps(['WinIFRED']), 'services': json.dumps(['VACCINATION', 'VACCINATION']),
                     'script_volume_weekday': 'BUSY', 'script_volume_weekend': 'QUIET'})
        attrs = PharmacySerializer(partial=True).to_internal_value(form)
        self.assertEqual(attrs['software'], ['FRED'])
        self.assertEqual(attrs['services'], ['VACCINATION'])
        self.assertEqual(attrs['script_volume_weekday'], 'BUSY')
        self.assertEqual(attrs['script_volume_weekend'], 'QUIET')

    def test_optional_pharmacy_fields_can_be_cleared(self):
        attrs = PharmacySerializer(partial=True).to_internal_value({
            'software': [], 'services': [], 'script_volume_weekday': '', 'script_volume_weekend': ''})
        self.assertEqual(attrs['services'], [])
        self.assertEqual(attrs['script_volume_weekday'], '')

    def test_invalid_services_and_script_bands_are_rejected(self):
        for payload in ({'services': ['FRED']}, {'services': {'VACCINATION': True}},
                        {'script_volume_weekend': 'unknown'}, {'software': ['VACCINATION']}):
            with self.assertRaises(ValidationError):
                PharmacySerializer(partial=True).to_internal_value(payload)


class PharmacyBookingChangeContractTests(TestCase):
    def test_scoped_pharmacy_detail_exposes_canonical_timezone_without_editing_registration(self):
        owner, pharmacy = make_owner_with_pharmacy("Time zone pharmacy")
        detail = f"/api/v1/pharmacies/{pharmacy.pk}/"
        for zone, state, postcode, expected in [
            ("Australia/Brisbane", "NSW", "2485", "Australia/Brisbane"),
            ("", "NSW", "2880", "Australia/Broken_Hill"),
            ("legacy/bad", "WA", "6000", "Australia/Perth"),
            ("legacy/bad", "", "", None),
        ]:
            with self.subTest(zone=zone, postcode=postcode):
                pharmacy.timezone = zone
                pharmacy.state = state
                pharmacy.postcode = postcode
                pharmacy.save(update_fields=["timezone", "state", "postcode"])
                with timezone.override("Pacific/Honolulu"):
                    result = client_for(owner).get(detail)
                self.assertEqual(result.status_code, 200, result.data)
                self.assertEqual(result.data["timezone"], zone)
                self.assertEqual(result.data["resolved_timezone"], expected)
                pharmacy.refresh_from_db()
                self.assertEqual(pharmacy.timezone, zone)

    def test_only_semantic_reviewed_owner_changes_pause_the_approved_site_once(self):
        owner, site = make_owner_with_pharmacy("Synthetic Pharmacy")
        other, peer = make_owner_with_pharmacy("Synthetic Peer")
        site.verified, site.marketplace_review_status = True, "APPROVED"
        site.marketplace_reviewed_by, site.marketplace_reviewed_at = other, timezone.now()
        site.abn_verified, site.abn_entity_confirmed, site.abn_entity_name = True, True, "Previous Entity"
        site.street_address, site.suburb, site.state, site.postcode = "Suite 2, 15 Main Road", "Brisbane", "QLD", "4000"
        site.email, site.marketplace_business_phone = "shop@example.test", "0730000000"
        site.save()
        url = f"/api/v1/pharmacies/{site.pk}/"

        with patch("notifications.services.notify_users") as notify:
            with self.captureOnCommitCallbacks(execute=True):
                unchanged = client_for(owner).patch(url, {
                    "street_address": " SUITE 2,  15 Main Road ", "state": "Queensland",
                    "abn": " 51 824 753 556 ", "email": "shop@EXAMPLE.TEST",
                    "phone": "+61 (7) 3000-0000", "use_chemisttasker_payroll": True,
                }, format="json")
            self.assertEqual(unchanged.status_code, 200, unchanged.data)
            site.refresh_from_db()
            self.assertIsNone(site.marketplace_rereview_required_at)
            self.assertTrue(site.abn_verified)
            notify.assert_not_called()

            with self.captureOnCommitCallbacks(execute=True):
                wrong_account = client_for(other).patch(url, {"street_address": "Other premises"}, format="json")
            self.assertIn(wrong_account.status_code, (403, 404))
            site.refresh_from_db()
            self.assertIsNone(site.marketplace_rereview_required_at)

            with self.captureOnCommitCallbacks(execute=True):
                moved = client_for(owner).patch(url, {"street_address": "Suite 8, 15 Main Road"}, format="json")
            self.assertEqual(moved.status_code, 200, moved.data)
            site.refresh_from_db()
            pending = site.marketplace_rereview_required_at
            self.assertIsNotNone(pending)
            self.assertTrue(moved.data["marketplace_rereview_required_at"])
            self.assertNotIn("marketplace_rereview_required_at", PharmacySerializer(site).data)
            self.assertTrue(site.verified)
            self.assertEqual((site.marketplace_review_status, site.marketplace_reviewed_by_id), ("APPROVED", other.pk))
            notify.assert_called_once()
            self.assertEqual(notify.call_args.args[0], [owner.pk])
            self.assertEqual(notify.call_args.kwargs["title"], "Marketplace review required")

            with self.captureOnCommitCallbacks(execute=True):
                replaced = client_for(owner).patch(url, {"phone": "0730000001"}, format="json")
            self.assertEqual(replaced.status_code, 200, replaced.data)
            site.refresh_from_db()
            self.assertEqual(site.marketplace_rereview_required_at, pending)
            notify.assert_called_once()
            peer.refresh_from_db()
            self.assertIsNone(peer.marketplace_rereview_required_at)

    def test_exact_abn_change_pauses_and_confirming_the_new_number_does_not_approve_trading(self):
        owner, site = make_owner_with_pharmacy()
        site.verified = site.abn_verified = site.abn_entity_confirmed = True
        site.abn_entity_name = "Previous Entity"
        site.marketplace_review_status = "APPROVED"
        site.save()
        url = f"/api/v1/pharmacies/{site.pk}/"
        with patch("notifications.services.notify_users"), self.captureOnCommitCallbacks(execute=True):
            locked = client_for(owner).patch(url, {"abn": "12 345 678 901"}, format="json")
            self.assertEqual(locked.status_code, 400, locked.data)
            site.refresh_from_db()
            self.assertIsNone(site.marketplace_rereview_required_at)
            # Verified legacy rows can lack owner confirmation; the accepted
            # correction path must still invalidate the prior trading review.
            site.abn_entity_confirmed = False
            site.save(update_fields=["abn_entity_confirmed"])
            response = client_for(owner).patch(url, {"abn": "12 345 678 901", "abn_entity_confirmed": True}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        site.refresh_from_db()
        pending = site.marketplace_rereview_required_at
        self.assertIsNotNone(pending)
        self.assertFalse(site.abn_verified)
        self.assertIsNone(site.abn_entity_name)
        self.assertTrue(site.verified)
        # Represents a completed lookup fixture, not a provider call.
        site.abn_entity_name = "New Entity"
        site.save(update_fields=["abn_entity_name"])
        confirmed = client_for(owner).patch(url, {"abn_entity_confirmed": True}, format="json")
        self.assertEqual(confirmed.status_code, 200, confirmed.data)
        site.refresh_from_db()
        self.assertTrue(site.abn_verified)
        self.assertEqual(site.marketplace_rereview_required_at, pending)

    def test_pharmacy_edit_preserves_booked_address_and_timezone_and_tells_worker(self):
        owner, pharmacy = make_owner_with_pharmacy("Confirm Pharmacy")
        worker = make_user("PHARMACIST")
        pharmacy.street_address = "1 Original Road"
        pharmacy.state, pharmacy.postcode, pharmacy.timezone = "WA", "6000", ""
        pharmacy.save(update_fields=["street_address", "state", "postcode", "timezone"])
        shift = Shift.objects.create(pharmacy=pharmacy, created_by=owner, role_needed="PHARMACIST")
        day = timezone.localdate() + timedelta(days=2)
        slot = ShiftSlot.objects.create(shift=shift, date=day, start_time=time(9), end_time=time(17))
        assignment = ShiftSlotAssignment.objects.create(shift=shift, slot=slot, slot_date=day, user=worker)
        url = f"/api/v1/pharmacies/{pharmacy.pk}/"

        impact = client_for(owner).get(url + "booking-impact/")
        self.assertEqual(impact.data, {"bookings": [{"shift_id": shift.pk, "date": day.isoformat()}]})
        with self.captureOnCommitCallbacks(execute=True):
            changed = client_for(owner).patch(url, {
                "street_address": "2 New Road", "state": "QLD", "postcode": "4000",
            }, format="json")
        self.assertEqual(changed.status_code, 200, changed.data)
        assignment.refresh_from_db()
        self.assertEqual(assignment.engagement_terms_snapshot["booking_site"]["street_address"], "1 Original Road")
        # In Brisbane it's already 18:30, but the Perth booking still has half an hour.
        still_working = datetime.combine(day, time(16, 30), tzinfo=ZoneInfo("Australia/Perth"))
        with patch("django.utils.timezone.now", return_value=still_working):
            confirmation = client_for(worker).get(f"/api/v1/my-confirmed-shifts/{shift.pk}/")
            impact = client_for(owner).get(url + "booking-impact/")
        self.assertEqual(confirmation.status_code, 200, confirmation.data)
        self.assertEqual(impact.data, {"bookings": [{"shift_id": shift.pk, "date": day.isoformat()}]})
        self.assertEqual(confirmation.data["pharmacy_detail"]["street_address"], "1 Original Road")
        self.assertEqual(confirmation.data["pharmacy_detail"]["timezone"], "Australia/Perth")
        self.assertEqual(confirmation.data["assigned_occurrences"][0]["timezone"], "Australia/Perth")
        self.assertTrue(Notification.objects.filter(user=worker, title="Pharmacy details updated").exists())

    def test_marketplace_review_attributes_and_notifies_an_explicit_decision(self):
        owner, pharmacy = make_owner_with_pharmacy("Review Pharmacy")
        reviewer = make_user("OWNER")
        pharmacy.owner.gov_id_verified = True
        pharmacy.abn_verified, pharmacy.abn = True, "12345678901"
        pharmacy.street_address, pharmacy.suburb, pharmacy.state, pharmacy.postcode = "1 Main Road", "Brisbane", "QLD", "4000"
        pharmacy.email = "local@example.test"
        data = {
            "marketplace_review_status": "APPROVED",
            "marketplace_approval_number": "local-approval",
            "marketplace_business_phone": "0730000000",
        }
        validate_marketplace_review(pharmacy, data)
        pharmacy.marketplace_review_status = "APPROVED"
        with self.captureOnCommitCallbacks(execute=True):
            record_marketplace_review(pharmacy, reviewer)
            pharmacy.save()
        pharmacy.refresh_from_db()
        self.assertTrue(pharmacy.verified)
        self.assertEqual(pharmacy.marketplace_reviewed_by_id, reviewer.pk)
        self.assertTrue(Notification.objects.filter(user=owner, title="Marketplace review decision").exists())
