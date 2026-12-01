"""Fail-closed source/package controls for the temporary iOS driver repair.

These execute archive extraction and JAR replacement on Linux/macOS. The
separate installed Safari control, not these tests, proves real XCTest behavior.
"""

import hashlib
import io
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import prepare_ios_maestro_driver as driver


ROOT = Path(__file__).resolve().parents[2]


class DriverPackageTests(unittest.TestCase):
    def make_source(self, root, source=None, extra=None):
        source = source or "// fixture before\n" + driver.OLD_GATE + "// fixture after\n"
        archive = root / "source.tar.gz"
        with tarfile.open(archive, "w:gz") as bundle:
            content = source.encode()
            member = tarfile.TarInfo(driver.SOURCE_PREFIX + driver.HANDLER_PATH)
            member.size = len(content)
            bundle.addfile(member, io.BytesIO(content))
            if extra:
                bundle.addfile(extra)
        return archive, source

    def extract_fixture(self, archive, destination, source):
        with patch.object(driver, "ARCHIVE_SHA256", driver.sha256(archive)), \
                patch.object(driver, "HANDLER_SHA256", hashlib.sha256(source.encode()).hexdigest()):
            return driver.extract_and_patch(archive, destination)

    def test_patch_preserves_all_other_source_and_samples_one_state_for_both_guards(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            archive, source = self.make_source(root)
            result = self.extract_fixture(archive, root / "output", source)
            patched = (root / "output" / driver.HANDLER_PATH).read_text()
            self.assertEqual(patched.replace(driver.NEW_GATE, driver.OLD_GATE), source)
            self.assertEqual(patched.count("safariWebService.state"), 1)
            self.assertIn("let safariState = safariWebService.state", patched)
            self.assertIn("guard safariState == .runningForeground || safariIsActive else {", patched)
            self.assertIn("let isRunning = safariState == .runningForeground || safariState == .runningBackground", patched)
            self.assertLess(patched.index("guard safariState"), patched.index("let isRunning"))
            self.assertIn('($0["bundleId"] as? String) == "com.apple.SafariViewService"', patched)
            self.assertEqual(result["patched_handler_sha256"], driver.sha256(root / "output" / driver.HANDLER_PATH))

    def test_wrong_archive_is_rejected_before_extraction(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            archive, _ = self.make_source(root)
            with self.assertRaisesRegex(ValueError, "archive checksum changed"):
                driver.extract_and_patch(archive, root / "output")
            self.assertFalse((root / "output").exists())

    def test_changed_handler_and_duplicate_gate_are_rejected(self):
        for changed_hash in (True, False):
            with self.subTest(changed_hash=changed_hash), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                archive, source = self.make_source(root, driver.OLD_GATE * 2)
                with patch.object(driver, "ARCHIVE_SHA256", driver.sha256(archive)):
                    if changed_hash:
                        with self.assertRaisesRegex(ValueError, "hierarchy source changed"):
                            driver.extract_and_patch(archive, root / "output")
                    else:
                        with self.assertRaisesRegex(ValueError, "not found once"):
                            self.extract_fixture(archive, root / "output", source)

    def test_archive_traversal_and_link_are_rejected(self):
        for name, symlink in (("../escape", False), ("linked", True)):
            with self.subTest(name=name), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                extra = tarfile.TarInfo(driver.SOURCE_PREFIX + name)
                if symlink:
                    extra.type = tarfile.SYMTYPE
                    extra.linkname = "/outside"
                archive, source = self.make_source(root, extra=extra)
                with self.assertRaisesRegex(ValueError, "Unsafe upstream"):
                    self.extract_fixture(archive, root / "output", source)
                self.assertFalse((root / "escape").exists())

    def make_resources(self, root):
        lib = root / "lib"
        lib.mkdir()
        jar = lib / "maestro-ios-driver.jar"
        with zipfile.ZipFile(jar, "w") as bundle:
            bundle.writestr(driver.RESOURCE_PREFIX, b"")
            bundle.writestr(driver.RESOURCE_PREFIX + "old.zip", b"old simulator")
            bundle.writestr("xcuitest/Driver.class", b"unchanged executable bytecode\x00\xff")
            bundle.writestr("driver-iphoneos/real.zip", b"unchanged physical driver")
        resources = root / "resources"
        (resources / "Debug-iphonesimulator").mkdir(parents=True)
        (resources / "Debug-iphonesimulator/maestro-driver-iosUITests-Runner.zip").write_bytes(b"new simulator runner")
        (resources / "maestro-driver-ios-config.xctestrun").write_bytes(b"new simulator configuration")
        return lib, jar, resources

    def test_replacement_keeps_original_backup_and_every_non_simulator_entry(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            lib, jar, resources = self.make_resources(root)
            original = jar.read_bytes()
            receipt = driver.replace_simulator_resources(lib, resources, root / "backup.jar")
            self.assertEqual((root / "backup.jar").read_bytes(), original)
            self.assertEqual(receipt["original_jar_sha256"], hashlib.sha256(original).hexdigest())
            self.assertEqual(receipt["patched_jar_sha256"], driver.sha256(jar))
            with zipfile.ZipFile(jar) as patched:
                self.assertEqual(patched.read("xcuitest/Driver.class"), b"unchanged executable bytecode\x00\xff")
                self.assertEqual(patched.read("driver-iphoneos/real.zip"), b"unchanged physical driver")
                self.assertIn(driver.RESOURCE_PREFIX, patched.namelist())
                self.assertNotIn(driver.RESOURCE_PREFIX + "old.zip", patched.namelist())
                self.assertEqual(patched.read(driver.RESOURCE_PREFIX + "Debug-iphonesimulator/maestro-driver-iosUITests-Runner.zip"), b"new simulator runner")

    def test_ambiguous_driver_or_existing_backup_leaves_installed_jar_unchanged(self):
        for ambiguous in (True, False):
            with self.subTest(ambiguous=ambiguous), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                lib, jar, resources = self.make_resources(root)
                original = jar.read_bytes()
                backup = root / "backup.jar"
                if ambiguous:
                    (lib / "duplicate.jar").write_bytes(original)
                else:
                    backup.write_bytes(b"earlier evidence")
                with self.assertRaises(ValueError):
                    driver.replace_simulator_resources(lib, resources, backup)
                self.assertEqual(jar.read_bytes(), original)
                if not ambiguous:
                    self.assertEqual(backup.read_bytes(), b"earlier evidence")

    def test_installed_positive_and_negative_browser_control_precedes_original_journey(self):
        workflow = (ROOT / ".github/workflows/native_mobile_acceptance.yml").read_text()
        ios = workflow.split("\n  ios-native:\n", 1)[1]
        build = ios.index("      - name: Rebuild pinned iOS driver with inactive Safari guard")
        control = ios.index("      - name: Verify visible and closed Safari with the installed driver")
        journey = ios.index("      - name: Run iOS restart, persona, deep-link and camera smoke")
        self.assertLess(build, control)
        self.assertLess(control, journey)
        phase = ios[control:journey]
        self.assertNotIn("continue-on-error", phase)
        self.assertNotIn("|| true", phase.replace('trap \'kill "$SAFARI_CONTROL_HTTP_PID" 2>/dev/null || true\' EXIT', ""))
        self.assertIn('maestro --device "$SIM_UDID" test frontend_mobile/.maestro/ios-safari-driver-control.yaml', phase)
        flow = (ROOT / "frontend_mobile/.maestro/ios-safari-driver-control.yaml").read_text()
        self.assertIn('- assertNotVisible: "Visible browser interaction passed"', flow)
        self.assertIn('- tapOn: "Use visible browser control"', flow)
        self.assertIn('visible: "Visible browser interaction passed"', flow)
        self.assertIn('visible: "Driver browser control closed"', flow)
        self.assertIn('- assertNotVisible: "Visible Safari driver control"', flow)
        self.assertNotIn("optional:", flow)
        self.assertNotIn("runFlow:", flow)


if __name__ == "__main__":
    unittest.main()
