"""No live provider lookup: synthetic HTML, SDK boundary controls and gated browser DOM."""
from contextlib import nullcontext
from importlib import metadata
import io
import logging
import os
from pathlib import Path
import tempfile
from types import SimpleNamespace
from threading import Thread
from unittest import skipUnless
from unittest.mock import MagicMock, patch

from django.test import SimpleTestCase

from onboarding.provider_test_support import NUMBER, register_page
from onboarding.verification import scrapling
from onboarding.verification.server_html import AhpraLookupBlocked, AhpraLookupError, CHALLENGE_SELECTORS, register_from_html


class ServerRegisterMappingTests(SimpleTestCase):
    def parse(self, html):
        with tempfile.NamedTemporaryFile(suffix='.html') as file:
            file.write(html.encode()); file.flush()
            return register_from_html(file.name, NUMBER)

    def test_exact_number_and_explicit_clear_restrictions_produce_canonical_record(self):
        record = self.parse(register_page())
        self.assertEqual((record['name'], record['registration_status'], record['registration_type']),
                         ('Synthetic Person', 'Registered', 'General'))
        self.assertEqual(record['expiry_date'], '2099-11-30')
        for field in ('conditions', 'undertakings', 'reprimands'):
            self.assertIs(record[field], False)

    def test_wrong_missing_ambiguous_and_search_only_numbers_cannot_verify(self):
        for html in (register_page(number='PHA0007654321'), register_page().replace(NUMBER, ''),
                     register_page().replace('Synthetic Person', 'Synthetic Person PHA0007654321'),
                     f'<input value="{NUMBER}">' + register_page().replace(NUMBER, '')):
            with self.subTest(html=html[:70]), self.assertRaises(AhpraLookupError):
                self.parse(html)

    def test_header_number_is_accepted_without_trusting_the_search_input(self):
        html = register_page().replace('<h2 class="practitioner-name">', f'<span>No. {NUMBER}</span><h2 class="practitioner-name">')
        html = html.replace('<div class="field-title">Registration number</div>', '<div class="field-title">Other</div>')
        self.assertEqual(self.parse(html)['registration_status'], 'Registered')

    def test_each_missing_or_blank_restriction_section_fails_closed(self):
        for name in ('Conditions', 'Undertakings', 'Reprimands'):
            for missing in (True, False):
                row = f'<div class="field-title">{name}</div><div class="field-entry">None</div>'
                replacement = '' if missing else f'<div class="field-title">{name}</div><div class="field-entry"></div>'
                with self.subTest(field=name, missing=missing), self.assertRaises(AhpraLookupError):
                    self.parse(register_page().replace(row, replacement))

    def test_real_restriction_text_is_not_discarded_or_treated_as_clear(self):
        html = register_page().replace('<div class="field-title">Conditions</div><div class="field-entry">None</div>',
            '<div class="field-title">Conditions</div><div class="field-entry">May only practise under supervision</div>')
        self.assertTrue(self.parse(html)['conditions'])

    def test_challenge_and_missing_required_fields_are_provider_failures(self):
        for html, exception in [(register_page() + '<div class="cf-turnstile"></div>', AhpraLookupBlocked),
                (register_page(name=''), AhpraLookupError), (register_page(status=''), AhpraLookupError),
                ('<html>Provider temporarily unavailable</html>', AhpraLookupError)]:
            with self.subTest(exception=exception.__name__), self.assertRaises(exception):
                self.parse(html)


class ScraplingBoundaryTests(SimpleTestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.path = str(Path(self.directory.name) / 'result.html')

    def fetcher(self, *, challenge=False, links=1, timeout=False, skip_setup=False, status=200, url=None):
        page = MagicMock()
        page.url = url or scrapling.REGISTER_URL
        opened = False
        selectors = {}
        def locator(selector):
            nonlocal opened
            if selector not in selectors:
                result = selectors[selector] = MagicMock()
                result.first = result
                result.count.side_effect = lambda: (int(challenge) if selector == CHALLENGE_SELECTORS else
                    int(opened) if selector == scrapling.DETAIL_NAME else links if selector == scrapling.RESULT_LINKS else 1)
                if selector == scrapling.RESULT_LINKS:
                    def click(**kwargs):
                        nonlocal opened
                        opened = True
                    result.click.side_effect = click
                if selector == '#name-reg' and timeout:
                    result.fill.side_effect = TimeoutError('private browser detail')
            return selectors[selector]
        page.locator.side_effect = locator
        def fetch(target, **kwargs):
            if not skip_setup:
                kwargs['page_setup'](page)
            kwargs['page_action'](page)
            return SimpleNamespace(status=status, url=url or target, body=register_page().encode())
        return SimpleNamespace(fetch=MagicMock(side_effect=fetch)), page

    def call(self, fetcher):
        with patch.object(scrapling, '_load_fetcher', return_value=fetcher), \
                patch.object(scrapling, '_private_provider_logs', return_value=nullcontext()):
            return scrapling.scrapling_lookup(NUMBER, self.path)

    def test_supported_api_drives_number_search_and_never_enables_challenge_solver(self):
        fetcher, page = self.fetcher()
        self.assertEqual(self.call(fetcher), self.path)
        args, options = fetcher.fetch.call_args
        self.assertEqual(args, (scrapling.REGISTER_URL,))
        self.assertEqual(options['retries'], 1)
        self.assertEqual(options['timeout'], 15000)
        self.assertFalse(options['solve_cloudflare'])
        self.assertFalse(options['google_search'])
        page.locator('#name-reg').fill.assert_called_once_with(NUMBER, timeout=15000)
        self.assertEqual(register_from_html(self.path, NUMBER)['name'], 'Synthetic Person')

    def test_swallowed_page_action_failure_missing_guard_and_timeout_never_return_success(self):
        for options in ({'timeout': True}, {'skip_setup': True}, {'links': 2}, {'url': 'https://other.example.test/'}):
            with self.subTest(options=options), self.assertRaises(AhpraLookupError):
                self.call(self.fetcher(**options)[0])
            self.assertFalse(Path(self.path).exists())

    def test_challenge_or_denial_never_attempts_automatic_bypass(self):
        for options in ({'challenge': True}, {'status': 403}, {'status': 429}):
            fetcher, page = self.fetcher(**options)
            with self.subTest(options=options), self.assertRaises(AhpraLookupBlocked):
                self.call(fetcher)
            self.assertFalse(fetcher.fetch.call_args.kwargs['solve_cloudflare'])
            if options.get('challenge'):
                page.locator('#name-reg').fill.assert_not_called()

    def test_navigation_guard_refuses_cross_origin_navigation(self):
        fetcher, page = self.fetcher()
        self.call(fetcher)
        guard = page.route.call_args.args[1]
        for url in ('https://example.test/private', 'http://www.ahpra.gov.au/', 'https://www.ahpra.gov.au.evil.test/'):
            request = SimpleNamespace(url=url, is_navigation_request=lambda: True)
            route = SimpleNamespace(request=request, abort=MagicMock(), continue_=MagicMock())
            guard(route)
            route.abort.assert_called_once(); route.continue_.assert_not_called()

    def test_missing_or_incompatible_sdk_is_explicit_unavailable_without_fetch(self):
        with patch.object(scrapling.metadata, 'version', side_effect=metadata.PackageNotFoundError):
            self.assertEqual(scrapling.sdk_status(), {'installed': False, 'supported': False})
            with self.assertRaisesMessage(AhpraLookupError, 'runtime is unavailable'):
                scrapling.scrapling_lookup(NUMBER, self.path)
        with patch.object(scrapling.metadata, 'version', return_value='different-version'):
            self.assertFalse(scrapling.sdk_status()['supported'])
            with self.assertRaises(AhpraLookupError):
                scrapling.scrapling_lookup(NUMBER, self.path)

    def test_invalid_registration_stops_before_loading_the_sdk(self):
        with patch.object(scrapling, '_load_fetcher') as load, self.assertRaises(AhpraLookupError):
            scrapling.scrapling_lookup('not-a-registration', self.path)
        load.assert_not_called()


@skipUnless(scrapling.sdk_status() == {'installed': True, 'supported': True}, 'Pinned provider SDK required.')
class ScraplingInstalledSdkTests(SimpleTestCase):
    def test_actual_sdk_validates_supported_options_without_launching_a_browser(self):
        from scrapling.engines._browsers._stealth import StealthySession, sync_playwright
        self.assertEqual(scrapling._load_fetcher().__module__, 'scrapling.fetchers.stealth_chrome')
        self.assertEqual(sync_playwright.__module__, 'patchright.sync_api')
        session = StealthySession(headless=True, timeout=15000, retries=1,
            solve_cloudflare=False, google_search=False, hide_canvas=False,
            page_setup=lambda page: None, page_action=lambda page: None)
        self.assertFalse(session._config.solve_cloudflare)
        self.assertEqual(session._config.retries, 1)
        self.assertIsNone(session.playwright)

    def test_default_sdk_callback_thread_cannot_log_register_url_number_or_exception(self):
        from scrapling.core.utils import log
        stream = io.StringIO()
        handler = logging.StreamHandler(stream)
        logger = logging.getLogger('scrapling')
        logger.addHandler(handler)
        self.addCleanup(logger.removeHandler, handler)
        secret = 'https://synthetic-private.example.test/PHA0001234567?name=Synthetic'
        def callback():
            try:
                raise RuntimeError(secret)
            except RuntimeError:
                log.warning('Provider URL %s', secret, exc_info=True, stack_info=True)
        with scrapling._private_provider_logs():
            log.warning('Current context %s', secret)
            worker = Thread(target=callback)
            worker.start(); worker.join(timeout=5)
            self.assertFalse(worker.is_alive())
        self.assertIn('diagnostic suppressed', stream.getvalue())
        self.assertNotIn('synthetic-private', stream.getvalue())
        self.assertNotIn(NUMBER, stream.getvalue())
        self.assertNotIn('Traceback', stream.getvalue())


@skipUnless(os.environ.get('CT_AHPRA_BROWSER_TEST') == '1', 'Run the dedicated synthetic SDK/browser gate.')
class ScraplingBrowserRuntimeTests(SimpleTestCase):
    def test_real_pinned_sdk_and_browser_probe_uses_only_intercepted_synthetic_dom(self):
        self.assertEqual(scrapling.probe_runtime(), {'sdk_version': '0.5.2', 'browser_launched': True,
            'synthetic_dom_checked': True, 'external_requests_allowed': False, 'live_verification_performed': False})

    def test_real_browser_search_click_and_parser_reach_the_synthetic_exact_record(self):
        from scrapling.fetchers import StealthyFetcher
        html = ('<input id="name-reg"><button id="predictiveSearchHomeBtn">Search</button>'
            '<div id="results"></div><script>document.querySelector("button").onclick = () => {'
            'document.querySelector("#results").innerHTML = `<div class="search-results-table-row">'
            '<div class="search-results-table-col"><div class="text"><a href="#record">Synthetic result</a>'
            '</div></div></div>`;document.querySelector("a").onclick = event => {event.preventDefault();'
            f'document.querySelector("#results").innerHTML = `{register_page()}`;}}}};</script>')
        requests = []
        def fetch(url, **options):
            original_setup = options['page_setup']
            def setup(page):
                original_setup(page)
                def fixture(route):
                    requests.append(route.request.url)
                    route.fulfill(status=200, content_type='text/html', body=html)
                # The later page route takes precedence over the production
                # navigation guard. Every request is intercepted; none reaches AHPRA.
                page.route('**/*', fixture)
            return StealthyFetcher.fetch(url, **{**options, 'page_setup': setup})
        with tempfile.TemporaryDirectory() as directory, patch.object(scrapling, '_load_fetcher',
                return_value=SimpleNamespace(fetch=fetch)):
            path = str(Path(directory) / 'synthetic.html')
            scrapling.scrapling_lookup(NUMBER, path)
            self.assertEqual(register_from_html(path, NUMBER)['name'], 'Synthetic Person')
        self.assertTrue(requests)
        self.assertIn(scrapling.REGISTER_URL, requests)
        self.assertTrue(all(scrapling._register_origin(url) for url in requests))
