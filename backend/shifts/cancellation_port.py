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


_services = None


def configure_cancellation_services(services):
    global _services
    _services = services


def cancellation_services():
    if _services is None:
        raise ImproperlyConfigured('Cancellation services must be configured at application startup.')
    return _services
