"""Composition-bound eligibility checks for alerts with private destinations.

The producing domain owns access. Notifications owns claims and delivery. An
unconfigured policy fails closed; it must never turn an old queued event into
permission to send after the recipient loses access.
"""
from collections.abc import Callable


_policies: dict[str, Callable] = {}
GUARDED_KINDS = frozenset({'hub_tag', 'chat_report_created', 'chat_report_assigned',
                           'subscription_payment_failed', 'subscription_grace_ended'})


def configure_alert_delivery_policy(kind, policy):
    if kind not in GUARDED_KINDS or not callable(policy):
        raise ValueError('A known guarded alert kind and callable are required')
    _policies[kind] = policy


def authorize_alert_delivery(event):
    if event.kind not in GUARDED_KINDS:
        return True
    policy = _policies.get(event.kind)
    return policy is not None and policy(event) is True
