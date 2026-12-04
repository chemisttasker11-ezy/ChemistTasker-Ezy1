"""Keep both new native entry points mandatory without changing previous journeys."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
FLOW = ROOT / 'frontend_mobile/.maestro/native-profile-qr-acceptance.yaml'
WORKFLOW = ROOT / '.github/workflows/native_mobile_acceptance.yml'


def require_flow(text):
    for prohibited in ('optional:', 'runScript:', 'clearState:', 'httpRequest:', 'retry:'):
        assert prohibited not in text, prohibited
    assert text.count('- tapOn: "Create my profile QR"') == 1
    assert text.count('- tapOn:\n    id: "profile-qr-submit"') == 2
    for value in ('Permanent profile QR code', 'Profile QR camera', 'Native QR Worker', 'Native QR Owner'):
        assert f'- assertVisible: "{value}"' in text, value
    for value in ('own-code', 'camera', 'invite-preview', 'invitation-sent', 'application-preview', 'application-submitted'):
        assert f'- takeScreenshot: native-profile-qr-{value}' in text, value
    required = ('?token=__NATIVE_PROFILE_QR_WORKER_TOKEN__', 'text: "Invite this worker"',
                'visible: "Invitation sent"', '?token=__NATIVE_PROFILE_QR_OWNER_TOKEN__',
                'text: "Apply to this pharmacy"', 'visible: "Application submitted"')
    positions = [text.index(value) for value in required]
    assert positions == sorted(positions)
    assert 'not evidence of physical-camera image decoding or recipient acceptance' in text


def require_workflow(text):
    android, ios = text.split('\n  ios-native:\n', 1)
    for body, device in ((android, 'ANDROID_SERIAL'), (ios, 'SIM_UDID')):
        location_args = "(platform='ios')" if device == 'SIM_UDID' else '()'
        ordered = ('from testing.invoice_acceptance_fixture import verify_invoice_work; verify_invoice_work()',
            f'from testing.native_location_fixture import seed_native_location; seed_native_location{location_args}',
            'from testing.native_location_fixture import verify_native_location; verify_native_location()',
            'from testing.native_profile_qr_fixture import seed_native_profile_qr; seed_native_profile_qr()',
            f'maestro --device "${device}" test /tmp/native-profile-qr-acceptance.yaml',
            'from testing.native_profile_qr_fixture import verify_native_profile_qr; verify_native_profile_qr()')
        assert all(body.count(value) == 1 for value in ordered)
        positions = [body.index(value) for value in ordered]
        assert positions == sorted(positions), 'Existing money/PDF proof must precede the new fixture writes.'
        assert body.count('NATIVE_PROFILE_QR_ACCEPTANCE = True') == 1
        assert body.count('testing.native_profile_qr_fixture.NativeProfileQrMiddleware') == 1
        assert body.count('python -m unittest discover -s frontend_mobile/scripts -p test_native_profile_qr_config.py -v') == 1
        for suffix in ('baseline.json', 'acceptance.yaml', 'http.jsonl'):
            assert f'            /tmp/native-profile-qr-{suffix}' in body


class NativeProfileQrConfigurationTests(unittest.TestCase):
    def test_both_connections_and_actual_screens_remain_mandatory(self):
        require_flow(FLOW.read_text())

    def test_current_workflow_keeps_original_verification_before_new_fixtures(self):
        require_workflow(WORKFLOW.read_text())

    def test_missing_direction_observation_or_optional_submission_cannot_pass(self):
        flow = FLOW.read_text()
        for old, new in (('- assertVisible: "Native QR Worker"', ''),
            ('- takeScreenshot: native-profile-qr-application-submitted', ''),
            ('__NATIVE_PROFILE_QR_OWNER_TOKEN__', '__NATIVE_PROFILE_QR_WORKER_TOKEN__'),
            ('- tapOn:\n    id: "profile-qr-submit"', '- tapOn:\n    id: "profile-qr-submit"\n    optional: true')):
            with self.subTest(old=old), self.assertRaises((AssertionError, ValueError)):
                require_flow(flow.replace(old, new, 1))

    def test_removing_verifier_or_moving_fixtures_before_money_proof_is_rejected(self):
        text = WORKFLOW.read_text()
        for changed in (text.replace('verify_native_profile_qr()', 'missing_verifier()', 1),
                        text.replace('verify_invoice_work()', 'seed_native_profile_qr()', 1)):
            with self.assertRaises(AssertionError): require_workflow(changed)


if __name__ == '__main__':
    unittest.main()
