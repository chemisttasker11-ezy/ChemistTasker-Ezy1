from datetime import datetime, timedelta, timezone
from unittest import TestCase
from unittest.mock import patch
from zoneinfo import ZoneInfo

from shifts.pricing_data import PricingDataError
from shifts.support_deadlines import BRISBANE, appeal_response_deadline, first_review_deadline


class SupportDeadlineTests(TestCase):
    def assert_review_due(self, opened, expected):
        result = first_review_deadline(opened)
        self.assertFalse(result.calendar_unconfigured)
        self.assertIs(result.due_at.tzinfo, timezone.utc)
        self.assertEqual(result.due_at.astimezone(BRISBANE), expected)

    def test_two_subsequent_workdays_preserve_local_opening_time(self):
        self.assert_review_due(
            datetime(2026, 12, 4, 10, 30, 17, 4, BRISBANE),
            datetime(2026, 12, 8, 10, 30, 17, 4, BRISBANE),
        )
        self.assert_review_due(
            datetime(2026, 12, 6, 23, 59, tzinfo=BRISBANE),
            datetime(2026, 12, 8, 23, 59, tzinfo=BRISBANE),
        )

    def test_statewide_holiday_and_observed_substitute_are_skipped(self):
        self.assert_review_due(
            datetime(2026, 12, 24, 10, 30, tzinfo=BRISBANE),
            datetime(2026, 12, 30, 10, 30, tzinfo=BRISBANE),
        )

    def test_regional_show_part_day_and_other_state_are_not_exclusions(self):
        for opened, due in [
            ((2026, 8, 10, 12), (2026, 8, 12, 12)),  # Ekka in Brisbane
            ((2026, 12, 22, 19), (2026, 12, 24, 19)),  # QLD Christmas Eve part-day
            ((2026, 6, 5, 12), (2026, 6, 9, 12)),  # NSW King's Birthday
        ]:
            with self.subTest(opened=opened):
                self.assert_review_due(datetime(*opened, tzinfo=BRISBANE), datetime(*due, tzinfo=BRISBANE))

    def test_always_uses_brisbane_across_a_sydney_dst_change(self):
        self.assert_review_due(
            datetime(2026, 10, 3, 12, 20, tzinfo=ZoneInfo('Australia/Sydney')),
            datetime(2026, 10, 7, 12, 20, tzinfo=BRISBANE),
        )

    def test_certified_year_boundary_and_unknown_years(self):
        self.assert_review_due(
            datetime(2026, 12, 31, 8, tzinfo=BRISBANE),
            datetime(2027, 1, 5, 8, tzinfo=BRISBANE),
        )
        for stamp in [(2025, 12, 31), (2027, 12, 31), (2028, 1, 4)]:
            with self.subTest(stamp=stamp):
                deadline = first_review_deadline(datetime(*stamp, tzinfo=BRISBANE))
                self.assertTrue(deadline.calendar_unconfigured)
                self.assertIsNone(deadline.due_at)

    def test_unavailable_calendar_is_explicit_not_an_exception_or_weekday_fallback(self):
        opened = datetime(2027, 1, 8, 8, tzinfo=BRISBANE)
        with patch('shifts.support_deadlines.full_day_public_holidays', side_effect=PricingDataError):
            self.assertTrue(first_review_deadline(opened).calendar_unconfigured)
        with patch('shifts.support_deadlines.full_day_public_holidays', return_value=['2026-01-01']):
            self.assertTrue(first_review_deadline(opened).calendar_unconfigured)

    def test_appeal_is_exactly_120_hours_across_dst_even_when_calendar_is_missing(self):
        filed = datetime(2028, 9, 30, 12, tzinfo=ZoneInfo('Australia/Sydney'))
        deadline = appeal_response_deadline(filed)
        self.assertTrue(first_review_deadline(filed).calendar_unconfigured)
        self.assertEqual(deadline - filed.astimezone(timezone.utc), timedelta(hours=120))
        self.assertEqual(deadline.astimezone(filed.tzinfo).hour, 13)

    def test_both_clocks_reject_naive_timestamps(self):
        naive = datetime(2026, 12, 2, 12)
        for compute in (first_review_deadline, appeal_response_deadline):
            with self.subTest(compute=compute.__name__), self.assertRaises(ValueError):
                compute(naive)
