"""Composition-bound eligibility checks for alerts with private destinations.

The producing domain owns access. Notifications owns claims and delivery. An
unconfigured policy fails closed; it must never turn an old queued event into
permission to send after the recipient loses access.
"""
from collections.abc import Callable


_policies: dict[str, tuple[Callable, Callable]] = {}
BOOKING_REMINDER_KINDS = frozenset({'booking_reminder_24h', 'booking_reminder_2h'})
GUARDED_KINDS = frozenset({'referee_request', 'referee_declined', 'booking_reliability_warning', 'booking_cancellation_support_due', 'urgent_replacement_match', 'booking_cancellation_update', 'booking_note_added', 'shift_post_withdrawn', 'shift_post_reopened', 'shift_interest_withdrawn', 'offer_requirements_changed', 'platform_payment_recorded', 'platform_refund_recorded', 'subscription_payment_recorded', 'duplicate_payment_refund', 'pill_balance_changed', 'credential_problem', 'availability_review_due', 'shift_completion_review_due', 'hub_tag', 'chat_report_created', 'chat_report_assigned',
                           'subscription_payment_failed', 'subscription_grace_ended', 'offer_withdrawn',
                           'marketplace_update', 'marketplace_terms_changed', 'marketplace_moderation',
                           'roster_cover_invited', 'roster_cover_responded', 'unfilled_shift_reminder_48h', 'booking_reminder_24h', 'booking_reminder_2h', 'employment_terms_expiring', 'clashing_intent_closed', 'account_intent_closed', 'award_rates_updated', 'timesheet_correction_requested', 'timesheet_correction_responded', 'invoice_payment_recorded', 'invoice_payment_status_changed', 'public_shift_availability_match', 'member_shift_widened'})
# These receipts are re-authorized for inbox reads, WebSocket delivery and push,
# as well as email. The owning domain never imports the notification transport.
CURRENT_ACCESS_KINDS = frozenset({'referee_request', 'referee_declined', 'booking_reliability_warning', 'booking_cancellation_support_due', 'urgent_replacement_match', 'booking_cancellation_update', 'booking_note_added', 'shift_post_withdrawn', 'shift_post_reopened', 'shift_interest_withdrawn', 'offer_requirements_changed', 'platform_payment_recorded', 'platform_refund_recorded', 'subscription_payment_recorded', 'duplicate_payment_refund', 'pill_balance_changed', 'credential_problem', 'availability_review_due', 'shift_completion_review_due', 'hub_tag', 'marketplace_update', 'marketplace_terms_changed', 'marketplace_moderation',
                           'roster_cover_invited', 'roster_cover_responded', 'unfilled_shift_reminder_48h', 'booking_reminder_24h', 'booking_reminder_2h', 'employment_terms_expiring', 'clashing_intent_closed', 'account_intent_closed', 'award_rates_updated', 'timesheet_correction_requested', 'timesheet_correction_responded', 'invoice_payment_recorded', 'invoice_payment_status_changed', 'member_shift_widened'})
GUARDED_EMAIL_TEMPLATES = frozenset({'emails/pharmacy_claim_request.html', 'emails/pharmacy_claim_response.html', 'emails/referee_declined_candidate.html', 'emails/referee_request.html', 'emails/referee_reminder.html', 'emails/shift_posted.html', 'emails/shift_availability_match.html', 'emails/shift_updated.html', 'emails/contact_us.html'})

_email_policies: dict[str, Callable] = {}
_chat_delivery_policy: Callable[[int, int], bool] | None = None


def configure_alert_delivery_policy(kind, policy, *, dispatch_policy=None):
    if (kind not in GUARDED_KINDS or not callable(policy)
            or (dispatch_policy is not None and not callable(dispatch_policy))):
        raise ValueError('A known guarded alert kind and callable policies are required')
    _policies[kind] = (policy, policy if dispatch_policy is None else dispatch_policy)


def authorize_alert_delivery(event, *, dispatch=False):
    if event.kind not in GUARDED_KINDS:
        return True
    policies = _policies.get(event.kind)
    if policies is None:
        return False
    current_policy, dispatch_policy = policies
    return (dispatch_policy if dispatch else current_policy)(event) is True


def configure_chat_delivery_policy(policy):
    global _chat_delivery_policy
    _chat_delivery_policy = policy


def authorize_chat_delivery(conversation_id, user_id):
    return _chat_delivery_policy is not None and _chat_delivery_policy(conversation_id, user_id) is True


def configure_email_delivery_policy(template_name, policy):
    if template_name not in GUARDED_EMAIL_TEMPLATES or not callable(policy):
        raise ValueError('A known guarded email template and callable are required')
    _email_policies[template_name] = policy


def authorize_email_delivery(*, template_name, recipient_list, context, cc=None):
    """Authorize the existing templated-email worker immediately before SMTP.

    Template selection also catches old queue payloads without new scope data.
    The edit-notice policy only checks the post lifecycle; existing booking
    recipients retain their current path. Other messages are unaffected.
    """
    if template_name not in GUARDED_EMAIL_TEMPLATES:
        return True
    policy = _email_policies.get(template_name)
    return policy is not None and policy(
        template_name=template_name, recipient_list=recipient_list, context=context, cc=cc,
    ) is True
