"""M17 / ON-P03: a configured provider name cannot silently invoke another one."""
import hashlib
import io
import json
from unittest.mock import patch

from django.core.checks import Tags, run_checks
from django.core.exceptions import ImproperlyConfigured
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import SimpleTestCase, override_settings

from onboarding.checks import check_ahpra_provider_configuration
from onboarding.tasks import verify_ahpra_task
from onboarding.verification.configuration import ahpra_provider_inventory, configured_ahpra_source


DIGEST = hashlib.sha256(b'synthetic-provider-test-token').hexdigest()


class ProviderConfigurationTests(SimpleTestCase):
    def test_unsupported_source_fails_before_profile_access_mutation_or_network(self):
        for source in ('scraplin', 'Desktop', '', None, 1, 'private-unknown-source'):
            with self.subTest(source=source), override_settings(AHPRA_SOURCE=source), \
                    patch('onboarding.tasks.apps.get_model') as model, \
                    patch('onboarding.tasks.ahpra_lookup') as lookup:
                with self.assertRaisesMessage(ImproperlyConfigured, 'AHPRA_SOURCE must be desktop, scrapingbee or scrapling.'):
                    verify_ahpra_task('PharmacistOnboarding', 1, 'PHA0009999999', 'Synthetic', 'Person', 'synthetic@example.test')
                model.assert_not_called()
                lookup.assert_not_called()

    def test_supported_sources_are_explicit_and_do_not_depend_on_configuration_truthiness(self):
        for source in ('desktop', 'scrapingbee', 'scrapling'):
            with self.subTest(source=source), override_settings(AHPRA_SOURCE=source):
                self.assertEqual(configured_ahpra_source(), source)

    @override_settings(AHPRA_SOURCE='desktop', AHPRA_VERIFIER_TOKEN_SHA256=DIGEST,
                       SCRAPINGBEE_API_KEY='synthetic-private-api-key')
    def test_inventory_discloses_desktop_dependency_and_scrapling_runtime_limits_without_secrets(self):
        with patch('onboarding.tasks.ahpra_lookup') as lookup, \
                patch('onboarding.verification.desktop.enqueue_check') as enqueue:
            output = io.StringIO()
            call_command('ahpra_provider_inventory', stdout=output)
        report = json.loads(output.getvalue())
        self.assertTrue(report['configuration_valid'])
        self.assertTrue(report['signup_uses_office_desktop'])
        self.assertFalse(report['live_verification_performed'])
        self.assertTrue(report['providers']['claude_bridge']['requires_office_desktop'])
        self.assertFalse(report['providers']['scrapingbee']['automatic_desktop_fallback'])
        self.assertTrue(report['providers']['scrapling']['implemented'])
        self.assertFalse(report['providers']['scrapling']['selected'])
        self.assertFalse(report['providers']['scrapling']['browser_runtime_checked'])
        self.assertFalse(report['providers']['scrapling']['automatic_desktop_fallback'])
        self.assertNotIn(DIGEST, output.getvalue())
        self.assertNotIn('synthetic-private-api-key', output.getvalue())
        lookup.assert_not_called()
        enqueue.assert_not_called()

    @override_settings(AHPRA_SOURCE='scrapingbee', SCRAPINGBEE_API_KEY='synthetic-api-key', AHPRA_VERIFIER_TOKEN_SHA256='')
    def test_scrapingbee_mode_does_not_claim_desktop_fallback_or_live_verification(self):
        report = ahpra_provider_inventory()
        self.assertTrue(report['configuration_valid'])
        self.assertFalse(report['signup_uses_office_desktop'])
        self.assertFalse(report['providers']['claude_bridge']['selected'])
        self.assertFalse(report['live_verification_performed'])

    def test_deploy_checks_reject_missing_or_invalid_selected_credentials(self):
        cases = [
            ({'AHPRA_SOURCE': 'scraplin'}, 'onboarding.E001'),
            ({'AHPRA_SOURCE': 'desktop', 'AHPRA_VERIFIER_TOKEN_SHA256': ''}, 'onboarding.E002'),
            ({'AHPRA_SOURCE': 'desktop', 'AHPRA_VERIFIER_TOKEN_SHA256': 'X' * 64}, 'onboarding.E002'),
            ({'AHPRA_SOURCE': 'desktop', 'AHPRA_VERIFIER_TOKEN_SHA256': DIGEST.upper()}, 'onboarding.E002'),
            ({'AHPRA_SOURCE': 'scrapingbee', 'SCRAPINGBEE_API_KEY': '  '}, 'onboarding.E003'),
        ]
        for values, code in cases:
            with self.subTest(code=code, source=values['AHPRA_SOURCE']), override_settings(**values):
                self.assertEqual([issue.id for issue in check_ahpra_provider_configuration(None)], [code])

    @override_settings(AHPRA_SOURCE='scraplin')
    def test_real_deploy_registry_runs_the_check_and_inventory_refuses_an_invalid_configuration(self):
        self.assertNotIn('onboarding.E001', [issue.id for issue in run_checks(tags=[Tags.security])])
        self.assertIn('onboarding.E001', [issue.id for issue in run_checks(tags=[Tags.security], include_deployment_checks=True)])
        output = io.StringIO()
        with self.assertRaisesMessage(CommandError, 'configuration is incomplete'):
            call_command('ahpra_provider_inventory', stdout=output)
        self.assertEqual(json.loads(output.getvalue())['configured_source'], 'unsupported')

    @override_settings(AHPRA_SOURCE='scrapling', SCRAPINGBEE_API_KEY='', AHPRA_VERIFIER_TOKEN_SHA256='')
    def test_scrapling_requires_the_pinned_sdk_and_never_claims_browser_or_live_provider_proof(self):
        for available in (False, True):
            with self.subTest(available=available), patch('onboarding.verification.scrapling.sdk_status',
                    return_value={'installed': available, 'supported': available}):
                report = ahpra_provider_inventory()
            self.assertEqual(report['configuration_valid'], available)
            self.assertFalse(report['signup_uses_office_desktop'])
            self.assertEqual(report['providers']['scrapling']['sdk']['installed'], available)
            self.assertFalse(report['providers']['scrapling']['browser_runtime_checked'])
            self.assertFalse(report['live_verification_performed'])
            self.assertEqual([issue['code'] for issue in report['issues']], [] if available else ['onboarding.E004'])

    @override_settings(AHPRA_SOURCE='do-not-echo-this-private-value', SCRAPINGBEE_API_KEY='do-not-echo-this-key',
                       AHPRA_VERIFIER_TOKEN_SHA256='do-not-echo-this-token')
    def test_invalid_configuration_diagnostics_do_not_echo_arbitrary_input(self):
        serialized = json.dumps(ahpra_provider_inventory())
        self.assertNotIn('do-not-echo', serialized)
