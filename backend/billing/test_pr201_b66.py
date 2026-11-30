"""B66: overnight cancellation wages match the daytime control from ct-a2d."""
from datetime import datetime, time, timedelta
from decimal import Decimal
from unittest import mock

from django.test import TestCase
from django.utils import timezone
from shifts.cancellation_policy import occurrence_financial_facts
from organizations.timezone import get_booking_timezone

from client_profile.characterization_support import (
    client_for, make_assignment, make_owner_with_pharmacy, make_user,
)


class CancellationWageContracts(TestCase):
    def test_overnight_cancellation_has_same_positive_wage_as_day_shift(self):
        owner, pharmacy = make_owner_with_pharmacy("Cancellation wage")
        shift, slot, assignment = make_assignment(
            pharmacy, owner, make_user("PHARMACIST"),
            day=timezone.localdate() + timedelta(days=10),
        )
        assignment.unit_rate = Decimal("65.00")
        assignment.save(update_fields=["unit_rate"])
        owner_client = client_for(owner)
        for start, end in ((time(9), time(17)), (time(22), time(6))):
            with self.subTest(start=start, end=end):
                slot.start_time, slot.end_time = start, end
                slot.save(update_fields=["start_time", "end_time"])
                now = datetime.combine(slot.date, start, get_booking_timezone(pharmacy, {})) - timedelta(hours=6)
                with mock.patch("django.utils.timezone.now", return_value=now), mock.patch("billing.stripe_support.stripe.checkout.Session.create") as checkout:
                    checkout.return_value.url = "https://checkout.example.test/cancellation"
                    response = owner_client.post(f"/api/v1/billing/charge-penalty/{shift.pk}/", {}, format="json")
                self.assertEqual(response.status_code, 409, response.data)
                checkout.assert_not_called()
                # FEES+GM15-04 now govern the 15% six-hour band; B66 continues
                # protecting equal positive eight-hour daytime/overnight wages.
                assignment.slot = slot
                facts = occurrence_financial_facts(assignment, now)
                self.assertEqual(facts['agreed_pay'], '520.00')
                self.assertEqual(facts['fee_amount'], '78.00')
