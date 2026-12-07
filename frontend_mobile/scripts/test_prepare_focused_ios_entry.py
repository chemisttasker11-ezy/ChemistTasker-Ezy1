from pathlib import Path
from tempfile import TemporaryDirectory
import textwrap
import unittest

from prepare_focused_ios_entry import CAMERA, PROMPT, PROMPT_WAIT, prepare
from run_ios_native_acceptance import FlowShapeError, read_flow

ROOT = Path(__file__).resolve().parents[2]


class FocusedIosEntryTests(unittest.TestCase):
    def actual_entry(self):
        workflow = (ROOT / ".github/workflows/native_mobile_acceptance.yml").read_text()
        ios = workflow.split("\n  ios-native:\n", 1)[1]
        start = "          cat > /tmp/native-acceptance.yaml <<'YAML'\n"
        raw = ios.split(start, 1)[1].split("\n          YAML\n", 1)[0]
        return textwrap.dedent(raw) + "\n"

    def test_exact_workflow_preserves_every_entry_action_and_requires_camera_prompt(self):
        with TemporaryDirectory() as tmp:
            common = Path(tmp) / "common.yaml"
            focused = Path(tmp) / "focused.yaml"
            common.write_text(self.actual_entry())
            prepare(common, focused)
            self.assertNotRegex(focused.read_text(), r"[&*]id[0-9]+")
            actual = read_flow(focused)
            self.assertEqual(read_flow(common)[:-5], actual[:-5])
        self.assertEqual(actual[-4], {"extendedWaitUntil": {"visible": CAMERA, "timeout": 30000}})
        self.assertEqual(actual[-3], {"tapOn": CAMERA})
        self.assertEqual(actual[-1], PROMPT_WAIT)
        self.assertNotIn("package-c", str(actual))
        for command, expect in ((actual[-5], CAMERA), (actual[-2], PROMPT)):
            seek = command["runFlow"]["commands"][0]["scrollUntilVisible"]
            self.assertEqual(seek["element"], expect)
            self.assertEqual(seek["visibilityPercentage"], 100)
            self.assertFalse(seek["centerElement"])
            self.assertEqual(seek["timeout"], 30000)

    def test_changed_camera_or_package_c_boundary_fails_closed(self):
        for old, new in (("tapOn: \"Open camera\"", "tapOn: \"Other button\""),
                         ("/tmp/package-c-acceptance.yaml", "/tmp/unreviewed.yaml")):
            with self.subTest(old=old), TemporaryDirectory() as tmp:
                common = Path(tmp) / "common.yaml"
                output = Path(tmp) / "focused.yaml"
                common.write_text(self.actual_entry().replace(old, new))
                with self.assertRaises(FlowShapeError):
                    prepare(common, output)
                self.assertFalse(output.exists())
