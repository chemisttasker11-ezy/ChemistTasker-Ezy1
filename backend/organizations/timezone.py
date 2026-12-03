from __future__ import annotations

from datetime import timezone as datetime_timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.utils import timezone

_STATE_TIMEZONES: dict[str, str] = {
    "NSW": "Australia/Sydney",
    "NEW SOUTH WALES": "Australia/Sydney",
    "VIC": "Australia/Melbourne",
    "VICTORIA": "Australia/Melbourne",
    "QLD": "Australia/Brisbane",
    "QUEENSLAND": "Australia/Brisbane",
    "WA": "Australia/Perth",
    "WESTERN AUSTRALIA": "Australia/Perth",
    "SA": "Australia/Adelaide",
    "SOUTH AUSTRALIA": "Australia/Adelaide",
    "TAS": "Australia/Hobart",
    "TASMANIA": "Australia/Hobart",
    "ACT": "Australia/Sydney",
    "AUSTRALIAN CAPITAL TERRITORY": "Australia/Sydney",
    "NT": "Australia/Darwin",
    "NORTHERN TERRITORY": "Australia/Darwin",
}


def get_pharmacy_timezone(pharmacy) -> ZoneInfo:
    """Resolve an explicit zone, then postcode/state, then settings.TIME_ZONE without saving it."""
    return get_known_pharmacy_timezone(pharmacy) or timezone.get_default_timezone()


def get_known_pharmacy_timezone(pharmacy) -> ZoneInfo | None:
    """Resolve a site zone without presenting the server default as a known pharmacy zone."""
    return _known_timezone(
        getattr(pharmacy, "timezone", None), getattr(pharmacy, "postcode", None), getattr(pharmacy, "state", None),
    )


def get_location_timezone(*, timezone_name=None, postcode=None, state=None) -> ZoneInfo:
    """Resolve public location wall times with the same rules as store locations."""
    return _resolve_timezone(timezone_name, postcode, state)


def unambiguous_wall_time_utc(wall_time, zone):
    """Resolve a naive local time only when it identifies one real instant."""
    if wall_time.tzinfo is not None:
        raise ValueError('Expected a local wall time without an offset')
    first = wall_time.replace(tzinfo=zone, fold=0)
    if first.utcoffset() != wall_time.replace(tzinfo=zone, fold=1).utcoffset():
        raise ValueError('Unresolved local shift time')
    return first.astimezone(datetime_timezone.utc)


def get_booking_timezone(pharmacy, terms) -> ZoneInfo:
    site = (terms or {}).get("booking_site")
    if site:
        return _resolve_timezone(site.get("timezone"), site.get("postcode"), site.get("state"))
    return get_pharmacy_timezone(pharmacy)


def get_known_booking_timezone(pharmacy, terms) -> ZoneInfo | None:
    """Resolve accepted terms without guessing or replacing a distinct booked site."""
    if terms is None:
        terms = {}
    if not isinstance(terms, dict):
        return None
    if "booking_site" not in terms:
        return get_known_pharmacy_timezone(pharmacy)
    site = terms["booking_site"]
    if not isinstance(site, dict):
        return None
    if not site:
        return get_known_pharmacy_timezone(pharmacy)
    return _known_timezone(site.get("timezone"), site.get("postcode"), site.get("state"))


def _resolve_timezone(raw_tz, raw_postcode, raw_state) -> ZoneInfo:
    return _known_timezone(raw_tz, raw_postcode, raw_state) or timezone.get_default_timezone()


def _known_timezone(raw_tz, raw_postcode, raw_state) -> ZoneInfo | None:
    tz_name = str(raw_tz).strip() if raw_tz is not None else ""
    if tz_name:
        try:
            return ZoneInfo(tz_name)
        except (ValueError, ZoneInfoNotFoundError):
            pass

    postcode = str(raw_postcode).strip() if raw_postcode is not None else ""
    if postcode == "2880":
        return ZoneInfo("Australia/Broken_Hill")

    if raw_state is not None:
        normalized_state = " ".join(str(raw_state).split()).upper()
        state_tz = _STATE_TIMEZONES.get(normalized_state)
        if state_tz:
            return ZoneInfo(state_tz)

    return None
