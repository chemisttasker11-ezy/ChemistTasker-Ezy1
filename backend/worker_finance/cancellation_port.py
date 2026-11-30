"""M8 policy facts for M6 invoices, bound by composition without a reverse import.

The resolver returns only fee amount/state, case state and current actor access;
it never exports cancellation evidence or a mutable domain model.
"""
from django.core.exceptions import ImproperlyConfigured

_resolver = None
_scope_locker = None
_received_ids = None


def configure_cancellation_invoice_policy(resolver, *, lock_scope, received_ids):
    global _resolver, _scope_locker, _received_ids
    _resolver = resolver
    _scope_locker = lock_scope
    _received_ids = received_ids


def cancellation_invoice_policy(invoice_id, actor=None):
    if _resolver is None:
        raise ImproperlyConfigured('Cancellation invoice policy must be bound at startup.')
    return _resolver(invoice_id, actor=actor)


def lock_cancellation_invoice_scope(invoice_id):
    """The booking owner supplies its foundation locks before M6 locks users."""
    if _scope_locker is None:
        raise ImproperlyConfigured('Cancellation invoice scope locks must be bound at startup.')
    return _scope_locker(invoice_id)


def cancellation_invoice_received_ids(actor):
    if _received_ids is None:
        raise ImproperlyConfigured('Cancellation invoice recipients must be bound at startup.')
    return _received_ids(actor)
