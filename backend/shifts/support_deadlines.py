"""Calendar calculations for the proposed GM15-24 support clocks.

These helpers do not open, answer, or resolve a case. The support SLA is not
an award/work-base calendar and does not change participant filing windows.
"""
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from shifts.holidays import full_day_public_holidays
from shifts.pricing_data import PricingDataError

BRISBANE = ZoneInfo('Australia/Brisbane')
# Do not infer year certification merely because a file contains a holiday in
# that year. Extend this alongside the reconciled statewide holiday evidence.
_VERIFIED_QLD_YEARS = frozenset({2026, 2027})


@dataclass(frozen=True)
class FirstReviewDeadline:
    due_at: datetime | None

    @property
    def calendar_unconfigured(self) -> bool:
        """True when an exact deadline cannot be certified from local evidence."""
        return self.due_at is None


def _as_utc(timestamp: datetime) -> datetime:
    if timestamp.utcoffset() is None:
        raise ValueError('A support deadline requires a timezone-aware event timestamp.')
    return timestamp.astimezone(timezone.utc)


def first_review_deadline(opened_at: datetime) -> FirstReviewDeadline:
    """Two subsequent Brisbane weekdays excluding full-day statewide QLD holidays.

    The opening date does not count, and the due time retains the Brisbane
    wall time at opening. Regional and part-day holidays are not full-day
    exclusions. Missing coverage leaves the review open without a guessed due
    date; callers must surface `calendar_unconfigured` rather than close it.
    """
    local = _as_utc(opened_at).astimezone(BRISBANE)
    if local.year not in _VERIFIED_QLD_YEARS:
        return FirstReviewDeadline(None)
    try:
        holidays = set(full_day_public_holidays('QLD'))
    except PricingDataError:
        return FirstReviewDeadline(None)
    covered_years = _VERIFIED_QLD_YEARS.intersection(int(day[:4]) for day in holidays)
    if local.year not in covered_years:
        return FirstReviewDeadline(None)
    remaining = 2
    while remaining:
        local += timedelta(days=1)
        if local.year not in covered_years:
            return FirstReviewDeadline(None)
        if local.weekday() < 5 and local.date().isoformat() not in holidays:
            remaining -= 1
    return FirstReviewDeadline(local.astimezone(timezone.utc))


def appeal_response_deadline(filed_at: datetime) -> datetime:
    """Five elapsed days from the accepted appeal, independent of the calendar."""
    return _as_utc(filed_at) + timedelta(days=5)
