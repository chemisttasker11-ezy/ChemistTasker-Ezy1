"""Focused non-database regressions for security boundaries."""

import os
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "attendance_tests.settings")
import django
django.setup()

from django.core.cache import caches
from django.core.exceptions import ValidationError
from django.test import override_settings
from django.utils import timezone

from attendance.credentials import _count_security_attempt
from chat.models import Conversation, Message
from talent.models import ExplorerPost
from chat.serializers import MessageSerializer
from talent.serializers.explorer import ExplorerPostReadSerializer, PublicExplorerPostReadSerializer
from chat.views import MessageViewSet
from users.models import User
from users.jwt_ws import JWTAuthMiddleware


class SecurityBoundaryTests(unittest.TestCase):
    def setUp(self):
        caches["security"].clear()

    def tearDown(self):
        caches["security"].clear()

    def test_cookie_websocket_requires_allowed_origin(self):
        middleware = JWTAuthMiddleware(lambda *_: None)
        cookie = (b"cookie", b"ct_access=secret")
        with override_settings(CORS_ALLOWED_ORIGINS=["https://chemisttasker.com.au"]):
            self.assertIsNone(middleware._get_token_from_scope({"headers": [cookie]}, {}))
            self.assertIsNone(middleware._get_token_from_scope({"headers": [cookie, (b"origin", b"https://evil.example")]}, {}))
            self.assertEqual(middleware._get_token_from_scope({"headers": [cookie, (b"origin", b"https://chemisttasker.com.au")]}, {}), "secret")
            self.assertEqual(middleware._get_token_from_scope({"headers": [(b"authorization", b"Bearer native-token")]}, {}), "native-token")

    def test_shared_attempt_counter_stops_brute_force(self):
        caches["security"].clear()
        _count_security_attempt("security-test-limit", limit=2, window=60)
        _count_security_attempt("security-test-limit", limit=2, window=60)
        with self.assertRaises(ValidationError):
            _count_security_attempt("security-test-limit", limit=2, window=60)

    def test_anonymous_post_hides_identity_when_serialized_without_request_context(self):
        author = User(id=7, first_name="Jane", last_name="Doe")
        # Model instances returned by the API are saved and therefore have an
        # auto-created timestamp. Keep this database-free fixture realistic so
        # expiry projection executes before the privacy assertions below.
        post = ExplorerPost(
            id=3, author_user=author, headline="Available", is_anonymous=True,
            created_at=timezone.now(),
        )
        for serializer in (ExplorerPostReadSerializer, PublicExplorerPostReadSerializer):
            with self.subTest(serializer=serializer.__name__):
                data = serializer(post).data
                self.assertEqual(data["explorer_name"], "Anonymous candidate")
                self.assertIsNone(data["explorer_profile"])
                self.assertIsNone(data["author_user_id"])
                self.assertIsNone(data["explorer_user_id"])

    def test_deleted_chat_serializer_masks_legacy_original_body(self):
        message = Message(
            id=1, conversation=Conversation(id=2), body="secret",
            original_body="older secret", is_deleted=True,
        )
        message._prefetched_objects_cache = {"reactions": []}
        data = MessageSerializer(message).data
        self.assertEqual(data["body"], "")
        self.assertIsNone(data["original_body"])
        self.assertIsNone(data["attachment_url"])

    def test_chat_delete_delegates_to_canonical_transaction_service(self):
        # This isolated suite has no chat database. Transaction, authorization,
        # cleanup and post-commit events are exercised with real rows/storage in
        # chat.test_message_deletion; this test keeps the HTTP authority seam.
        message = SimpleNamespace(pk=9)
        actor = SimpleNamespace(pk=7)
        view = MessageViewSet()
        view.get_object = Mock(return_value=message)
        with patch("chat.views.delete_chat_message") as delete:
            response = view.destroy(SimpleNamespace(user=actor))
        view.get_object.assert_called_once_with()
        delete.assert_called_once_with(9, actor)
        self.assertEqual(response.status_code, 204)
