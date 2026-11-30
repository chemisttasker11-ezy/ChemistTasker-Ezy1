"""Scrapling 0.5.2 adapter; challenges and unavailable runtime fail closed."""
from contextlib import contextmanager
from importlib import metadata
import logging
from pathlib import Path
from urllib.parse import urlsplit

from onboarding.verification.ahpra_numbers import full_registration_number
from onboarding.verification.server_html import (
    AhpraLookupBlocked, AhpraLookupError, CHALLENGE_SELECTORS, MAX_REGISTER_BYTES, register_from_html,
)

REGISTER_URL = 'https://www.ahpra.gov.au/Registration/Registers-of-Practitioners.aspx'
SDK_VERSION = '0.5.2'
OPERATION_TIMEOUT_MS = 15000
RESULT_LINKS = '.search-results-table-row .search-results-table-col .text a:visible'
DETAIL_NAME = '.practitioner-detail-header .practitioner-name'


class _RedactProviderDiagnostics(logging.Filter):
    def filter(self, record):
        record.msg, record.args = 'Register provider diagnostic suppressed.', ()
        record.exc_info = record.exc_text = record.stack_info = None
        return True


_SDK_LOG_REDACTION = _RedactProviderDiagnostics()


def sdk_status():
    """Distribution metadata only; no browser, provider, cache or database I/O."""
    try:
        supported = metadata.version('scrapling') == SDK_VERSION
        fetchers = all(metadata.version(name) for name in ('patchright', 'playwright', 'browserforge', 'curl_cffi'))
    except metadata.PackageNotFoundError:
        return {'installed': False, 'supported': False}
    return {'installed': bool(fetchers), 'supported': supported}


def _load_fetcher():
    if sdk_status() != {'installed': True, 'supported': True}:
        raise AhpraLookupError('The selected register provider runtime is unavailable.')
    try:
        from scrapling.fetchers import StealthyFetcher
        return StealthyFetcher
    except (ImportError, OSError) as exc:
        raise AhpraLookupError('The selected register provider runtime is unavailable.') from exc


@contextmanager
def _private_provider_logs():
    # The SDK logs browser URLs and raw exceptions. Callbacks/threads may not
    # inherit its context-local logger, so also redact the default SDK logger.
    # Keep the filter installed: removing it could expose another active check.
    from scrapling.core.utils import reset_logger, set_logger
    sdk_logger = logging.getLogger('scrapling')
    sdk_logger.addFilter(_SDK_LOG_REDACTION)
    logger = logging.Logger('chemisttasker.ahpra.provider.private')
    logger.addHandler(logging.NullHandler())
    logger.propagate = False
    token = set_logger(logger)
    try:
        yield
    finally:
        reset_logger(token)


def _register_origin(url):
    parsed = urlsplit(url)
    return (parsed.scheme == 'https' and parsed.hostname == 'www.ahpra.gov.au'
            and parsed.port in (None, 443) and parsed.username is None and parsed.password is None)


def scrapling_lookup(number, output_html_path):
    number = full_registration_number(number)
    if number is None:
        raise AhpraLookupError('Invalid registration number.')
    fetcher = _load_fetcher()
    state = {'setup': False, 'complete': False, 'blocked': False, 'failed': False}

    def check_page(page):
        if page.locator(CHALLENGE_SELECTORS).count():
            state['blocked'] = True
            raise AhpraLookupBlocked('Register access requires a manual check.')
        if not _register_origin(page.url):
            state['failed'] = True
            raise AhpraLookupError('Unexpected register destination.')

    def setup(page):
        def guard(route):
            request = route.request
            if request.is_navigation_request() and not _register_origin(request.url):
                state['failed'] = True
                route.abort()
            else:
                route.continue_()
        page.route('**/*', guard)
        state['setup'] = True

    def lookup(page):
        # Scrapling catches page_action exceptions internally. Retain an explicit
        # completion flag so a partial page can never be mistaken for success.
        try:
            if not state['setup']:
                raise AhpraLookupError('Register navigation guard was not installed.')
            check_page(page)
            field = page.locator('#name-reg')
            field.fill(number, timeout=OPERATION_TIMEOUT_MS)
            field.press('Tab', timeout=OPERATION_TIMEOUT_MS)
            page.locator('#predictiveSearchHomeBtn').click(timeout=OPERATION_TIMEOUT_MS)
            page.wait_for_function("""() => document.querySelector('.practitioner-detail-header .practitioner-name') ||
                document.querySelector('.search-results-table-row .search-results-table-col .text a') ||
                document.querySelector('.g-recaptcha, .h-captcha, .cf-turnstile, [data-sitekey]')""",
                timeout=OPERATION_TIMEOUT_MS)
            check_page(page)
            if not page.locator(DETAIL_NAME).count():
                links = page.locator(RESULT_LINKS)
                if links.count() != 1:
                    raise AhpraLookupError('Register search did not return one exact record.')
                links.first.click(timeout=OPERATION_TIMEOUT_MS)
            page.locator(DETAIL_NAME).wait_for(state='visible', timeout=OPERATION_TIMEOUT_MS)
            check_page(page)
            state['complete'] = True
        except Exception:
            state['failed'] = True
            # No raw page text, submitted number, URL or exception is logged.

    try:
        with _private_provider_logs():
            response = fetcher.fetch(REGISTER_URL, headless=True, timeout=OPERATION_TIMEOUT_MS,
                retries=1, solve_cloudflare=False, google_search=False, hide_canvas=False,
                network_idle=False, page_setup=setup, page_action=lookup)
    except Exception as exc:
        raise AhpraLookupError('The selected register provider could not complete the check.') from exc
    if state['blocked'] or response.status in (403, 429):
        raise AhpraLookupBlocked('Register access requires a manual check.')
    if (state['failed'] or not state['complete'] or not _register_origin(response.url)
            or not 200 <= response.status < 300):
        raise AhpraLookupError('Register lookup did not complete.')
    body = response.body
    if not isinstance(body, bytes) or not body or len(body) > MAX_REGISTER_BYTES:
        raise AhpraLookupError('Register page unavailable.')
    Path(output_html_path).write_bytes(body)
    register_from_html(output_html_path, number)
    return output_html_path


def probe_runtime():
    """Launch the real SDK/browser against intercepted synthetic HTML only."""
    fetcher = _load_fetcher()
    state = {'setup': False, 'dom': False}
    def setup(page):
        page.context.route('**/*', lambda route: route.fulfill(status=200, content_type='text/html',
            body='<h1 id="synthetic-provider-probe">Synthetic provider runtime</h1>'))
        state['setup'] = True
    def inspect(page):
        state['dom'] = page.locator('#synthetic-provider-probe').inner_text() == 'Synthetic provider runtime'
    with _private_provider_logs():
        fetcher.fetch('http://127.0.0.1:61234/', headless=True, timeout=5000, retries=1,
            solve_cloudflare=False, google_search=False, hide_canvas=False, page_setup=setup, page_action=inspect)
    if not all(state.values()):
        raise AhpraLookupError('The provider runtime did not complete the synthetic check.')
    return {'sdk_version': SDK_VERSION, 'browser_launched': True, 'synthetic_dom_checked': True,
            'external_requests_allowed': False, 'live_verification_performed': False}
