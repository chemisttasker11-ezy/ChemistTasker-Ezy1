"""Bind identity recovery to canonical booking, calendar and erasure owners."""
from dataclasses import replace
from functools import partial

from shifts import account_intents, booking_cancellation, shared_access
from shifts.cancellation_port import cancellation_services, configure_cancellation_services
from talent import personal_calendar
from users.lifecycle_port import account_lifecycle_services, configure_account_lifecycle_services
from users import contact_delivery
from notifications.content_port import configure_alert_content
from notifications.delivery_port import configure_alert_delivery_policy, configure_email_delivery_policy
from composition import account_erasure


def _call(module, name, *args, **kwargs):
    return getattr(module, name)(*args, **kwargs)


def configure_account_lifecycle():
    configure_email_delivery_policy(contact_delivery.TEMPLATE, contact_delivery.authorize_contact_email)
    configure_alert_content(account_intents.KIND, partial(_call, account_intents, 'account_intent_alert_content'))
    configure_alert_delivery_policy(account_intents.KIND, partial(_call, account_intents, 'authorize_account_intent_alert'))
    configure_cancellation_services(replace(cancellation_services(),
        referral_visible=partial(_call, shared_access, 'shared_shift_visible_to_user')))
    configure_account_lifecycle_services(replace(account_lifecycle_services(),
        booking_obligations=partial(_call, booking_cancellation, 'account_booking_obligations'),
        close_account_intents=partial(_call, account_intents, 'close_account_intents'),
        preserve_financial_records=partial(_call, account_erasure, 'preserve_financial_records'),
        erase_feature_data=partial(_call, account_erasure, 'erase_feature_data'),
        revoke_calendars=partial(_call, personal_calendar, 'revoke_personal_calendars'),
        revoke_calendar_device=partial(_call, personal_calendar, 'revoke_personal_calendar_device')))
