"""Protocol fixtures are not a substitute for the live clamd acceptance test."""
from unittest.mock import Mock, patch
import struct

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, override_settings
from rest_framework.exceptions import ValidationError

from chat.attachment_security import AttachmentScanUnavailable, scan_chat_file


@override_settings(CHAT_CLAMD_HOST='scanner.internal', CHAT_CLAMD_UNIX_SOCKET='', CHAT_CLAMD_PORT=3310,
                   CHAT_SCAN_TIMEOUT_SECONDS=5)
class ClamdProtocolTests(SimpleTestCase):
    def setUp(self):
        self.payload = b'%PDF-1.7\nsynthetic test data\n%%EOF'
        self.file = SimpleUploadedFile('test.pdf', self.payload)
        self.file.seek(3)

    def run_reply(self, replies):
        sock = Mock()
        sock.recv.side_effect = replies
        with patch('chat.attachment_security.socket.create_connection', return_value=sock):
            scan_chat_file(self.file)
        return sock

    def test_exact_protocol_and_original_stream_position(self):
        sock = self.run_reply([b'stream: ', b'OK\0'])
        self.assertEqual([call.args[0] for call in sock.sendall.call_args_list], [
            b'zINSTREAM\0', struct.pack('!I', len(self.payload)) + self.payload, struct.pack('!I', 0),
        ])
        self.assertEqual(self.file.tell(), 3)
        sock.close.assert_called_once()

    def test_positive_detection_is_not_clean(self):
        with self.assertRaises(ValidationError):
            self.run_reply([b'stream: fixture-signature FOUND\0'])
        self.assertEqual(self.file.tell(), 3)

    def test_error_disconnect_malformed_and_timeout_are_never_clean(self):
        for replies in ([b'stream: scan size limit exceeded ERROR\0'], [b'stream: OK'], [b''],
                        [b'stream: OK\0extra'], [b'OK\0'], [TimeoutError()]):
            with self.subTest(replies=replies), self.assertRaises(AttachmentScanUnavailable):
                self.run_reply(replies + [b''])
            self.assertEqual(self.file.tell(), 3)

    @override_settings(CHAT_CLAMD_HOST='', CHAT_CLAMD_UNIX_SOCKET='')
    def test_unconfigured_scanner_fails_closed(self):
        with self.assertRaises(AttachmentScanUnavailable):
            scan_chat_file(self.file)

    def test_live_scanner_when_explicitly_configured(self):
        # This test is separate from protocol mocking. It can be run on a real
        # scanner installation with CHAT_CLAMD_LIVE_TEST=1 and a trusted host.
        import os
        if os.environ.get('CHAT_CLAMD_LIVE_TEST') != '1':
            self.skipTest('No real clamd configured for acceptance')
        with override_settings(CHAT_CLAMD_HOST=os.environ.get('CHAT_CLAMD_HOST', ''),
                               CHAT_CLAMD_UNIX_SOCKET=os.environ.get('CHAT_CLAMD_UNIX_SOCKET', '')):
            scan_chat_file(SimpleUploadedFile('clean.pdf', self.payload))
            # Standard harmless antivirus test signature (not executable code).
            signature = (
                b'X5O!P%@AP[4' + bytes([92]) + b'PZX54(P^)7CC)7}$'
                b'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'
            )
            self.assertEqual(len(signature), 68)
            with self.assertRaises(ValidationError):
                scan_chat_file(SimpleUploadedFile('antivirus-test.txt', signature))
