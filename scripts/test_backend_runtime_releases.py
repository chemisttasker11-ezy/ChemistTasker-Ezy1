"""Evidence collection must still work when the application cannot be installed."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import collect_backend_runtime_releases as releases


def artifact(filename="example-1.0-py3-none-any.whl", **changes):
    return {
        "filename": filename, "packagetype": "bdist_wheel", "yanked": False,
        "requires_python": ">=3.10", "upload_time_iso_8601": "2026-10-01T00:00:00Z",
        **changes,
    }


class RuntimeReleaseEvidenceTests(unittest.TestCase):
    def test_failed_application_install_still_verifies_requested_pins(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            requirements = root / "requirements.txt"
            requirements.write_text("example==1.0\n")
            directory = root / "evidence"
            metadata = {"info": {"version": "1.0", "requires_dist": ["dependency>=2"]},
                        "urls": [artifact()]}
            with patch.object(releases, "fetch_json", return_value=(metadata, "https://pypi.org/pypi/example/1.0/json")) as fetch:
                releases.main(directory, requirements)
            fetch.assert_called_once_with("example", "1.0")
            report = json.loads((directory / "release-metadata.json").read_text())
            self.assertEqual(report["selection_source"], "requested_pins")
            self.assertFalse(report["audit_available"])
            self.assertEqual(report["packages"][0]["selected_release"]["requires_dist"], ["dependency>=2"])
            self.assertNotIn("installed", report["packages"][0])

    def test_yanked_selected_pin_does_not_pass_because_newer_release_exists(self):
        metadata = {"info": {"version": "1.0"}, "urls": [artifact(yanked=True)]}
        with patch.object(releases, "fetch_json", return_value=(metadata, "https://pypi.org/pypi/example/1.0/json")):
            result = releases.collect({"name": "example", "version": "1.0", "vulns": []})
        self.assertIn("No non-yanked compatible artifact", result["metadata_error"])

    def test_artifact_selection_checks_python_platform_and_yank_status(self):
        compatible = artifact()
        foreign = artifact("example-1.0-cp27-cp27m-win32.whl")
        too_new = artifact(requires_python=">=99")
        source = artifact("example-1.0.tar.gz", packagetype="sdist")
        self.assertEqual(releases.compatible_artifacts([
            compatible, foreign, too_new, artifact(yanked=True), source,
        ]), [compatible, source])

    def test_unpinned_input_is_not_presented_as_reproducible_release_evidence(self):
        with tempfile.TemporaryDirectory() as temporary:
            requirements = Path(temporary) / "requirements.txt"
            requirements.write_text("example>=1.0\n")
            with self.assertRaisesRegex(ValueError, "Expected one exact runtime pin"):
                releases.pinned_requirements(requirements)

    def test_missing_pin_metadata_fails_the_evidence_gate(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            requirements = root / "requirements.txt"
            requirements.write_text("example==1.0\n")
            with patch.object(releases, "fetch_json", side_effect=OSError("registry unavailable")):
                with self.assertRaisesRegex(SystemExit, "could not be verified"):
                    releases.main(root / "evidence", requirements)
            report = json.loads((root / "evidence/release-metadata.json").read_text())
            self.assertIn("registry unavailable", report["packages"][0]["metadata_error"])


if __name__ == "__main__":
    unittest.main()
