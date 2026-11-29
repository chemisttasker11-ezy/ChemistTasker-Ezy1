"""Protocol fixtures are not a substitute for the live clamd acceptance test."""
from unittest.mock import Mock, patch
import struct

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, override_settings
from rest_framework.exceptions import ValidationError

from chat.attachment_security import AttachmentScanUnavailable, scan_chat_file, validate_chat_attachments


class DocumentArchiveTests(SimpleTestCase):
    def document(self, payload=b'<document/>', *, encrypted=False, corrupt=False):
        import io
        import zipfile
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr('[Content_Types].xml', '<Types/>')
            archive.writestr('word/document.xml', payload)
        raw = bytearray(buffer.getvalue())
        if encrypted or corrupt:
            cursor = 0
            while (cursor := raw.find(b'PK\x01\x02', cursor)) >= 0:
                if encrypted:
                    raw[cursor + 8] |= 1
                else:
                    raw[cursor + 16] ^= 1  # Wrong CRC must fail even with a clean mocked scanner.
                cursor += 4
        return SimpleUploadedFile('document.docx', raw)

    def test_bounded_clean_document_still_requires_scanner_and_preserves_stream(self):
        file = self.document()
        file.seek(2)
        with patch('chat.attachment_security.scan_chat_file') as scanner:
            validate_chat_attachments([file])
        scanner.assert_called_once()
        self.assertEqual(file.tell(), 2)

    def test_encrypted_corrupt_and_over_expanded_archives_fail_before_scan(self):
        for file in (self.document(encrypted=True), self.document(corrupt=True),
                     self.document(b'x' * (46 * 1024 * 1024))):
            with self.subTest(size=file.size), patch('chat.attachment_security.scan_chat_file') as scanner:
                with self.assertRaises(ValidationError):
                    validate_chat_attachments([file])
                scanner.assert_not_called()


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
                               CHAT_CLAMD_UNIX_SOCKET=os.environ.get('CHAT_CLAMD_UNIX_SOCKET', ''),
                               CHAT_CLAMD_PORT=int(os.environ.get('CHAT_CLAMD_PORT', '3310'))):
            from pathlib import Path
            fixtures = Path(__file__).with_name('fixtures')
            validate_chat_attachments([SimpleUploadedFile('clean.pdf', (fixtures / 'scanner_clean.pdf').read_bytes())])
            # A real daemon must reject encrypted PDFs, even without a malware
            # signature, because it cannot inspect their protected contents.
            with self.assertRaises(ValidationError):
                validate_chat_attachments([SimpleUploadedFile('encrypted.pdf', (fixtures / 'scanner_encrypted.pdf').read_bytes())])
            # Standard harmless antivirus test signature (not executable code).
            signature = (
                b'X5O!P%@AP[4' + bytes([92]) + b'PZX54(P^)7CC)7}$'
                b'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'
            )
            self.assertEqual(len(signature), 68)
            with self.assertRaises(ValidationError):
                scan_chat_file(SimpleUploadedFile('antivirus-test.txt', signature))
