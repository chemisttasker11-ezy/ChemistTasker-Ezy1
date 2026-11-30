"""Bind identity recovery to the canonical booking and device-calendar services.

Unbound remaining operations retain the lifecycle port's explicit fail-closed
behavior until their owning-domain implementations are integrated.
"""
from dataclasses import replace
from functools import partial

from shifts import booking_cancellation, shared_access
from shifts.cancellation_port import cancellation_services, configure_cancellation_services
from talent import personal_calendar
from users.lifecycle_port import account_lifecycle_services, configure_account_lifecycle_services


def _call(module, name, *args, **kwargs):
    return getattr(module, name)(*args, **kwargs)


def configure_account_lifecycle():
    configure_cancellation_services(replace(cancellation_services(),
        referral_visible=partial(_call, shared_access, 'shared_shift_visible_to_user')))
    configure_account_lifecycle_services(replace(account_lifecycle_services(),
        booking_obligations=partial(_call, booking_cancellation, 'account_booking_obligations'),
        revoke_calendars=partial(_call, personal_calendar, 'revoke_personal_calendars'),
        revoke_calendar_device=partial(_call, personal_calendar, 'revoke_personal_calendar_device')))
