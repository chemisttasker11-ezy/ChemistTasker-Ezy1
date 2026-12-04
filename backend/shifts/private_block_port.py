"""Private ratings-owned preferences consumed by posted-shift discovery/admission."""
from dataclasses import dataclass
from typing import Callable
from django.core.exceptions import ImproperlyConfigured


@dataclass(frozen=True)
class PrivateBlockPolicy:
    blocked_pharmacy_ids: Callable
    blocked_worker_ids: Callable
    is_worker_blocked: Callable


_policy: PrivateBlockPolicy | None = None


def configure_private_block_policy(policy: PrivateBlockPolicy):
    global _policy
    _policy = policy


def private_block_policy() -> PrivateBlockPolicy:
    if _policy is None:
        raise ImproperlyConfigured('Application startup must configure PrivateBlockPolicy.')
    return _policy
