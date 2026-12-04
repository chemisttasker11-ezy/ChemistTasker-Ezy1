from types import SimpleNamespace
from datetime import time
from django.utils import timezone
from unittest.mock import patch
from django.test import TestCase
from billing.models import FulfillmentCheckout
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_verified_pharmacist
from shifts.models import Shift, ShiftOffer, ShiftSlot

class FulfillmentSelectionTests(TestCase):
    def setUp(self):
        from billing.platform_invoice_test_support import configure_platform_invoice_contract
        configure_platform_invoice_contract(self)
        self.owner, pharmacy = make_owner_with_pharmacy("P6 checkout")
        self.shift = Shift.objects.create(pharmacy=pharmacy, created_by=self.owner, role_needed="PHARMACIST",
                                         employment_type="LOCUM", rate_type="FIXED", fixed_rate="70.00")
        self.worker1 = make_verified_pharmacist()
        self.worker2 = make_verified_pharmacist()
        self.offers = [ShiftOffer.objects.create(shift=self.shift, slot=ShiftSlot.objects.create(shift=self.shift, date=timezone.localdate(), start_time=time(hour), end_time=time(hour + 2)), user=worker, status=ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT) for worker, hour in ((self.worker1, 9), (self.worker2, 14))]

    def checkout(self, payload):
        with (
            patch("billing.views.get_billing_state_for_account", return_value="PAYMENT_REQUIRED"),
            patch("billing.stripe_support.stripe.checkout.Session.create", return_value=SimpleNamespace(id="cs_test", url="https://checkout.example.test")) as create,
        ):
            response = client_for(self.owner).post(f"/api/v1/billing/charge-fulfillment/{self.shift.pk}/", payload, format="json")
        return response, create

    def test_unspecified_selection_denied(self):
        result, create = self.checkout({})
        self.assertEqual(result.status_code, 400, result.data)
        create.assert_not_called()

    def test_one_offer_charges_one(self):
        result, create = self.checkout({"offer_ids": [self.offers[0].id]})
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(create.call_args.kwargs["line_items"][0]["quantity"], 1)
        line = create.call_args.kwargs["line_items"][0]
        self.assertEqual((line["price_data"]["unit_amount"], line["price_data"]["currency"]), (3000, "aud"))
        attempt = FulfillmentCheckout.objects.get()
        self.assertEqual((attempt.offer_ids, attempt.expected_amount_cents), ([self.offers[0].pk], 3000))

    def test_two_workers_charge_two_single_day_fees(self):
        result, create = self.checkout({"offer_ids": [o.id for o in self.offers]})
        self.assertEqual(result.status_code, 200, result.data)
        lines = create.call_args.kwargs["line_items"]
        self.assertEqual([(row["quantity"], row["price_data"]["unit_amount"], row["price_data"]["currency"])
                          for row in lines], [(1, 3000, "aud"), (1, 3000, "aud")])
        attempt = FulfillmentCheckout.objects.get()
        self.assertEqual((attempt.offer_ids, attempt.expected_amount_cents),
                         (sorted(offer.pk for offer in self.offers), 6000))

    def test_candidate_only_charges_matching_offer(self):
        result, create = self.checkout({"candidate_id": self.worker1.id})
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(create.call_args.kwargs["line_items"][0]["quantity"], 1)
        line = create.call_args.kwargs["line_items"][0]
        self.assertEqual((line["price_data"]["unit_amount"], line["price_data"]["currency"]), (3000, "aud"))
        attempt = FulfillmentCheckout.objects.get()
        self.assertEqual((attempt.offer_ids, attempt.expected_amount_cents), ([self.offers[0].pk], 3000))

    def test_free_pre_live_checkout_without_selector_preserved(self):
        from unittest.mock import patch
        with (
            patch("billing.views.get_billing_state_for_account", return_value="PRE_LIVE"),
            patch("billing.shift_payments._finalize_pending_offers_for_shift", return_value=(2, self.offers)) as finalize,
            patch("shifts.emails.send_shift_payment_finalized_notifications") as notify,
            patch("billing.stripe_support.stripe.checkout.Session.create") as create,
            self.captureOnCommitCallbacks(execute=True),
        ):
            response = client_for(self.owner).post(
                f"/api/v1/billing/charge-fulfillment/{self.shift.pk}/", {}, format="json",
            )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["finalized_offers"], 2)
        finalize.assert_called_once()
        notify.assert_called_once()
        create.assert_not_called()
