from django.test import TestCase, TransactionTestCase, override_settings
from django.core.cache import cache
from django.db import close_old_connections, connection
from queue import Queue
from threading import Barrier, BrokenBarrierError, Thread
from unittest import skipUnless
from django.utils import timezone
from rest_framework.test import APIClient
import uuid
from unittest.mock import patch

from client_profile.models import OwnerOnboarding, Pharmacy
from users.models import User
from .models import (IdentityVerification, ListingAudiencePolicy, ListingDeliveryTerms,
                     MarketplaceCategory, MarketplaceListing, MarketplaceTermsAcceptance)
from .policy import evaluate_marketplace_access
from .serializers import PublicListingSerializer


@skipUnless(connection.vendor == "postgresql", "PostgreSQL row locks required.")
@override_settings(MARKETPLACE_CONTACT_ENABLED=True)
class MarketplaceEnquiryConcurrencyTests(TransactionTestCase):
    def test_identical_concurrent_enquiries_create_one_negotiation(self):
        from django.db.models.query import QuerySet
        from .models import MarketplaceExchange, MarketplaceRequestReceipt
        MarketplaceTestCase.setUp(self)
        listing = MarketplaceTestCase.listing(self)
        buyer, pharmacy = MarketplaceTestCase.enquiry_buyer(self)
        payload = {"buying_pharmacy": pharmacy.pk, "client_request_id": str(uuid.uuid4()), "message": "Still available?"}
        start, reads, results = Barrier(2), Barrier(2), Queue()
        first = QuerySet.first

        def synchronized_first(queryset):
            row = first(queryset)
            if queryset.model is MarketplaceRequestReceipt and row is None:
                try:
                    reads.wait(timeout=2)
                except BrokenBarrierError:
                    pass
            return row

        def enquire():
            close_old_connections()
            try:
                client = APIClient(); client.force_authenticate(buyer)
                start.wait(timeout=10)
                response = client.post(f"/api/v1/marketplace/listings/{listing.pk}/enquiries/", payload, format="json")
                results.put((response.status_code, response.data))
            except Exception as exc:
                results.put((500, repr(exc)))
            finally:
                close_old_connections()

        with patch.object(QuerySet, "first", synchronized_first):
            threads = [Thread(target=enquire) for _ in range(2)]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join(timeout=20)
            self.assertFalse(any(thread.is_alive() for thread in threads), "Enquiry race timed out")
        responses = [results.get(timeout=5) for _ in threads]
        self.assertCountEqual([status for status, _ in responses], [200, 201], responses)
        self.assertEqual(responses[0][1]["id"], responses[1][1]["id"])
        self.assertEqual(MarketplaceExchange.objects.count(), 1)
        self.assertEqual(MarketplaceRequestReceipt.objects.filter(action="ENQUIRY_CREATE").count(), 1)
        client = APIClient(); client.force_authenticate(buyer)
        payload["client_request_id"] = str(uuid.uuid4())
        self.assertEqual(client.post(f"/api/v1/marketplace/listings/{listing.pk}/enquiries/", payload, format="json").status_code, 201)
        self.assertEqual(MarketplaceExchange.objects.count(), 2)


class MarketplaceTestCase(TestCase):
    def enquiry_buyer(self):
        buyer = User.objects.create_user(email="enquiry-buyer@example.test", role="OWNER", is_active=True, is_otp_verified=True, is_mobile_verified=True, mobile_number="0411111111")
        owner = OwnerOnboarding.objects.create(user=buyer, phone_number="0411111111", role="PHARMACIST", verified=True)
        pharmacy = Pharmacy.objects.create(name="Buyer", owner=owner, verified=True)
        IdentityVerification.objects.create(user=buyer, status="VERIFIED", assurance_method="MANUAL")
        MarketplaceTermsAcceptance.objects.create(user=buyer, version="2026-09")
        return buyer, pharmacy

    @override_settings(MARKETPLACE_CONTACT_ENABLED=True)
    def test_enquiry_replay_and_conflicting_payload_do_not_duplicate_negotiations(self):
        from .models import MarketplaceExchange, MarketplaceRequestReceipt
        listing = self.listing()
        buyer, pharmacy = self.enquiry_buyer()
        client = APIClient(); client.force_authenticate(buyer)
        path = f"/api/v1/marketplace/listings/{listing.pk}/enquiries/"
        payload = {"buying_pharmacy": pharmacy.pk, "client_request_id": str(uuid.uuid4()), "message": "Available?"}
        created = client.post(path, payload, format="json")
        self.assertEqual(created.status_code, 201, created.data)
        replay = client.post(path, payload, format="json")
        self.assertEqual(replay.status_code, 200, replay.data)
        self.assertEqual(replay.data["id"], created.data["id"])
        self.assertEqual(client.post(path, {**payload, "message": "Different"}, format="json").status_code, 400)
        self.assertEqual(MarketplaceExchange.objects.count(), 1)
        self.assertEqual(MarketplaceRequestReceipt.objects.filter(action="ENQUIRY_CREATE").count(), 1)
        payload["client_request_id"] = str(uuid.uuid4())
        self.assertEqual(client.post(path, payload, format="json").status_code, 201)
        self.assertEqual(MarketplaceExchange.objects.count(), 2)

    @override_settings(MARKETPLACE_CONTACT_ENABLED=True)
    def test_enquiry_request_key_cannot_replay_a_different_listing(self):
        from .models import MarketplaceExchange

        first = self.listing()
        second = self.listing()
        buyer, pharmacy = self.enquiry_buyer()
        client = APIClient()
        client.force_authenticate(buyer)

        def enquire(listing, request_id):
            return client.post(
                f"/api/v1/marketplace/listings/{listing.pk}/enquiries/",
                {"buying_pharmacy": pharmacy.pk, "client_request_id": request_id, "message": "Available?"},
                format="json",
            )

        request_id = str(uuid.uuid4())
        created = enquire(first, request_id)
        self.assertEqual(created.status_code, 201, created.data)
        replay = enquire(first, request_id)
        self.assertEqual(replay.status_code, 200, replay.data)
        self.assertEqual(replay.data["id"], created.data["id"])

        conflict = enquire(second, request_id)
        self.assertEqual(conflict.status_code, 400, conflict.data)
        self.assertEqual(conflict.data["client_request_id"], "REQUEST_ID_REUSED_WITH_DIFFERENT_LISTING")
        self.assertEqual(MarketplaceExchange.objects.filter(listing=first).count(), 1)
        self.assertFalse(MarketplaceExchange.objects.filter(listing=second).exists())

        independently_created = enquire(second, str(uuid.uuid4()))
        self.assertEqual(independently_created.status_code, 201, independently_created.data)
        self.assertNotEqual(independently_created.data["id"], created.data["id"])
        self.assertEqual(MarketplaceExchange.objects.filter(listing=second).count(), 1)

    def test_invalid_delivery_patch_rolls_back_title_audience_and_version(self):
        self.category.maximum_buyer_roles = ["OWNER", "PHARMACIST"]
        self.category.save(update_fields=("maximum_buyer_roles",))
        listing = self.listing()
        listing.publication_status = "DRAFT"
        listing.save(update_fields=("publication_status",))
        client = APIClient(); client.force_authenticate(self.user)
        client.raise_request_exception = False
        payload = {"title": "Updated shelving", "expected_version": listing.version, "allowed_buyer_roles": ["OWNER", "PHARMACIST"], "delivery": {"method": "POSTAGE", "postage_payer": "SELLER", "postage_organiser": "SELLER", "known_cost": "1.001"}}
        response = client.patch(f"/api/v1/marketplace/listings/{listing.pk}/", payload, format="json")
        listing.refresh_from_db()
        self.assertEqual(listing.title, "Shelving bundle")
        self.assertEqual(listing.version, 1)
        self.assertEqual(listing.delivery.postage_payer, "BUYER")
        self.assertEqual(listing.audience.allowed_buyer_roles, ["OWNER"])
        self.assertEqual(response.status_code, 400, response.content)
        payload["delivery"]["known_cost"] = "1.00"
        response = client.patch(f"/api/v1/marketplace/listings/{listing.pk}/", payload, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        listing.refresh_from_db()
        self.assertEqual(listing.title, "Updated shelving")
        self.assertEqual(listing.version, 2)
        self.assertEqual(listing.delivery.postage_payer, "SELLER")
        self.assertEqual(listing.audience.allowed_buyer_roles, ["OWNER", "PHARMACIST"])

    def test_listing_options_report_the_new_listings_switch(self):
        # O4 N3: editors hide the form while saving would 503 NEW_LISTINGS_DISABLED.
        client = APIClient(); client.force_authenticate(self.user)
        url = "/api/v1/marketplace/me/listing-options/"
        for new, writes, expected in ((False, True, False), (True, False, False), (True, True, True)):
            with self.subTest(new=new, writes=writes), override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=new, MARKETPLACE_ALL_WRITES_ENABLED=writes):
                response = client.get(url)
                self.assertEqual(response.status_code, 200, response.data)
                self.assertIs(response.data["new_listings_enabled"], expected)
                created = client.post("/api/v1/marketplace/listings/", {}, format="json")
                self.assertEqual(created.status_code == 503, not expected, created.status_code)

    def test_ethical_hold_hides_entry_and_rejects_applications(self):
        # Owner decision 46: verified ownership cannot bypass the explicit hold.
        from ethical_marketplace.models import EthicalPharmacyApproval
        client = APIClient()
        client.force_authenticate(self.user)
        with override_settings(ETHICAL_ACCESS_APPLICATIONS_ENABLED=False):
            options = client.get("/api/v1/marketplace/me/listing-options/")
            self.assertEqual(options.status_code, 200, options.data)
            self.assertFalse(options.data["ethical_entry_available"])
            response = client.post(
                f"/api/v1/ethical/pharmacies/{self.pharmacy.pk}/approval/",
                {"business_phone": "0700000000", "business_email": "held@example.test"},
                format="json",
            )
            self.assertEqual(response.status_code, 503, response.data)
            self.assertEqual(response.data["code"], "APPLICATIONS_DISABLED")
            self.assertFalse(EthicalPharmacyApproval.objects.filter(pharmacy=self.pharmacy).exists())
        with override_settings(ETHICAL_ACCESS_APPLICATIONS_ENABLED=True):
            options = client.get("/api/v1/marketplace/me/listing-options/")
            self.assertTrue(options.data["ethical_entry_available"])

    def test_listing_options_mobile_gate_clears_after_verification(self):
        client = APIClient(); client.force_authenticate(self.user)
        self.user.is_mobile_verified = False
        self.user.save(update_fields=("is_mobile_verified",))
        response = client.get("/api/v1/marketplace/me/listing-options/")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertIn("MOBILE_UNVERIFIED", {row["code"] for row in response.data["blockers"]})
        self.assertFalse(response.data["can_trade_for_pharmacy"])
        self.user.is_mobile_verified = True
        self.user.save(update_fields=("is_mobile_verified",))
        response = client.get("/api/v1/marketplace/me/listing-options/")
        self.assertNotIn("MOBILE_UNVERIFIED", {row["code"] for row in response.data["blockers"]})
        self.assertTrue(response.data["can_trade_for_pharmacy"])

    def setUp(self):
        # Database rollback reuses SQLite IDs; throttle history belongs to this
        # test's user, not an unrelated user with the same ID in a previous case.
        cache.clear()
        self.addCleanup(cache.clear)
        self.user = User.objects.create_user(email="owner@example.test", password="secret", role="OWNER", is_active=True, is_otp_verified=True, mobile_number="0400000000", is_mobile_verified=True)
        self.owner = OwnerOnboarding.objects.create(user=self.user, phone_number="0400000000", role="PHARMACIST", verified=True, ahpra_verified=True)
        self.pharmacy = Pharmacy.objects.create(name="Private Pharmacy Name", owner=self.owner, verified=True, suburb="Brisbane", state="QLD")
        IdentityVerification.objects.create(user=self.user, status="VERIFIED", assurance_method="MANUAL", verified_at=timezone.now())
        MarketplaceTermsAcceptance.objects.create(user=self.user, version="2026-09")
        self.category = MarketplaceCategory.objects.create(slug="fixtures", name="Fixtures", context="PHARMACY", permitted_modes=["SELL", "FREE", "SWAP"], maximum_buyer_roles=["OWNER"])

    def listing(self):
        listing = MarketplaceListing.objects.create(creator=self.user, seller_context="PHARMACY", pharmacy=self.pharmacy, category=self.category, mode="SELL", title="Shelving bundle", slug="shelving-bundle", description="Modular shelving in good condition.", condition="Used", amount="250.00", suburb="Brisbane", state="QLD", postcode="4000", private_pickup_details="Exact private address", publication_status="PUBLISHED", published_at=timezone.now())
        ListingAudiencePolicy.objects.create(listing=listing, allowed_buyer_roles=["OWNER"], current_circle="PLATFORM")
        ListingDeliveryTerms.objects.create(listing=listing, method="POSTAGE", postage_payer="BUYER", postage_organiser="SELLER", quote_required=True)
        return listing

    @override_settings(MARKETPLACE_CONTACT_ENABLED=True)
    def test_enquiry_limit_remains_twenty_requests_per_hour_within_one_case(self):
        listing = self.listing()
        buyer, pharmacy = self.enquiry_buyer()
        client = APIClient()
        client.force_authenticate(buyer)
        path = f"/api/v1/marketplace/listings/{listing.pk}/enquiries/"
        payload = {"buying_pharmacy": pharmacy.pk, "client_request_id": str(uuid.uuid4())}
        for request_number in range(20):
            response = client.post(path, payload, format="json")
            self.assertEqual(response.status_code, 201 if request_number == 0 else 200, response.data)
        throttled = client.post(path, payload, format="json")
        self.assertEqual(throttled.status_code, 429, throttled.data)
        self.assertGreater(int(throttled["Retry-After"]), 0)

    @override_settings(MARKETPLACE_READ_ENABLED=True, MARKETPLACE_CONTACT_ENABLED=True)
    def test_private_discovery_and_inactive_categories_are_not_public_or_contactable(self):
        listing = self.listing()
        buyer, pharmacy = self.enquiry_buyer()
        client = APIClient(); client.force_authenticate(buyer)
        path = f"/api/v1/marketplace/listings/{listing.pk}/"
        self.assertEqual(APIClient().get(path).status_code, 200)
        listing.audience.public_discovery = False
        listing.audience.save(update_fields=["public_discovery"])
        self.assertEqual(APIClient().get(path).status_code, 404)
        self.assertNotIn(str(listing.pk), str(APIClient().get("/api/v1/marketplace/listings/").data))
        self.assertEqual(client.post(path + "enquiries/", {
            "buying_pharmacy": pharmacy.pk, "client_request_id": str(uuid.uuid4()),
        }, format="json").status_code, 404)
        listing.audience.public_discovery = True
        listing.audience.save(update_fields=["public_discovery"])
        self.category.is_active = False
        self.category.save(update_fields=["is_active"])
        self.assertEqual(APIClient().get(path).status_code, 404)

    @override_settings(MARKETPLACE_READ_ENABLED=True, MARKETPLACE_CONTACT_ENABLED=True, MARKETPLACE_NEW_COMMITMENTS_ENABLED=True)
    def test_acceptance_rechecks_current_audience_and_buyer_eligibility(self):
        from marketplace.models import MarketplaceExchange, MarketplaceReservation
        listing = self.listing()
        ListingDeliveryTerms.objects.filter(listing=listing).update(known_cost="10.00", quote_required=False)
        buyer, pharmacy = self.enquiry_buyer()
        buyer_client = APIClient(); buyer_client.force_authenticate(buyer)
        seller_client = APIClient(); seller_client.force_authenticate(self.user)
        enquiry = buyer_client.post(f"/api/v1/marketplace/listings/{listing.pk}/enquiries/", {
            "buying_pharmacy": pharmacy.pk, "client_request_id": str(uuid.uuid4()), "message": "Available?"
        }, format="json")
        self.assertEqual(enquiry.status_code, 201, enquiry.data)
        exchange = MarketplaceExchange.objects.get(pk=enquiry.data["id"])
        path = f"/api/v1/marketplace/exchanges/{exchange.pk}/accept/"
        payload = {"expected_version": exchange.version, "client_request_id": str(uuid.uuid4())}
        listing.audience.current_circle = "OWNED_CHAIN"
        listing.audience.save(update_fields=["current_circle"])
        self.assertEqual(seller_client.post(path, payload, format="json").status_code, 403)
        self.assertFalse(MarketplaceReservation.objects.filter(listing=listing).exists())
        listing.audience.current_circle = "PLATFORM"
        listing.audience.save(update_fields=["current_circle"])
        buyer.is_mobile_verified = False
        buyer.save(update_fields=["is_mobile_verified"])
        self.assertEqual(seller_client.post(path, payload, format="json").status_code, 403)
        buyer.is_mobile_verified = True
        buyer.save(update_fields=["is_mobile_verified"])
        accepted = seller_client.post(path, payload, format="json")
        self.assertEqual(accepted.status_code, 200, accepted.data)
        self.assertEqual(MarketplaceReservation.objects.filter(listing=listing, active=True).count(), 1)
        exchange.refresh_from_db()
        self.assertEqual(exchange.state, "ACCEPTED")

    def test_verified_owner_has_personal_and_owned_pharmacy_access(self):
        decision = evaluate_marketplace_access(self.user)
        self.assertTrue(decision.can_trade_personally)
        self.assertTrue(decision.can_trade_for_pharmacy)
        self.assertEqual(decision.eligible_pharmacies[0]["id"], self.pharmacy.id)

    def test_missing_marketplace_terms_is_a_safe_blocker(self):
        MarketplaceTermsAcceptance.objects.all().delete()
        decision = evaluate_marketplace_access(self.user)
        self.assertFalse(decision.can_trade_personally)
        self.assertIn("MARKETPLACE_TERMS_REQUIRED", {row["code"] for row in decision.blockers})

    def test_terms_acceptance_requires_authentication_explicit_consent_and_current_version(self):
        path = "/api/v1/marketplace/me/terms/"
        MarketplaceTermsAcceptance.objects.filter(user=self.user).delete()
        self.assertEqual(APIClient().post(path, {"accepted": True, "version": "2026-09"}, format="json").status_code, 401)
        client = APIClient(); client.force_authenticate(self.user)
        self.assertFalse(client.get(path).data["accepted"])
        self.assertEqual(client.post(path, {"version": "2026-09"}, format="json").status_code, 400)
        self.assertEqual(client.post(path, {"accepted": True, "version": "old"}, format="json").status_code, 400)
        self.assertEqual(MarketplaceTermsAcceptance.objects.filter(user=self.user).count(), 0)
        self.assertEqual(client.post(path, {"accepted": True, "version": "2026-09"}, format="json").status_code, 201)
        self.assertEqual(client.post(path, {"accepted": True, "version": "2026-09"}, format="json").status_code, 200)
        self.assertEqual(MarketplaceTermsAcceptance.objects.filter(user=self.user).count(), 1)
        self.assertTrue(client.get(path).data["accepted"])
        self.assertNotIn("MARKETPLACE_TERMS_REQUIRED", {row["code"] for row in evaluate_marketplace_access(self.user).blockers})

    def test_accepting_terms_does_not_bypass_identity_verification(self):
        MarketplaceTermsAcceptance.objects.filter(user=self.user).delete()
        IdentityVerification.objects.filter(user=self.user).delete()
        client = APIClient(); client.force_authenticate(self.user)
        response = client.post("/api/v1/marketplace/me/terms/", {"accepted": True, "version": "2026-09"}, format="json")
        self.assertEqual(response.status_code, 201)
        blockers = {row["code"] for row in client.get("/api/v1/marketplace/me/access/").data["blockers"]}
        self.assertIn("IDENTITY_UNVERIFIED", blockers)
        self.assertNotIn("MARKETPLACE_TERMS_REQUIRED", blockers)

    def test_owner_identity_is_a_marketplace_gate_not_general_profile_approval(self):
        IdentityVerification.objects.filter(user=self.user).delete()
        self.assertTrue(self.owner.verified)
        self.assertIn("IDENTITY_UNVERIFIED", {row["code"] for row in evaluate_marketplace_access(self.user).blockers})
        self.owner.gov_id_verified = True
        self.owner.save(update_fields=["gov_id_verified"])
        self.assertTrue(evaluate_marketplace_access(self.user).can_trade_personally)
        self.owner.gov_id_verified = False
        self.owner.save(update_fields=["gov_id_verified"])
        self.assertTrue(self.owner.verified)
        self.assertFalse(evaluate_marketplace_access(self.user).can_trade_personally)

    def test_owner_identity_submission_preserves_dashboard_profile_approval(self):
        self.owner.government_id = "users/test/gov_ids/example.pdf"
        self.owner.save(update_fields=["government_id"])
        client = APIClient(); client.force_authenticate(self.user)
        with patch("onboarding.services.identity.async_task") as queue_task:
            response = client.patch(
                "/api/v1/owner/onboarding/me/",
                {"tab": "identity", "government_id_type": "AUS_PASSPORT", "identity_meta": {"expiry": "2030-01-01"}, "submitted_for_verification": True},
                format="json",
            )
        self.assertEqual(response.status_code, 200, response.data)
        self.owner.refresh_from_db()
        self.assertTrue(self.owner.verified)
        self.assertFalse(self.owner.gov_id_verified)
        queue_task.assert_called_once()
        self.assertEqual(queue_task.call_args.args[1], "owneronboarding")

    def test_public_projection_never_contains_identity_or_pharmacy_name(self):
        payload = PublicListingSerializer(self.listing()).data
        rendered = str(payload)
        self.assertNotIn(self.user.email, rendered)
        self.assertNotIn(self.pharmacy.name, rendered)
        self.assertNotIn("Exact private address", rendered)
        self.assertNotIn("pharmacy", payload)
        self.assertEqual(payload["seller_role_label"], "Pharmacy owner")

    @override_settings(MARKETPLACE_READ_ENABLED=True)
    def test_public_list_api_is_anonymous_and_safe(self):
        self.listing()
        response = APIClient().get("/api/v1/marketplace/listings/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 1)
        rendered = str(response.data)
        self.assertNotIn(self.user.email, rendered)
        self.assertNotIn(self.pharmacy.name, rendered)

    @override_settings(MARKETPLACE_READ_ENABLED=True, FRONTEND_BASE_URL="https://example.test")
    def test_sitemap_contains_public_goods_but_no_ethical_inventory_route(self):
        listing = self.listing()
        response = APIClient().get("/api/v1/public-hub/sitemap/")
        self.assertEqual(response.status_code, 200)
        urls = {row["loc"] for row in response.data}
        self.assertIn(f"https://example.test/marketplace/items/{listing.id}/{listing.slug}", urls)
        self.assertNotIn("https://example.test/marketplace/ethical", urls)

    @override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True)
    def test_forged_pharmacy_context_is_denied(self):
        stranger = User.objects.create_user(email="other@example.test", password="secret", role="OWNER", is_active=True, is_otp_verified=True, mobile_number="0411111111", is_mobile_verified=True)
        profile = OwnerOnboarding.objects.create(user=stranger, phone_number="0411111111", role="PHARMACIST", verified=True)
        IdentityVerification.objects.create(user=stranger, status="VERIFIED", assurance_method="MANUAL")
        MarketplaceTermsAcceptance.objects.create(user=stranger, version="2026-09")
        client = APIClient(); client.force_authenticate(stranger)
        response = client.post("/api/v1/marketplace/listings/", {"seller_context":"PHARMACY","pharmacy":self.pharmacy.id,"category":self.category.id,"mode":"FREE","title":"Forged","description":"No","condition":"Used","quantity":1,"unit":"bundle","amount":"0","desired_swap":"","suburb":"Brisbane","state":"QLD","postcode":"4000","allowed_buyer_roles":["OWNER"],"delivery":{"method":"PICKUP"}}, format="json")
        self.assertEqual(response.status_code, 403)

    @override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True)
    def test_listing_create_replays_same_request_without_duplicate(self):
        client = APIClient(); client.force_authenticate(self.user)
        request_id = str(uuid.uuid4())
        payload = {
            "client_request_id": request_id,
            "seller_context": "PHARMACY",
            "pharmacy": self.pharmacy.id,
            "category": self.category.id,
            "mode": "FREE",
            "title": "Idempotent fixture",
            "description": "Created once even when the response is retried.",
            "condition": "Good",
            "quantity": 1,
            "unit": "item",
            "amount": "0",
            "desired_swap": "",
            "suburb": "Brisbane",
            "state": "QLD",
            "postcode": "4000",
            "allowed_buyer_roles": ["OWNER"],
            "delivery": {"method": "PICKUP"},
        }
        first = client.post("/api/v1/marketplace/listings/", payload, format="json")
        replay = client.post("/api/v1/marketplace/listings/", payload, format="json")
        self.assertEqual(first.status_code, 201)
        self.assertEqual(replay.status_code, 200)
        self.assertEqual(first.data["id"], replay.data["id"])
        self.assertEqual(MarketplaceListing.objects.filter(title="Idempotent fixture").count(), 1)

    @override_settings(MARKETPLACE_NEW_LISTINGS_ENABLED=True, MARKETPLACE_ALL_WRITES_ENABLED=True)
    def test_listing_create_rejects_request_id_reuse_with_changed_payload(self):
        client = APIClient(); client.force_authenticate(self.user)
        request_id = str(uuid.uuid4())
        payload = {
            "client_request_id": request_id,
            "seller_context": "PHARMACY",
            "pharmacy": self.pharmacy.id,
            "category": self.category.id,
            "mode": "FREE",
            "title": "Original fixture",
            "description": "Original payload.",
            "condition": "Good",
            "quantity": 1,
            "unit": "item",
            "amount": "0",
            "desired_swap": "",
            "suburb": "Brisbane",
            "state": "QLD",
            "postcode": "4000",
            "allowed_buyer_roles": ["OWNER"],
            "delivery": {"method": "PICKUP"},
        }
        self.assertEqual(client.post("/api/v1/marketplace/listings/", payload, format="json").status_code, 201)
        payload["title"] = "Changed fixture"
        response = client.post("/api/v1/marketplace/listings/", payload, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(MarketplaceListing.objects.filter(creator=self.user).count(), 1)
