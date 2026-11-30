"""Contract checks for the hermetic Android/iOS Maestro acceptance flow.

These check that CI drives the actual login field and uses the Swift compiler
supported by the pinned Expo SDK. They do not replace installed-device tests.
"""

from pathlib import Path
import os
import re
import subprocess
import tempfile
import textwrap
import unittest


ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github" / "workflows" / "native_mobile_acceptance.yml"
LOGIN = ROOT / "frontend_mobile" / "app" / "login.tsx"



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
            # simctl resolves a bare name in the guest PATH; an absolute path
            # addresses the host filesystem. The latter crashed with dyld 134 in
            # hosted job 141834469608 before it could run any Maestro journey.
            shim = '''
xcrun() {
  test "$1" = simctl && test "$2" = spawn && test "$3" = "$SIM_UDID" || return 2
  test "$4" = defaults || return 134
  test "$6" = com.apple.WebUI && test "$7" = AutoFillPasswords || return 2
  if test "$5" = write; then
    test "$8" = '<integer>0</integer>' || return 2
    return "$CT_WRITE_STATUS"
  fi
  test "$5" = read || return 2
  printf '%s\\n' "$CT_READ_VALUE"
  return "$CT_READ_STATUS"
}
'''
            env = {**os.environ, "SIM_UDID": simulator or "12345678-1234-1234-1234-123456789abc",
                   "CT_READ_VALUE": read_value, "CT_WRITE_STATUS": str(write_status),
                   "CT_READ_STATUS": str(read_status)}
            result = subprocess.run(["bash", "-c", shim + commands], env=env,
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

    def test_preference_command_failures_propagate(self):
        for settings in ({"write_status": 17}, {"read_status": 17}):
            with self.subTest(settings=settings):
                result, evidence = self.run_preferences(**settings)
                self.assertEqual(result.returncode, 17)
                self.assertIsNone(evidence)

    def test_ambiguous_simulator_is_rejected(self):
        result, evidence = self.run_preferences(simulator="booted")
        self.assertEqual(result.returncode, 2)
        self.assertIsNone(evidence)


class NativeAcceptanceConfigurationTests(unittest.TestCase):
    def test_both_native_flows_target_actual_email_field(self):
        login = LOGIN.read_text(encoding="utf-8")
        workflow = WORKFLOW.read_text(encoding="utf-8")
        field = re.search(r'<TextField\s+label="([^"]+)"', login)
        self.assertIsNotNone(field, "Login screen email TextField label is missing")
        email_label = field.group(1)
        # A changed UI label must update both embedded Maestro flows, not just one.
        selectors = re.findall(r'^\s*- tapOn: "([^"]+)"\s*$', workflow, re.MULTILINE)
        self.assertEqual(2, selectors.count(email_label), "Android and iOS must tap the actual email label")
        self.assertNotIn("Work email", selectors)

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

    def test_invoice_edits_center_the_quantity_and_assert_its_value(self):
        invoice = (ROOT / "frontend_mobile/.maestro/invoice-acceptance.yaml").read_text(encoding="utf-8")
        for value in ("7.5", "8"):
            with self.subTest(value=value):
                self.assertIn(
                    '- scrollUntilVisible:\n'
                    '    element:\n      id: "invoice-quantity-1"\n'
                    '    direction: DOWN\n    timeout: 30000\n'
                    '    centerElement: true\n'
                    '- tapOn:\n    id: "invoice-quantity-1"\n'
                    '- eraseText: 20\n'
                    f'- inputText: "{value}"\n'
                    '- assertVisible:\n    id: "invoice-quantity-1"\n'
                    f'    text: "{value.replace(".", "[.]")}"',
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
        self.assertIn(
            'adb logcat -c\n          maestro --device "$ANDROID_SERIAL" test /tmp/native-acceptance.yaml',
            android,
        )
        self.assertIn("python frontend_mobile/scripts/native_acceptance_android_flags.py verify /tmp/android-native-flags.txt", android)
        self.assertIn("/tmp/android-native-flags.txt", android)
        self.assertNotIn("native_acceptance_android_flags", ios)


if __name__ == "__main__":
    unittest.main()
