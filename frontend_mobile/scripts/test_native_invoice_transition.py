"""Exercise the real CI shell phases with inert process stand-ins.

The installed XCTest remains the authority for OS UI behavior. These controls
ensure a failed PDF proof, saved-data check, or dismissal cannot start GPS/QR.
"""

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import textwrap
import unittest


ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github/workflows/native_mobile_acceptance.yml"
PHASES = (
    "Verify revision-2 PDF in actual iOS system share sheet",
    "Dismiss verified iOS PDF sheet before the next journey",
    "Verify optional location and profile networking in the installed app",
)
PROOF = "NativeShareAcceptance/NativeShareAcceptance/testRevisionTwoPDFIsPresentedInSystemShareSheet"
DISMISS = "NativeShareAcceptance/NativeShareDismissal/testDismissesPreviouslyVerifiedRevisionTwoShareSheet"


class NativeInvoiceTransitionTests(unittest.TestCase):
    def run_phases(self, fail_stage="", platform="ios"):
        workflow = WORKFLOW.read_text()
        if platform == "ios":
            positions = [workflow.index("      - name: " + phase + "\n") for phase in PHASES]
            self.assertEqual(positions, sorted(positions))
            bodies = []
            for phase in PHASES:
                step = workflow.split("      - name: " + phase + "\n", 1)[1].split("\n      - ", 1)[0]
                self.assertNotIn("        if:", step, "A proof failure must prevent the next phase.")
                bodies.append(textwrap.dedent(step.split("        run: |\n", 1)[1]))
        else:
            android = workflow.split("\n  ios-native:\n", 1)[0]
            start = android.index('          python frontend_mobile/scripts/native_android_invoice_transport.py "$ANDROID_SERIAL"\n')
            end = android.index('          # A disconnected collector', start)
            bodies = ["set -euo pipefail\n" + textwrap.dedent(android[start:end])]
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            binary = root / "bin"
            binary.mkdir()
            stub = f"#!{sys.executable}\n" + textwrap.dedent("""\
                import json, os, pathlib, sys
                command = pathlib.Path(sys.argv[0]).name
                args = sys.argv[1:]
                if command == 'xcodebuild':
                    selected = [a for a in args if a.startswith('-only-testing:')]
                    assert len(selected) == 1, 'Select one existing proof or one later dismissal.'
                    stage = 'dismiss' if '/NativeShareDismissal/' in selected[0] else 'proof'
                elif command == 'maestro':
                    stage = next(stage for filename, stage in (
                        ('invoice-acceptance.yaml', 'proof'),
                        ('native-invoice-return-android.yaml', 'dismiss'),
                        ('native-location-attendance.yaml', 'gps_ui'),
                        ('native-profile-qr-acceptance.yaml', 'qr_ui'),
                    ) if args[-1].endswith(filename))
                elif command == 'python' and args[0].endswith('native_android_invoice_transport.py'):
                    stage = 'transport'
                else:
                    stage = next(name for needle, name in (
                        ('verify_invoice_work', 'invoice'),
                        ('seed_native_location', 'gps_seed'),
                        ('verify_native_location', 'gps_verify'),
                        ('seed_native_profile_qr', 'qr_seed'),
                        ('verify_native_profile_qr', 'qr_verify'),
                    ) if needle in args[-1])
                with open(os.environ['CT_TRANSITION_EVENTS'], 'a') as events:
                    events.write(json.dumps({'stage': stage, 'args': args}) + '\\n')
                sys.exit(17 if stage == os.environ['CT_TRANSITION_FAIL'] else 0)
                """)
            for name in ("xcodebuild", "python", "maestro"):
                path = binary / name
                path.write_text(stub)
                path.chmod(0o755)
            events_path = root / "events.jsonl"
            commands = "\n".join(bodies)
            for name in ("native-share-test.log", "native-share-dismissal.log"):
                commands = commands.replace("/tmp/" + name, str(root / name))
            result = subprocess.run(
                ["bash", "-c", commands], capture_output=True, text=True, timeout=5,
                env={**os.environ, "PATH": str(binary) + os.pathsep + os.environ["PATH"],
                     "SIM_UDID": "6F076DFB-80FD-49B9-9B76-5B3E028B2E1E",
                     "ANDROID_SERIAL": "emulator-5554",
                     "CT_TRANSITION_EVENTS": str(events_path), "CT_TRANSITION_FAIL": fail_stage},
            )
            events = [json.loads(line) for line in events_path.read_text().splitlines()]
            return result, events

    def test_original_pdf_and_saved_data_proof_precede_separate_dismissal_and_new_journeys(self):
        result, events = self.run_phases()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual([event["stage"] for event in events], [
            "proof", "invoice", "dismiss", "gps_seed", "gps_ui", "gps_verify",
            "qr_seed", "qr_ui", "qr_verify",
        ])
        self.assertIn("-only-testing:" + PROOF, events[0]["args"])
        self.assertIn("-only-testing:" + DISMISS, events[2]["args"])
        self.assertIn("/tmp/native-share-acceptance.xcresult", events[0]["args"])
        self.assertIn("/tmp/native-share-dismissal.xcresult", events[2]["args"])
        for event in (events[0], events[2]):
            self.assertIn("platform=iOS Simulator,id=6F076DFB-80FD-49B9-9B76-5B3E028B2E1E", event["args"])

    def test_each_failed_gate_blocks_dismissal_or_following_journeys(self):
        for stage, expected in (
            ("proof", ["proof"]),
            ("invoice", ["proof", "invoice"]),
            ("dismiss", ["proof", "invoice", "dismiss"]),
        ):
            with self.subTest(stage=stage):
                result, events = self.run_phases(stage)
                self.assertEqual(result.returncode, 17, result.stderr)
                self.assertEqual([event["stage"] for event in events], expected)

    def test_android_original_proof_and_db_check_precede_real_ui_return_and_new_journeys(self):
        result, events = self.run_phases(platform="android")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual([event["stage"] for event in events], [
            "transport", "proof", "invoice", "dismiss", "gps_seed", "gps_ui", "gps_verify",
            "qr_seed", "qr_ui", "qr_verify",
        ])
        self.assertEqual(events[1]["args"], ["--device", "emulator-5554", "test", "/tmp/invoice-acceptance.yaml"])
        self.assertEqual(events[3]["args"], [
            "--device", "emulator-5554", "test", "frontend_mobile/.maestro/native-invoice-return-android.yaml",
        ])

    def test_android_failed_proof_db_or_return_blocks_following_journeys(self):
        for stage, expected in (
            ("transport", ["transport"]),
            ("proof", ["transport", "proof"]),
            ("invoice", ["transport", "proof", "invoice"]),
            ("dismiss", ["transport", "proof", "invoice", "dismiss"]),
        ):
            with self.subTest(stage=stage):
                result, events = self.run_phases(stage, platform="android")
                self.assertEqual(result.returncode, 17, result.stderr)
                self.assertEqual([event["stage"] for event in events], expected)


if __name__ == "__main__":
    unittest.main()
