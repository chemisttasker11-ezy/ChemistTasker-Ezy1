"""Membership-owned port for the canonical onboarding account upgrade."""
from dataclasses import dataclass
from typing import Callable

from django.core.exceptions import ImproperlyConfigured


@dataclass(frozen=True)
class ExplorerUpgradeServices:
    upgrade_newcomer: Callable
    connected_profile: Callable


_services = None


def configure_explorer_upgrade_services(services: ExplorerUpgradeServices):
    global _services
    _services = services


def explorer_upgrade_services() -> ExplorerUpgradeServices:
    if _services is None:
        raise ImproperlyConfigured('Application startup must configure ExplorerUpgradeServices.')
    return _services
