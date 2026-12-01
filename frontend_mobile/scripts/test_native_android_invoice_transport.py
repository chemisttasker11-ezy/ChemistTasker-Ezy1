from contextlib import redirect_stdout
import io
import subprocess
import unittest
from unittest.mock import patch

from native_android_invoice_transport import HTTP_REQUEST, verify_transport


class AndroidInvoiceTransportTests(unittest.TestCase):
    SERIAL = "emulator-5554"
    MAPPED = "host-15 tcp:8000 tcp:8000\r\n"

    def check(self, steps, error=None):
        def result(value):
            if isinstance(value, Exception):
                return value
            return subprocess.CompletedProcess([], 0, stdout=value)

        output = io.StringIO()
        with patch("native_android_invoice_transport.subprocess.run", side_effect=list(map(result, steps))) as run, redirect_stdout(output):
            if error:
                with self.assertRaisesRegex(RuntimeError, error):
                    verify_transport(self.SERIAL)
            else:
                verify_transport(self.SERIAL)
        self.assertNotIn("private diagnostic", output.getvalue())
        return run.call_args_list

    def test_existing_mapping_is_not_rebound(self):
        calls = self.check(["200", "", self.MAPPED, "HTTP/1.0 200 OK\r\n\r\nprivate diagnostic"])
        self.assertEqual(len(calls), 4)
        self.assertEqual(calls[2].args[0][-2:], ["reverse", "--list"])
        self.assertEqual(calls[3].kwargs["input"], HTTP_REQUEST)
        self.assertIn("127.0.0.1", calls[3].args[0])

    def test_missing_mapping_is_restored_once_then_revalidated(self):
        calls = self.check(["200", "", "", "", self.MAPPED, "HTTP/1.1 200 OK\r\n"])
        self.assertEqual(calls[3].args[0][-4:], ["reverse", "--no-rebind", "tcp:8000", "tcp:8000"])
        self.assertEqual(calls[4].args[0][-2:], ["reverse", "--list"])

    def test_fails_closed_without_rebinding_on_wrong_or_ambiguous_target(self):
        for mapping in ("host-15 tcp:8000 tcp:8001\r\n", self.MAPPED * 2):
            with self.subTest(mapping=mapping):
                self.assertEqual(len(self.check(["200", "", mapping], "one matching ADB")), 3)
        self.assertEqual(len(self.check(["200", "", "", "", ""], "one matching ADB")), 5)

    def test_failed_controls_do_not_attempt_the_journey_or_hide_infrastructure_error(self):
        for steps, error in (
            (["503"], "host app config"),
            (["200", subprocess.TimeoutExpired("adb", 10)], "ADB readiness"),
            (["200", "", self.MAPPED, "HTTP/1.0 503 unavailable\r\n"], "emulator app config"),
            (["200", "", self.MAPPED, "HTTP/1.0\r\n200 body\r\n"], "emulator app config"),
            (["200", "", self.MAPPED, subprocess.TimeoutExpired("toybox", 10)], "emulator loopback"),
            (["200", "", "", subprocess.CalledProcessError(1, "adb")], "ADB reverse restore"),
        ):
            with self.subTest(error=error):
                self.assertEqual(len(self.check(steps, error)), len(steps))

    def test_only_disposable_emulator_serial_is_allowed(self):
        with patch("native_android_invoice_transport.subprocess.run") as run:
            with self.assertRaisesRegex(RuntimeError, "disposable emulator"):
                verify_transport("physical-device")
            run.assert_not_called()
