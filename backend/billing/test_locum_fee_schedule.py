from unittest import TestCase

from billing.checkout_prices import locum_booking_fee_cents, locum_fulfillment_line_item


class LocumFeeScheduleTests(TestCase):
    def test_approved_schedule_and_stripe_payload_agree(self):
        for days, expected in [(1, 3000), (2, 5000), (3, 7000), (10, 21000)]:
            with self.subTest(days=days):
                self.assertEqual(locum_booking_fee_cents(days), expected)
                item = locum_fulfillment_line_item(days)
                self.assertEqual(item['price_data']['unit_amount'], expected)
                self.assertEqual(item['price_data']['currency'], 'aud')
                self.assertEqual(item['quantity'], 1)

    def test_empty_or_invalid_booking_cannot_produce_a_fee(self):
        for invalid in (0, -1, 1.5, True, '2', None):
            with self.subTest(invalid=invalid):
                with self.assertRaises(ValueError):
                    locum_fulfillment_line_item(invalid)
