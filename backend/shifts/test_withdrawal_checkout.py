"""Manager withdrawal cannot release an uncertain card hold or book a late payment."""
from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.utils import timezone

from billing import test_checkout_reservations as fixtures
from billing.models import FulfillmentReservation, ShiftPayment
from client_profile.characterization_support import client_for
from shifts.models import ShiftOffer, ShiftOfferWithdrawal, ShiftSlotAssignment


@override_settings(STRIPE_WEBHOOK_SECRET='whsec-disposable-withdrawal')
class WithdrawalCheckoutTests(TestCase):
    setUp = fixtures.CheckoutReservationTests.setUp
    charge = fixtures.CheckoutReservationTests.charge
    attempt = fixtures.CheckoutReservationTests.attempt
    pay = fixtures.CheckoutReservationTests.pay

    def test_unknown_checkout_expiry_retains_hold_and_late_payment_requires_reconciliation(self):
        ShiftOffer.objects.filter(pk=self.offer.pk).update(pay_by_at=timezone.now() + timedelta(hours=2))
        self.assertEqual(self.charge().status_code, 200)
        with patch('billing.stripe_support.stripe.checkout.Session.retrieve', side_effect=TimeoutError('Unknown provider result')) as provider, \
                patch('notifications.alerts.queue_alert_email'), patch('notifications.alerts.deliver_created_notification'):
            with self.captureOnCommitCallbacks(execute=True):
                withdrawn = client_for(self.owner).post(f'/api/v1/shift-offers/{self.offer.pk}/withdraw/',
                                                        {'reason': 'Our staffing plan changed.'}, format='json')
            provider.assert_called_once_with('cs_test')
        self.assertEqual(withdrawn.status_code, 200, withdrawn.data)
        self.assertTrue(FulfillmentReservation.objects.filter(active=True).exists())
        self.assertEqual(client_for(self.owner).delete(f'/api/v1/shifts/{self.shift.pk}/').status_code, 409)
        self.pay()
        self.assertTrue(ShiftPayment.objects.get().reconciliation_required)
        self.assertFalse(ShiftSlotAssignment.objects.exists())
        self.assertEqual(ShiftOfferWithdrawal.objects.count(), 1)
