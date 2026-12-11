"""Preinstall structural controls; actual installed acceptance is still mandatory."""
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[2]
FLOW = ROOT / 'frontend_mobile/.maestro/native-engine-acceptance.yaml'
WORKFLOW = ROOT / '.github/workflows/native_mobile_acceptance.yml'
SEED = 'from testing.native_engine_fixture import seed_native_engine; seed_native_engine()'
VERIFY = 'from testing.native_engine_fixture import verify_native_engine; verify_native_engine()'
CONSENT = 'I have reviewed this retained posting, price and all purchase terms[.]'
IOS_QUOTE_ENTRY = (
    '- runFlow:\n    when:\n      platform: iOS\n'
    '    commands:\n      - scrollUntilVisible:\n'
    '          element:\n            text: "^Posting purchase$"\n'
    '          direction: UP\n          timeout: 30000\n          centerElement: true\n'
    '      - assertVisible:\n          id: "posting-purchase-review"\n          enabled: true\n'
    '      - tapOn:\n          id: "posting-purchase-review"\n          enabled: true'
)
ANDROID_QUOTE_ENTRY = (
    '- runFlow:\n    when:\n      platform: Android\n'
    '    commands:\n      - tapOn: "Review posting price and terms"'
)
QUOTE_READY = (
    '- extendedWaitUntil:\n'
    '    visible: "Review this saved posting, its upfront price and every term below[.].*"\n'
    '    timeout: 30000'
)


def require_flow(flow):
    assert flow.startswith('appId: com.chemisttasker.app\n---\n')
    for forbidden in ('optional:', 'retry:', 'repeat:', 'runScript:', 'evalScript:', 'clearKeychain',
                      'clearState: true', 'Open secure payment', 'Expire payment attempt', 'Start another payment attempt'):
        assert forbidden not in flow, f'Forbidden bypass/provider action: {forbidden}'
    commands = re.findall(r'^\s*- ([A-Za-z]+)(?::|\s*$)', flow, re.MULTILINE)
    assert set(commands) <= {'openLink', 'runFlow', 'extendedWaitUntil', 'scrollUntilVisible', 'assertVisible',
                             'tapOn', 'takeScreenshot', 'stopApp', 'launchApp'}
    prompt = ('- runFlow:\n    when:\n      platform: iOS\n      visible: \'Open in .*ChemistTasker.*\'\n'
              '    commands:\n      - tapOn: "Open"')
    assert flow.count(prompt) == 4 and flow.count('- runFlow:') == 6, (
        'Only the actual OS link prompts and mandatory platform entry paths may be conditional.'
    )
    destinations = re.findall(
        r'^- openLink: [^\n]+\n' + re.escape(prompt) +
        r'\n- extendedWaitUntil:\n    visible: "[^\n]+"\n    timeout: 30000',
        flow, re.MULTILINE,
    )
    assert len(destinations) == 4 and flow.count('- openLink:') == 4, (
        'Android may bypass only the iOS prompt, never the deep link or destination assertion.'
    )
    assert f'{IOS_QUOTE_ENTRY}\n{ANDROID_QUOTE_ENTRY}\n{QUOTE_READY}' in flow, (
        'On iOS anchor above the clickable review control before pressing it; preserve Android and require the quote on both.'
    )
    assert all(int(value) == 30000 for value in re.findall(r'timeout: (\d+)', flow)), 'Mandatory limits stay at 30 seconds.'
    assert flow.count('- stopApp\n') == flow.count('- launchApp:\n    clearState: false\n') == 1
    assert flow.count('- tapOn: "Save purchase and continue"') == 1
    consent = ('- assertVisible:\n    text: "Save purchase and continue"\n    enabled: false\n'
               f'- tapOn: "{CONSENT}"\n'
               '- assertVisible:\n    text: "Save purchase and continue"\n    enabled: true\n'
               '- tapOn: "Save purchase and continue"')
    assert consent in flow, 'Observe disabled save, explicit consent, then enabled save in that order.'
    required = ['[$]123[.]45 AUD', 'Synthetic native test only; not a commercial offer[.]',
        'Fixture Only: Yes; Publication Count: 1',
        'Your posting purchase is saved[.].*Payment has not been confirmed[.].*',
        'Leave approved[.] Staffing choices have been recorded[.]',
        'Synthetic native later fees require a separate owner decision[.]',
        'Synthetic native preparation does not publish a posting[.]',
        'Synthetic native fixture grants no refund authority[.]',
        'Synthetic native fixture grants no reopening entitlement[.]',
        'Synthetic native fixture consumes no trial or subscriber benefit[.]',
        'Posted: 10 fixture-hours', 'Available: 10 fixture-hours', 'Certified opening balance not yet recorded[.]',
        'Approval will reserve 7[.]5 fixture-hours from the displayed balance[.]',
        'Approved commitments: 7[.]5 fixture-hours', 'Available: 2[.]5 fixture-hours',
        '^#[1-9][0-9]* · Commitment · -7[.]5 fixture-hours$', 'Posted: 0 fixture-hours', 'Available: 0 fixture-hours',
        'Requested: 7[.]5 fixture-hours[.] Available entitlement is insufficient[.]']
    for value in required:
        assert f'- assertVisible: "{value}"' in flow, f'Mandatory actual observation missing: {value}'
    ids = [('role-needed', 'Pharmacist'), ('employment-type', 'Full-time'),
           ('visibility', 'Favourites'), ('description', 'Native engine retained full-time posting')]
    positions = []
    for key, value in ids:
        observed = f'- assertVisible:\n    id: "posting-retained-{key}"\n    text: "{value}"'
        assert observed in flow, 'Retained snapshot values must be asserted on their actual fields.'
        positions.append(flow.index(observed))
    assert positions == sorted(positions), 'Downward searches must follow canonical serializer field order.'
    enabled = '- assertVisible:\n    id: "leave-decision-confirm"\n    enabled: true'
    disabled = '- assertVisible:\n    id: "leave-decision-confirm"\n    enabled: false'
    assert enabled in flow and disabled in flow
    assert flow.count('- tapOn:\n    id: "leave-decision-confirm"') == 1
    order = ['- tapOn: "Save purchase and continue"', '- stopApp\n', '- launchApp:',
             '- tapOn: "My saved purchases"', '- tapOn: "^Review purchase$"',
             'id: "posting-retained-role-needed"',
             '- tapOn:\n    id: "leave-approve-__NATIVE_ENGINE_READY_LEAVE__"', enabled,
             '- tapOn:\n    id: "leave-decision-confirm"',
             '- tapOn:\n    id: "leave-approve-__NATIVE_ENGINE_ZERO_LEAVE__"', disabled]
    assert all(value in flow for value in order), 'A mandatory native action or observation is missing.'
    places = [flow.index(value) for value in order]
    assert places == sorted(places), 'Preparation, retained recovery and both balance outcomes must remain mandatory.'


def require_workflow(workflow):
    android, ios = workflow.split('\n  ios-native:\n', 1)
    for body, device in ((android, 'ANDROID_SERIAL'), (ios, 'SIM_UDID')):
        expected = ['from testing.package_c_native_fixture import verify_package_c_native; verify_package_c_native()',
                    SEED, f'maestro --device "${device}" test /tmp/native-engine-acceptance.yaml', VERIFY,
                    f'maestro --device "${device}" test /tmp/invoice-acceptance.yaml',
                    'from testing.invoice_acceptance_fixture import verify_invoice_work; verify_invoice_work()']
        assert all(body.count(value) == 1 for value in expected), 'Every existing and additive native gate must be invoked exactly once.'
        positions = [body.index(value) for value in expected]
        assert positions == sorted(positions), 'Seed and new writes belong after C verification and before the unchanged invoices.'
        for setting in ('NATIVE_ENGINE_ACCEPTANCE = True', 'BILLING_POSTING_PURCHASE_ENABLED = True',
                        'testing.native_engine_fixture.synthetic_policy', 'testing.native_engine_fixture.synthetic_operation',
                        'testing.native_engine_fixture.synthetic_authority', 'testing.native_engine_fixture.synthetic_work',
                        'testing.native_engine_fixture.NativeEngineAcceptanceMiddleware'):
            assert body.count(setting) == 1, f'Explicit native test configuration missing or duplicated: {setting}'
        assert body.count('python -m unittest discover -s frontend_mobile/scripts -p test_native_engine_config.py -v') == 1
        for name in ('baseline.json', 'acceptance.yaml', 'network-attempts.jsonl', 'invoice-preflight.jsonl', 'http.jsonl', 'reminder-markers.jsonl'):
            assert f'            /tmp/native-engine-{name}' in body, f'Retain the additive native receipt: {name}'
    assert ios.index(VERIFY) < ios.index('xcodebuild test-without-building')


class NativeEngineConfigurationTests(unittest.TestCase):
    def test_actual_installed_flow_preserves_all_observations(self):
        require_flow(FLOW.read_text())

    def test_posting_review_anchor_cannot_be_replaced_by_a_label_tap_or_skip_quote(self):
        flow = FLOW.read_text()
        for original, changed in (
            ('text: "^Posting purchase$"', 'text: "Review posting price and terms"'),
            ('          direction: UP', '          direction: DOWN'),
            ('      - tapOn:\n          id: "posting-purchase-review"\n          enabled: true',
             '      - tapOn: "Review posting price and terms"'),
            (QUOTE_READY, ''),
        ):
            with self.subTest(original=original), self.assertRaises(AssertionError):
                require_flow(flow.replace(original, changed, 1))
        panel = (ROOT / 'frontend_mobile/roles/shared/shifts/PostingPurchasePanel.tsx').read_text()
        self.assertEqual(panel.count('testID="posting-purchase-review"'), 1)
        self.assertIn('<Button testID="posting-purchase-review" disabled={blocked} onPress={()=>void onReview()}>', panel)

    def test_commitment_receipt_requires_identity_kind_signed_amount_and_unit(self):
        flow = FLOW.read_text()
        selector = '^#[1-9][0-9]* · Commitment · -7[.]5 fixture-hours$'
        self.assertEqual(flow.count(f'      text: "{selector}"'), 1)
        self.assertEqual(flow.count(f'- assertVisible: "{selector}"'), 1)
        for observed in ('#3 · Commitment · -7.5 fixture-hours',
                         '#214 · Commitment · -7.5 fixture-hours'):
            with self.subTest(observed=observed):
                self.assertIsNotNone(re.fullmatch(selector, observed))
        for changed in (
            'Commitment · -7.5 fixture-hours', '#0 · Commitment · -7.5 fixture-hours',
            '#-3 · Commitment · -7.5 fixture-hours', '#03 · Commitment · -7.5 fixture-hours',
            '#3 · Opening · -7.5 fixture-hours', '#3 · Commitment reversal · -7.5 fixture-hours',
            '#3 · Commitment · 7.5 fixture-hours', '#3 · Commitment · -7.4 fixture-hours',
            '#3 · Commitment · -7.5 hours', '#3 · Commitment -7.5 fixture-hours',
            'Other #3 · Commitment · -7.5 fixture-hours', '#3 · Commitment · -7.5 fixture-hours stale',
        ):
            with self.subTest(changed=changed):
                self.assertIsNone(re.fullmatch(selector, changed))

    def test_ios_handoff_scope_and_all_installed_destination_checks_are_required(self):
        flow = FLOW.read_text()
        for original, changed in (
            ("      platform: iOS\n      visible:", "      visible:"),
            ('- extendedWaitUntil:\n    visible: "Create a New Shift"\n    timeout: 30000\n', ''),
        ):
            with self.subTest(original=original), self.assertRaises(AssertionError):
                require_flow(flow.replace(original, changed, 1))

    def test_current_workflow_requires_both_additive_installed_journeys(self):
        require_workflow(WORKFLOW.read_text())

    def test_consent_cold_recovery_and_zero_balance_cannot_be_bypassed(self):
        flow = FLOW.read_text()
        for old, new in [
            (f'- tapOn: "{CONSENT}"\n', ''), ('enabled: false', 'enabled: true'),
            ('- stopApp\n', ''), ('clearState: false', 'clearState: true'),
            ('- tapOn: "My saved purchases"', '- tapOn: "Check purchase status"'),
            ('timeout: 30000', 'timeout: 60000'),
            ('text: "Full-time"', 'text: "FULL_TIME"'),
            ('- tapOn: "Save purchase and continue"', '- tapOn:\n    text: "Save purchase and continue"\n    optional: true'),
        ]:
            with self.subTest(old=old), self.assertRaises(AssertionError):
                require_flow(flow.replace(old, new, 1))

    def test_each_synthetic_term_balance_and_retained_field_is_mandatory(self):
        flow = FLOW.read_text()
        observations = re.findall(r'^- assertVisible: "[^\n]+"\n|^- assertVisible:\n    id: "posting-retained-[^\n]+"\n    text: "[^\n]+"\n', flow, re.MULTILINE)
        self.assertGreaterEqual(len(observations), 20)
        for observation in observations:
            with self.subTest(observation=observation), self.assertRaises(AssertionError):
                require_flow(flow.replace(observation, '', 1))

    def test_provider_scripts_and_hidden_conditionals_are_rejected(self):
        flow = FLOW.read_text()
        for extra in ('- tapOn: "Open secure payment"\n', '- runScript: inject.js\n',
                      '- repeat:\n    times: 2\n    commands: []\n',
                      '- runFlow:\n    when:\n      visible: "Anything"\n    commands:\n      - tapOn: "Open"\n'):
            with self.subTest(extra=extra), self.assertRaises(AssertionError):
                require_flow(flow + extra)

    def test_missing_or_early_engine_verifier_is_rejected(self):
        workflow = WORKFLOW.read_text()
        # The integration-positive test above prevents this control being used
        # as evidence for a workflow which has not yet wired the new gate.
        for changed in (workflow.replace(VERIFY, '', 1), workflow.replace(SEED, '', 1),
                        workflow.replace('verify_package_c_native()', 'verify_native_engine()', 1)):
            with self.assertRaises(AssertionError):
                require_workflow(changed)


if __name__ == '__main__':
    unittest.main()
