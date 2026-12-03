"""Typed domain-owned alert text; a missing binding never reveals private content."""
from collections.abc import Callable


CONTENT_KINDS = frozenset({'referee_request', 'referee_declined', 'booking_note_added', 'shift_post_withdrawn', 'shift_post_reopened', 'shift_interest_withdrawn', 'offer_requirements_changed', 'platform_payment_recorded', 'platform_refund_recorded', 'subscription_payment_recorded', 'duplicate_payment_refund', 'pill_balance_changed', 'credential_problem', 'shift_completion_review_due', 'offer_withdrawn', 'marketplace_update', 'marketplace_terms_changed', 'marketplace_moderation',
                         'unfilled_shift_reminder_48h', 'employment_terms_expiring', 'clashing_intent_closed', 'account_intent_closed', 'award_rates_updated', 'timesheet_correction_requested', 'timesheet_correction_responded', 'invoice_payment_recorded', 'invoice_payment_status_changed', 'member_shift_widened'})
_providers: dict[str, Callable] = {}


def configure_alert_content(kind, provider):
    if kind not in CONTENT_KINDS or not callable(provider):
        raise ValueError('A known content kind and callable are required')
    _providers[kind] = provider


def resolve_alert_content(*, kind, event_key, user_id):
    if kind not in CONTENT_KINDS:
        raise ValueError('This kind has no domain-owned content')
    provider = _providers.get(kind)
    body = provider(kind=kind, event_key=event_key, user_id=user_id) if provider else None
    if body is not None and (not isinstance(body, str) or not body or len(body) > 8000):
        raise ValueError('Domain alert content is invalid')
    return body
