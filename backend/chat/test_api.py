"""Characterization of the chat REST API (/rooms/, /messages/, /messages/<id>/react/, /chat-participants/)."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings

from client_profile.models import Membership
from organizations.models import PharmacyAdmin
from chat.models import Conversation, Message, MessageReaction, Participant
from client_profile.characterization_support import (
    BASE, client_for, make_owner_with_pharmacy, make_staff_member, make_user,
)

ROOMS = BASE + "rooms/"
MESSAGES = BASE + "messages/"
PARTICIPANTS = BASE + "chat-participants/"


class ChatBase(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy()
        self.alice, self.alice_m = make_staff_member(self.pharmacy)
        self.bob, self.bob_m = make_staff_member(self.pharmacy)
        self.no_role = make_user("PHARMACIST")
        Membership.objects.filter(pk__in=[self.alice_m.pk, self.bob_m.pk]).update(employment_type='FULL_TIME')
        self.alice_m.refresh_from_db()
        self.bob_m.refresh_from_db()

    @staticmethod
    def rows(res):
        body = res.json()
        return body["results"] if isinstance(body, dict) and "results" in body else body

    def dm(self, a, b):
        res = client_for(a).post(ROOMS + "get-or-create-dm-by-user/", {"partner_user_id": b.id}, format="json")
        return res


class ChatAuthTests(ChatBase):
    def test_all_chat_endpoints_require_authentication(self):
        c = client_for()
        for url in (ROOMS, MESSAGES, PARTICIPANTS, ROOMS + "shift-contacts/"):
            self.assertIn(c.get(url).status_code, (401, 403), url)
        self.assertIn(c.post(ROOMS + "get-or-create-dm-by-user/", {}, format="json").status_code, (401, 403))
        self.assertIn(c.post(f"{MESSAGES}1/react/", {}, format="json").status_code, (401, 403))


class DirectMessageTests(ChatBase):
    def test_first_call_creates_second_returns_same_room(self):
        first = self.dm(self.alice, self.bob)
        second = self.dm(self.alice, self.bob)
        self.assertEqual((first.status_code, second.status_code), (201, 200))
        self.assertEqual(first.json()["id"], second.json()["id"])
        self.assertEqual(Conversation.objects.filter(type="DM").count(), 1)
        self.assertEqual(Participant.objects.count(), 2)

    def test_reverse_direction_reuses_the_same_room(self):
        a = self.dm(self.alice, self.bob)
        b = self.dm(self.bob, self.alice)
        self.assertEqual(a.json()["id"], b.json()["id"])
        self.assertEqual(b.status_code, 200)

    def test_cannot_dm_yourself(self):
        self.assertEqual(self.dm(self.alice, self.alice).status_code, 400)

    def test_sender_needs_an_active_membership(self):
        res = self.dm(self.no_role, self.bob)
        self.assertEqual(res.status_code, 403)
        self.assertIn("relationship", res.json()["detail"])

    def test_partner_id_validation(self):
        c = client_for(self.alice)
        self.assertEqual(c.post(ROOMS + "get-or-create-dm-by-user/", {}, format="json").status_code, 400)
        self.assertEqual(
            c.post(ROOMS + "get-or-create-dm-by-user/", {"partner_user_id": 999999}, format="json").status_code, 404)

    def test_unrelated_user_never_creates_contact_or_conversation(self):
        self.assertEqual(self.dm(self.alice, self.no_role).status_code, 403)
        self.assertFalse(Membership.objects.filter(user=self.no_role).exists())
        self.assertFalse(Conversation.objects.exists())

    def booked_assignment(self, *, paid=True, day=None):
        from datetime import timedelta
        from django.utils import timezone
        from shifts.models import ShiftOffer, ShiftSlotAssignment
        from client_profile.characterization_support import make_assignment

        shift, slot, assignment = make_assignment(
            self.pharmacy, self.owner, self.no_role,
            day=day or timezone.localdate() + timedelta(days=2),
        )
        terms = {'source_visibility': 'PLATFORM', 'booking_source': 'PUBLIC',
                 'booking_site': {'timezone': 'Australia/Brisbane'}}
        offer = ShiftOffer.objects.create(
            shift=shift, slot=slot, user=self.no_role,
            status=ShiftOffer.Status.ACCEPTED if paid else ShiftOffer.Status.ACCEPTED_AWAITING_PAYMENT,
            engagement_terms_snapshot=terms,
        )
        ShiftSlotAssignment.objects.filter(pk=assignment.pk).update(
            source_offer=offer, engagement_kind='INDEPENDENT_CONTRACTOR',
            engagement_terms_snapshot=terms,
        )
        return assignment

    def test_unpaid_offer_does_not_grant_chat_even_with_legacy_assignment(self):
        self.booked_assignment(paid=False)
        self.assertEqual(self.dm(self.owner, self.no_role).status_code, 403)
        self.assertFalse(Membership.objects.filter(user=self.no_role).exists())

    def test_confirmed_outside_worker_can_reply_but_cannot_join_team_group(self):
        from chat.realtime import participant_can_receive_chat_updates
        self.booked_assignment()
        created = self.dm(self.owner, self.no_role)
        self.assertEqual(created.status_code, 201, created.data)
        room = created.json()["id"]
        contact = Membership.objects.get(user=self.no_role)
        self.assertEqual((contact.employment_type, contact.is_active, contact.pharmacy_id),
                         ('CONTACT', False, self.pharmacy.pk))
        api = client_for(self.no_role)
        self.assertEqual(api.get(f"{ROOMS}{room}/messages/").status_code, 200)
        reply = api.post(f"{ROOMS}{room}/messages/", {"body": "Booking reply"}, format="json")
        self.assertEqual(reply.status_code, 201, reply.data)
        self.assertTrue(api.get(f"{ROOMS}{room}/").data['can_write'])
        self.assertEqual(self.dm(self.no_role, self.owner).status_code, 200)
        group = Conversation.objects.create(type="GROUP", pharmacy=self.pharmacy)
        participant = Participant.objects.create(conversation=group, membership=contact)
        self.assertFalse(participant_can_receive_chat_updates(participant))
        self.assertEqual(api.get(f"{ROOMS}{group.pk}/").status_code, 404)

    def test_booking_chat_closes_at_seven_day_boundary_without_deleting_history(self):
        from datetime import datetime, timedelta
        from zoneinfo import ZoneInfo
        from django.utils import timezone

        day = timezone.localdate()
        self.booked_assignment(day=day)
        zone = ZoneInfo('Australia/Brisbane')
        end = datetime.combine(day, datetime.min.time(), zone).replace(hour=17)
        with patch('chat.policy.timezone.now', return_value=end + timedelta(days=6)):
            created = self.dm(self.owner, self.no_role)
            self.assertEqual(created.status_code, 201, created.data)
            room = created.data['id']
            api = client_for(self.no_role)
            sent = api.post(MESSAGES, {'conversation': room, 'body': 'Keep this'}, format='json')
            self.assertEqual(sent.status_code, 201, sent.data)
            message_id = sent.data['id']
        with patch('chat.policy.timezone.now', return_value=end + timedelta(days=7)):
            self.assertFalse(api.get(f'{ROOMS}{room}/').data['can_write'])
            self.assertEqual(api.get(f'{ROOMS}{room}/messages/').status_code, 200)
            self.assertEqual(api.post(MESSAGES, {'conversation': room, 'body': 'late'}, format='json').status_code, 403)
            self.assertEqual(api.post(f'{ROOMS}{room}/messages/', {'body': 'late'}, format='json').status_code, 403)
            self.assertEqual(api.patch(f'{MESSAGES}{message_id}/', {'body': 'late'}, format='json').status_code, 403)
            self.assertEqual(api.delete(f'{MESSAGES}{message_id}/').status_code, 403)
            self.assertEqual(api.post(f'{MESSAGES}{message_id}/react/', {'reaction': '👍'}, format='json').status_code, 403)
            self.assertEqual(self.dm(self.owner, self.no_role).status_code, 403)
        self.assertEqual(Message.objects.get(pk=message_id).body, 'Keep this')

    def test_owner_and_favourite_may_start_chat_without_booking(self):
        Membership.objects.filter(pk=self.alice_m.pk).update(employment_type='LOCUM')
        self.assertEqual(self.dm(self.owner, self.alice).status_code, 201)
        self.assertEqual(self.dm(self.alice, self.bob).status_code, 403)

    def test_dm_discovery_finds_new_team_and_favourite_contacts_without_email(self):
        self.alice.first_name, self.alice.last_name = 'Nora', 'Example'
        self.alice.save(update_fields=['first_name', 'last_name'])
        self.bob.first_name, self.bob.last_name = 'Nora', 'Favourite'
        self.bob.save(update_fields=['first_name', 'last_name'])
        Membership.objects.filter(pk=self.bob_m.pk).update(employment_type='LOCUM')
        foreign = self.no_role
        foreign.first_name, foreign.last_name = 'Nora', 'Foreign'
        foreign.save(update_fields=['first_name', 'last_name'])
        api = client_for(self.owner)
        url = ROOMS + 'dm-contacts/'
        response = api.get(url, {'q': 'nora'})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual({row['id'] for row in response.data['results']}, {self.alice.pk, self.bob.pk})
        for row in response.data['results']:
            self.assertEqual(set(row), {'id', 'first_name', 'last_name'})
        self.assertFalse(Conversation.objects.filter(type='DM').exists())
        self.assertEqual(api.get(url, {'q': self.alice.email}).data['results'], [])
        self.assertEqual(api.get(url, {'q': 'n'}).data['results'], [])
        self.assertEqual(client_for(foreign).get(url, {'q': 'nora'}).data['results'], [])
        # A favourite is eligible to the representative, not another worker.
        self.assertEqual(client_for(self.alice).get(url, {'q': 'nora'}).data['results'], [])
        Membership.objects.filter(pk=self.bob_m.pk).update(is_active=False)
        self.assertEqual([row['id'] for row in api.get(url, {'q': 'nora'}).data['results']], [self.alice.pk])
        self.assertEqual(self.dm(self.owner, self.bob).status_code, 403)

    def test_dm_discovery_requires_confirmed_booking_and_expires_without_history_loss(self):
        from datetime import datetime, timedelta
        from zoneinfo import ZoneInfo
        from django.utils import timezone
        from shifts.models import ShiftOffer

        self.no_role.first_name, self.no_role.last_name = 'Booked', 'Worker'
        self.no_role.save(update_fields=['first_name', 'last_name'])
        day = timezone.localdate()
        self.booked_assignment(paid=False, day=day)
        url = ROOMS + 'dm-contacts/'
        api = client_for(self.owner)
        end = datetime.combine(day, datetime.min.time(), ZoneInfo('Australia/Brisbane')).replace(hour=17)
        with patch('chat.policy.timezone.now', return_value=end + timedelta(days=6)):
            self.assertEqual(api.get(url, {'q': 'Booked'}).data['results'], [])
            ShiftOffer.objects.filter(user=self.no_role).update(status=ShiftOffer.Status.ACCEPTED)
            self.assertEqual([row['id'] for row in api.get(url, {'q': 'Booked'}).data['results']], [self.no_role.pk])
            self.assertEqual(self.dm(self.owner, self.no_role).status_code, 201)
        with patch('chat.policy.timezone.now', return_value=end + timedelta(days=7)):
            self.assertEqual(api.get(url, {'q': 'Booked'}).data['results'], [])
            self.assertEqual(self.dm(self.owner, self.no_role).status_code, 403)
        self.assertTrue(Conversation.objects.filter(type='DM').exists())

    def test_rest_and_socket_choose_valid_participant_after_legacy_revoked_row(self):
        from asgiref.sync import async_to_sync
        from chat.consumers import RoomConsumer
        from chat.realtime import authorized_participant
        _, other_pharmacy = make_owner_with_pharmacy("Revoked legacy pharmacy")
        Membership.objects.filter(pk=self.alice_m.pk).update(is_active=False)
        valid = Membership.objects.create(
            user=self.alice, pharmacy=other_pharmacy, role="PHARMACIST",
            employment_type="FULL_TIME", status="ACCEPTED", is_active=True,
        )
        Membership.objects.create(user=self.bob, pharmacy=other_pharmacy, role="ASSISTANT",
                                  employment_type="FULL_TIME", status="ACCEPTED", is_active=True)
        room = Conversation.objects.create(type="DM").pk
        Participant.objects.create(conversation_id=room, membership=self.alice_m)
        Participant.objects.create(conversation_id=room, membership=valid)
        Participant.objects.create(conversation_id=room, membership=self.bob_m)
        self.assertEqual(authorized_participant(room, self.alice.pk).membership_id, valid.pk)
        consumer = RoomConsumer()
        # Channels closes the DB connection around consumer queries, which breaks TestCase's transaction on PostgreSQL.
        with patch("channels.db.close_old_connections"):
            self.assertEqual(async_to_sync(consumer._get_membership)(room, self.alice.pk).pk, valid.pk)
        sent = client_for(self.alice).post(MESSAGES, {"conversation": room, "body": "Still authorized"}, format="json")
        self.assertEqual(sent.status_code, 201, sent.data)
        self.assertEqual(Message.objects.get(pk=sent.data["id"]).sender_id, valid.pk)

    def test_room_shortcut_uses_current_participant_after_legacy_membership_revocation(self):
        # A legacy revoked Participant row may precede a valid row for the same user.
        # The room shortcut must use the same authorized identity as the direct
        # message endpoint and the WebSocket consumer.
        _, current_pharmacy = make_owner_with_pharmacy("Current membership for chat")
        Membership.objects.filter(pk=self.alice_m.pk).update(is_active=False)
        current = Membership.objects.create(
            user=self.alice, pharmacy=current_pharmacy, role="PHARMACIST",
            employment_type="FULL_TIME", status="ACCEPTED", is_active=True,
        )
        Membership.objects.create(user=self.bob, pharmacy=current_pharmacy, role="ASSISTANT",
                                  employment_type="FULL_TIME", status="ACCEPTED", is_active=True)
        room = Conversation.objects.create(type="DM")
        revoked_part = Participant.objects.create(conversation=room, membership=self.alice_m)
        current_part = Participant.objects.create(conversation=room, membership=current)
        Participant.objects.create(conversation=room, membership=self.bob_m)

        sent = client_for(self.alice).post(
            f"{ROOMS}{room.pk}/messages/", {"body": "Use my current membership"}, format="json",
        )
        self.assertEqual(sent.status_code, 201, sent.data)
        self.assertEqual(Message.objects.get(pk=sent.data["id"]).sender_id, current.pk)

        read = client_for(self.alice).post(f"{ROOMS}{room.pk}/read/")
        self.assertEqual(read.status_code, 200, read.data)
        current_part.refresh_from_db()
        revoked_part.refresh_from_db()
        self.assertIsNotNone(current_part.last_read_at)
        self.assertIsNone(revoked_part.last_read_at)

    def legacy_dual_membership_room(self):
        # Revoked row first, so a plain `.first()` lookup picks it.
        _, current_pharmacy = make_owner_with_pharmacy("Current membership for chat")
        Membership.objects.filter(pk=self.alice_m.pk).update(is_active=False)
        current = Membership.objects.create(
            user=self.alice, pharmacy=current_pharmacy, role="PHARMACIST",
            employment_type="FULL_TIME", status="ACCEPTED", is_active=True,
        )
        Membership.objects.create(user=self.bob, pharmacy=current_pharmacy, role="ASSISTANT",
                                  employment_type="FULL_TIME", status="ACCEPTED", is_active=True)
        room = Conversation.objects.create(type="DM")
        revoked_part = Participant.objects.create(conversation=room, membership=self.alice_m)
        current_part = Participant.objects.create(conversation=room, membership=current)
        Participant.objects.create(conversation=room, membership=self.bob_m)
        return room, revoked_part, current_part

    def room_row(self, user, room):
        return next(r for r in self.rows(client_for(user).get(ROOMS)) if r["id"] == room.pk)

    def test_legacy_dual_member_can_edit_and_delete_own_message(self):
        room, _, current_part = self.legacy_dual_membership_room()
        alice = client_for(self.alice)
        sent = alice.post(MESSAGES, {"conversation": room.pk, "body": "original"}, format="json")
        self.assertEqual(sent.status_code, 201, sent.data)
        self.assertEqual(Message.objects.get(pk=sent.data["id"]).sender_id, current_part.membership_id)
        edited = alice.patch(f"{MESSAGES}{sent.data['id']}/", {"body": "edited"}, format="json")
        self.assertEqual(edited.status_code, 200, edited.data)
        self.assertEqual(Message.objects.get(pk=sent.data["id"]).body, "edited")
        self.assertEqual(alice.delete(f"{MESSAGES}{sent.data['id']}/").status_code, 204)
        self.assertTrue(Message.objects.get(pk=sent.data["id"]).is_deleted)

    def test_legacy_dual_member_cannot_edit_or_delete_as_revoked_membership(self):
        room, revoked_part, _ = self.legacy_dual_membership_room()
        old = Message.objects.create(conversation=room, sender=revoked_part.membership, body="sent before revocation")
        alice = client_for(self.alice)
        self.assertEqual(alice.patch(f"{MESSAGES}{old.pk}/", {"body": "edited"}, format="json").status_code, 403)
        self.assertEqual(alice.delete(f"{MESSAGES}{old.pk}/").status_code, 403)
        old.refresh_from_db()
        self.assertEqual((old.body, old.is_edited, old.is_deleted), ("sent before revocation", False, False))

    def test_legacy_dual_member_room_list_clears_unread_after_read(self):
        room, _, current_part = self.legacy_dual_membership_room()
        sent = client_for(self.bob).post(MESSAGES, {"conversation": room.pk, "body": "hi"}, format="json")
        self.assertEqual(sent.status_code, 201, sent.data)
        before = self.room_row(self.alice, room)
        self.assertEqual(before["unread_count"], 1)
        self.assertEqual(before["my_membership_id"], current_part.membership_id)
        self.assertEqual(client_for(self.alice).post(f"{ROOMS}{room.pk}/read/").status_code, 200)
        after = self.room_row(self.alice, room)
        self.assertEqual(after["unread_count"], 0)
        self.assertIsNotNone(after["my_last_read_at"])

    def test_legacy_dual_member_pins_use_current_participant(self):
        room, revoked_part, current_part = self.legacy_dual_membership_room()
        stale = Message.objects.create(conversation=room, sender=self.bob_m, body="pinned by the revoked row")
        Participant.objects.filter(pk=revoked_part.pk).update(is_pinned=True, pinned_message=stale)
        msg = Message.objects.create(conversation=room, sender=self.bob_m, body="pin me")
        alice = client_for(self.alice)
        pinned = alice.post(f"{ROOMS}{room.pk}/toggle-pin/", {"target": "conversation"}, format="json")
        self.assertEqual(pinned.status_code, 200, pinned.data)
        self.assertTrue(pinned.data["is_pinned"])
        pinned = alice.post(
            f"{ROOMS}{room.pk}/toggle-pin/", {"target": "message", "message_id": msg.pk}, format="json",
        )
        self.assertEqual(pinned.status_code, 200, pinned.data)
        self.assertEqual(pinned.data["pinned_message"]["id"], msg.pk)
        current_part.refresh_from_db()
        revoked_part.refresh_from_db()
        self.assertEqual((current_part.is_pinned, current_part.pinned_message_id), (True, msg.pk))
        self.assertEqual((revoked_part.is_pinned, revoked_part.pinned_message_id), (True, stale.pk))
        # Message rows read the pin from the same participant (newest first).
        listed = self.rows(alice.get(f"{ROOMS}{room.pk}/messages/"))
        self.assertEqual([(m["id"], m["is_pinned"]) for m in listed], [(msg.pk, True), (stale.pk, False)])

    def test_single_membership_member_unread_and_pins_unchanged(self):
        room = self.dm(self.alice, self.bob).json()["id"]
        bob_msg = client_for(self.bob).post(MESSAGES, {"conversation": room, "body": "hi"}, format="json").data["id"]
        alice = client_for(self.alice)
        row = next(r for r in self.rows(alice.get(ROOMS)) if r["id"] == room)
        self.assertEqual((row["unread_count"], row["my_membership_id"]), (1, self.alice_m.pk))
        self.assertEqual(alice.post(f"{ROOMS}{room}/read/").status_code, 200)
        self.assertEqual(next(r for r in self.rows(alice.get(ROOMS)) if r["id"] == room)["unread_count"], 0)
        pinned = alice.post(f"{ROOMS}{room}/toggle-pin/", {"target": "message", "message_id": bob_msg}, format="json")
        self.assertEqual(pinned.data["pinned_message"]["id"], bob_msg)
        self.assertEqual([m["is_pinned"] for m in self.rows(alice.get(f"{ROOMS}{room}/messages/"))], [True])
        self.assertEqual(Participant.objects.get(conversation_id=room, membership=self.alice_m).pinned_message_id, bob_msg)

    def test_fully_revoked_member_cannot_send_edit_delete_or_read(self):
        room = self.dm(self.alice, self.bob).json()["id"]
        msg = client_for(self.alice).post(MESSAGES, {"conversation": room, "body": "kept"}, format="json").data["id"]
        Membership.objects.filter(pk=self.alice_m.pk).update(is_active=False)
        alice = client_for(self.alice)
        self.assertIn(alice.post(MESSAGES, {"conversation": room, "body": "x"}, format="json").status_code, (403, 404))
        self.assertIn(alice.patch(f"{MESSAGES}{msg}/", {"body": "x"}, format="json").status_code, (403, 404))
        self.assertIn(alice.delete(f"{MESSAGES}{msg}/").status_code, (403, 404))
        self.assertIn(alice.post(f"{ROOMS}{room}/read/").status_code, (403, 404))
        self.assertIn(alice.post(f"{ROOMS}{room}/toggle-pin/", {"target": "conversation"}, format="json").status_code, (403, 404))
        m = Message.objects.get(pk=msg)
        self.assertEqual((m.body, m.is_edited, m.is_deleted), ("kept", False, False))
        self.assertIsNone(Participant.objects.get(conversation_id=room, membership=self.alice_m).last_read_at)
        self.assertEqual(Message.objects.filter(conversation_id=room).count(), 1)

    def test_room_visibility_is_limited_to_participants(self):
        room = self.dm(self.alice, self.bob).json()["id"]
        self.assertEqual([r["id"] for r in self.rows(client_for(self.alice).get(ROOMS))], [room])
        self.assertEqual([r["id"] for r in self.rows(client_for(self.bob).get(ROOMS))], [room])
        self.assertEqual(self.rows(client_for(self.no_role).get(ROOMS)), [])
        self.assertEqual(client_for(self.no_role).get(f"{ROOMS}{room}/").status_code, 404)


class RoomMessageTests(ChatBase):
    def setUp(self):
        super().setUp()
        self.room = self.dm(self.alice, self.bob).json()["id"]

    def test_removing_staff_keeps_their_messages_visible_to_other_participants(self):
        sent = client_for(self.alice).post(
            f"{ROOMS}{self.room}/messages/", {"body": "Keep this history"}, format="json")
        self.assertEqual(sent.status_code, 201, sent.data)
        removed = client_for(self.owner).delete(f"{BASE}memberships/{self.alice_m.pk}/")
        self.assertEqual(removed.status_code, 204)
        self.assertFalse(Membership.objects.filter(pk=self.alice_m.pk).exists())
        self.assertTrue(Message.objects.filter(pk=sent.data["id"]).exists())
        self.assertIsNone(Message.objects.get(pk=sent.data["id"]).sender_id)
        listing = client_for(self.bob).get(f"{ROOMS}{self.room}/messages/")
        self.assertEqual(listing.status_code, 200, listing.data)
        self.assertEqual([(m["id"], m["body"], m["sender"]) for m in self.rows(listing)],
                         [(sent.data["id"], "Keep this history", None)])

    def test_removing_staff_revokes_their_conversation_access(self):
        self.assertEqual(client_for(self.alice).get(f"{ROOMS}{self.room}/").status_code, 200)
        removed = client_for(self.owner).delete(f"{BASE}memberships/{self.alice_m.pk}/")
        self.assertEqual(removed.status_code, 204)
        self.assertFalse(Participant.objects.filter(membership_id=self.alice_m.pk).exists())
        self.assertEqual(client_for(self.alice).get(f"{ROOMS}{self.room}/").status_code, 404)
        self.assertEqual(client_for(self.alice).get(f"{ROOMS}{self.room}/messages/").status_code, 404)
        self.assertEqual(client_for(self.alice).post(
            f"{ROOMS}{self.room}/messages/", {"body": "No access"}, format="json").status_code, 404)
        self.assertEqual(client_for(self.bob).get(f"{ROOMS}{self.room}/").status_code, 200)

    def test_post_and_list_messages_in_a_room(self):
        res = client_for(self.alice).post(f"{ROOMS}{self.room}/messages/", {"body": "hello"}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()["body"], "hello")
        listing = client_for(self.bob).get(f"{ROOMS}{self.room}/messages/")
        self.assertEqual(listing.status_code, 200)
        self.assertEqual([m["body"] for m in self.rows(listing)], ["hello"])

    def test_empty_message_page_retains_pagination_envelope(self):
        response = client_for(self.bob).get(f"{ROOMS}{self.room}/messages/")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["count"], 0)
        self.assertEqual(response.data["results"], [])
        self.assertIsNone(response.data["next"])

    def test_empty_message_is_400(self):
        res = client_for(self.alice).post(f"{ROOMS}{self.room}/messages/", {"body": "   "}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(Message.objects.count(), 0)

    def test_non_participant_cannot_read_or_post(self):
        self.assertEqual(client_for(self.no_role).get(f"{ROOMS}{self.room}/messages/").status_code, 404)
        self.assertEqual(
            client_for(self.no_role).post(f"{ROOMS}{self.room}/messages/", {"body": "x"}, format="json").status_code, 404)

    def test_read_updates_participant_position(self):
        res = client_for(self.bob).post(f"{ROOMS}{self.room}/read/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["detail"], "Read position updated.")
        self.assertIsNotNone(Participant.objects.get(membership=self.bob_m, conversation_id=self.room).last_read_at)

    def test_sender_message_marks_their_own_read_position(self):
        client_for(self.alice).post(f"{ROOMS}{self.room}/messages/", {"body": "hi"}, format="json")
        self.assertIsNotNone(Participant.objects.get(membership=self.alice_m, conversation_id=self.room).last_read_at)
        self.assertIsNone(Participant.objects.get(membership=self.bob_m, conversation_id=self.room).last_read_at)


class ChatAttachmentTests(ChatBase):
    """Exercise both multipart writers with the real validator and local storage."""

    def setUp(self):
        super().setUp()
        media = TemporaryDirectory()
        self.addCleanup(media.cleanup)
        private = TemporaryDirectory()
        self.addCleanup(private.cleanup)
        settings_override = override_settings(MEDIA_ROOT=media.name, CHAT_PRIVATE_MEDIA_ROOT=private.name, USE_AZURE_STORAGE=False)
        settings_override.enable()
        self.addCleanup(settings_override.disable)
        self.media_root = Path(private.name)
        self.scanner = patch('chat.attachment_security.scan_chat_file', autospec=True)
        self.scan = self.scanner.start()
        self.addCleanup(self.scanner.stop)
        self.room = self.dm(self.alice, self.bob).json()["id"]
        self.urls = (f"{ROOMS}{self.room}/messages/", MESSAGES)

    def test_late_representation_failure_rolls_back_rows_and_private_files_for_both_writers(self):
        from chat.models import AttachmentDeletion
        for url in self.urls:
            with self.subTest(url=url):
                with patch('chat.views.MessageSerializer.to_representation', side_effect=RuntimeError('representation failed')):
                    with self.assertRaises(RuntimeError):
                        client_for(self.alice).post(url, {
                            'conversation': self.room,
                            'attachment': SimpleUploadedFile('clean.pdf', b'%PDF-1.7\nclean\n%%EOF'),
                        }, format='multipart')
                self.assertFalse(Message.objects.filter(conversation_id=self.room).exists())
                self.assertEqual([p for p in self.media_root.rglob('*') if p.is_file()], [])
                self.assertFalse(AttachmentDeletion.objects.filter(completed_at__isnull=True).exists())

    def test_cleanup_failure_has_durable_receipt_and_retry(self):
        from chat.models import AttachmentDeletion
        from chat.tasks import retry_attachment_deletions
        with patch('chat.views.MessageSerializer.to_representation', side_effect=RuntimeError('late failure')):
            with patch('chat.attachment_storage.ChatAttachmentStorage.delete', side_effect=OSError('offline')):
                with self.assertRaises(RuntimeError):
                    client_for(self.alice).post(self.urls[0], {
                        'attachment': SimpleUploadedFile('clean.pdf', b'%PDF-1.7\nclean\n%%EOF'),
                    }, format='multipart')
        receipt = AttachmentDeletion.objects.get()
        self.assertIsNone(receipt.completed_at)
        self.assertEqual(receipt.last_error_code, 'storage_delete_failed')
        self.assertTrue((self.media_root / receipt.object_name).exists())
        self.assertFalse(Message.objects.filter(conversation_id=self.room).exists())
        retry_attachment_deletions.run()
        retry_attachment_deletions.run()
        receipt.refresh_from_db()
        self.assertIsNotNone(receipt.completed_at)
        self.assertFalse((self.media_root / receipt.object_name).exists())

    def test_deleted_attachment_retries_without_restoring_message_access(self):
        from chat.models import AttachmentDeletion
        from chat.tasks import retry_attachment_deletions
        uploaded = client_for(self.alice).post(self.urls[0], {
            'attachment': SimpleUploadedFile('clean.pdf', b'%PDF-1.7\nclean\n%%EOF'),
        }, format='multipart')
        self.assertEqual(uploaded.status_code, 201)
        message_id = uploaded.data['id']
        with patch('chat.attachment_storage.ChatAttachmentStorage.delete', side_effect=OSError('offline')):
            with self.captureOnCommitCallbacks(execute=True):
                deleted = client_for(self.alice).delete(f'{MESSAGES}{message_id}/')
        self.assertEqual(deleted.status_code, 204)
        self.assertEqual(client_for(self.bob).get(f'{MESSAGES}{message_id}/attachment/').status_code, 404)
        receipt = AttachmentDeletion.objects.get()
        self.assertIsNone(receipt.completed_at)
        retry_attachment_deletions.run()
        receipt.refresh_from_db()
        self.assertIsNotNone(receipt.completed_at)
        self.assertTrue(Message.objects.get(pk=message_id).is_deleted)

    def test_reconciliation_is_dry_run_first_and_preserves_recent_and_referenced_files(self):
        import os
        from datetime import timedelta
        from io import StringIO
        from django.core.management import call_command
        from django.utils import timezone
        orphan = self.media_root / 'chat-private' / 'orphan.pdf'
        orphan.parent.mkdir(parents=True, exist_ok=True)
        orphan.write_bytes(b'never published')
        recent = orphan.with_name('recent.pdf')
        recent.write_bytes(b'upload in progress')
        old = (timezone.now() - timedelta(days=2)).timestamp()
        os.utime(orphan, (old, old))
        uploaded = client_for(self.alice).post(self.urls[0], {
            'attachment': SimpleUploadedFile('clean.pdf', b'%PDF-1.7\nclean\n%%EOF'),
        }, format='multipart')
        referenced = self.media_root / Message.objects.get(pk=uploaded.data['id']).attachment.name
        os.utime(referenced, (old, old))
        output = StringIO()
        call_command('reconcile_chat_attachments', stdout=output)
        self.assertIn('Dry run: eligible orphans: 1', output.getvalue())
        self.assertTrue(orphan.exists())
        with self.captureOnCommitCallbacks(execute=True):
            call_command('reconcile_chat_attachments', apply=True, stdout=StringIO())
        self.assertFalse(orphan.exists())
        self.assertTrue(recent.exists())
        self.assertTrue(referenced.exists())

    def test_single_writer_refuses_extra_uninspected_attachments(self):
        response = client_for(self.alice).post(self.urls[1], {
            'conversation': self.room,
            'attachment': [SimpleUploadedFile('bad.pdf', b'not PDF'),
                           SimpleUploadedFile('clean.pdf', b'%PDF-1.7\nclean\n%%EOF')],
        }, format='multipart')
        self.assertEqual(response.status_code, 400)
        self.assertFalse(Message.objects.filter(conversation_id=self.room).exists())
        self.assertEqual([p for p in self.media_root.rglob('*') if p.is_file()], [])

    def test_valid_pdf_and_image_persist_complete_bytes_and_attachment_metadata(self):
        samples = (
            ("cover.pdf", b"%PDF-1.7\n" + b"pdf payload\n" * 900 + b"%%EOF\n", "application/pdf"),
            ("photo.png", b"\x89PNG\r\n\x1a\n" + b"image payload" * 900, "image/png"),
        )
        for url in self.urls:
            for name, content, content_type in samples:
                with self.subTest(url=url, filename=name):
                    response = client_for(self.alice).post(url, {
                        "conversation": self.room,
                        "body": "Attachment caption",
                        "attachment": SimpleUploadedFile(name, content, content_type=content_type),
                    }, format="multipart")
                    self.assertEqual(response.status_code, 201, response.content)
                    message = Message.objects.get(pk=response.data["id"])
                    self.assertEqual((message.conversation_id, message.sender_id, message.body),
                                     (self.room, self.alice_m.pk, "Attachment caption"))
                    self.assertEqual(message.attachment_filename, name)
                    self.assertEqual(response.data["attachment_filename"], Path(message.attachment.name).name)
                    protected = f"{MESSAGES}{message.pk}/attachment/"
                    self.assertEqual(response.data["attachment_url"], protected)
                    self.assertEqual(response.data["attachment"], protected)
                    self.assertNotIn(message.attachment.name, str(response.data))
                    # Signature inspection must restore the stream before storage reads it.
                    with message.attachment.open("rb") as persisted:
                        self.assertEqual(persisted.read(), content)
                    listing = client_for(self.bob).get(f"{ROOMS}{self.room}/messages/")
                    self.assertEqual(listing.status_code, 200, listing.content)
                    received = next(row for row in self.rows(listing) if row["id"] == message.pk)
                    self.assertEqual(received["attachment_filename"], response.data["attachment_filename"])
                    self.assertEqual(received["attachment_url"], response.data["attachment_url"])
        self.assertEqual(Message.objects.filter(conversation_id=self.room).count(), 4)


    def test_attachment_download_requires_current_room_access_and_avoids_raw_storage_urls(self):
        content = b"%PDF-1.7\\nrestricted attachment\\n%%EOF\\n"
        upload = client_for(self.alice).post(self.urls[1], {
            "conversation": self.room,
            "body": "private",
            "attachment": SimpleUploadedFile("confidential.pdf", content, content_type="application/pdf"),
        }, format="multipart")
        self.assertEqual(upload.status_code, 201, upload.content)
        message = Message.objects.get(pk=upload.data["id"])
        protected = f"{MESSAGES}{message.pk}/attachment/"
        self.assertEqual(upload.data["attachment_url"], protected)
        self.assertEqual(upload.data["attachment"], protected)
        self.assertNotIn(message.attachment.name, str(upload.data))
        with self.assertRaises(NotImplementedError):
            _ = message.attachment.url
        self.assertEqual(upload.data["attachment_status"], "clean")
        for stranger in (self.no_role,):
            self.assertEqual(client_for(stranger).get(protected).status_code, 404)
        self.assertIn(client_for().get(protected).status_code, (401, 403))
        download = client_for(self.bob).get(protected)
        self.assertEqual(download.status_code, 200, download.content if not download.streaming else b"")
        self.assertEqual(download["Cache-Control"], "private, no-store")
        self.assertEqual(download["X-Content-Type-Options"], "nosniff")
        self.assertEqual(b"".join(download.streaming_content), content)
        # A stale participant record is not permission once the membership is revoked.
        Membership.objects.filter(pk=self.bob_m.pk).update(is_active=False)
        self.assertEqual(client_for(self.bob).get(protected).status_code, 404)
        self.assertEqual(client_for(self.alice).get(protected).status_code, 200)
        raw_path = f"/media/{message.attachment.name}"
        message_url = f"{MESSAGES}{message.pk}/"
        alice = client_for(self.alice)
        bob = client_for(self.bob)
        # Decision 36/44: losing the team relationship closes DM writes,
        # not the remaining participant's access to their historical attachment.
        self.assertEqual(alice.delete(message_url).status_code, 403)
        self.assertEqual(alice.patch(message_url, {"body": "rewrite"}, format="json").status_code, 403)
        self.assertEqual(alice.post(MESSAGES, {"conversation": self.room, "body": "new"},
                                    format="json").status_code, 403)
        self.assertIn(bob.delete(message_url).status_code, (403, 404))
        self.assertEqual(alice.get(raw_path).status_code, 404)
        message.refresh_from_db()
        self.assertFalse(message.is_deleted)
        self.assertEqual(alice.get(protected).status_code, 200)

        # Restore a legitimate relationship to exercise sender-only deletion
        # independently of the read-only rule. Neither permission is relaxed.
        Membership.objects.filter(pk=self.bob_m.pk).update(is_active=True)
        self.assertEqual(bob.get(protected).status_code, 200)
        self.assertEqual(bob.delete(message_url).status_code, 403)
        self.assertEqual(alice.delete(message_url).status_code, 204)
        self.assertEqual(alice.get(protected).status_code, 404)
        self.assertEqual(bob.get(protected).status_code, 404)
        self.assertEqual(alice.get(raw_path).status_code, 404)

    def test_disguised_attachment_is_rejected_without_a_message_or_stored_file(self):
        for url in self.urls:
            with self.subTest(url=url):
                response = client_for(self.alice).post(url, {
                    "conversation": self.room,
                    "body": "Must not persist",
                    "attachment": SimpleUploadedFile("disguised.pdf", b"not a PDF", content_type="application/pdf"),
                }, format="multipart")
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(response.json(), ["attachment type is not allowed."])
                self.assertFalse(Message.objects.filter(conversation_id=self.room).exists())
                self.assertEqual([p for p in self.media_root.rglob("*") if p.is_file()], [])

    def test_multiple_valid_attachments_keep_order_and_caption_on_first_message(self):
        samples = (("first.pdf", b"%PDF-1.7\nfirst\n%%EOF\n"),
                   ("second.pdf", b"%PDF-1.7\nsecond\n%%EOF\n"))
        response = client_for(self.alice).post(self.urls[0], {
            "body": "Two attachments",
            "attachment": [SimpleUploadedFile(name, content, content_type="application/pdf")
                           for name, content in samples],
        }, format="multipart")
        self.assertEqual(response.status_code, 201, response.content)
        self.assertIsInstance(response.data, list)
        self.assertEqual(len(response.data), 2)
        self.assertEqual([row["body"] for row in response.data], ["Two attachments", ""])
        self.assertEqual(Message.objects.filter(conversation_id=self.room).count(), 2)
        for row, (name, content) in zip(response.data, samples):
            message = Message.objects.get(pk=row["id"])
            self.assertEqual((message.sender_id, message.attachment_filename), (self.alice_m.pk, name))
            with message.attachment.open("rb") as persisted:
                self.assertEqual(persisted.read(), content)

    def test_invalid_attachment_anywhere_rejects_batch_without_side_effects(self):
        existing = client_for(self.alice).post(self.urls[0], {
            "body": "Existing attachment",
            "attachment": SimpleUploadedFile("existing.pdf", b"%PDF-1.7\nexisting\n%%EOF\n",
                                             content_type="application/pdf"),
        }, format="multipart")
        self.assertEqual(existing.status_code, 201, existing.content)
        original_ids = list(Message.objects.filter(conversation_id=self.room).values_list("pk", flat=True))
        original_files = {p.relative_to(self.media_root): p.read_bytes()
                          for p in self.media_root.rglob("*") if p.is_file()}
        original_updated_at = Conversation.objects.get(pk=self.room).updated_at
        original_read_positions = dict(Participant.objects.filter(conversation_id=self.room)
                                       .values_list("pk", "last_read_at"))

        for invalid_position in range(3):
            with self.subTest(invalid_position=invalid_position):
                attachments = [SimpleUploadedFile(f"valid-{index}.pdf", b"%PDF-1.7\nvalid\n%%EOF\n",
                                                  content_type="application/pdf") for index in range(2)]
                attachments.insert(invalid_position, SimpleUploadedFile(
                    "disguised.pdf", b"not a PDF", content_type="application/pdf"))
                with self.captureOnCommitCallbacks(execute=True) as callbacks:
                    response = client_for(self.alice).post(self.urls[0], {
                        "body": "Rejected batch",
                        "attachment": attachments,
                    }, format="multipart")
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(response.json(), ["attachment type is not allowed."])
                self.assertEqual(list(Message.objects.filter(conversation_id=self.room)
                                      .values_list("pk", flat=True)), original_ids)
                self.assertEqual({p.relative_to(self.media_root): p.read_bytes()
                                  for p in self.media_root.rglob("*") if p.is_file()}, original_files)
                self.assertEqual(Conversation.objects.get(pk=self.room).updated_at, original_updated_at)
                self.assertEqual(dict(Participant.objects.filter(conversation_id=self.room)
                                      .values_list("pk", "last_read_at")), original_read_positions)
                self.assertEqual(callbacks, [])

    def test_extension_and_size_rejections_do_not_store_an_earlier_valid_attachment(self):
        from infrastructure.file_validation import ATTACHMENT_UPLOAD_POLICY

        for name, content, error in (
            ("blocked.exe", b"%PDF-1.7\n", "attachment must be one of:"),
            ("oversized.pdf", b"%PDF-1.7\n" + b"x" * ATTACHMENT_UPLOAD_POLICY.max_size_bytes,
             "attachment must be 15 MB or smaller."),
        ):
            with self.subTest(filename=name):
                with self.captureOnCommitCallbacks(execute=True) as callbacks:
                    response = client_for(self.alice).post(self.urls[0], {
                        "attachment": [
                            SimpleUploadedFile("first.pdf", b"%PDF-1.7\nfirst\n%%EOF\n",
                                               content_type="application/pdf"),
                            SimpleUploadedFile(name, content, content_type="application/pdf"),
                        ],
                    }, format="multipart")
                self.assertEqual(response.status_code, 400, response.content)
                self.assertIn(error, response.json()[0])
                self.assertFalse(Message.objects.filter(conversation_id=self.room).exists())
                self.assertEqual([p for p in self.media_root.rglob("*") if p.is_file()], [])
                self.assertEqual(callbacks, [])

    def test_scanner_failure_or_infection_aborts_the_entire_batch(self):
        from chat.attachment_security import AttachmentScanUnavailable
        from rest_framework.exceptions import ValidationError
        for error, expected in [(AttachmentScanUnavailable(), 503),
                                (ValidationError({'attachment': 'Attachment rejected by the security check.'}), 400)]:
            self.scan.side_effect = [None, error]
            with self.captureOnCommitCallbacks(execute=True) as callbacks:
                response = client_for(self.alice).post(self.urls[0], {
                    'body': 'Do not publish',
                    'attachment': [SimpleUploadedFile('one.pdf', b'%PDF-1.7\\n%%EOF'),
                                   SimpleUploadedFile('two.pdf', b'%PDF-1.7\\n%%EOF')],
                }, format='multipart')
            self.assertEqual(response.status_code, expected, response.data)
            self.assertEqual(Message.objects.filter(conversation_id=self.room).count(), 0)
            self.assertFalse(list(self.media_root.rglob('*.pdf')))
            self.assertEqual(callbacks, [])

    def test_legacy_unverified_file_has_no_download_link_until_migrated(self):
        from django.core.files.base import ContentFile
        from django.core.files.storage import default_storage
        legacy = default_storage.save('chat/legacy.pdf', ContentFile(b'%PDF-1.7\\n%%EOF'))
        message = Message.objects.create(conversation_id=self.room, sender=self.alice_m,
                                         attachment=legacy, attachment_filename='legacy.pdf')
        response = client_for(self.bob).get(f'{MESSAGES}{message.pk}/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['attachment_status'], 'pending_review')
        self.assertIsNone(response.data['attachment_url'])
        self.assertEqual(client_for(self.bob).get(f'{MESSAGES}{message.pk}/attachment/').status_code, 404)
        from django.core.management import call_command
        from io import StringIO
        call_command('review_chat_attachments', stdout=StringIO())
        message.refresh_from_db()
        self.assertEqual(message.attachment.name, legacy)
        self.assertEqual(message.attachment_scan_state, 'unverified')
        with self.captureOnCommitCallbacks(execute=True):
            call_command('review_chat_attachments', apply=True, stdout=StringIO())
        message.refresh_from_db()
        self.assertEqual(message.attachment_scan_state, 'clean')
        self.assertTrue(message.attachment.name.startswith('chat-private/'))
        self.assertFalse(default_storage.exists(legacy))
        downloaded = client_for(self.bob).get(f'{MESSAGES}{message.pk}/attachment/')
        self.assertEqual(downloaded.status_code, 200)
        self.assertEqual(b''.join(downloaded.streaming_content), b'%PDF-1.7\\n%%EOF')

    def test_non_participant_cannot_upload_through_either_writer(self):
        for url, denied_status in zip(self.urls, (404, 403)):
            with self.subTest(url=url):
                response = client_for(self.no_role).post(url, {
                    "conversation": self.room,
                    "attachment": SimpleUploadedFile("private.pdf", b"%PDF-1.7\n%%EOF\n", content_type="application/pdf"),
                }, format="multipart")
                self.assertEqual(response.status_code, denied_status, response.content)
                self.assertFalse(Message.objects.filter(conversation_id=self.room).exists())
                self.assertEqual([p for p in self.media_root.rglob("*") if p.is_file()], [])


class MessageEndpointTests(ChatBase):
    def setUp(self):
        super().setUp()
        self.room = self.dm(self.alice, self.bob).json()["id"]
        self.msg_id = client_for(self.alice).post(
            MESSAGES, {"conversation": self.room, "body": "original"}, format="json").json()["id"]

    def test_create_requires_participation(self):
        res = client_for(self.no_role).post(MESSAGES, {"conversation": self.room, "body": "x"}, format="json")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(
            client_for(self.alice).post(MESSAGES, {"conversation": 999999, "body": "x"}, format="json").status_code, 404)
        self.assertEqual(client_for(self.alice).post(MESSAGES, {"conversation": self.room}, format="json").status_code, 400)

    def test_only_the_sender_can_edit_and_edit_keeps_the_original(self):
        self.assertEqual(client_for(self.bob).patch(f"{MESSAGES}{self.msg_id}/", {"body": "hijack"}, format="json").status_code, 403)
        res = client_for(self.alice).patch(f"{MESSAGES}{self.msg_id}/", {"body": "edited"}, format="json")
        self.assertEqual(res.status_code, 200)
        m = Message.objects.get(pk=self.msg_id)
        self.assertEqual((m.body, m.original_body, m.is_edited), ("edited", "original", True))

    def test_edit_to_empty_is_rejected_and_keeps_the_message(self):
        res = client_for(self.alice).patch(f"{MESSAGES}{self.msg_id}/", {"body": ""}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.json(), {"body": "Message body cannot be empty."})
        m = Message.objects.get(pk=self.msg_id)
        self.assertEqual((m.body, m.is_edited), ("original", False))

    def test_delete_is_a_soft_delete_by_the_sender_only(self):
        self.assertEqual(client_for(self.bob).delete(f"{MESSAGES}{self.msg_id}/").status_code, 403)
        self.assertEqual(client_for(self.alice).delete(f"{MESSAGES}{self.msg_id}/").status_code, 204)
        m = Message.objects.get(pk=self.msg_id)
        self.assertEqual((m.is_deleted, m.body), (True, ""))

    def test_reaction_toggle_change_and_validation(self):
        url = f"{MESSAGES}{self.msg_id}/react/"
        bob = client_for(self.bob)
        self.assertEqual(bob.post(url, {"reaction": "👍"}, format="json").status_code, 201)
        self.assertEqual(bob.post(url, {"reaction": "🔥"}, format="json").status_code, 201)
        self.assertEqual(MessageReaction.objects.get().reaction, "🔥")
        self.assertEqual(bob.post(url, {"reaction": "🔥"}, format="json").status_code, 204)
        self.assertEqual(MessageReaction.objects.count(), 0)
        self.assertEqual(bob.post(url, {"reaction": "x"}, format="json").status_code, 400)

    def test_full_unicode_emoji_reactions_round_trip_and_toggle(self):
        url = f"{MESSAGES}{self.msg_id}/react/"
        bob = client_for(self.bob)
        for reaction in ("😂", "👍🏽", "🇦🇺", "👨‍👩‍👧‍👦", "👩🏾‍⚕️"):
            with self.subTest(reaction=reaction):
                response = bob.post(url, {"reaction": reaction}, format="json")
                self.assertEqual(response.status_code, 201, response.data)
                self.assertEqual(MessageReaction.objects.get().reaction, reaction)
                message = bob.get(f"{MESSAGES}{self.msg_id}/")
                self.assertEqual(message.data["reactions"], [{"reaction": reaction, "user_id": self.bob.pk}])
        self.assertEqual(bob.post(url, {"reaction": "👩🏾‍⚕️"}, format="json").status_code, 204)
        self.assertFalse(MessageReaction.objects.exists())

    def test_rejects_non_emoji_and_overlong_reactions_without_mutation(self):
        url = f"{MESSAGES}{self.msg_id}/react/"
        bob = client_for(self.bob)
        self.assertEqual(bob.post(url, {"reaction": "👍"}, format="json").status_code, 201)
        for invalid in ("", "hello", "👍👍", "👍 text", "👍" * 33, None, 42, ["👍"]):
            with self.subTest(invalid=invalid):
                self.assertEqual(bob.post(url, {"reaction": invalid}, format="json").status_code, 400)
                self.assertEqual(MessageReaction.objects.get().reaction, "👍")
        self.assertEqual(client_for(self.no_role).post(url, {"reaction": "👩🏾‍⚕️"}, format="json").status_code, 403)

    def test_revisioned_reaction_put_is_idempotent_and_legacy_toggle_shares_version(self):
        url = f'{MESSAGES}{self.msg_id}/react/'
        alice = client_for(self.alice)
        bob = client_for(self.bob)
        with patch('chat.reactions.broadcast_room_event') as broadcast:
            with self.captureOnCommitCallbacks(execute=True):
                first = bob.put(url, {'reaction': '👩🏾‍⚕️'}, format='json')
                retry = bob.put(url, {'reaction': '👩🏾‍⚕️'}, format='json')
                second = alice.put(url, {'reaction': '🇦🇺'}, format='json')
                removed = bob.put(url, {'reaction': None}, format='json')
                self.assertEqual(bob.post(url, {'reaction': '👍'}, format='json').status_code, 201)
            self.assertEqual([first.status_code, retry.status_code, second.status_code, removed.status_code], [200] * 4)
            self.assertEqual(first.data, retry.data)
            self.assertEqual([first.data['reaction_revision'], second.data['reaction_revision'], removed.data['reaction_revision']], [1, 2, 3])
            self.assertEqual(removed.data['reactions'], [{'user_id': self.alice.pk, 'reaction': '🇦🇺'}])
            self.assertEqual([call.args[1]['reaction_revision'] for call in broadcast.call_args_list], [1, 2, 3, 4])
        self.assertEqual(alice.get(f'{MESSAGES}{self.msg_id}/').data['reaction_revision'], 4)
        self.assertEqual(client_for(self.no_role).put(url, {'reaction': None}, format='json').status_code, 403)
        self.assertEqual(alice.put(url, {}, format='json').status_code, 400)
        self.assertEqual(alice.put(url, {'reaction': 'not emoji'}, format='json').status_code, 400)
        self.assertEqual(Message.objects.get(pk=self.msg_id).reaction_revision, 4)

    def test_reaction_requires_participation(self):
        res = client_for(self.no_role).post(f"{MESSAGES}{self.msg_id}/react/", {"reaction": "👍"}, format="json")
        self.assertEqual(res.status_code, 403)

    def test_message_list_is_limited_to_own_conversations(self):
        self.assertEqual(len(self.rows(client_for(self.bob).get(MESSAGES))), 1)
        self.assertEqual(self.rows(client_for(self.no_role).get(MESSAGES)), [])


    def test_channel_outage_does_not_skip_durable_chat_notification_and_push(self):
        from unittest.mock import AsyncMock, patch
        from channels.layers import get_channel_layer
        from redis.exceptions import ConnectionError as RedisConnectionError
        from notifications.models import Notification
        from users.models import DeviceToken
        DeviceToken.objects.create(user=self.bob,platform='android',token='ExponentPushToken[offline-chat]')
        with patch.object(get_channel_layer(),'group_send',new=AsyncMock(side_effect=RedisConnectionError('cache unavailable'))), patch('notifications.services._send_expo_push') as push:
            with self.captureOnCommitCallbacks(execute=True):
                response=client_for(self.alice).post(MESSAGES,{'conversation':self.room,'body':'persisted notification'},format='json')
        self.assertEqual(response.status_code,201)
        self.assertTrue(Notification.objects.filter(user=self.bob,payload__message_id=response.json()['id']).exists())
        push.assert_called_once()

    def test_committed_edits_reactions_and_delete_survive_channel_outage(self):
        from unittest.mock import AsyncMock, patch
        from channels.layers import get_channel_layer
        from redis.exceptions import ConnectionError as RedisConnectionError
        api=client_for(self.alice)
        with patch.object(get_channel_layer(), 'group_send', new=AsyncMock(side_effect=RedisConnectionError('cache unavailable'))):
            edited=api.patch(f"{MESSAGES}{self.msg_id}/", {"body":"saved while offline"}, format="json")
            self.assertEqual(edited.status_code,200)
            self.assertEqual(Message.objects.get(pk=self.msg_id).body,"saved while offline")
            reacted=api.post(f"{MESSAGES}{self.msg_id}/react/", {"reaction":MessageReaction.REACTION_CHOICES[0][0]}, format="json")
            self.assertEqual(reacted.status_code,201)
            self.assertTrue(MessageReaction.objects.filter(message_id=self.msg_id,user=self.alice).exists())
            deleted=api.delete(f"{MESSAGES}{self.msg_id}/")
            self.assertEqual(deleted.status_code,204)
            self.assertTrue(Message.objects.get(pk=self.msg_id).is_deleted)



class GroupMessageModerationTests(ChatBase):
    def setUp(self):
        super().setUp()
        self.assignment = PharmacyAdmin.objects.create(
            user=self.alice, pharmacy=self.pharmacy,
            admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER,
        )
        response = client_for(self.alice).post(
            ROOMS, {"title": "Moderated group", "participants": [self.bob_m.pk]}, format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.room = Conversation.objects.get(pk=response.data["id"])
        self.message = Message.objects.create(
            conversation=self.room, sender=self.bob_m, body="Original",
        )
        self.url = f"{MESSAGES}{self.message.pk}/"

    def test_authorized_moderator_removes_message_but_cannot_edit_it(self):
        api = client_for(self.alice)
        self.assertTrue(api.get(f"{ROOMS}{self.room.pk}/").data["can_moderate"])
        self.assertEqual(api.patch(self.url, {"body": "Changed"}, format="json").status_code, 403)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(api.delete(self.url).status_code, 204)
        self.message.refresh_from_db()
        self.assertTrue(self.message.is_deleted)
        self.assertEqual(self.message.body, "")
        self.assertEqual(self.message.moderated_by_id, self.alice.pk)
        self.assertIsNotNone(self.message.moderated_at)
        self.assertEqual(api.delete(self.url).status_code, 204)
        sender = client_for(self.bob)
        self.assertEqual(sender.patch(self.url, {"body": "Resurrected"}, format="json").status_code, 400)
        self.assertEqual(sender.post(self.url + "react/", {"reaction": "👍"}, format="json").status_code, 400)

    def test_revoked_admin_and_unrelated_user_cannot_moderate(self):
        PharmacyAdmin.objects.filter(pk=self.assignment.pk).update(is_active=False)
        api = client_for(self.alice)
        self.assertFalse(api.get(f"{ROOMS}{self.room.pk}/").data["can_moderate"])
        self.assertEqual(api.delete(self.url).status_code, 403)
        self.assertEqual(client_for(self.no_role).delete(self.url).status_code, 404)
        self.message.refresh_from_db()
        self.assertFalse(self.message.is_deleted)

    def test_legacy_cross_pharmacy_group_cannot_be_moderated_by_scoped_admin(self):
        _, foreign = make_owner_with_pharmacy("Foreign moderation scope")
        _, member = make_staff_member(foreign)
        Participant.objects.create(conversation=self.room, membership=member)
        api = client_for(self.alice)
        self.assertFalse(api.get(f"{ROOMS}{self.room.pk}/").data["can_moderate"])
        self.assertEqual(api.delete(self.url).status_code, 403)
        self.message.refresh_from_db()
        self.assertFalse(self.message.is_deleted)

    def test_group_admin_cannot_moderate_a_direct_message(self):
        room_id = self.dm(self.alice, self.bob).data["id"]
        message = Message.objects.create(conversation_id=room_id, sender=self.bob_m, body="DM")
        api = client_for(self.alice)
        self.assertFalse(api.get(f"{ROOMS}{room_id}/").data["can_moderate"])
        self.assertEqual(api.delete(f"{MESSAGES}{message.pk}/").status_code, 403)


class CommunityGroupTests(ChatBase):
    def test_regular_staff_cannot_start_custom_groups_through_either_route(self):
        for url, field in ((ROOMS, "participants"), (ROOMS + "get-or-create-group/", "participant_ids")):
            with self.subTest(url=url):
                denied = client_for(self.alice).post(url, {"title": "Not allowed", field: [self.bob_m.pk]}, format="json")
                self.assertEqual(denied.status_code, 403, denied.data)
                self.assertFalse(Conversation.objects.filter(title="Not allowed").exists())
        # Normal pharmacy team conversation remains available to staff.
        opened = client_for(self.alice).post(
            ROOMS + "get-or-create-group/", {"pharmacy_id": self.pharmacy.pk}, format="json")
        self.assertIn(opened.status_code, (200, 201))
        self.assertEqual(client_for(self.alice).get(f"{ROOMS}{opened.data['id']}/").status_code, 200)

    def test_owner_without_employment_can_create_and_write_group(self):
        api = client_for(self.owner)
        for url, field in ((ROOMS, "participants"), (ROOMS + "get-or-create-group/", "participant_ids")):
            created = api.post(url, {"title": "Owner team", field: [self.bob_m.pk]}, format="json")
            self.assertEqual(created.status_code, 201, created.data)
            room_id = created.data["id"]
            creator = Participant.objects.get(conversation_id=room_id, membership__user=self.owner)
            self.assertTrue(creator.is_admin)
            self.assertEqual(creator.membership.pharmacy_id, self.pharmacy.pk)
            self.assertEqual(api.get(f"{ROOMS}{room_id}/").status_code, 200)
            self.assertEqual(api.post(f"{ROOMS}{room_id}/messages/", {"body": "Hello team"}, format="json").status_code, 201)
            self.assertEqual(client_for(self.bob).get(f"{ROOMS}{room_id}/").status_code, 200)
            self.assertEqual(client_for(self.no_role).get(f"{ROOMS}{room_id}/").status_code, 404)

    def test_communications_admin_cannot_create_group_for_visible_but_unmanaged_pharmacy(self):
        _, foreign = make_owner_with_pharmacy("Other workplace")
        Membership.objects.create(user=self.alice, pharmacy=foreign, role="ASSISTANT",
                                  employment_type="FULL_TIME")
        _, foreign_member = make_staff_member(foreign)
        PharmacyAdmin.objects.create(user=self.alice, pharmacy=self.pharmacy,
                                     admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)
        for url, field in ((ROOMS, "participants"), (ROOMS + "get-or-create-group/", "participant_ids")):
            denied = client_for(self.alice).post(url, {"title": "Cross-scope", field: [foreign_member.pk]}, format="json")
            self.assertEqual(denied.status_code, 403, denied.data)
        self.assertFalse(Conversation.objects.filter(title="Cross-scope").exists())

    def test_group_and_dm_mutations_return_current_room_authority(self):
        admin = client_for(self.owner)
        for url, field in ((ROOMS, "participants"), (ROOMS + "get-or-create-group/", "participant_ids")):
            created = admin.post(url, {"title": "Authority", field: [self.bob_m.pk]}, format="json")
            self.assertEqual(created.status_code, 201, created.data)
            room_url = f"{ROOMS}{created.data['id']}/"
            for result in (created, admin.patch(room_url, {"title": "Renamed"}, format="json"),
                           admin.post(ROOMS + "get-or-create-group/", {"room_id": created.data["id"], "title": "Edited"}, format="json")):
                self.assertIn(result.status_code, (200, 201), result.data)
                self.assertTrue(result.data["can_manage"])
                self.assertTrue(result.data["can_delete"])
                self.assertTrue(result.data["can_moderate"])
                self.assertTrue(result.data["can_write"])
                self.assertIn(self.bob_m.pk, result.data["participant_ids"])
            self.assertFalse(client_for(self.bob).get(room_url).data["can_manage"])
        dm = self.dm(self.alice, self.bob)
        self.assertEqual(dm.status_code, 201, dm.data)
        self.assertTrue(dm.data["can_write"])
        self.assertTrue(dm.data["can_delete"])
        self.assertFalse(dm.data["can_manage"])
        self.assertFalse(dm.data["can_moderate"])

    def test_revoked_contact_admin_loses_group_read_and_write(self):
        admin = make_user("OWNER")
        assignment = PharmacyAdmin.objects.create(user=admin, pharmacy=self.pharmacy,
                                                  admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)
        api = client_for(admin)
        created = api.post(ROOMS, {"title": "Scoped", "participants": [self.bob_m.pk]}, format="json")
        self.assertEqual(created.status_code, 201, created.data)
        room_id = created.data["id"]
        identity = Membership.objects.get(user=admin, pharmacy=self.pharmacy)
        self.assertEqual(identity.employment_type, "CONTACT")
        self.assertFalse(identity.is_active)
        self.assertEqual(api.get(f"{ROOMS}{room_id}/").status_code, 200)
        PharmacyAdmin.objects.filter(pk=assignment.pk).update(is_active=False)
        self.assertEqual(api.get(f"{ROOMS}{room_id}/").status_code, 404)
        self.assertEqual(api.post(f"{ROOMS}{room_id}/messages/", {"body": "Denied"}, format="json").status_code, 404)
        self.assertEqual(client_for(self.bob).get(f"{ROOMS}{room_id}/").status_code, 200)

    def test_custom_group_participants_must_be_visible_on_create_and_update(self):
        _, foreign_pharmacy = make_owner_with_pharmacy("Foreign")
        _, foreign_member = make_staff_member(foreign_pharmacy)
        PharmacyAdmin.objects.create(user=self.alice, pharmacy=self.pharmacy,
                                     admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)
        c = client_for(self.alice)
        for url, field in ((ROOMS, "participants"), (ROOMS + "get-or-create-group/", "participant_ids")):
            denied = c.post(url, {"title": "Foreign", field: [foreign_member.id]}, format="json")
            self.assertEqual(denied.status_code, 400, denied.content)
            self.assertFalse(Participant.objects.filter(membership=foreign_member).exists())
            allowed = c.post(url, {"title": "Team", field: [self.bob_m.id]}, format="json")
            self.assertEqual(allowed.status_code, 201, allowed.content)
            room_id = allowed.json()["id"]
            denied = c.patch(f"{ROOMS}{room_id}/", {"participants": [foreign_member.id]}, format="json")
            self.assertEqual(denied.status_code, 400, denied.content)
            self.assertTrue(Participant.objects.filter(conversation_id=room_id, membership=self.bob_m).exists())

    def test_group_edit_may_resend_existing_members_the_editor_cannot_see(self):
        PharmacyAdmin.objects.create(user=self.alice, pharmacy=self.pharmacy,
                                     admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)
        _, foreign_pharmacy = make_owner_with_pharmacy("Foreign")
        _, foreign_member = make_staff_member(foreign_pharmacy)
        room = Conversation.objects.create(type="GROUP", title="Team", created_by=self.alice)
        Participant.objects.create(conversation=room, membership=self.alice_m, is_admin=True)
        Participant.objects.create(conversation=room, membership=foreign_member)
        api = client_for(self.alice)
        res = api.post(ROOMS + "get-or-create-group/", {"room_id": room.id, "title": "Renamed", "participant_ids": [foreign_member.id]}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(room.participants.count(), 2)
        denied = api.post(ROOMS + "get-or-create-group/", {"room_id": room.id, "participant_ids": [foreign_member.id, self.bob_m.id]}, format="json")
        self.assertEqual(denied.status_code, 403, denied.content)
        self.assertEqual(room.participants.count(), 2)
        self.assertEqual(api.delete(f"{ROOMS}{room.id}/").status_code, 403)

    def test_plain_room_update_requires_custom_group_creator_or_admin(self):
        PharmacyAdmin.objects.create(user=self.alice, pharmacy=self.pharmacy,
                                     admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)
        room = Conversation.objects.create(type="GROUP", title="Team", created_by=self.alice)
        Participant.objects.create(conversation=room, membership=self.alice_m, is_admin=True)
        Participant.objects.create(conversation=room, membership=self.bob_m)
        for method in ("put", "patch"):
            denied = getattr(client_for(self.bob), method)(f"{ROOMS}{room.id}/", {"title": "Hijack", "participants": [self.bob_m.id]}, format="json")
            self.assertEqual(denied.status_code, 403, denied.content)
            self.assertEqual(room.participants.count(), 2)
        allowed = client_for(self.alice).patch(f"{ROOMS}{room.id}/", {"title": "Renamed", "participants": [self.bob_m.id]}, format="json")
        self.assertEqual(allowed.status_code, 200, allowed.content)
        Membership.objects.filter(pk=self.alice_m.pk).update(employment_type="FULL_TIME")
        room.pharmacy = self.pharmacy
        room.save(update_fields=["pharmacy"])
        denied = client_for(self.alice).patch(f"{ROOMS}{room.id}/", {"participants": [self.alice_m.id]}, format="json")
        self.assertEqual(denied.status_code, 403, denied.content)
        self.assertEqual(room.participants.count(), 2)

    def test_owner_contact_identity_can_edit_and_remove_members(self):
        api = client_for(self.owner)
        created = api.post(ROOMS, {"title": "Team", "participants": [self.bob_m.pk]}, format="json")
        self.assertEqual(created.status_code, 201, created.data)
        room_id = created.data["id"]
        url = f"{ROOMS}{room_id}/"
        self.assertTrue(api.get(url).data["can_manage"])
        for method, endpoint, payload in (
            ("patch", url, {"title": "New", "participants": [self.alice_m.pk, self.bob_m.pk]}),
            ("post", ROOMS + "get-or-create-group/", {"room_id": room_id, "participant_ids": [self.bob_m.pk]}),
        ):
            result = getattr(api, method)(endpoint, payload, format="json")
            self.assertEqual(result.status_code, 200, result.data)
        self.assertSetEqual(set(Participant.objects.filter(conversation_id=room_id).values_list("membership__user_id", flat=True)), {self.owner.pk, self.bob.pk})
        self.assertEqual(api.delete(url).status_code, 204)

    def test_revoked_active_staff_admin_retains_history_not_management(self):
        assignment = PharmacyAdmin.objects.create(user=self.alice, pharmacy=self.pharmacy,
                                                  admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)
        api = client_for(self.alice)
        created = api.post(ROOMS, {"title": "Team", "participants": [self.bob_m.pk]}, format="json")
        self.assertEqual(created.status_code, 201, created.data)
        room_id = created.data["id"]
        url = f"{ROOMS}{room_id}/"
        PharmacyAdmin.objects.filter(pk=assignment.pk).update(is_active=False)
        data = api.get(url).data
        self.assertFalse(data["can_manage"])
        self.assertFalse(data["can_delete"])
        self.assertFalse(data["my_is_admin"])
        self.assertTrue(data["can_write"])
        self.assertEqual(api.patch(url, {"title": "Hijack"}, format="json").status_code, 403)
        self.assertEqual(api.post(ROOMS + "get-or-create-group/", {"room_id": room_id, "participant_ids": []}, format="json").status_code, 403)
        self.assertEqual(api.delete(url).status_code, 403)
        self.assertEqual(Conversation.objects.get(pk=room_id).title, "Team")
        self.assertEqual(Participant.objects.filter(conversation_id=room_id).count(), 2)

    def test_visible_unmanaged_pharmacy_cannot_be_added_on_either_edit_route(self):
        _, foreign = make_owner_with_pharmacy("Other workplace")
        Membership.objects.create(user=self.alice, pharmacy=foreign, role="ASSISTANT",
                                  employment_type="FULL_TIME")
        _, foreign_member = make_staff_member(foreign)
        PharmacyAdmin.objects.create(user=self.alice, pharmacy=self.pharmacy,
                                     admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)
        api = client_for(self.alice)
        created = api.post(ROOMS, {"title": "Scoped", "participants": [self.bob_m.pk]}, format="json")
        self.assertEqual(created.status_code, 201, created.data)
        room_id = created.data["id"]
        for method, endpoint, payload in (
            ("patch", f"{ROOMS}{room_id}/", {"participants": [self.bob_m.pk, foreign_member.pk]}),
            ("post", ROOMS + "get-or-create-group/", {"room_id": room_id, "participant_ids": [self.bob_m.pk, foreign_member.pk]}),
        ):
            result = getattr(api, method)(endpoint, payload, format="json")
            self.assertEqual(result.status_code, 403, result.data)
        self.assertEqual(Participant.objects.filter(conversation_id=room_id).count(), 2)
        self.assertFalse(Participant.objects.filter(conversation_id=room_id, membership=foreign_member).exists())

    def test_rename_without_participants_preserves_members_but_explicit_list_updates_them(self):
        PharmacyAdmin.objects.create(user=self.alice, pharmacy=self.pharmacy,
                                     admin_level=PharmacyAdmin.AdminLevel.COMMUNICATION_MANAGER)
        room = client_for(self.alice).post(ROOMS + "get-or-create-group/", {"title": "Team", "participant_ids": [self.bob_m.id]}, format="json").json()["id"]
        c = client_for(self.alice)
        renamed = c.post(ROOMS + "get-or-create-group/", {"room_id": room, "title": "New title"}, format="json")
        self.assertEqual(renamed.status_code, 200, renamed.content)
        self.assertEqual(Conversation.objects.get(pk=room).title, "New title")
        self.assertSetEqual(set(Participant.objects.filter(conversation_id=room).values_list("membership_id", flat=True)), {self.alice_m.id, self.bob_m.id})
        changed = c.post(ROOMS + "get-or-create-group/", {"room_id": room, "participant_ids": []}, format="json")
        self.assertEqual(changed.status_code, 200, changed.content)
        self.assertEqual(Participant.objects.filter(conversation_id=room).count(), 1)

    def test_deleted_last_message_preview_is_scrubbed_even_for_legacy_body(self):
        room_id = self.dm(self.alice, self.bob).json()["id"]
        msg = Message.objects.create(conversation_id=room_id, sender=self.alice_m, body="Private preview")
        url = f"{ROOMS}{room_id}/"
        self.assertEqual(client_for(self.bob).get(url).json()["last_message"]["body"], "Private preview")
        Message.objects.filter(pk=msg.pk).update(is_deleted=True)
        preview = client_for(self.bob).get(url).json()["last_message"]
        self.assertEqual(preview["body"], "")
        self.assertTrue(preview["is_deleted"])

    def test_nonaccepted_members_cannot_read_community_last_message(self):
        room = Conversation.objects.create(type="GROUP", pharmacy=self.pharmacy, title="Private team")
        Participant.objects.create(conversation=room, membership=self.alice_m)
        Message.objects.create(conversation=room, sender=self.bob_m, body="Confidential preview")
        Membership.objects.filter(pk=self.alice_m.pk).update(employment_type="FULL_TIME")
        for status in ("PENDING", "REJECTED"):
            with self.subTest(status=status):
                Membership.objects.filter(pk=self.alice_m.pk).update(status=status)
                response = client_for(self.alice).get(ROOMS)
                self.assertEqual(response.status_code, 200)
                self.assertNotIn(room.pk, [row["id"] for row in self.rows(response)])
                self.assertEqual(client_for(self.alice).get(f"{ROOMS}{room.pk}/").status_code, 404)
        Membership.objects.filter(pk=self.alice_m.pk).update(status="ACCEPTED")
        response = client_for(self.alice).get(ROOMS)
        row = next(row for row in self.rows(response) if row["id"] == room.pk)
        self.assertEqual(row["last_message"]["body"], "Confidential preview")

    def test_staff_member_can_get_or_create_the_pharmacy_community_chat(self):
        Membership.objects.filter(pk=self.alice_m.pk).update(employment_type="FULL_TIME")
        c = client_for(self.alice)
        first = c.post(ROOMS + "get-or-create-group/", {"pharmacy_id": self.pharmacy.id}, format="json")
        second = c.post(ROOMS + "get-or-create-group/", {"pharmacy_id": self.pharmacy.id}, format="json")
        self.assertEqual((first.status_code, second.status_code), (201, 200))
        self.assertEqual(first.json()["id"], second.json()["id"])
        self.assertEqual(Conversation.objects.filter(pharmacy=self.pharmacy, type="GROUP").count(), 1)

    def test_member_without_a_staff_employment_type_is_refused(self):
        # PHARMACY_STAFF_EMPLOYMENT_TYPES = FULL_TIME / PART_TIME / CASUAL; locums etc. are not "staff" here.
        Membership.objects.filter(pk=self.alice_m.pk).update(employment_type="LOCUM")
        res = client_for(self.alice).post(
            ROOMS + "get-or-create-group/", {"pharmacy_id": self.pharmacy.id}, format="json")
        self.assertEqual(res.status_code, 403)

    def test_outsider_cannot_open_the_community_chat(self):
        res = client_for(self.no_role).post(
            ROOMS + "get-or-create-group/", {"pharmacy_id": self.pharmacy.id}, format="json")
        self.assertEqual(res.status_code, 403)

    def test_owner_can_open_the_community_chat(self):
        res = client_for(self.owner).post(
            ROOMS + "get-or-create-group/", {"pharmacy_id": self.pharmacy.id}, format="json")
        self.assertIn(res.status_code, (200, 201))

    def test_chat_participants_lists_memberships_sharing_my_rooms(self):
        self.dm(self.alice, self.bob)
        ids = sorted(r["id"] for r in self.rows(client_for(self.alice).get(PARTICIPANTS)))
        self.assertEqual(ids, sorted([self.alice_m.id, self.bob_m.id]))
        self.assertEqual(self.rows(client_for(self.no_role).get(PARTICIPANTS)), [])


class ChatContactPrivacyTests(ChatBase):
    def test_new_messages_and_legacy_history_hide_email_without_deleting_history(self):
        room = self.dm(self.alice, self.bob).json()['id']
        api = client_for(self.alice)
        sent = api.post(MESSAGES, {'conversation': room, 'body': 'Write to worker@example.test'}, format='json')
        self.assertEqual(sent.status_code, 201, sent.data)
        self.assertEqual(sent.data['body'], 'Write to [email hidden]')
        self.assertEqual(Message.objects.get(pk=sent.data['id']).body, 'Write to [email hidden]')
        legacy = Message.objects.create(conversation_id=room, sender=self.alice_m,
                                        body='Old worker@example.test', original_body='Before private@example.test', is_edited=True)
        rows = self.rows(client_for(self.bob).get(f'{ROOMS}{room}/messages/'))
        old = next(row for row in rows if row['id'] == legacy.pk)
        self.assertEqual(old['body'], 'Old [email hidden]')
        self.assertEqual(old['original_body'], 'Before [email hidden]')
        self.assertEqual(old['sender']['user_details']['email'], '')
        legacy.refresh_from_db()
        self.assertEqual(legacy.body, 'Old worker@example.test')
        room_data = client_for(self.bob).get(f'{ROOMS}{room}/').data
        self.assertNotIn('worker@example.test', str(room_data))

    def test_shared_text_sanitizer_preserves_emoji_and_masks_address(self):
        from chat.text import sanitize_chat_text
        self.assertEqual(sanitize_chat_text('Thanks 🙂 <b>team</b> worker@example.test'),
                         'Thanks 🙂 team [email hidden]')


class UnreadRoomSummaryTests(ChatBase):
    def test_total_is_authorized_and_independent_of_pagination(self):
        def make_room(title, sender, members):
            room = Conversation.objects.create(type=Conversation.Type.GROUP, title=title)
            for membership in members:
                Participant.objects.create(conversation=room, membership=membership)
            Message.objects.create(conversation=room, sender=sender, body=title)
            return room

        first = make_room("First unread", self.bob_m, [self.alice_m, self.bob_m])
        Message.objects.create(conversation=first, sender=self.bob_m, body="another")
        second = make_room("Second unread", self.bob_m, [self.alice_m, self.bob_m])
        read = make_room("Read room", self.bob_m, [self.alice_m, self.bob_m])
        own = make_room("Own message", self.alice_m, [self.alice_m, self.bob_m])
        _, foreign = make_owner_with_pharmacy("Private pharmacy")
        _, foreign_member = make_staff_member(foreign)
        _, foreign_peer = make_staff_member(foreign)
        inaccessible = make_room("Private", foreign_member, [foreign_member, foreign_peer])
        api = client_for(self.alice)
        self.assertEqual(api.post(f"{ROOMS}{read.pk}/read/").status_code, 200)
        response = api.get(ROOMS, {"unread": 1, "page_size": 1})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["unread_total"], 3)
        self.assertEqual(response.data["count"], 2)
        self.assertEqual(len(response.data["results"]), 1)
        other_page = api.get(ROOMS, {"unread": 1, "page_size": 1, "page": 2})
        self.assertEqual(other_page.data["unread_total"], 3)
        rows = response.data["results"] + other_page.data["results"]
        self.assertEqual({row["id"]: row["unread_count"] for row in rows},
                         {first.pk: 2, second.pk: 1})
        ordinary = self.rows(api.get(ROOMS))
        self.assertTrue({read.pk, own.pk}.issubset({row["id"] for row in ordinary}))
        self.assertNotIn(inaccessible.pk, {row["id"] for row in ordinary})
        self.assertEqual(client_for(self.no_role).get(ROOMS, {"unread": 1}).data["unread_total"], 0)
        self.assertEqual(api.post(f"{ROOMS}{first.pk}/read/").status_code, 200)
        self.assertEqual(api.get(ROOMS, {"unread": 1}).data["unread_total"], 1)


class ChatNotificationRoutingTests(ChatBase):
    def test_mixed_role_group_notifications_have_recipient_routes(self):
        from notifications.models import Notification

        created = client_for(self.owner).post(
            ROOMS, {"title": "Team links", "participants": [self.alice_m.pk, self.bob_m.pk]},
            format="json",
        )
        self.assertEqual(created.status_code, 201, created.data)
        room_id = created.data["id"]
        with self.captureOnCommitCallbacks(execute=True):
            sent = client_for(self.bob).post(
                MESSAGES, {"conversation": room_id, "body": "Team update"}, format="json",
            )
        self.assertEqual(sent.status_code, 201, sent.data)
        notifications = Notification.objects.filter(payload__message_id=sent.data["id"])
        self.assertEqual(notifications.count(), 2)
        self.assertEqual(
            dict(notifications.values_list("user_id", "action_url")),
            {
                self.owner.pk: f"/dashboard/owner/chat?conversationId={room_id}",
                self.alice.pk: f"/dashboard/otherstaff/chat?conversationId={room_id}",
            },
        )


class ChatMuteTests(ChatBase):
    def setUp(self):
        super().setUp()
        self.room = self.dm(self.alice, self.bob).json()['id']
        self.url = f'{ROOMS}{self.room}/mute/'
        self.global_url = ROOMS + 'notification-preference/'

    def test_scope_server_expiry_manual_unmute_and_indefinite(self):
        from datetime import timedelta
        from django.utils import timezone
        from notifications.models import ChatNotificationMute

        alice = client_for(self.alice)
        self.assertFalse(alice.get(self.url).json()['muted'])
        self.assertFalse(ChatNotificationMute.objects.exists())
        with patch('notifications.chat_preferences.timezone.now', return_value=timezone.now()) as clock:
            response = alice.put(self.url, {'duration': '8h'}, format='json')
            self.assertEqual(response.status_code, 200, response.data)
            row = ChatNotificationMute.objects.get(user=self.alice, conversation_id=self.room)
            self.assertEqual(row.muted_until, clock.return_value + timedelta(hours=8))
            self.assertTrue(alice.get(f'{ROOMS}{self.room}/').json()['my_mute']['muted'])
            clock.return_value = row.muted_until
            self.assertFalse(alice.get(self.url).json()['muted'])
        self.assertFalse(client_for(self.bob).get(self.url).json()['muted'])
        self.assertEqual(alice.put(self.url, {'duration': 'indefinite'}, format='json').json(),
                         {'muted': True, 'muted_until': None})
        self.assertFalse(alice.put(self.url, {'duration': 'off'}, format='json').json()['muted'])
        self.assertFalse(ChatNotificationMute.objects.exists())

    def test_invalid_and_unrelated_requests_do_not_create_preferences(self):
        from notifications.models import ChatNotificationMute
        for value in (None, False, [], '1m', 'forever', '2030-01-01'):
            self.assertEqual(client_for(self.alice).put(self.url, {'duration': value}, format='json').status_code, 400)
        self.assertIn(client_for(self.no_role).put(self.url, {'duration': 'indefinite'}, format='json').status_code, (403, 404))
        self.assertIn(client_for().put(self.global_url, {'duration': 'indefinite'}, format='json').status_code, (401, 403))
        self.assertFalse(ChatNotificationMute.objects.exists())

    def test_global_and_local_mute_suppress_notices_not_messages_or_unread(self):
        from notifications.models import Notification
        from chat.realtime import authorized_participant, calculate_unread_messages

        bob = client_for(self.bob)
        alice = client_for(self.alice)
        self.assertEqual(bob.put(self.global_url, {'duration': 'indefinite'}, format='json').status_code, 200)
        self.assertEqual(bob.put(self.url, {'duration': 'indefinite'}, format='json').status_code, 200)
        self.assertFalse(alice.get(self.global_url).json()['muted'])
        # Unmuting a room does not silently undo the global choice.
        bob.put(self.url, {'duration': 'off'}, format='json')
        with patch('chat.signals.broadcast_message_badge') as badge, patch('notifications.services._send_expo_push') as push:
            with self.captureOnCommitCallbacks(execute=True):
                muted = alice.post(f'{ROOMS}{self.room}/messages/', {'body': 'still stored'}, format='json')
            self.assertEqual(muted.status_code, 201, muted.data)
            badge.assert_not_called()
            push.assert_not_called()
        self.assertFalse(Notification.objects.filter(user=self.bob, payload__message_id=muted.json()['id']).exists())
        self.assertEqual(calculate_unread_messages(authorized_participant(self.room, self.bob.pk)), 1)
        self.assertEqual(len(self.rows(bob.get(f'{ROOMS}{self.room}/messages/'))), 1)
        bob.put(self.global_url, {'duration': 'off'}, format='json')
        with self.captureOnCommitCallbacks(execute=True):
            sent = alice.post(f'{ROOMS}{self.room}/messages/', {'body': 'notify again'}, format='json')
        self.assertEqual(sent.status_code, 201, sent.data)
        self.assertEqual(Notification.objects.filter(user=self.bob, payload__message_id=sent.json()['id']).count(), 1)
        self.assertEqual(calculate_unread_messages(authorized_participant(self.room, self.bob.pk)), 2)


    def test_legacy_message_writer_uses_single_muting_aware_committed_delivery(self):
        from notifications.models import Notification
        from chat.realtime import authorized_participant, calculate_unread_messages

        bob = client_for(self.bob)
        alice = client_for(self.alice)
        bob.put(self.url, {'duration': 'indefinite'}, format='json')
        with patch('chat.signals.broadcast_room_event') as room_event, patch('chat.signals.broadcast_message_badge') as badge:
            with self.captureOnCommitCallbacks(execute=True):
                response = alice.post(MESSAGES, {'conversation': self.room, 'body': 'muted legacy writer'}, format='json')
            self.assertEqual(response.status_code, 201, response.data)
            room_event.assert_called_once()
            badge.assert_not_called()
        self.assertFalse(Notification.objects.filter(user=self.bob, payload__message_id=response.data['id']).exists())
        self.assertEqual(calculate_unread_messages(authorized_participant(self.room, self.bob.pk)), 1)

        bob.put(self.url, {'duration': 'off'}, format='json')
        with patch('chat.signals.broadcast_room_event') as room_event, patch('chat.signals.broadcast_message_badge') as badge:
            with self.captureOnCommitCallbacks(execute=True):
                response = alice.post(MESSAGES, {'conversation': self.room, 'body': 'normal legacy writer'}, format='json')
            self.assertEqual(response.status_code, 201, response.data)
            room_event.assert_called_once()
            badge.assert_called_once()
        self.assertEqual(Notification.objects.filter(user=self.bob, payload__message_id=response.data['id']).count(), 1)


@override_settings(AHPRA_ENFORCEMENT_ENABLED=True)
class ChatSuspendedTeamTests(ChatBase):
    """Suspension limits current communication, not historical evidence."""

    def setUp(self):
        super().setUp()
        from onboarding.models import OtherStaffOnboarding
        self.profile = OtherStaffOnboarding.objects.get(user=self.alice)
        self.profile.role_type = 'INTERN'
        self.profile.save(update_fields=['role_type'])
        self.outside_owner, self.outside_pharmacy = make_owner_with_pharmacy('Outside')
        self.outside_contact = Membership.objects.create(
            user=self.alice, pharmacy=self.outside_pharmacy, role='INTERN',
            employment_type='LOCUM', status=Membership.Status.ACCEPTED, is_active=True,
        )
        self.team = self.dm(self.alice, self.bob).data['id']
        self.team_admin = self.dm(self.alice, self.owner).data['id']
        self.outside = self.dm(self.alice, self.outside_owner).data['id']
        response = client_for(self.alice).post(MESSAGES, {
            'conversation': self.outside, 'body': 'Existing history',
        }, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.old_message = response.data['id']

    def state_for(self, profile):
        return {'state': 'suspended' if profile is not None and profile.user_id == self.alice.pk else 'ok'}

    def test_suspension_keeps_own_team_and_owner_but_not_external_favourite(self):
        api = client_for(self.alice)
        with patch('onboarding.verification.state.ahpra_state', side_effect=self.state_for):
            for room in (self.team, self.team_admin):
                self.assertTrue(api.get(f'{ROOMS}{room}/').data['can_write'])
                self.assertEqual(api.post(f'{ROOMS}{room}/messages/', {'body': 'Team update'}, format='json').status_code, 201)
            self.assertEqual(self.dm(self.alice, self.outside_owner).status_code, 403)
            self.assertEqual(self.dm(self.outside_owner, self.alice).status_code, 403)
            for user in (self.alice, self.outside_owner):
                client = client_for(user)
                self.assertFalse(client.get(f'{ROOMS}{self.outside}/').data['can_write'])
                self.assertEqual(client.get(f'{ROOMS}{self.outside}/messages/').status_code, 200)
                self.assertEqual(client.post(MESSAGES, {
                    'conversation': self.outside, 'body': 'Outside message',
                }, format='json').status_code, 403)
                self.assertEqual(client.post(f'{ROOMS}{self.outside}/messages/', {
                    'body': 'Outside message',
                }, format='json').status_code, 403)
                self.assertEqual(client.put(f'{MESSAGES}{self.old_message}/react/', {
                    'reaction': '👍',
                }, format='json').status_code, 403)
            self.assertEqual(Message.objects.get(pk=self.old_message).body, 'Existing history')

    def test_custom_group_must_be_a_current_internal_team(self):
        from chat.realtime import writable_participant

        inside = Conversation.objects.create(type='GROUP', title='Team')
        Participant.objects.create(conversation=inside, membership=self.alice_m)
        Participant.objects.create(conversation=inside, membership=self.bob_m)
        outside_member, outside_membership = make_staff_member(self.outside_pharmacy)
        mixed = Conversation.objects.create(type='GROUP', title='Cross pharmacy')
        Participant.objects.create(conversation=mixed, membership=self.alice_m)
        Participant.objects.create(conversation=mixed, membership=outside_membership)
        with patch('onboarding.verification.state.ahpra_state', side_effect=self.state_for):
            self.assertIsNotNone(writable_participant(inside.pk, self.alice.pk))
            self.assertIsNone(writable_participant(mixed.pk, self.alice.pk))
            Membership.objects.filter(pk=self.alice_m.pk).update(is_active=False)
            self.assertIsNone(writable_participant(inside.pk, self.alice.pk))


class ChatReportIntakeTests(ChatBase):
    def setUp(self):
        super().setUp()
        self.room = self.dm(self.alice, self.bob).data['id']
        self.message = client_for(self.alice).post(MESSAGES, {
            'conversation': self.room, 'body': 'Preserve moderation evidence',
        }, format='json').data['id']
        self.message_url = f'{MESSAGES}{self.message}/report/'
        self.user_url = f'{ROOMS}{self.room}/report-user/'

    def test_message_report_is_private_retry_safe_and_survives_chat_deletion(self):
        from chat.models import ChatReport
        api = client_for(self.bob)
        self.assertEqual(api.post(self.message_url, {'reason': 'harassment'}, format='json').status_code, 201)
        self.assertEqual(api.post(self.message_url, {'reason': 'privacy'}, format='json').status_code, 200)
        report = ChatReport.objects.get()
        self.assertEqual((report.reporter_id, report.reported_user_id, report.message_id, report.reason),
                         (self.bob.pk, self.alice.pk, self.message, 'harassment'))
        self.assertEqual(report.reported_body, 'Preserve moderation evidence')
        # The report doesn't alter the message or reveal a reporter to the sender.
        self.assertFalse(Message.objects.get(pk=self.message).is_deleted)
        sender_view = client_for(self.alice).get(f'{MESSAGES}{self.message}/').data
        self.assertNotIn('reports', sender_view)
        self.assertNotIn('reported', sender_view)
        Conversation.objects.filter(pk=self.room).delete()
        report.refresh_from_db()
        self.assertEqual(report.reported_body, 'Preserve moderation evidence')

    def test_report_user_is_limited_to_current_participants(self):
        from chat.models import ChatReport
        api = client_for(self.bob)
        payload = {'user_id': self.alice.pk, 'reason': 'spam', 'details': 'Unwanted messages'}
        self.assertEqual(api.post(self.user_url, payload, format='json').status_code, 201)
        self.assertEqual(api.post(self.user_url, payload, format='json').status_code, 200)
        self.assertEqual(api.post(self.user_url, {**payload, 'user_id': self.no_role.pk}, format='json').status_code, 403)
        self.assertEqual(api.post(self.user_url, {**payload, 'user_id': self.bob.pk}, format='json').status_code, 400)
        self.assertEqual(ChatReport.objects.count(), 1)

    def test_outsider_and_malformed_reports_do_not_create_intake(self):
        from chat.models import ChatReport
        self.assertIn(client_for(self.no_role).post(self.message_url, {'reason': 'spam'}, format='json').status_code, (403, 404))
        self.assertIn(client_for().post(self.message_url, {'reason': 'spam'}, format='json').status_code, (401, 403))
        api = client_for(self.bob)
        for payload in ({}, {'reason': 'unknown'}, {'reason': 'privacy', 'details': 'x' * 501},
                        {'reason': 'spam', 'user_id': self.no_role.pk}):
            self.assertEqual(api.post(self.message_url, payload, format='json').status_code, 400)
        self.assertFalse(ChatReport.objects.exists())

    def test_empty_and_read_only_conversations_still_allow_participant_reports(self):
        from chat.models import ChatReport
        Message.objects.filter(conversation_id=self.room).delete()
        # Revocation of the team relationship makes the remaining participant's
        # history read-only; it does not prevent reporting the other participant.
        from chat.private_blocks import block_chat_contact
        block_chat_contact(actor_id=self.alice.pk, room_id=self.room, target_id=self.bob.pk)
        response = client_for(self.bob).post(self.user_url, {
            'user_id': self.alice.pk, 'reason': 'harassment',
        }, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        self.assertIsNone(ChatReport.objects.get().message_id)

    def test_review_queue_notifies_authorized_moderators_once_without_report_content(self):
        from django.contrib.auth.models import Permission
        from notifications.models import AlertEvent
        from notifications.alerts import deliver_alert_email
        reviewer = make_user('OWNER', is_staff=True)
        reviewer.user_permissions.add(Permission.objects.get(content_type__app_label='chat', codename='change_chatreport'))
        merely_staff = make_user('OWNER', is_staff=True)
        for _ in range(2):
            client_for(self.bob).post(self.message_url, {'reason': 'harassment', 'details': 'Private details'}, format='json')
        event = AlertEvent.objects.get(kind='chat_report_created')
        self.assertEqual(event.user_id, reviewer.pk)
        self.assertFalse(AlertEvent.objects.filter(user=merely_staff).exists())
        self.assertNotIn('Private details', event.notification.body)
        self.assertNotIn('Preserve moderation evidence', event.notification.body)
        reviewer.user_permissions.clear()
        with patch('notifications.alerts.send_mail') as send:
            deliver_alert_email(event.pk)
        send.assert_not_called()
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'skipped')

    def test_named_claim_is_authorized_idempotent_and_audited(self):
        from chat.models import ChatReport, ChatReportReview
        from chat.moderation import claim_chat_report, resolve_chat_report
        from rest_framework.exceptions import PermissionDenied
        client_for(self.bob).post(self.message_url, {'reason': 'spam'}, format='json')
        report = ChatReport.objects.get()
        with self.assertRaises(PermissionDenied):
            claim_chat_report(report.pk, self.owner)
        first = make_user('OWNER', is_staff=True, is_superuser=True)
        second = make_user('OWNER', is_staff=True, is_superuser=True)
        self.assertTrue(claim_chat_report(report.pk, first))
        self.assertFalse(claim_chat_report(report.pk, second))
        self.assertFalse(claim_chat_report(report.pk, first))
        report.refresh_from_db()
        self.assertEqual(report.assigned_to_id, first.pk)
        self.assertIsNotNone(report.assigned_at)
        self.assertTrue(resolve_chat_report(report.pk, first))
        self.assertFalse(resolve_chat_report(report.pk, second))
        self.assertEqual(list(ChatReportReview.objects.filter(report=report).order_by('pk').values_list('action', flat=True)), ['claimed', 'resolved'])

    def test_resolution_is_audited_and_does_not_replace_first_actor(self):
        from django.contrib.admin.sites import AdminSite
        from django.contrib.admin.models import LogEntry
        from types import SimpleNamespace
        from chat.admin import ChatReportAdmin
        from chat.models import ChatReport
        client_for(self.bob).post(self.message_url, {'reason': 'harassment'}, format='json')
        admin = ChatReportAdmin(ChatReport, AdminSite())
        first = make_user('OWNER', is_staff=True, is_superuser=True)
        second = make_user('OWNER', is_staff=True, is_superuser=True)
        admin.resolve_reports(SimpleNamespace(user=first), ChatReport.objects.all())
        admin.resolve_reports(SimpleNamespace(user=second), ChatReport.objects.all())
        report = ChatReport.objects.get()
        self.assertEqual(report.resolved_by_id, first.pk)
        self.assertIsNotNone(report.resolved_at)
        self.assertEqual(LogEntry.objects.filter(user=first, object_id=str(report.pk)).count(), 1)


class PrivateChatBlockTests(ChatBase):
    def setUp(self):
        super().setUp()
        self.room = self.dm(self.alice, self.bob).data['id']
        self.message = client_for(self.alice).post(MESSAGES, {
            'conversation': self.room, 'body': 'Keep history',
        }, format='json').data['id']
        self.group = Conversation.objects.create(type='GROUP', title='Shared team')
        Participant.objects.create(conversation=self.group, membership=self.alice_m)
        Participant.objects.create(conversation=self.group, membership=self.bob_m)
        self.url = f'{ROOMS}{self.room}/block-user/'
        self.list_url = ROOMS + 'blocked-contacts/'

    def test_private_block_hides_only_own_dm_and_denies_both_writers(self):
        from chat.models import ChatBlock
        from chat.realtime import authorized_participant, writable_participant

        alice, bob = client_for(self.alice), client_for(self.bob)
        for _ in range(2):
            self.assertEqual(alice.post(self.url, {'user_id': self.bob.pk}, format='json').status_code, 200)
        self.assertEqual(ChatBlock.objects.count(), 1)
        self.assertEqual(alice.get(self.list_url).data['results'][0]['user_id'], self.bob.pk)
        self.assertEqual(bob.get(self.list_url).data['results'], [])
        self.assertEqual(alice.get(f'{ROOMS}{self.room}/').status_code, 404)
        self.assertEqual(alice.get(f'{MESSAGES}{self.message}/').status_code, 404)
        self.assertIsNone(authorized_participant(self.room, self.alice.pk))
        self.assertIsNone(writable_participant(self.room, self.bob.pk))
        self.assertFalse(bob.get(f'{ROOMS}{self.room}/').data['can_write'])
        self.assertNotIn('blocked', bob.get(f'{ROOMS}{self.room}/').data)
        self.assertEqual(bob.get(f'{MESSAGES}{self.message}/').data['body'], 'Keep history')
        for sender, target in ((self.alice, self.bob), (self.bob, self.alice)):
            self.assertEqual(self.dm(sender, target).status_code, 403)
            self.assertIn(client_for(sender).post(MESSAGES, {'conversation': self.room, 'body': 'no'}, format='json').status_code, (403, 404))
            self.assertIn(client_for(sender).post(f'{ROOMS}{self.room}/messages/', {'body': 'no'}, format='json').status_code, (403, 404))
        self.assertEqual(bob.put(f'{MESSAGES}{self.message}/react/', {'reaction': '👍'}, format='json').status_code, 403)
        self.assertEqual(alice.post(f'{ROOMS}{self.group.pk}/messages/', {'body': 'Team update'}, format='json').status_code, 201)
        self.assertEqual(bob.get(f'{ROOMS}{self.group.pk}/messages/').status_code, 200)
        self.assertEqual(bob.delete(f'{self.list_url}{self.alice.pk}/').status_code, 204)
        self.assertEqual(ChatBlock.objects.count(), 1)
        self.assertEqual(alice.delete(f'{self.list_url}{self.bob.pk}/').status_code, 204)
        self.assertTrue(alice.get(f'{ROOMS}{self.room}/').data['can_write'])
        self.assertEqual(alice.get(f'{MESSAGES}{self.message}/').data['body'], 'Keep history')

    def test_block_scope_self_outsiders_and_independent_preferences(self):
        from chat.models import ChatBlock
        alice, bob = client_for(self.alice), client_for(self.bob)
        self.assertEqual(alice.post(self.url, {'user_id': self.alice.pk}, format='json').status_code, 400)
        self.assertEqual(alice.post(self.url, {'user_id': self.no_role.pk}, format='json').status_code, 403)
        self.assertEqual(client_for(self.no_role).post(self.url, {'user_id': self.bob.pk}, format='json').status_code, 403)
        self.assertFalse(ChatBlock.objects.exists())
        self.assertEqual(alice.post(f'{ROOMS}{self.group.pk}/block-user/', {'user_id': self.bob.pk}, format='json').status_code, 200)
        self.assertEqual(bob.post(f'{ROOMS}{self.group.pk}/block-user/', {'user_id': self.alice.pk}, format='json').status_code, 200)
        self.assertEqual(ChatBlock.objects.count(), 2)
        alice.delete(f'{self.list_url}{self.bob.pk}/')
        self.assertEqual(ChatBlock.objects.count(), 1)
        self.assertEqual(alice.get(f'{ROOMS}{self.room}/').status_code, 200)
        self.assertFalse(alice.get(f'{ROOMS}{self.room}/').data['can_write'])
        self.assertEqual(bob.get(f'{ROOMS}{self.room}/').status_code, 404)

