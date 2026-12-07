"""Contract checks for the hermetic Android/iOS Maestro acceptance flow.

These check that CI drives the actual login field and uses the Swift compiler
supported by the pinned Expo SDK. They do not replace installed-device tests.
"""

from pathlib import Path
from contextlib import redirect_stderr, redirect_stdout
import io
import json
import os
import re
import signal
import subprocess
import sys
import tempfile
import textwrap
import time
import unittest
from unittest import mock

import configure_ios_simulator_preferences as simulator_preferences


ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github" / "workflows" / "native_mobile_acceptance.yml"
LOGIN = ROOT / "frontend_mobile" / "app" / "login.tsx"


def require_ios_login_input_observations(workflow):
    ios = workflow.split("\n  ios-native:\n", 1)[1]
    normalized = '\n'.join(line.strip() for line in ios.splitlines()
                           if line.strip() and not line.lstrip().startswith('#'))
    sequence = '\n'.join((
        '- tapOn:', 'id: "login-email-input(-focused)?"',
        '- assertVisible:', 'id: "login-email-input-focused"',
        '- takeScreenshot: "ios-login-focused-before-credentials"',
        '- inputText: "native-smoke@example.test"',
        '- assertVisible:', 'id: "login-email-input-focused"', 'text: "native-smoke@example[.]test"',
        '- pressKey: Enter',
        '- assertVisible:', 'id: "login-password-input-focused"',
        '- assertNotVisible:', 'id: "login-email-input-focused"',
        '- inputText: "NativeSmoke1234"',
    ))
    assert 'focused: true' not in normalized, 'XCUI hasFocus is not native keyboard-focus evidence on this iOS runtime.'
    assert sequence in normalized, 'Observe the actual credential inputs and native Next focus before typing the password.'


class IOSMaestroVersionTests(unittest.TestCase):
    """Run the actual version gate without installing or mutating a tool binary."""

    def run_version_gate(self, *, version_output="2.13.0\n", exit_status=0):
        ios = WORKFLOW.read_text(encoding="utf-8").split("\n  ios-native:\n", 1)[1]
        install = ios.split("      - name: Install pinned Maestro\n", 1)[1]
        install = install.split("      - name:", 1)[0]
        version_gate = install[install.index('          "$HOME/.maestro/bin/maestro" --version'):]
        pin = re.search(r"(?m)^\s*export MAESTRO_VERSION=(\S+)$", install).group(1)
        with tempfile.TemporaryDirectory() as directory:
            executable = Path(directory) / "maestro"
            executable.write_text(
                f"#!{sys.executable}\n"
                "import os, sys\n"
                "assert sys.argv[1:] == ['--version']\n"
                "sys.stdout.write(os.environ['CT_VERSION_OUTPUT'])\n"
                "sys.exit(int(os.environ['CT_VERSION_EXIT']))\n"
            )
            executable.chmod(0o755)
            receipt = Path(directory) / "version.txt"
            commands = textwrap.dedent(version_gate).replace(
                '"$HOME/.maestro/bin/maestro"', f'"{executable}"'
            ).replace("/tmp/maestro-version-ios.txt", str(receipt))
            result = subprocess.run(
                ["bash", "-c", "set -euo pipefail\n" + commands],
                env={**os.environ, "MAESTRO_VERSION": pin,
                     "CT_VERSION_OUTPUT": version_output, "CT_VERSION_EXIT": str(exit_status)},
                capture_output=True, text=True, timeout=5,
            )
            return result, receipt.read_text() if receipt.exists() else None

    def test_ios_uses_the_official_snapshot_fix_while_android_keeps_its_pin(self):
        android, ios = WORKFLOW.read_text(encoding="utf-8").split("\n  ios-native:\n", 1)
        self.assertEqual(re.findall(r"export MAESTRO_VERSION=(\S+)", android), ["2.11.0"])
        self.assertEqual(re.findall(r"export MAESTRO_VERSION=(\S+)", ios), ["2.13.0"])

    def test_installed_version_matches_the_pin_and_is_retained(self):
        for output in ("2.13.0\n", "Anonymous analytics enabled.\n\n2.13.0\n"):
            with self.subTest(output=output):
                result, receipt = self.run_version_gate(version_output=output)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(receipt, output)

    def test_old_missing_or_nonrelease_version_is_rejected(self):
        for output in ("2.11.0\n", "", "2.13.0-canary\n", "2.13.0\n2.11.0\n"):
            with self.subTest(output=output):
                result, receipt = self.run_version_gate(version_output=output)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(receipt, output)

    def test_cli_failure_is_not_hidden_by_a_correct_version_line(self):
        result, receipt = self.run_version_gate(exit_status=17)
        self.assertEqual(result.returncode, 17)
        self.assertEqual(receipt, "2.13.0\n")



def require_ios_enrollment_sequence(workflow):
    ios = workflow.split("\n  ios-native:\n", 1)[1]
    normalized = '\n'.join(line.strip() for line in ios.splitlines()
                           if line.strip() and not line.lstrip().startswith('#'))
    sequence = '\n'.join((
        '- tapOn: "Sign in"', '- extendedWaitUntil:',
        'visible: "^Use device authentication for this account[?]$"', 'timeout: 30000',
        '- tapOn: "^Not now$"', '- extendedWaitUntil:',
        'notVisible: "^Use device authentication for this account[?]$"', 'timeout: 30000',
        '- extendedWaitUntil:',
        'visible: "Switch workspace. Current: Pharmacist"', 'timeout: 30000',
    ))
    assert sequence in normalized, 'Observe and decline native enrollment before touching the background workspace.'


class IOSSimulatorPreferenceTests(unittest.TestCase):
    """Execute the workflow step against the simctl executable-resolution boundary."""

    def run_preferences(self, *, read_value="0", write_status=0, read_status=0, simulator=None):
        workflow = WORKFLOW.read_text(encoding="utf-8")
        step = workflow.split("      - name: Configure password manager on the acceptance simulator\n", 1)[1]
        step = step.split("      - name:", 1)[0].split("        run: |\n", 1)[1]
        commands = textwrap.dedent(step)
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "preferences.txt"
            commands = commands.replace("/tmp/ios-simulator-preferences.txt", str(output))
            commands = commands.replace("/tmp/ios-simulator-preferences.log", str(Path(directory) / "preferences.log"))
            # simctl resolves a bare name in the guest PATH; an absolute path
            # addresses the host filesystem. The latter crashed with dyld 134 in
            # hosted job 141834469608 before it could run any Maestro journey.
            shim = '''#!/bin/bash
  test "$1" = simctl && test "$2" = spawn && test "$3" = "$SIM_UDID" || exit 2
  test "$4" = defaults || exit 134
  test "$6" = com.apple.WebUI && test "$7" = AutoFillPasswords || exit 2
  if test "$5" = write; then
    test "$8" = '<integer>0</integer>' || exit 2
    exit "$CT_WRITE_STATUS"
  fi
  test "$5" = read || exit 2
  printf '%s\\n' "$CT_READ_VALUE"
  exit "$CT_READ_STATUS"
'''
            executable = Path(directory) / "xcrun"
            executable.write_text(shim)
            executable.chmod(0o755)
            env = {**os.environ, "SIM_UDID": simulator or "12345678-1234-1234-1234-123456789abc",
                   "PATH": directory + os.pathsep + os.environ["PATH"],
                   "CT_READ_VALUE": read_value, "CT_WRITE_STATUS": str(write_status),
                   "CT_READ_STATUS": str(read_status)}
            result = subprocess.run(["bash", "-c", commands], env=env, cwd=ROOT,
                                    capture_output=True, text=True, timeout=5)
            return result, output.read_text() if output.exists() else None

    def test_preferences_use_guest_defaults_and_verify_readback(self):
        result, evidence = self.run_preferences()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("com.apple.WebUI.AutoFillPasswords=0", evidence)

    def test_wrong_readback_remains_failed(self):
        result, evidence = self.run_preferences(read_value="1")
        self.assertEqual(result.returncode, 1)
        self.assertIn("com.apple.WebUI.AutoFillPasswords=1", evidence)
        self.assertNotIn("attempt=2/", result.stdout)

    def test_preference_command_failures_propagate(self):
        for settings in ({"write_status": 17}, {"read_status": 17}):
            with self.subTest(settings=settings):
                result, evidence = self.run_preferences(**settings)
                self.assertEqual(result.returncode, 17)
                self.assertIsNone(evidence)
                self.assertNotIn("attempt=2/", result.stdout)

    def test_ambiguous_simulator_is_rejected(self):
        result, evidence = self.run_preferences(simulator="booted")
        self.assertEqual(result.returncode, 2)
        self.assertIsNone(evidence)

    def test_readback_whitespace_is_not_silently_accepted(self):
        for value in (" 0", "0 ", "0\r"):
            with self.subTest(value=repr(value)):
                result, evidence = self.run_preferences(read_value=value)
                self.assertEqual(result.returncode, 1)
                self.assertIn("no retry", result.stdout)

    def controlled_preferences(self, operation, *, always=False, total_deadline=45, denied_signals=()):
        """Use real subprocesses to exercise timeout, process-group cleanup and retry."""
        simulator = "12345678-1234-1234-1234-123456789abc"
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            calls = root / "calls.jsonl"
            ready = root / "ready.jsonl"
            output = root / "receipt.txt"
            executable = root / "xcrun"
            executable.write_text(f"#!{sys.executable}\n" + textwrap.dedent('''
                import json, os, signal, sys, time
                from pathlib import Path
                args = sys.argv[1:]
                assert args[:4] == ['simctl', 'spawn', os.environ['CT_SIMULATOR'], 'defaults']
                assert args[5:7] == ['com.apple.WebUI', 'AutoFillPasswords']
                assert args[7:] == (['<integer>0</integer>'] if args[4] == 'write' else [])
                record = Path(os.environ['CT_PREFERENCE_CALLS'])
                previous = record.read_text().splitlines() if record.exists() else []
                with record.open('a') as stream:
                    stream.write(json.dumps(args) + '\\n')
                seen = sum(json.loads(line)[4] == args[4] for line in previous)
                hang = args[4] == os.environ['CT_HANG_OPERATION'] and (seen == 0 or os.environ['CT_ALWAYS_HANG'] == '1')
                if hang:
                    signal.signal(signal.SIGTERM, signal.SIG_IGN)
                # A readiness handshake keeps Python startup outside the short,
                # deliberately triggered command timeout in the parent test.
                with Path(os.environ['CT_PREFERENCE_READY']).open('a') as stream:
                    stream.write(json.dumps(args) + '\\n')
                if hang:
                    time.sleep(120)
                if args[4] == 'read':
                    print('0')
            '''))
            executable.chmod(0o755)
            env = {"PATH": directory + os.pathsep + os.environ["PATH"], "CT_SIMULATOR": simulator,
                   "CT_PREFERENCE_CALLS": str(calls), "CT_PREFERENCE_READY": str(ready),
                   "CT_HANG_OPERATION": operation, "CT_ALWAYS_HANG": "1" if always else "0"}
            children = []
            real_popen = subprocess.Popen
            real_killpg = os.killpg

            def signal_group(pid, sig):
                if sig in denied_signals:
                    raise PermissionError(1, "Operation not permitted")
                real_killpg(pid, sig)

            def start(*args, **kwargs):
                self.assertTrue(kwargs.get("start_new_session"), "Never signal the test/CI process group.")
                self.assertTrue(all(child.returncode is not None for child in children), "Reap before retry.")
                child = real_popen(*args, **kwargs)
                children.append(child)
                startup_deadline = time.monotonic() + 10
                while not ready.exists() or len(ready.read_text().splitlines()) < len(children):
                    exited = child.poll() is not None
                    # A successful short child can publish readiness and exit
                    # between the loop check and poll; observe its receipt again.
                    if exited and ready.exists() and len(ready.read_text().splitlines()) >= len(children):
                        break
                    if exited or time.monotonic() >= startup_deadline:
                        simulator_preferences._terminate_and_reap(child, 1)
                        self.fail("The subprocess fixture did not report readiness within its generous startup allowance.")
                    time.sleep(0.02)
                return child

            failure = None
            started = time.monotonic()
            with mock.patch.dict(os.environ, env), mock.patch.object(simulator_preferences.subprocess, "Popen", side_effect=start), \
                    mock.patch.object(simulator_preferences.os, "killpg", side_effect=signal_group), \
                    redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
                try:
                    simulator_preferences.configure(simulator, output, total_deadline=total_deadline,
                                                    command_timeout=0.2, cleanup_timeout=1)
                except simulator_preferences.PreferenceFailure as error:
                    failure = error
                except BaseException:
                    for child in children:
                        if child.poll() is None:
                            child.kill()
                            child.communicate(timeout=1)
                    raise
            self.assertTrue(all(child.returncode is not None for child in children))
            observed = [json.loads(line) for line in calls.read_text().splitlines()] if calls.exists() else []
            return failure, observed, [child.returncode for child in children], output.read_text() if output.exists() else None, time.monotonic() - started

    def test_only_timed_out_operation_retries_after_group_termination_and_reaping(self):
        for operation, expected in (("write", ["write", "write", "read"]), ("read", ["write", "read", "read"])):
            with self.subTest(operation=operation):
                failure, calls, exits, evidence, _elapsed = self.controlled_preferences(operation)
                self.assertIsNone(failure)
                self.assertEqual([call[4] for call in calls], expected)
                repeated = [call for call in calls if call[4] == operation]
                self.assertEqual(repeated[0], repeated[1], "Retry the exact same idempotent operation.")
                self.assertIn(-signal.SIGKILL, exits, "A TERM-resistant child must be killed and reaped.")
                self.assertIn("com.apple.WebUI.AutoFillPasswords=0", evidence)

    def test_repeated_timeouts_fail_with_no_receipt_or_unbounded_retry(self):
        failure, calls, exits, evidence, _elapsed = self.controlled_preferences("write", always=True)
        self.assertEqual(failure.code, 124)
        self.assertEqual([call[4] for call in calls], ["write", "write"])
        self.assertEqual(exits, [-signal.SIGKILL, -signal.SIGKILL])
        self.assertIsNone(evidence)

    def test_denied_group_kill_retries_only_after_the_owned_child_and_group_are_gone(self):
        failure, calls, exits, evidence, _elapsed = self.controlled_preferences(
            "write", denied_signals=(signal.SIGKILL,))
        self.assertIsNone(failure)
        self.assertEqual([call[4] for call in calls], ["write", "write", "read"])
        self.assertEqual(calls[0], calls[1])
        self.assertIn(-signal.SIGKILL, exits)
        self.assertIn("com.apple.WebUI.AutoFillPasswords=0", evidence)

    def test_denied_group_probe_refuses_retry_even_if_the_owned_child_was_reaped(self):
        failure, calls, exits, evidence, _elapsed = self.controlled_preferences(
            "write", denied_signals=(signal.SIGKILL, 0))
        self.assertIn("refusing to retry", str(failure))
        self.assertEqual([call[4] for call in calls], ["write"])
        self.assertEqual(exits, [-signal.SIGKILL])
        self.assertIsNone(evidence)

    def test_exhausted_shared_deadline_refuses_to_start_another_child(self):
        failure, calls, exits, evidence, _elapsed = self.controlled_preferences("read", total_deadline=0.03)
        self.assertEqual(failure.code, 124)
        self.assertIn("deadline exhausted", str(failure))
        self.assertEqual(calls, [])
        self.assertEqual(exits, [])
        self.assertIsNone(evidence)

    def test_write_and_read_share_one_deadline_including_timeout_cleanup(self):
        # Deterministic clock arithmetic complements the real process cleanup
        # controls above without making this a runner-speed benchmark.
        clock = [1000.0]
        calls = []

        def command(command, timeout, cleanup_timeout, deadline):
            calls.append((command[5], timeout, deadline))
            if len(calls) == 2:
                clock[0] += 25
                return subprocess.CompletedProcess(command, 0, b"", b"")
            clock[0] += timeout + 2 * cleanup_timeout
            raise subprocess.TimeoutExpired(command, timeout)

        with tempfile.TemporaryDirectory() as directory, \
                mock.patch.object(simulator_preferences.time, "monotonic", side_effect=lambda: clock[0]), \
                mock.patch.object(simulator_preferences, "_run_once", side_effect=command), \
                redirect_stdout(io.StringIO()):
            output = Path(directory) / "receipt.txt"
            with self.assertRaises(simulator_preferences.PreferenceFailure) as raised:
                simulator_preferences.configure("12345678-1234-1234-1234-123456789abc", output)
            self.assertEqual(raised.exception.code, 124)
            self.assertIn("deadline exhausted before read", str(raised.exception))
            self.assertEqual(calls, [("write", 40.0, 1073.0), ("write", 29.0, 1073.0), ("read", 26.0, 1095.0)])
            self.assertEqual(clock[0], 1095.0)
            self.assertFalse(output.exists())


    def test_slow_cold_guest_write_still_requires_exact_readback(self):
        clock = [1000.0]
        calls = []

        def command(command, timeout, cleanup_timeout, deadline):
            operation = command[5]
            calls.append((operation, timeout, deadline))
            delay = 35 if operation == "write" else 2
            if delay > timeout:
                clock[0] += timeout + 2 * cleanup_timeout
                raise subprocess.TimeoutExpired(command, timeout)
            clock[0] += delay
            return subprocess.CompletedProcess(command, 0, b"0\n" if operation == "read" else b"", b"")

        with tempfile.TemporaryDirectory() as directory, \
                mock.patch.object(simulator_preferences.time, "monotonic", side_effect=lambda: clock[0]), \
                mock.patch.object(simulator_preferences, "_run_once", side_effect=command), \
                redirect_stdout(io.StringIO()):
            output = Path(directory) / "receipt.txt"
            simulator_preferences.configure("12345678-1234-1234-1234-123456789abc", output)
            self.assertEqual(calls, [("write", 40.0, 1073.0), ("read", 40.0, 1095.0)])
            self.assertEqual(clock[0], 1037.0)
            self.assertIn("AutoFillPasswords=0\n", output.read_text())


class NativeAcceptanceConfigurationTests(unittest.TestCase):
    def test_ios_observes_input_focus_before_typing_credentials(self):
        require_ios_login_input_observations(WORKFLOW.read_text(encoding="utf-8"))

    def test_login_visual_receipt_must_precede_all_credential_entry(self):
        workflow = WORKFLOW.read_text(encoding="utf-8")
        screenshot = '          - takeScreenshot: "ios-login-focused-before-credentials"\n'
        self.assertEqual(workflow.count(screenshot), 1)
        without = workflow.replace(screenshot, '', 1)
        for changed in (without, without.replace(
                '          - inputText: "native-smoke@example.test"\n',
                '          - inputText: "native-smoke@example.test"\n' + screenshot, 1)):
            with self.subTest(changed=changed == without), self.assertRaises(AssertionError):
                require_ios_login_input_observations(changed)

    def test_missing_native_focus_blur_or_email_value_cannot_pass_as_completed_input(self):
        workflow = WORKFLOW.read_text(encoding="utf-8")
        for observation in (
            '          - assertVisible:\n              id: "login-email-input-focused"\n',
            '          - assertVisible:\n              id: "login-password-input-focused"\n',
            '          - assertNotVisible:\n              id: "login-email-input-focused"\n',
            '          - assertVisible:\n              id: "login-email-input-focused"\n              text: "native-smoke@example[.]test"\n',
        ):
            with self.subTest(observation=observation), self.assertRaises(AssertionError):
                require_ios_login_input_observations(workflow.replace(observation, '', 1))

    def test_xcui_hasfocus_cannot_replace_native_event_focus_observation(self):
        workflow = WORKFLOW.read_text(encoding="utf-8")
        old = '          - assertVisible:\n              id: "login-email-input-focused"\n'
        new = '          - assertVisible:\n              id: "login-email-input"\n              focused: true\n'
        with self.assertRaises(AssertionError):
            require_ios_login_input_observations(workflow.replace(old, new, 1))

    def test_ios_cannot_replace_keyboard_next_with_the_failed_password_label_tap(self):
        workflow = WORKFLOW.read_text(encoding="utf-8")
        with self.assertRaises(AssertionError):
            require_ios_login_input_observations(workflow.replace('- pressKey: Enter', '- tapOn: "Password"', 1))

    def test_both_native_flows_target_actual_email_field(self):
        login = LOGIN.read_text(encoding="utf-8")
        workflow = WORKFLOW.read_text(encoding="utf-8")
        field = re.search(r'<TextField\s+label="([^"]+)"', login)
        self.assertIsNotNone(field, "Login screen email TextField label is missing")
        email_label = field.group(1)
        # Android retains its proven label selector. iOS targets the native
        # input ID and observes native focus events rather than XCUI hasFocus.
        selectors = re.findall(r'^\s*- tapOn: "([^"]+)"\s*$', workflow, re.MULTILINE)
        self.assertEqual(1, selectors.count(email_label), "Android must tap the actual email label")
        self.assertNotIn("Work email", selectors)
        self.assertIn('label="Email"\n        testID="login-email-input"', login)
        self.assertIn('label="Password"\n          testID="login-password-input"', login)
        self.assertIn('focusedTestID="login-email-input-focused"', login)
        self.assertIn('focusedTestID="login-password-input-focused"', login)
        require_ios_login_input_observations(workflow)

    def test_ios_runner_uses_supported_swift_toolchain(self):
        workflow = WORKFLOW.read_text(encoding="utf-8")
        self.assertIn("\n  ios-native:\n", workflow)
        ios = workflow.split("\n  ios-native:\n", 1)[1]
        self.assertRegex(ios, r"(?m)^\s+runs-on: macos-26\s*$")
        self.assertIn('XCODE_PATH="/Applications/Xcode_26.6.app"', ios)
        self.assertIn("Swift version 6\\.3", ios)
        self.assertNotIn('XCODE_PATH="/Applications/Xcode_26.2.app"', ios)

    def test_ios_keyboard_dismissal_avoids_hide_keyboard(self):
        workflow = WORKFLOW.read_text(encoding="utf-8")
        ios = workflow.split("\n  ios-native:\n", 1)[1]
        self.assertNotRegex(ios, r"(?m)^\s*- hideKeyboard\s*$")
        self.assertRegex(ios, r'- inputText: "NativeSmoke1234"\s*\n\s*- tapOn: "Welcome back"\s*\n\s*- tapOn: "Sign in"')

        invoice = (ROOT / "frontend_mobile/.maestro/invoice-acceptance.yaml").read_text(encoding="utf-8")
        android_dismiss = '    when:\n      platform: Android\n    commands:\n      - hideKeyboard'
        ios_dismiss = (
            '    when:\n      platform: iOS\n    commands:\n'
            '      - scrollUntilVisible:\n'
            '          element:\n            text: "Items & services"\n'
            '          direction: UP\n          timeout: 30000\n'
            '          centerElement: true\n'
            '      - tapOn: "Items & services"'
        )
        self.assertEqual(2, invoice.count(android_dismiss))
        self.assertEqual(2, invoice.count(ios_dismiss))
        self.assertNotIn("hideKeyboard", invoice.replace(android_dismiss, ""))

    def test_invoice_creation_proves_the_editor_opened_before_source_readiness(self):
        workspace = (ROOT / "frontend_mobile/roles/shared/invoices/FinanceWorkspace.tsx").read_text(encoding="utf-8")
        invoice = (ROOT / "frontend_mobile/.maestro/invoice-acceptance.yaml").read_text(encoding="utf-8")
        # The hosted iOS hierarchy stayed on the list after a reported toolbar
        # tap. Bind that control among two same-label actions and distinguish
        # successful editor entry from data readiness in future diagnostics.
        # Wait for the current invoice scope before entry, then prove editor
        # entry separately from the accepted-shift picker becoming ready.
        self.assertEqual(workspace.count('testID="invoice-create-toolbar"'), 1)
        self.assertIn(
            '<IconButton icon="plus" accessibilityLabel="Create invoice" testID="invoice-create-toolbar" '
            'disabled={!issuedReady || loading || busy} onPress={() => setEditor({ key: key() })}',
            workspace,
        )
        self.assertIn('<Button mode="contained" onPress={() => setEditor({ key: key() })}>Create invoice</Button>', workspace)
        self.assertIn(
            '- extendedWaitUntil:\n'
            '    visible:\n'
            '      id: "^invoice-create-toolbar$"\n'
            '      enabled: true\n'
            '    timeout: 30000\n'
            '- assertVisible: "Invoices & finances"\n'
            '- tapOn:\n'
            '    id: "^invoice-create-toolbar$"\n'
            '    enabled: true\n'
            '- assertVisible: "^New invoice$"\n'
            '- extendedWaitUntil:\n'
            '    visible: "Choose accepted shift"\n'
            '    timeout: 30000\n'
            '- tapOn: "Choose accepted shift"\n',
            invoice,
        )
        self.assertNotIn('- tapOn: "Create invoice"', invoice)

    def test_invoice_edits_center_the_quantity_and_assert_its_value(self):
        invoice = (ROOT / "frontend_mobile/.maestro/invoice-acceptance.yaml").read_text(encoding="utf-8")
        representations = {
            "7.5": (r"^7[.]50?$", ("7.5", "7.50"), ("7", "7.05", "7.51", "17.5", "75")),
            "8": (r"^8(?:[.]0{1,2})?$", ("8", "8.0", "8.00"), ("0.8", "18", "80", "8.01")),
        }
        for value, (predicate, allowed, denied) in representations.items():
            with self.subTest(value=value):
                for shown in allowed:
                    self.assertIsNotNone(re.fullmatch(predicate, shown))
                for shown in denied:
                    self.assertIsNone(re.fullmatch(predicate, shown))
                self.assertIn(
                    '- scrollUntilVisible:\n'
                    '    element:\n      id: "invoice-quantity-1"\n'
                    '    direction: DOWN\n    timeout: 30000\n'
                    '    centerElement: true\n'
                    '- tapOn:\n    id: "invoice-quantity-1"\n'
                    '- eraseText: 20\n'
                    f'- inputText: "{value}"\n'
                    '- assertVisible:\n    id: "invoice-quantity-1"\n'
                    f'    text: "{predicate}"',
                    invoice,
                )

    def test_invoice_modal_opens_are_confirmed_after_the_list_refresh(self):
        invoice = (ROOT / "frontend_mobile/.maestro/invoice-acceptance.yaml").read_text(encoding="utf-8")
        markers = re.findall(
            r'- tapOn: "View invoice"\n- extendedWaitUntil:\n'
            r'    visible: "Revision ([12])\.\*"\n    timeout: 30000', invoice
        )
        self.assertEqual(["1", "2", "2"], markers)
        self.assertIn(
            '- tapOn: "Confirm"\n- extendedWaitUntil:\n'
            '    visible:\n      text: "Sent"\n      below: "INV-000001"\n'
            '    timeout: 30000\n- extendedWaitUntil:\n    visible: "View invoice"', invoice
        )
        self.assertIn('- tapOn: "Edit invoice"\n- extendedWaitUntil:\n    visible: "Save revision"\n    timeout: 30000', invoice)

    def test_every_view_invoice_tap_centres_the_button_first(self):
        # After a send the list card's button sits under the tab bar edge; an edge tap misses it (run 43308831873).
        invoice = (ROOT / "frontend_mobile/.maestro/invoice-acceptance.yaml").read_text(encoding="utf-8")
        centred = (
            '- scrollUntilVisible:\n'
            '    element:\n      text: "View invoice"\n'
            '    direction: DOWN\n    timeout: 30000\n'
            '    centerElement: true\n'
            '- tapOn: "View invoice"\n'
        )
        self.assertEqual(3, invoice.count('- tapOn: "View invoice"\n'))
        self.assertEqual(3, invoice.count(centred))

    def test_invoice_other_scrolled_targets_clear_the_screen_edges(self):
        invoice = (ROOT / "frontend_mobile/.maestro/invoice-acceptance.yaml").read_text(encoding="utf-8")
        for target in (".*577.50.*", "Edit invoice", "Send email", "Share PDF"):
            with self.subTest(target=target):
                self.assertIn(
                    '- scrollUntilVisible:\n'
                    f'    element:\n      text: "{target}"\n'
                    '    direction: DOWN\n    timeout: 30000\n'
                    '    centerElement: true\n',
                    invoice,
                )
        # These are in the modal's top summary, above its long list of actions.
        for assertion in ('"Revision 2.*"', '"Sent"', '".*616.00.*"'):
            self.assertIn(f'- assertVisible: {assertion}', invoice)


    def test_ios_settles_device_authentication_enrollment_before_workspace(self):
        """The passcode-capable iOS fixture settles app enrollment before workspace input."""
        workflow = WORKFLOW.read_text(encoding="utf-8")
        ios = workflow.split("\n  ios-native:\n", 1)[1]
        require_ios_enrollment_sequence(workflow)
        title = re.escape("^Use device authentication for this account[?]$")
        self.assertRegex(
            ios,
            r'- tapOn: "Welcome back"\s*\n\s*- tapOn: "Sign in"\s*\n'
            r'\s*- extendedWaitUntil:\s*\n'
            rf'\s*visible: "{title}"\s*\n'
            r'\s*timeout: 30000\s*\n'
            r'\s*- tapOn: "\^Not now\$"\s*\n'
            r'\s*- extendedWaitUntil:\s*\n'
            rf'\s*notVisible: "{title}"\s*\n'
            r'\s*timeout: 30000\s*\n'
            r'\s*- extendedWaitUntil:\s*\n'
            r'\s*visible: "Switch workspace\. Current: Pharmacist"\s*\n\s*timeout: 30000\s*\n'
            r'\s*- tapOn: "Switch workspace\. Current: Pharmacist"',
        )
        # Guest AutoFillPasswords=0 is checked before the build. The app alert is
        # a separate choice and must not be bypassed by a background header.
        self.assertNotIn('Switch workspace. Current: Pharmacist|Not Now|Not now', ios)
        self.assertNotIn('text: "Not Now"', ios)

    def test_optional_enrollment_decline_does_not_satisfy_the_ios_gate(self):
        workflow = WORKFLOW.read_text(encoding="utf-8").replace(
            '          - tapOn: "^Not now$"\n',
            '          - tapOn:\n              text: "^Not now$"\n              optional: true\n', 1)
        with self.assertRaises(AssertionError):
            require_ios_enrollment_sequence(workflow)

    def test_missing_enrollment_appearance_or_dismissal_does_not_satisfy_the_ios_gate(self):
        workflow = WORKFLOW.read_text(encoding="utf-8")
        for predicate in ('visible', 'notVisible'):
            removed = f'          - extendedWaitUntil:\n              {predicate}: "^Use device authentication for this account[?]$"\n              timeout: 30000\n'
            with self.subTest(predicate=predicate), self.assertRaises(AssertionError):
                require_ios_enrollment_sequence(workflow.replace(removed, '', 1))

    def test_both_native_flows_open_the_real_admin_persona_picker(self):
        """After signing in as a pharmacist, admin is a persona option, not the landing screen."""
        workflow = WORKFLOW.read_text(encoding="utf-8")
        switcher = (ROOT / "frontend_mobile/components/shell/WorkspaceSwitch.tsx").read_text(encoding="utf-8")
        self.assertIn('accessibilityLabel={`${group.sheetTitle}. Current: ${group.label}`}', switcher)
        self.assertIn('accessibilityLabel={option.helper ? `${option.label}, ${option.helper}` : option.label}', switcher)
        # Two embedded Maestro journeys: Android and iOS. Both select the
        # specific pharmacy admin radio from the authenticated worker home.
        self.assertEqual(2, workflow.count('- tapOn: "Switch workspace. Current: Pharmacist"'))
        self.assertEqual(2, workflow.count('- tapOn: "Admin, Native Pharmacy A"'))
        self.assertEqual(2, workflow.count('- tapOn: "Native Pharmacy B"'))
        self.assertNotIn('- tapOn: "Admin"\n', workflow)
        self.assertNotIn('- assertVisible: "Welcome Native,"', workflow)
        self.assertNotIn('visible: "Welcome Native,"', workflow)
        self.assertNotIn('visible: "Admin workspace"', workflow)
        self.assertNotIn('Admin( workspace)?', workflow)
        self.assertNotIn('Pharmacist( workspace)?', workflow)
        self.assertEqual(2, workflow.count('visible: "Shift Centre"'))
        self.assertNotIn('visible: "Shift Center"', workflow)
        for job in (workflow.split("\n  ios-native:\n", 1)[0], workflow.split("\n  ios-native:\n", 1)[1]):
            for selector in (
                '- tapOn: "Switch workspace. Current: Pharmacist"',
                '- tapOn: "Admin, Native Pharmacy A"',
                '- tapOn: "Administering pharmacy. Current: Native Pharmacy A"',
                '- tapOn: "Native Pharmacy B"',
                'visible: "Administering pharmacy. Current: Native Pharmacy B"',
                '- tapOn: "Switch workspace. Current: Admin"',
                '- tapOn: "Pharmacist"',
                'visible: "Shift Centre"',
            ):
                self.assertIn(selector, job)
        self.assertIn("'shifts/index': 'Shift Centre'", (ROOT / 'frontend_mobile/app/admin/_layout.tsx').read_text(encoding='utf-8'))


class NativeRendererFlagObservationTests(unittest.TestCase):
    def test_mitigation_requires_the_actual_resolved_runtime_version(self):
        from native_acceptance_android_flags import verify_installed_version

        verify_installed_version({"version": "0.88.1"})
        for package in ({}, {"version": None}, {"version": "0.88.2"}, {"version": "0.88.1-canary"}):
            with self.subTest(package=package), self.assertRaises(ValueError):
                verify_installed_version(package)

    def test_observer_follows_standard_startup_without_changing_it(self):
        from native_acceptance_android_flags import observe_application

        source = "class MainApplication {\n  override fun onCreate() {\n    loadReactNative(this)\n    nextStep()\n  }\n}\n"
        observed = observe_application(source)
        observer = (
            '    android.util.Log.i("ChemistTaskerNativeFlags", '
            '"disableViewPreallocationAndroid=" + '
            'com.facebook.react.internal.featureflags.ReactNativeFeatureFlags.disableViewPreallocationAndroid())\n'
        )
        self.assertEqual(source, observed.replace(observer, "", 1))
        self.assertIn("    loadReactNative(this)\n" + observer + "    nextStep()", observed)
        self.assertNotIn("ReactNativeFeatureFlags.override", observed)
        self.assertNotIn("dangerously", observed)

    def test_observer_rejects_missing_or_ambiguous_startup(self):
        from native_acceptance_android_flags import observe_application

        for source in (
            "class MainApplication {}\n",
            "// loadReactNative(this)\n",
            "  loadReactNative(this)\n  loadReactNative(this)\n",
        ):
            with self.subTest(source=source), self.assertRaises(ValueError):
                observe_application(source)

    def test_observer_rejects_duplicate_instrumentation(self):
        from native_acceptance_android_flags import observe_application

        observed = observe_application("  loadReactNative(this)\n")
        with self.assertRaises(ValueError):
            observe_application(observed)

    def test_runtime_proof_accepts_actual_true_values_across_restarts(self):
        from native_acceptance_android_flags import verify_log

        verify_log("--------- beginning of main\ndisableViewPreallocationAndroid=true\n")
        verify_log("disableViewPreallocationAndroid=true\ndisableViewPreallocationAndroid=true\n")

    def test_runtime_proof_rejects_missing_false_or_mixed_values(self):
        from native_acceptance_android_flags import verify_log

        for log in (
            "",
            "disableViewPreallocationAndroid=unknown\n",
            "disableViewPreallocationAndroid=false\n",
            "disableViewPreallocationAndroid=true\ndisableViewPreallocationAndroid=false\n",
            "someOtherFlag=true\n",
        ):
            with self.subTest(log=log), self.assertRaises(ValueError):
                verify_log(log)

    def test_mitigation_is_version_scoped_and_builds_the_patched_provider(self):
        import json

        mobile = ROOT / "frontend_mobile"
        package = json.loads((mobile / "package.json").read_text(encoding="utf-8"))
        self.assertEqual("0.88.1", package["dependencies"]["react-native"])
        config = json.loads((mobile / "app.json").read_text(encoding="utf-8"))["expo"]
        plugins = [
            plugin[1] for plugin in config["plugins"]
            if isinstance(plugin, list) and plugin[0] == "expo-build-properties"
        ]
        self.assertEqual(1, len(plugins))
        self.assertIs(True, plugins[0]["android"]["buildReactNativeFromSource"])
        self.assertIsNot(False, config.get("newArchEnabled"))
        self.assertTrue((mobile / "patches/react-native+0.88.1.patch").is_file())

    def test_native_acceptance_requires_effective_runtime_proof(self):
        workflow = WORKFLOW.read_text(encoding="utf-8")
        android, ios = workflow.split("\n  ios-native:\n", 1)
        self.assertIn("python scripts/native_acceptance_android_flags.py prepare android/app/src/main", android)
        clear = android.index('adb -s "$ANDROID_SERIAL" logcat -c')
        capture = android.index('adb -s "$ANDROID_SERIAL" logcat -v raw')
        journey = android.index('maestro --device "$ANDROID_SERIAL" test /tmp/native-acceptance.yaml')
        self.assertLess(clear, capture)
        self.assertLess(capture, journey)
        self.assertIn("python frontend_mobile/scripts/native_acceptance_android_flags.py verify /tmp/android-native-flags.txt", android)
        self.assertIn("/tmp/android-native-flags.txt", android)
        # Diagnostics must not overwrite the retained startup observations with
        # the now-evicted tail of the ring buffer.
        diagnostics = android.split('      - name: Capture Android diagnostics\n', 1)[1]
        self.assertNotIn('> /tmp/android-native-flags.txt', diagnostics)
        self.assertIn('> /tmp/android-native-flags-tail.txt', diagnostics)
        self.assertNotIn("native_acceptance_android_flags", ios)


class AndroidFlagCaptureTests(unittest.TestCase):
    """Run the actual shell step with a logcat whose final buffer is empty."""

    def run_capture(self, *, mode="true", journey_status=0):
        workflow = WORKFLOW.read_text(encoding="utf-8")

        def shell_step(name):
            step = workflow.split(f"      - name: {name}\n", 1)[1]
            return textwrap.dedent(step.split("      - name:", 1)[0].split("        run: |\n", 1)[1])

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            binary = root / "bin"
            binary.mkdir()
            # The collector observes an actual simulated startup event. Its
            # dump mode deliberately contains none of that earlier evidence.
            adb = '''import os, pathlib, sys, time
root = pathlib.Path(os.environ["CT_CAPTURE_ROOT"])
args = sys.argv[1:]
if args in (["devices", "-l"], ["logcat", "-d"]) or "-d" in args:
    sys.exit(0)
assert args[:2] == ["-s", os.environ["ANDROID_SERIAL"]]
if args[2:] == ["logcat", "-c"]:
    (root / "cleared").touch()
    sys.exit(0)
assert args[2:] == ["logcat", "-v", "raw", "-s", "ChemistTaskerNativeFlags:I", "*:S"]
assert (root / "cleared").exists()
(root / "collector-pid").write_text(str(os.getpid()))
mode = os.environ["CT_CAPTURE_MODE"]
if mode == "exited":
    (root / "collector-exited").touch()
    sys.exit(17)
deadline = time.monotonic() + 4
while not (root / "app-started").exists():
    assert time.monotonic() < deadline
    time.sleep(0.005)
if mode != "missing":
    print("disableViewPreallocationAndroid=" + ("false" if mode == "false" else "true"), flush=True)
(root / "observed").touch()
while not (root / "invoice-started").exists():
    time.sleep(0.005)
if mode == "mixed":
    print("disableViewPreallocationAndroid=false", flush=True)
(root / "invoice-observed").touch()
while True:
    time.sleep(0.05)
'''
            maestro = '''import os, pathlib, sys, time
root = pathlib.Path(os.environ["CT_CAPTURE_ROOT"])
invoice = sys.argv[-1].endswith("invoice-acceptance.yaml")
(root / ("invoice-started" if invoice else "app-started")).touch()
deadline = time.monotonic() + 4
while not (root / ("invoice-observed" if invoice else "observed")).exists():
    if (root / "collector-exited").exists():
        break
    assert time.monotonic() < deadline
    time.sleep(0.005)
sys.exit(int(os.environ["CT_JOURNEY_STATUS"]))
'''
            for name, source in (("adb", adb), ("maestro", maestro)):
                path = binary / name
                path.write_text(f"#!{sys.executable}\n" + source)
                path.chmod(0o755)
            for name in ("curl", "python"):
                path = binary / name
                path.write_text("#!/bin/sh\nexit 0\n")
                path.chmod(0o755)
            # These common controls also run on macOS before native setup.
            # The outer subprocess deadline bounds our instant fake tools;
            # do not require Linux coreutils just to exercise diagnostics.
            timeout = binary / "timeout"
            timeout.write_text('#!/bin/sh\nshift\nexec "$@"\n')
            timeout.chmod(0o755)
            (root / "native-backend.log").write_text("retained-backend-diagnostics\n")
            (root / "android-emulator.log").write_text("retained-emulator-diagnostics\n")
            env = {**os.environ, "PATH": str(binary) + os.pathsep + os.environ["PATH"],
                   "NATIVE_SUITE": "full",  # These cases exercise the original log collector journey.
                   "CT_CAPTURE_ROOT": directory, "CT_CAPTURE_MODE": mode,
                   "CT_JOURNEY_STATUS": str(journey_status), "ANDROID_SERIAL": "emulator-test"}
            commands = shell_step("Run Android restart, persona, deep-link and camera smoke")
            result = subprocess.run(["bash", "-c", commands.replace("/tmp/", directory + "/")],
                                    cwd=ROOT, env=env, capture_output=True, text=True, timeout=10)
            pid_file = root / "collector-pid"
            self.assertTrue(pid_file.exists(), result.stderr)
            pid = int(pid_file.read_text())
            with self.assertRaises(ProcessLookupError, msg="Collector must be reaped on every exit"):
                os.kill(pid, 0)
            diagnostics = shell_step("Capture Android diagnostics")
            subprocess.run(["bash", "-c", diagnostics.replace("/tmp/", directory + "/")],
                           cwd=ROOT, env=env, capture_output=True, text=True, timeout=5, check=True)
            self.assertEqual("", (root / "android-native-flags-tail.txt").read_text())
            return result, (root / "android-native-flags.txt").read_text()

    def test_long_journey_retains_startup_evidence_after_buffer_eviction(self):
        from native_acceptance_android_flags import verify_log

        result, evidence = self.run_capture()
        self.assertEqual(0, result.returncode, result.stderr)
        verify_log(evidence)

    def test_missing_false_or_later_false_observations_still_fail_verification(self):
        from native_acceptance_android_flags import verify_log

        for mode in ("missing", "false", "mixed"):
            with self.subTest(mode=mode):
                result, evidence = self.run_capture(mode=mode)
                self.assertEqual(0, result.returncode, result.stderr)
                with self.assertRaises(ValueError):
                    verify_log(evidence)

    def test_journey_failure_preserves_status_diagnostics_and_cleanup(self):
        result, evidence = self.run_capture(journey_status=29)
        self.assertEqual(29, result.returncode)
        self.assertIn("retained-backend-diagnostics", result.stdout)
        self.assertIn("retained-emulator-diagnostics", result.stdout)
        self.assertIn("disableViewPreallocationAndroid=true", evidence)

    def test_disconnected_collector_cannot_silently_certify_partial_journey(self):
        result, evidence = self.run_capture(mode="exited")
        self.assertNotEqual(0, result.returncode)
        self.assertIn("retained-backend-diagnostics", result.stdout)
        self.assertEqual("", evidence)


if __name__ == "__main__":
    unittest.main()
