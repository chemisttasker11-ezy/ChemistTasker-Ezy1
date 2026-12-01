"""Identity's lifecycle contracts; composition binds each owning domain once.

Unconfigured cross-domain work fails closed. No fallback cancellation, financial
or personal-calendar engine is allowed inside identity.
"""
from dataclasses import dataclass
from typing import Callable

from rest_framework.exceptions import APIException


class LifecycleUnavailable(APIException):
    status_code = 503
    default_detail = 'Account changes are temporarily unavailable. Please retry.'
    default_code = 'account_lifecycle_unavailable'


def _unavailable(*args, **kwargs):
    raise LifecycleUnavailable()


@dataclass(frozen=True)
class AccountLifecycleServices:
    booking_obligations: Callable = _unavailable
    # Called OUTSIDE the identity User lock. Owning domain locks Shift -> offers
    # -> User, then rechecks state/request_id before closing anything.
    close_account_intents: Callable = _unavailable
    revoke_calendars: Callable = _unavailable
    revoke_calendar_device: Callable = _unavailable
    erase_feature_data: Callable = _unavailable
    preserve_financial_records: Callable = _unavailable


_services = AccountLifecycleServices()


def configure_account_lifecycle_services(services):
    global _services
    _services = services


def account_lifecycle_services():
    return _services
