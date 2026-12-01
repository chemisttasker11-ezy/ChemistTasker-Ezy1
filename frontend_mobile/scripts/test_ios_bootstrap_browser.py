"""Process-boundary controls for browser cleanup; no simulator pass is claimed."""

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]
SCRIPT = Path(__file__).with_name("stop_ios_bootstrap_browser.py")
DEVICE = "12345678-1234-1234-1234-123456789abc"
BUNDLES = ("com.apple.mobilesafari", "com.apple.SafariViewService")
SHIM = '''
import json, os, sys
from pathlib import Path
trace = Path(os.environ['CT_BROWSER_TRACE'])
args = sys.argv[1:]
with trace.open('a') as stream:
    stream.write(json.dumps(args) + '\\n')
mode = os.environ['CT_BROWSER_MODE']
if args[1] == 'terminate':
    if mode == 'absent':
        print('An error was encountered processing the command (domain=NSPOSIXErrorDomain, code=3):')
        print('Simulator device failed to terminate ' + args[-1])
        print('found nothing to terminate')
        sys.exit(3)
    if mode in {'unknown', 'false-absence', 'cancel'}:
        print('found nothing to terminate' if mode == 'false-absence' else 'Operation failed')
        sys.exit(130 if mode == 'cancel' else 37)
elif mode == 'inspect-failed':
    sys.exit(17)
elif mode == 'malformed-list':
    print('process inspection unavailable')
elif mode in {'delayed', 'stuck'}:
    print('PID Status Label')
    rows = [json.loads(line) for line in trace.read_text().splitlines()]
    if mode == 'stuck' or sum(row[1] == 'spawn' for row in rows) == 1:
        print('415 0 UIKitApplication:com.apple.SafariViewService[abc]')
    else:
        print('- 0 UIKitApplication:com.apple.SafariViewService[abc]')
else:
    print('PID Status Label')
    print('416 0 UIKitApplication:com.chemisttasker.app[abc]')
'''


class IOSBootstrapBrowserTests(unittest.TestCase):
    def execute(self, mode="success", device=DEVICE, *, existing=False, missing_tool=False):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            binaries = root / "bin"
            binaries.mkdir()
            if not missing_tool:
                xcrun = binaries / "xcrun"
                xcrun.write_text(f"#!{sys.executable}\n" + SHIM)
                xcrun.chmod(0o755)
            trace, receipt = root / "calls.jsonl", root / "receipt.jsonl"
            if existing:
                receipt.write_text('{"previous":true}\n')
            env = {**os.environ, "PATH": str(binaries), "CT_BROWSER_TRACE": str(trace), "CT_BROWSER_MODE": mode}
            result = subprocess.run([sys.executable, str(SCRIPT), device, str(receipt)],
                                    env=env, text=True, capture_output=True, timeout=15)
            calls = [json.loads(line) for line in trace.read_text().splitlines()] if trace.exists() else []
            evidence = [json.loads(line) for line in receipt.read_text().splitlines()] if receipt.exists() else []
            return result, calls, evidence

    def test_only_bootstrap_browser_is_terminated_on_the_exact_selected_device(self):
        result, calls, evidence = self.execute()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(calls, [*[['simctl', 'terminate', DEVICE, bundle] for bundle in BUNDLES],
                                 ['simctl', 'spawn', DEVICE, 'launchctl', 'list']])
        self.assertEqual(evidence[-1]['status'], 'browser-stopped')
        self.assertIn('IOS_BOOTSTRAP_BROWSER_STOPPED=PASS', result.stdout)
        self.assertNotIn('com.chemisttasker.app', json.dumps(calls))

    def test_already_stopped_is_accepted_only_with_the_specific_os_absence_result(self):
        result, calls, evidence = self.execute('absent')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(len(calls), 3)
        self.assertEqual(sum(row['status'] == 'already-stopped' for row in evidence), 2)

    def test_delayed_termination_is_observed_before_success_and_dormant_labels_do_not_block(self):
        result, calls, evidence = self.execute('delayed')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(sum(row[1] == 'spawn' for row in calls), 2)
        self.assertEqual(evidence[-1]['status'], 'browser-stopped')

    def test_unexpected_failure_cancellation_and_lookalike_absence_cannot_start_assertions(self):
        for mode in ('unknown', 'false-absence', 'cancel'):
            with self.subTest(mode=mode):
                result, calls, evidence = self.execute(mode)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(len(calls), 1)
                self.assertEqual(evidence[-1]['status'], 'failed')
                self.assertNotIn('=PASS', result.stdout)

    def test_unobservable_process_state_fails_without_claiming_browser_stopped(self):
        for mode in ('inspect-failed', 'malformed-list'):
            with self.subTest(mode=mode):
                result, calls, evidence = self.execute(mode)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(len(calls), 3)
                self.assertEqual(evidence[-1]['status'], 'failed')
                self.assertNotIn('=PASS', result.stdout)

    def test_a_browser_process_that_does_not_stop_cannot_claim_success(self):
        result, calls, evidence = self.execute('stuck')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(sum(row[1] == 'spawn' for row in calls), 11)
        self.assertEqual(evidence[-1]['status'], 'failed')
        self.assertEqual(evidence[-1]['running_browser_processes'][0]['pid'], 415)
        self.assertNotIn('=PASS', result.stdout)

    def test_alias_or_malformed_device_fails_before_any_process(self):
        for device in ('booted', 'all', DEVICE + ';true', '-' * 36):
            with self.subTest(device=device):
                result, calls, evidence = self.execute(device=device)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(calls, [])
                self.assertEqual(evidence, [])

    def test_previous_receipt_and_missing_tool_do_not_produce_a_false_pass(self):
        result, calls, evidence = self.execute(existing=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(calls, [])
        self.assertEqual(evidence, [{'previous': True}])
        result, calls, evidence = self.execute(missing_tool=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(calls, [])
        self.assertEqual(evidence[-1]['error_type'], 'FileNotFoundError')

    def test_workflow_runs_checked_cleanup_after_consent_before_unchanged_native_journey(self):
        workflow = (ROOT / '.github/workflows/native_mobile_acceptance.yml').read_text()
        ios = workflow.split('\n  ios-native:\n', 1)[1]
        command = 'python frontend_mobile/scripts/stop_ios_bootstrap_browser.py "$SIM_UDID" /tmp/ios-bootstrap-browser.jsonl'
        self.assertEqual(ios.count(command), 1)
        self.assertLess(ios.index('frontend_mobile/.maestro/ios-link-consent-finish.yaml'), ios.index(command))
        self.assertLess(ios.index(command), ios.index('python frontend_mobile/scripts/run_ios_native_acceptance.py'))
        self.assertIn('python -m unittest discover -s frontend_mobile/scripts -p test_ios_bootstrap_browser.py -v', ios)
        artifacts = ios.split('name: native-ios-diagnostics', 1)[1]
        self.assertIn('/tmp/ios-bootstrap-browser.jsonl', artifacts)


if __name__ == '__main__':
    unittest.main()
