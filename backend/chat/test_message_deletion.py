"""Message deletion authority and commit boundaries with actual rows and storage."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.db import OperationalError, transaction
from django.test import TransactionTestCase, override_settings

from chat.attachment_lifecycle import process_attachment_deletion
from chat.models import AttachmentDeletion, Conversation, Message, Participant
from client_profile.characterization_support import (
    BASE, client_for, make_owner_with_pharmacy, make_staff_member, make_user,
)
from memberships.models import Membership


class MessageDeletionTransactionTests(TransactionTestCase):
    def setUp(self):
        private = TemporaryDirectory()
        self.addCleanup(private.cleanup)
        settings_override = override_settings(
            CHAT_PRIVATE_MEDIA_ROOT=private.name, USE_AZURE_STORAGE=False,
        )
        settings_override.enable()
        self.addCleanup(settings_override.disable)
        _, pharmacy = make_owner_with_pharmacy("Deletion transaction fixture")
        self.author, self.author_membership = make_staff_member(pharmacy)
        self.reader, reader_membership = make_staff_member(pharmacy)
        Membership.objects.filter(pk__in=[self.author_membership.pk, reader_membership.pk]).update(
            employment_type="FULL_TIME",
        )
        self.room = Conversation.objects.create(type=Conversation.Type.GROUP, title="Private group")
        Participant.objects.create(conversation=self.room, membership=self.author_membership)
        Participant.objects.create(conversation=self.room, membership=reader_membership)
        self.key = "chat-private/deletion-contract.pdf"
        self.file = Path(private.name) / self.key
        self.file.parent.mkdir(parents=True)
        self.file.write_bytes(b"%PDF-1.7\nSynthetic attachment\n%%EOF")
        self.message = Message.objects.create(
            conversation=self.room, sender=self.author_membership,
            body="Private content", original_body="Earlier private content",
            attachment=self.key, attachment_filename="fixture.pdf", attachment_scan_state="clean",
        )
        self.url = f"{BASE}messages/{self.message.pk}/"

    def assert_original_preserved(self):
        self.message.refresh_from_db()
        self.assertFalse(self.message.is_deleted)
        self.assertEqual(self.message.body, "Private content")
        self.assertEqual(self.message.original_body, "Earlier private content")
        self.assertEqual(self.message.attachment.name, self.key)
        self.assertTrue(self.file.exists())
        self.assertFalse(AttachmentDeletion.objects.exists())

    def test_removal_is_durable_before_cleanup_and_broadcast_only_after_commit(self):
        with patch("chat.message_actions.broadcast_room_event") as broadcast:
            with transaction.atomic():
                response = client_for(self.author).delete(self.url)
                self.assertEqual(response.status_code, 204, response.data)
                self.message.refresh_from_db()
                self.assertTrue(self.message.is_deleted)
                self.assertEqual(self.message.body, "")
                self.assertIsNone(self.message.original_body)
                self.assertFalse(self.message.attachment)
                self.assertIsNone(self.message.attachment_filename)
                self.assertEqual(self.message.attachment_scan_state, "unverified")
                receipt = AttachmentDeletion.objects.get(object_name=self.key)
                self.assertEqual(receipt.reason, "message_deleted")
                self.assertIsNone(receipt.completed_at)
                self.assertEqual(receipt.attempts, 0)
                self.assertTrue(self.file.exists())
                broadcast.assert_not_called()
            receipt.refresh_from_db()
            self.assertIsNotNone(receipt.completed_at)
            self.assertEqual(receipt.attempts, 1)
            self.assertFalse(self.file.exists())
            broadcast.assert_called_once_with(
                self.room.pk, {"type": "message.deleted", "message_id": self.message.pk},
            )
            # A retry cannot issue another deletion or another message event.
            self.assertEqual(client_for(self.author).delete(self.url).status_code, 204)
            self.assertEqual(AttachmentDeletion.objects.count(), 1)
            self.assertEqual(broadcast.call_count, 1)
        for user in (self.author, self.reader):
            detail = client_for(user).get(self.url)
            self.assertEqual(detail.status_code, 200, detail.data)
            self.assertEqual(detail.data["body"], "")
            self.assertIsNone(detail.data["original_body"])
            self.assertIsNone(detail.data["attachment_url"])
            self.assertEqual(client_for(user).get(self.url + "attachment/").status_code, 404)

    def test_outer_rollback_restores_message_and_discards_receipt_cleanup_and_event(self):
        with patch("chat.message_actions.broadcast_room_event") as broadcast:
            with self.assertRaisesRegex(RuntimeError, "rollback"):
                with transaction.atomic():
                    self.assertEqual(client_for(self.author).delete(self.url).status_code, 204)
                    self.assertTrue(AttachmentDeletion.objects.exists())
                    raise RuntimeError("rollback")
            broadcast.assert_not_called()
        self.assert_original_preserved()

    def test_failure_to_persist_cleanup_intent_rolls_back_removal(self):
        with patch("chat.attachment_lifecycle.AttachmentDeletion.objects.get_or_create",
                   side_effect=OperationalError("synthetic database failure")):
            with patch("chat.message_actions.broadcast_room_event") as broadcast:
                with self.assertRaises(OperationalError):
                    client_for(self.author).delete(self.url)
                broadcast.assert_not_called()
        self.assert_original_preserved()

    def test_storage_outage_keeps_receipt_without_reexposing_message(self):
        with patch("chat.attachment_storage.ChatAttachmentStorage.delete", side_effect=OSError("offline")):
            with patch("chat.message_actions.broadcast_room_event") as broadcast:
                self.assertEqual(client_for(self.author).delete(self.url).status_code, 204)
                broadcast.assert_called_once()
        receipt = AttachmentDeletion.objects.get(object_name=self.key)
        self.assertIsNone(receipt.completed_at)
        self.assertEqual(receipt.last_error_code, "storage_delete_failed")
        self.assertEqual(receipt.attempts, 1)
        self.assertTrue(self.file.exists())
        self.assertEqual(client_for(self.reader).get(self.url + "attachment/").status_code, 404)
        self.assertTrue(process_attachment_deletion(receipt.pk))
        receipt.refresh_from_db()
        self.assertEqual(receipt.attempts, 2)
        self.assertIsNotNone(receipt.completed_at)
        self.assertFalse(self.file.exists())

    def test_other_member_outsider_and_revoked_author_cannot_remove(self):
        outsider = make_user("PHARMACIST")
        with patch("chat.message_actions.broadcast_room_event") as broadcast:
            for actor, status in ((self.reader, 403), (outsider, 404)):
                with self.subTest(actor=actor.pk):
                    self.assertEqual(client_for(actor).delete(self.url).status_code, status)
                    self.assert_original_preserved()
            Membership.objects.filter(pk=self.author_membership.pk).update(is_active=False)
            self.assertIn(client_for(self.author).delete(self.url).status_code, (403, 404))
            self.assert_original_preserved()
            broadcast.assert_not_called()
