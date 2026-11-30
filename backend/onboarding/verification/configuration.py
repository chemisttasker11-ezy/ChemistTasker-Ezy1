"""Finite verification-provider selection and redacted deployment diagnostics."""
import re

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured


SUPPORTED_AHPRA_SOURCES = frozenset({'desktop', 'scrapingbee', 'scrapling'})


def configured_ahpra_source():
    source = getattr(settings, 'AHPRA_SOURCE', None)
    if not isinstance(source, str) or source not in SUPPORTED_AHPRA_SOURCES:
        # A typo must never silently activate another provider. The rejected
        # value may itself be sensitive.
        raise ImproperlyConfigured('AHPRA_SOURCE must be desktop, scrapingbee or scrapling.')
    return source


def ahpra_configuration_issues():
    try:
        source = configured_ahpra_source()
    except ImproperlyConfigured:
        return [('onboarding.E001', 'AHPRA_SOURCE must name an implemented verification provider: desktop, scrapingbee or scrapling.')]
    if source == 'desktop':
        digest = getattr(settings, 'AHPRA_VERIFIER_TOKEN_SHA256', '')
        if not isinstance(digest, str) or re.fullmatch(r'[0-9a-f]{64}', digest) is None:
            return [('onboarding.E002', 'The desktop verifier requires a SHA-256 token digest of 64 lowercase hexadecimal characters.')]
    elif source == 'scrapingbee' and (not isinstance(getattr(settings, 'SCRAPINGBEE_API_KEY', None), str) or not settings.SCRAPINGBEE_API_KEY.strip()):
        return [('onboarding.E003', 'The selected ScrapingBee provider requires its API credential.')]
    elif source == 'scrapling':
        from onboarding.verification.scrapling import sdk_status
        if sdk_status() != {'installed': True, 'supported': True}:
            return [('onboarding.E004', 'The selected Scrapling provider requires the pinned 0.5.2 fetcher runtime. Run the synthetic browser probe after installation.')]
    return []


def ahpra_provider_inventory():
    """Read configuration only: never contact a provider, cache, DB or desktop."""
    issues = ahpra_configuration_issues()
    try:
        source = configured_ahpra_source()
    except ImproperlyConfigured:
        source = 'unsupported'
    digest = getattr(settings, 'AHPRA_VERIFIER_TOKEN_SHA256', '')
    key = getattr(settings, 'SCRAPINGBEE_API_KEY', '')
    from onboarding.verification.scrapling import sdk_status
    return {
        'configured_source': source,
        'configuration_valid': not issues,
        'live_verification_performed': False,
        'signup_uses_office_desktop': source == 'desktop',
        'providers': {
            'chrome_extension': {'implemented': True, 'selected': source == 'desktop',
                                 'role': 'desktop_primary'},
            'claude_bridge': {'implemented': True, 'selected': source == 'desktop',
                              'role': 'desktop_fallback_and_repair', 'requires_office_desktop': True},
            'scrapingbee': {'implemented': True, 'selected': source == 'scrapingbee',
                           'credential_present': isinstance(key, str) and bool(key.strip()),
                           'automatic_desktop_fallback': False},
            'scrapling': {'implemented': True, 'selected': source == 'scrapling',
                         'sdk': sdk_status(), 'browser_runtime_checked': False,
                         'requires_office_desktop': False, 'automatic_desktop_fallback': False},
        },
        'desktop_token_digest_valid': isinstance(digest, str) and re.fullmatch(r'[0-9a-f]{64}', digest) is not None,
        'issues': [{'code': code, 'message': message} for code, message in issues],
    }
