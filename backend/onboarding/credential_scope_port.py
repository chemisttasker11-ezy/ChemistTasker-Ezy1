"""Application-bound current pharmacy scope for credential notices."""
from dataclasses import dataclass
from typing import Callable

from django.core.exceptions import ImproperlyConfigured


@dataclass(frozen=True)
class CredentialNoticeScopes:
    affected_pharmacies: Callable
    authorized_pharmacy_name: Callable
    booking_notice_scope: Callable


_scopes = None


def configure_credential_notice_scopes(scopes):
    global _scopes
    _scopes = scopes


def credential_notice_scopes():
    if _scopes is None:
        raise ImproperlyConfigured('Application startup must configure credential notice scopes.')
    return _scopes
