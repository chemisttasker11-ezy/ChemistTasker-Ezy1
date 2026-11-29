"""Shift operations needed by talent discovery and the anonymous offer journey.

Configured by composition after model discovery; no feature implementation is
imported here. The caller owns the transaction spanning the two operations.
"""
from dataclasses import dataclass
from typing import Callable

from django.core.exceptions import ImproperlyConfigured


@dataclass(frozen=True)
class TalentBookingServices:
    lock_public_shift_for_manager: Callable
    offer_shift: Callable
    available_talent_ids: Callable


_services: TalentBookingServices | None = None


def configure_talent_booking_services(services: TalentBookingServices) -> None:
    global _services
    _services = services


def talent_booking_services() -> TalentBookingServices:
    if _services is None:
        raise ImproperlyConfigured('Application startup must configure TalentBookingServices.')
    return _services
