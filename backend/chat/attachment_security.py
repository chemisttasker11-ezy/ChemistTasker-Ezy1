"""Bounded, fail-closed ClamAV INSTREAM scanning before any chat file is published.

The scanner must be on a trusted private network or local Unix socket. The
protocol does not authenticate its peer; never expose clamd to the internet.
The request's temporary uploaded file is the quarantine. No public object or
message is created until every file passes the real scanner.
"""
import socket
import struct
import time
import zipfile

from django.conf import settings
from rest_framework.exceptions import APIException, ValidationError

from infrastructure.file_validation import ATTACHMENT_UPLOAD_POLICY, validate_uploaded_file


class AttachmentScanUnavailable(APIException):
    status_code = 503
    default_detail = 'Attachment security check is unavailable. Please retry later.'
    default_code = 'attachment_scan_unavailable'


def scan_chat_file(file, *, batch_deadline=None):
    timeout = settings.CHAT_SCAN_TIMEOUT_SECONDS
    if not (0 < timeout <= 60):
        raise AttachmentScanUnavailable()
    deadline = time.monotonic() + timeout
    if batch_deadline is not None:
        deadline = min(deadline, batch_deadline)
    address = settings.CHAT_CLAMD_HOST
    unix_path = settings.CHAT_CLAMD_UNIX_SOCKET
    if not address and not unix_path:
        raise AttachmentScanUnavailable()
    sock = None
    position = file.tell()
    def remaining():
        value = deadline - time.monotonic()
        if value <= 0:
            raise TimeoutError('Scanner deadline exceeded')
        return value
    def send(data):
        sock.settimeout(remaining())
        sock.sendall(data)
    try:
        file.seek(0)
        if unix_path:
            sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            sock.settimeout(remaining())
            sock.connect(unix_path)
        else:
            sock = socket.create_connection((address, settings.CHAT_CLAMD_PORT), timeout=remaining())
        send(b'zINSTREAM\0')
        size = 0
        while True:
            chunk = file.read(64 * 1024)
            if not chunk:
                break
            size += len(chunk)
            if size > ATTACHMENT_UPLOAD_POLICY.max_size_bytes:
                raise ValidationError({'attachment': 'Attachment exceeds the scan limit.'})
            send(struct.pack('!I', len(chunk)) + chunk)
        if size == 0:
            raise ValidationError({'attachment': 'Attachment is empty.'})
        send(struct.pack('!I', 0))
        reply = bytearray()
        while b'\0' not in reply:
            sock.settimeout(remaining())
            chunk = sock.recv(1024)
            if not chunk or len(reply) + len(chunk) > 4096:
                raise AttachmentScanUnavailable()
            reply.extend(chunk)
        # Never accept a partial/ambiguous or scanner-error reply as clean.
        result, separator, trailing = bytes(reply).partition(b'\0')
        if not separator or trailing:
            raise AttachmentScanUnavailable()
        if result == b'stream: OK':
            return
        if result.startswith(b'stream: ') and result.endswith(b' FOUND'):
            raise ValidationError({'attachment': 'Attachment rejected by the security check.'})
        raise AttachmentScanUnavailable()
    except (OSError, ValueError, AttributeError):
        raise AttachmentScanUnavailable() from None
    finally:
        if sock is not None:
            sock.close()
        file.seek(position)


def validate_chat_attachments(files):
    # Validate the entire batch first; never publish an earlier clean file
    # if the next file is invalid or the scanner is unavailable.
    if len(files) > 10 or sum(file.size for file in files) > 45 * 1024 * 1024:
        raise ValidationError({'attachment': 'Send at most 10 attachments and 45 MB in one message.'})
    for file in files:
        validate_uploaded_file(file, ATTACHMENT_UPLOAD_POLICY, 'attachment')
        _validate_docx_container(file)
    deadline = time.monotonic() + settings.CHAT_SCAN_TIMEOUT_SECONDS
    for file in files:
        scan_chat_file(file, batch_deadline=deadline)


def _validate_docx_container(file):
    """Reject encrypted, corrupt or oversized document archives before scanning.

ZIP metadata bounds extraction; reading every member also verifies CRC and
rejects overlapping/truncated archives. ClamAV still scans all accepted bytes.
Encrypted PDF and other nested formats additionally require AlertEncrypted and
AlertExceedsMax on the real scanner, as documented in the deployment contract.
"""
    if not (getattr(file, 'name', '') or '').lower().endswith('.docx'):
        return
    position = file.tell()
    try:
        file.seek(0)
        with zipfile.ZipFile(file) as archive:
            entries = archive.infolist()
            if (len(entries) > 1000 or sum(entry.file_size for entry in entries) > 45 * 1024 * 1024
                    or any(entry.flag_bits & 1 for entry in entries)):
                raise ValidationError({'attachment': 'Encrypted or oversized document archives cannot be inspected.'})
            total = 0
            for entry in entries:
                if entry.is_dir():
                    continue
                with archive.open(entry) as source:
                    while chunk := source.read(64 * 1024):
                        total += len(chunk)
                        if total > 45 * 1024 * 1024:
                            raise ValidationError({'attachment': 'Document archive exceeds the inspection limit.'})
    except (zipfile.BadZipFile, RuntimeError, NotImplementedError, OSError, ValueError):
        raise ValidationError({'attachment': 'This document archive cannot be inspected.'}) from None
    finally:
        file.seek(position)
