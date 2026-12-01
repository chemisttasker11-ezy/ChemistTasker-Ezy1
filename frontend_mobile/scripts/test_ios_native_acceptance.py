"""Execute the iOS phase runner at its process boundary; no device pass is claimed.

PyYAML is installed from backend/requirements.txt before this suite runs in CI.
The earlier common/native selector controls remain standard-library-only.
"""

import copy
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import textwrap
import unittest

import yaml

from run_ios_native_acceptance import ALLOW, CAMERA_SCROLL, DENY, PERSONA_SETTLE, FlowShapeError, read_flow, split_journey


ROOT = Path(__file__).resolve().parents[2]
RUNNER = ROOT / "frontend_mobile/scripts/run_ios_native_acceptance.py"
WORKFLOW = ROOT / ".github/workflows/native_mobile_acceptance.yml"
FLOW = ROOT / "frontend_mobile/.maestro/package-c-acceptance.yaml"
DEVICE = "12345678-1234-1234-1234-123456789abc"
EXPECTED = ["help", "common-c-dispute", "privacy-revoke", "calendar-denied",
            "privacy-grant", "calendar-regranted-c-restored"]


def source_common():
    ios = WORKFLOW.read_text().split("\n  ios-native:\n", 1)[1]
    heredoc = ios.split("cat > /tmp/native-acceptance.yaml <<'YAML'\n", 1)[1].split("          YAML\n", 1)[0]
    return textwrap.dedent(heredoc)


def write_flow(path, commands, config=None):
    path.write_text(yaml.safe_dump_all([config or {"appId": "com.chemisttasker.app"}, commands], sort_keys=False))


class IOSNativePhaseTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.directory = Path(self.temporary.name)
        self.common = self.directory / "native-acceptance.yaml"
        self.package_c = self.directory / "package-c-acceptance.yaml"
        self.output = self.directory / "observations"
        self.package_c.write_text(FLOW.read_text())
        self.common.write_text(source_common().replace("/tmp/package-c-acceptance.yaml", str(self.package_c)))

    def test_all_real_commands_reconstruct_exactly_across_both_boundaries(self):
        phases = split_journey(self.common, self.package_c)
        expected = read_flow(self.common)[:-1] + read_flow(self.package_c)
        self.assertEqual(phases[0] + [DENY] + phases[1] + [ALLOW] + phases[2], expected)
        # Compare the entire command tree, including nested platform branches,
        # secure-input observations, all three enrollment sequences and timeouts.
        self.assertEqual(json.dumps(phases[0] + [DENY] + phases[1] + [ALLOW] + phases[2], sort_keys=True),
                         json.dumps(expected, sort_keys=True))
        self.assertEqual(phases[1][0], {"openLink": "frontendmobile://personal-calendar"})
        self.assertNotIn("launchApp", json.dumps(phases[1:]))
        self.assertIn({"assertVisible": {"id": "personal-calendar-save", "enabled": False}}, phases[1])
        self.assertIn({"assertVisible": {"id": "personal-calendar-save", "enabled": True}}, phases[2])

    def test_persona_visual_wait_rejects_missing_altered_or_extra_options(self):
        original = read_flow(self.common)
        index = original.index(PERSONA_SETTLE)
        for value in (None, {}, {"timeout": 0}, {"timeout": -1}, {"timeout": 5001},
                      {"timeout": 60000}, {"timeout": "5000"}, {"timeout": 5000.0},
                      {"timeout": 5000, "optional": True},
                      {"timeout": 5000, "commands": ["clearState"]}):
            with self.subTest(value=value):
                changed = copy.deepcopy(original)
                changed[index] = {"waitForAnimationToEnd": value}
                write_flow(self.common, changed)
                with self.assertRaises(FlowShapeError):
                    split_journey(self.common, self.package_c)

    def test_persona_visual_wait_rejects_replay_nesting_and_changed_scope(self):
        original = read_flow(self.common)
        index = original.index(PERSONA_SETTLE)
        duplicated = copy.deepcopy(original)
        duplicated.insert(index, copy.deepcopy(PERSONA_SETTLE))
        moved = copy.deepcopy(original)
        moved.insert(index - 1, moved.pop(index))
        nested = copy.deepcopy(original)
        nested[index] = {"runFlow": {"when": {"platform": "iOS"}, "commands": [PERSONA_SETTLE]}}
        altered_assertion = copy.deepcopy(original)
        altered_assertion[index + 2]["extendedWaitUntil"]["visible"] = "Admin|Pharmacist"
        for changed in (duplicated, moved, nested, altered_assertion):
            with self.subTest(changed=changed[index]):
                write_flow(self.common, changed)
                with self.assertRaises(FlowShapeError):
                    split_journey(self.common, self.package_c)
        write_flow(self.common, original)
        write_flow(self.package_c, read_flow(self.package_c) + [PERSONA_SETTLE])
        with self.assertRaises(FlowShapeError):
            split_journey(self.common, self.package_c)

    def test_camera_instruction_scroll_requires_exact_selector_and_options(self):
        original = read_flow(self.common)
        index = original.index(CAMERA_SCROLL)
        values = [None, {}]
        for key, value in (("element", {"text": ".*kiosk.*"}),
                           ("element", {"text": "^Centre the kiosk QR inside the frame$", "optional": True}),
                           ("direction", "UP"), ("timeout", 0), ("timeout", 60000),
                           ("timeout", "30000"), ("timeout", 30000.0),
                           ("centerElement", False), ("centerElement", 1),
                           ("optional", True), ("commands", ["clearState"])):
            changed = copy.deepcopy(CAMERA_SCROLL["scrollUntilVisible"])
            changed[key] = value
            values.append(changed)
        for value in values:
            with self.subTest(value=value):
                changed = copy.deepcopy(original)
                changed[index] = {"scrollUntilVisible": value}
                write_flow(self.common, changed)
                with self.assertRaises(FlowShapeError):
                    split_journey(self.common, self.package_c)

    def test_camera_instruction_scroll_rejects_removal_replay_nesting_or_c_scope(self):
        original = read_flow(self.common)
        index = original.index(CAMERA_SCROLL)
        missing = copy.deepcopy(original)
        missing.pop(index)
        duplicated = copy.deepcopy(original)
        duplicated.insert(index, copy.deepcopy(CAMERA_SCROLL))
        moved = copy.deepcopy(original)
        moved.insert(index - 1, moved.pop(index))
        nested = copy.deepcopy(original)
        nested[index] = {"runFlow": {"when": {"platform": "iOS"}, "commands": [CAMERA_SCROLL]}}
        nested_duplicate = copy.deepcopy(original)
        nested_duplicate.insert(index, {"runFlow": {
            "when": {"platform": "iOS"}, "commands": [CAMERA_SCROLL]}})
        for changed in (missing, duplicated, moved, nested, nested_duplicate):
            with self.subTest(changed=changed[index]):
                write_flow(self.common, changed)
                with self.assertRaises(FlowShapeError):
                    split_journey(self.common, self.package_c)
        write_flow(self.common, original)
        write_flow(self.package_c, read_flow(self.package_c) + [CAMERA_SCROLL])
        with self.assertRaises(FlowShapeError):
            split_journey(self.common, self.package_c)

    def test_camera_instruction_scroll_retains_original_tap_and_required_assertion(self):
        original = read_flow(self.common)
        index = original.index(CAMERA_SCROLL)
        wrong_tap = copy.deepcopy(original)
        wrong_tap[index - 1] = {"tapOn": "Cancel scanner"}
        broad_assertion = copy.deepcopy(original)
        broad_assertion[index + 1]["extendedWaitUntil"]["visible"] = ".*QR.*"
        long_assertion = copy.deepcopy(original)
        long_assertion[index + 1]["extendedWaitUntil"]["timeout"] = 60000
        optional_assertion = copy.deepcopy(original)
        optional_assertion[index + 1]["extendedWaitUntil"]["optional"] = True
        extra_action = copy.deepcopy(original)
        extra_action.insert(index + 2, {"tapOn": "Cancel scanner"})
        for changed in (wrong_tap, broad_assertion, long_assertion, optional_assertion, extra_action):
            with self.subTest(changed=changed[index - 1:index + 3]):
                write_flow(self.common, changed)
                with self.assertRaises(FlowShapeError):
                    split_journey(self.common, self.package_c)

    def test_header_or_common_subflow_drift_is_rejected(self):
        commands = read_flow(self.common)
        variants = [commands[:-1], commands + [{"assertVisible": "extra"}],
                    [{"runFlow": str(self.package_c)}] + commands,
                    commands[:-1] + [{"runFlow": {"file": str(self.package_c), "optional": True}}]]
        for changed in variants:
            with self.subTest(changed=changed[-1]):
                write_flow(self.common, changed)
                with self.assertRaises(FlowShapeError):
                    split_journey(self.common, self.package_c)
        write_flow(self.common, commands, {"appId": "com.chemisttasker.app", "onFlowStart": []})
        with self.assertRaises(FlowShapeError):
            split_journey(self.common, self.package_c)

    def test_missing_extra_reordered_optional_or_nested_permission_changes_fail_closed(self):
        original = read_flow(self.package_c)
        deny = original.index(DENY)
        allow = original.index(ALLOW)
        variants = []
        for replacement in (ALLOW, {"setPermissions": {"permissions": {"calendar": "deny"}, "optional": True}},
                            {"setPermissions": {"permissions": {"all": "deny"}}},
                            {"runFlow": {"when": {"platform": "iOS"}, "commands": [DENY]}}):
            changed = copy.deepcopy(original)
            changed[deny] = replacement
            variants.append(changed)
        variants.extend([original[:deny] + original[deny + 1:], original + [DENY], original + ["setPermissions"],
                         original[:allow] + original[allow + 1:]])
        for changed in variants:
            with self.subTest(boundaries=[x for x in changed if "setPermissions" in x]):
                write_flow(self.package_c, changed)
                with self.assertRaises(FlowShapeError):
                    split_journey(self.common, self.package_c)

    def test_reset_script_or_relaunch_cannot_be_injected_into_c(self):
        original = read_flow(self.package_c)
        for command in ("launchApp", "clearState", "clearKeychain", {"runScript": "fake.js"},
                        {"evalScript": "output.granted=true"},
                        {"runFlow": {"when": {"platform": "iOS"}, "commands": ["launchApp"]}},
                        {"repeat": {"times": 1, "commands": ["launchApp"]}},
                        {"retry": {"maxRetries": 1, "commands": [DENY]}},
                        {"repeat": {"times": 1, "commands": [{"runScript": "fake.js"}]}}):
            with self.subTest(command=command):
                write_flow(self.package_c, original + [command])
                with self.assertRaises(FlowShapeError):
                    split_journey(self.common, self.package_c)

    def test_duplicate_yaml_keys_cannot_silently_weaken_a_required_observation(self):
        self.package_c.write_text(FLOW.read_text().replace("    enabled: false", "    enabled: false\n    enabled: true", 1))
        with self.assertRaises(FlowShapeError):
            split_journey(self.common, self.package_c)

    def execute(self, *, failed="", service_line="    calendar - Allow access to calendar.", device=DEVICE,
                missing_executable=None):
        binaries = self.directory / "bin"
        binaries.mkdir(exist_ok=True)
        trace = self.directory / "processes.jsonl"
        trace.unlink(missing_ok=True)
        shim = f"#!{sys.executable}\n" + '''
import json, os
from pathlib import Path
import sys
args = sys.argv[1:]
if Path(sys.argv[0]).name == 'maestro':
    key = Path(args[-1]).stem
else:
    key = 'help' if args == ['simctl', 'help', 'privacy'] else 'privacy-' + args[3]
with Path(os.environ['CT_TRACE']).open('a') as stream:
    stream.write(json.dumps({'key': key, 'args': args}) + '\\n')
if os.environ.get('CT_FAIL') == key:
    print('Deliberate process-boundary failure', flush=True)
    sys.exit(37)
if key == 'help':
    print('Usage: simctl privacy <device> <action> <service> [<bundle identifier>]')
    print(os.environ['CT_SERVICE_LINE'])
'''
        for name in ("xcrun", "maestro"):
            if name == missing_executable:
                continue
            path = binaries / name
            path.write_text(shim)
            path.chmod(0o755)
        env = {**os.environ, "PATH": str(binaries),
               "CT_TRACE": str(trace), "CT_FAIL": failed,
               "CT_SERVICE_LINE": service_line}
        result = subprocess.run([sys.executable, str(RUNNER), device, str(self.common),
                                 str(self.package_c), str(self.output)], env=env,
                                capture_output=True, text=True, timeout=15)
        calls = [json.loads(line) for line in trace.read_text().splitlines()] if trace.exists() else []
        return result, calls

    def test_process_order_uses_exact_device_checked_os_commands_and_unchanged_yaml(self):
        result, calls = self.execute()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual([call["key"] for call in calls], EXPECTED)
        self.assertEqual(calls[2]["args"], ["simctl", "privacy", DEVICE, "revoke", "calendar", "com.chemisttasker.app"])
        self.assertEqual(calls[4]["args"], ["simctl", "privacy", DEVICE, "grant", "calendar", "com.chemisttasker.app"])
        emitted = [read_flow(self.output / f"{name}.yaml") for name in (EXPECTED[1], EXPECTED[3], EXPECTED[5])]
        self.assertEqual(emitted, split_journey(self.common, self.package_c))
        self.assertIn("IOS_NATIVE_CALENDAR_DENIED_OBSERVED=PASS", result.stdout)
        self.assertIn("IOS_NATIVE_CALENDAR_REGRANTED_C_JOURNEY=PASS", result.stdout)
        self.assertIn("calendar -", (self.output / "simctl-privacy-help.txt").read_text())
        receipts = [json.loads(line) for line in (self.output / "transitions.jsonl").read_text().splitlines()]
        self.assertEqual([entry["status"] for entry in receipts], ["started", "completed"] * 6)
        self.assertTrue(all(entry["returncode"] == 0 for entry in receipts if entry["status"] == "completed"))

    def test_any_failed_process_stops_before_later_phase_or_permission_change(self):
        for index, failed in enumerate(EXPECTED):
            with self.subTest(failed=failed):
                self.output = self.directory / f"failure-{index}"
                result, calls = self.execute(failed=failed)
                self.assertEqual(result.returncode, 37, result.stdout + result.stderr)
                self.assertEqual([call["key"] for call in calls], EXPECTED[:index + 1])
                self.assertNotIn("IOS_NATIVE_CALENDAR_REGRANTED_C_JOURNEY=PASS", result.stdout)
                if index <= 3:
                    self.assertNotIn("IOS_NATIVE_CALENDAR_DENIED_OBSERVED=PASS", result.stdout)
                receipts = [json.loads(line) for line in (self.output / "transitions.jsonl").read_text().splitlines()]
                self.assertEqual(receipts[-1]["status"], "failed")
                self.assertEqual(receipts[-1]["returncode"], 37)

    def test_unadvertised_or_lookalike_service_fails_before_installed_journey(self):
        for index, line in enumerate(("    contacts - Allow access to contacts.",
                                      "    calendar-write-only - Allow adding events.",
                                      "    calendar-full - Allow calendar access.")):
            with self.subTest(line=line):
                self.output = self.directory / f"unsupported-{index}"
                result, calls = self.execute(service_line=line)
                self.assertEqual(result.returncode, 1)
                self.assertEqual([call["key"] for call in calls], ["help"])
                self.assertNotIn("=PASS", result.stdout)

    def test_exact_calendar_service_does_not_depend_on_help_typography(self):
        for index, line in enumerate(("    calendar    Allow access to calendar.", "    calendar")):
            with self.subTest(line=line):
                self.output = self.directory / f"format-{index}"
                result, calls = self.execute(service_line=line)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                self.assertEqual([call["key"] for call in calls], EXPECTED)

    def test_missing_executable_records_failure_and_cannot_continue(self):
        result, calls = self.execute(missing_executable="maestro")
        self.assertEqual(result.returncode, 1)
        self.assertEqual([call["key"] for call in calls], ["help"])
        self.assertNotIn("=PASS", result.stdout)
        receipts = [json.loads(line) for line in (self.output / "transitions.jsonl").read_text().splitlines()]
        self.assertEqual(receipts[-1]["status"], "failed")
        self.assertEqual(receipts[-1]["error_type"], "FileNotFoundError")

    def test_ambiguous_device_or_malformed_flow_runs_no_native_command(self):
        result, calls = self.execute(device="booted")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(calls, [])
        self.package_c.write_text(FLOW.read_text().replace("calendar: deny", "calendar: allow", 1))
        result, calls = self.execute()
        self.assertEqual(result.returncode, 1)
        self.assertEqual(calls, [])
        self.assertFalse(self.output.exists())


if __name__ == "__main__":
    unittest.main()
