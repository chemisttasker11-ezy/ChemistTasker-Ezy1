"""Cross-domain cancellation contracts bound by composition at startup."""
from dataclasses import dataclass
from typing import Callable
from django.core.exceptions import ImproperlyConfigured


@dataclass(frozen=True)
class CancellationServices:
    qualifies_public_reliability: Callable
    request_platform_remedy: Callable
    prepare_cancellation_invoice: Callable
    reliability_summary: Callable
    cancellation_payer_ids: Callable
    return_cancelled_booking_pills: Callable
    release_paid_reservations: Callable
    notify_reliability_warning: Callable
    invoice_workspace: Callable
    # Bound to M13's canonical current-audience resolver during integration.
    # A signed referral token is never permission by itself.
    referral_visible: Callable = lambda shift, actor: False
    auto_prepare_pharmacy_bundle_refund: Callable = lambda case, *, actor: None
    pharmacy_bundle_refund_preview: Callable = lambda case, *, actor: None
    whole_post_checkout_review_scope: Callable = lambda shift: (set(), True)
    visible_refund_payment_ids: Callable = lambda actor, payment_ids: set()


_services = None


def configure_cancellation_services(services):
    global _services
    _services = services


def cancellation_services():
    if _services is None:
        raise ImproperlyConfigured('Cancellation services must be configured at application startup.')
    return _services
