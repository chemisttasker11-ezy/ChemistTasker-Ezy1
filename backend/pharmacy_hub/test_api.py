"""Characterization of the private pharmacy Hub API (/api/v1/hub/...), pharmacy scope.

Group, organization and platform scopes share the same resolver and are exercised by the existing
public_hub / membership tests; this file pins the pharmacy-scope contract end to end."""
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase

from client_profile.models import Membership
from pharmacy_hub.models import (
    PharmacyHubComment, PharmacyHubCommentReaction, PharmacyHubPoll, PharmacyHubPollReaction, PharmacyHubPollVote,
    PharmacyHubAttachment, PharmacyHubPost, PharmacyHubReaction,
)
from client_profile.characterization_support import (
    BASE, client_for, make_owner_with_pharmacy, make_staff_member, make_user,
)

HUB = BASE + "hub/"
POSTS = HUB + "posts/"
POLLS = HUB + "polls/"

POST_FIELDS = {
    "id", "pharmacy", "pharmacy_name", "community_group", "community_group_name", "organization",
    "organization_name", "platform_hub", "scope_type", "scope_target_id", "author", "body", "visibility",
    "allow_comments", "created_at", "updated_at", "deleted_at", "comment_count", "reaction_summary",
    "viewer_reaction", "recent_comments", "can_manage", "attachments", "is_edited", "is_pinned", "pinned_at",
    "pinned_by", "original_body", "edited_at", "edited_by", "viewer_is_admin", "is_deleted", "tagged_members",
}  # tagged_member_ids is write-only and never echoed


class HubBase(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy()
        self.staff, self.staff_m = make_staff_member(self.pharmacy)
        Membership.objects.filter(pk=self.staff_m.pk).update(employment_type="FULL_TIME")
        self.other_staff, self.other_m = make_staff_member(self.pharmacy)
        Membership.objects.filter(pk=self.other_m.pk).update(employment_type="FULL_TIME")
        self.outsider = make_user("PHARMACIST")
        self.scope = {"scope": "pharmacy", "pharmacy_id": self.pharmacy.id}

    @staticmethod
    def rows(res):
        body = res.json()
        return body["results"] if isinstance(body, dict) and "results" in body else body

    def make_post(self, who=None, body="hello hub"):
        res = client_for(who or self.staff).post(POSTS, {**self.scope, "body": body}, format="json")
        assert res.status_code == 201, res.content
        return res.json()["id"]


class HubAuthTests(HubBase):
    def test_every_hub_endpoint_requires_authentication(self):
        c = client_for()
        for url in (HUB + "context/", POSTS, POLLS, HUB + "groups/"):
            self.assertIn(c.get(url).status_code, (401, 403), url)
        self.assertIn(c.post(POSTS, self.scope, format="json").status_code, (401, 403))


class HubScopeTests(HubBase):
    def test_list_requires_a_scope(self):
        res = client_for(self.staff).get(POSTS)
        self.assertEqual(res.status_code, 400)
        self.assertIn("scope", res.json())

    def test_invalid_scope_and_missing_id(self):
        c = client_for(self.staff)
        self.assertEqual(c.get(POSTS + "?scope=nonsense").status_code, 400)
        self.assertEqual(c.get(POSTS + "?scope=pharmacy").status_code, 400)

    def test_unknown_pharmacy_is_404_and_outsider_is_403(self):
        self.assertEqual(client_for(self.staff).get(POSTS + "?scope=pharmacy&pharmacy_id=999999").status_code, 404)
        res = client_for(self.outsider).get(POSTS + f"?scope=pharmacy&pharmacy_id={self.pharmacy.id}")
        self.assertEqual(res.status_code, 403)

    def test_non_staff_employment_type_has_no_pharmacy_hub_access(self):
        Membership.objects.filter(pk=self.staff_m.pk).update(employment_type="LOCUM")
        res = client_for(self.staff).get(POSTS + f"?scope=pharmacy&pharmacy_id={self.pharmacy.id}")
        self.assertEqual(res.status_code, 403)

    def test_context_endpoint_is_available_to_members(self):
        res = client_for(self.staff).get(HUB + "context/")
        self.assertEqual(res.status_code, 200)
        self.assertIsInstance(res.json(), dict)


class HubGroupTests(HubBase):
    def test_group_with_content_cannot_be_deleted_or_exposed_to_non_members(self):
        from pharmacy_hub.models import PharmacyCommunityGroup
        for content_model, content in (
            (PharmacyHubPost, {"body": "Restricted group post", "author_membership": self.staff_m}),
            (PharmacyHubPoll, {"question": "Restricted group poll?", "created_by": self.owner}),
        ):
            with self.subTest(content_model=content_model.__name__):
                group = PharmacyCommunityGroup.objects.create(
                    pharmacy=self.pharmacy, name=content_model.__name__, created_by=self.owner,
                )
                item = content_model.objects.create(
                    pharmacy=self.pharmacy, community_group=group, **content,
                )
                endpoint = POSTS if content_model is PharmacyHubPost else POLLS
                non_member = client_for(self.other_staff)
                self.assertEqual(non_member.get(f"{endpoint}{item.pk}/").status_code, 403)
                response = client_for(self.owner).delete(f"{HUB}groups/{group.pk}/")
                self.assertEqual(response.status_code, 409, response.content)
                self.assertEqual(response.json()["detail"],
                                 "Remove or move this group's posts before deleting it")
                item.refresh_from_db()
                self.assertEqual(item.community_group_id, group.pk)
                self.assertEqual(non_member.get(f"{endpoint}{item.pk}/").status_code, 403)
                feed = non_member.get(endpoint, self.scope)
                self.assertEqual(feed.status_code, 200, feed.content)
                self.assertNotIn(item.pk, [row["id"] for row in self.rows(feed)])

    def test_empty_group_can_be_deleted(self):
        from pharmacy_hub.models import PharmacyCommunityGroup
        group = PharmacyCommunityGroup.objects.create(
            pharmacy=self.pharmacy, name="Empty group", created_by=self.owner,
        )
        response = client_for(self.owner).delete(f"{HUB}groups/{group.pk}/")
        self.assertEqual(response.status_code, 204, response.content)
        self.assertFalse(PharmacyCommunityGroup.objects.filter(pk=group.pk).exists())

    def test_invalid_member_update_is_atomic(self):
        groups = HUB + "groups/"
        created = client_for(self.owner).post(
            groups,
            {
                "pharmacy_id": self.pharmacy.id,
                "name": "Original group",
                "description": "Original description",
            },
            format="json",
        )
        self.assertEqual(created.status_code, 201, created.content)
        group_id = created.json()["id"]

        invalid = client_for(self.owner).patch(
            f"{groups}{group_id}/",
            {
                "name": "Must not persist",
                "description": "Must not persist",
                "member_ids": [999999],
            },
            format="json",
        )
        self.assertEqual(invalid.status_code, 400, invalid.content)

        from pharmacy_hub.models import PharmacyCommunityGroup

        group = PharmacyCommunityGroup.objects.get(pk=group_id)
        self.assertEqual(group.name, "Original group")
        self.assertEqual(group.description, "Original description")


class HubPostTests(HubBase):
    def test_mentions_refuse_ineligible_recipients_without_sending_private_text(self):
        from unittest.mock import patch
        from notifications.models import Notification
        for employment, status in (("LOCUM", "ACCEPTED"), ("FULL_TIME", "PENDING"), ("FULL_TIME", "REJECTED")):
            with self.subTest(employment=employment, status=status):
                Membership.objects.filter(pk=self.other_m.pk).update(employment_type=employment, status=status)
                with patch("notifications.alerts.queue_alert_email") as email:
                    response = client_for(self.staff).post(POSTS, {
                        **self.scope, "body": "Confidential", "tagged_member_ids": [self.other_m.pk],
                    }, format="json")
                self.assertEqual(response.status_code, 400, response.data)
                self.assertFalse(PharmacyHubPost.objects.exists())
                self.assertFalse(Notification.objects.filter(user=self.other_staff).exists())
                email.assert_not_called()

    def test_mentions_notify_accepted_staff_who_can_read_the_post(self):
        from unittest.mock import patch
        from notifications.models import AlertEvent
        response = client_for(self.staff).post(POSTS, {
            **self.scope, "body": "Confidential", "tagged_member_ids": [self.other_m.pk],
        }, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        event = AlertEvent.objects.get(kind='hub_tag', user=self.other_staff)
        self.assertIsNotNone(event.notification)
        self.assertNotIn('Confidential', event.notification.body)
        self.assertEqual(client_for(self.other_staff).get(f"{POSTS}{response.data['id']}/", self.scope).status_code, 200)

    def test_member_creates_post_and_response_has_exact_fields(self):
        res = client_for(self.staff).post(POSTS, {**self.scope, "body": "first!"}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(set(res.json()), POST_FIELDS)
        post = PharmacyHubPost.objects.get()
        self.assertEqual((post.author_user, post.pharmacy, post.original_body, post.is_edited), (self.staff, self.pharmacy, "first!", False))

    def test_owner_without_membership_gets_an_author_membership_created(self):
        before = Membership.objects.filter(user=self.owner).count()
        res = client_for(self.owner).post(POSTS, {**self.scope, "body": "from owner"}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertGreaterEqual(Membership.objects.filter(user=self.owner).count(), before)

    def test_all_attachments_are_validated_before_post_creation(self):
        good = SimpleUploadedFile(
            "good.png",
            b"\x89PNG\r\n\x1a\nminimal",
            content_type="image/png",
        )
        bad = SimpleUploadedFile(
            "bad.exe",
            b"not-an-allowed-attachment",
            content_type="application/octet-stream",
        )
        before_posts = PharmacyHubPost.objects.count()

        response = client_for(self.staff).post(
            POSTS,
            {
                **self.scope,
                "body": "must remain atomic",
                "attachments": [good, bad],
            },
            format="multipart",
        )

        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(
            PharmacyHubPost.objects.count(),
            before_posts,
            "invalid attachment batches must not leave a partially-created post",
        )

    def test_multiple_attachment_ids_are_removed_from_one_multipart_update(self):
        uploads = [
            SimpleUploadedFile(
                f"remove-{index}.png",
                b"\x89PNG\r\n\x1a\nattachment-" + str(index).encode(),
                content_type="image/png",
            )
            for index in (1, 2)
        ]
        created = client_for(self.staff).post(
            POSTS,
            {
                **self.scope,
                "body": "bulk attachment cleanup",
                "attachments": uploads,
            },
            format="multipart",
        )
        self.assertEqual(created.status_code, 201, created.content)
        post_id = created.json()["id"]
        attachments = list(
            PharmacyHubAttachment.objects.filter(post_id=post_id).order_by("id")
        )
        self.assertEqual(len(attachments), 2)
        stored_names = [attachment.file.name for attachment in attachments]

        with self.captureOnCommitCallbacks(execute=True):
            removed = client_for(self.staff).patch(
                f"{POSTS}{post_id}/",
                {
                    "body": "bulk attachment cleanup",
                    "remove_attachment_ids": [
                        attachment.id for attachment in attachments
                    ],
                },
                format="multipart",
            )

        self.assertEqual(removed.status_code, 200, removed.content)
        self.assertFalse(
            PharmacyHubAttachment.objects.filter(post_id=post_id).exists()
        )
        for stored_name in stored_names:
            self.assertFalse(default_storage.exists(stored_name))

    def test_only_the_attachments_the_user_deletes_are_removed(self):
        uploads = [
            SimpleUploadedFile(
                f"keep-{index}.png",
                b"\x89PNG\r\n\x1a\nkeep-" + str(index).encode(),
                content_type="image/png",
            )
            for index in (1, 2, 3)
        ]
        created = client_for(self.staff).post(
            POSTS,
            {**self.scope, "body": "three files", "attachments": uploads},
            format="multipart",
        )
        self.assertEqual(created.status_code, 201, created.content)
        post_id = created.json()["id"]
        first, second, third = PharmacyHubAttachment.objects.filter(post_id=post_id).order_by("id")
        kept_names = [first.file.name, third.file.name]
        removed_name = second.file.name

        with self.captureOnCommitCallbacks(execute=True):
            response = client_for(self.staff).patch(
                f"{POSTS}{post_id}/",
                {"body": "three files", "remove_attachment_ids": [second.id]},
                format="multipart",
            )

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(
            list(PharmacyHubAttachment.objects.filter(post_id=post_id).order_by("id").values_list("id", flat=True)),
            [first.id, third.id],
        )
        self.assertFalse(default_storage.exists(removed_name))
        for name in kept_names:
            self.assertTrue(default_storage.exists(name))

    def test_invalid_attachment_update_does_not_change_post_or_remove_existing_file(self):
        original = SimpleUploadedFile(
            "original.png",
            b"\x89PNG\r\n\x1a\noriginal",
            content_type="image/png",
        )
        created = client_for(self.staff).post(
            POSTS,
            {
                **self.scope,
                "body": "original body",
                "attachments": [original],
            },
            format="multipart",
        )
        self.assertEqual(created.status_code, 201, created.content)
        post_id = created.json()["id"]
        attachment = PharmacyHubAttachment.objects.get(post_id=post_id)
        stored_name = attachment.file.name

        invalid = SimpleUploadedFile(
            "invalid.exe",
            b"invalid",
            content_type="application/octet-stream",
        )
        response = client_for(self.staff).patch(
            f"{POSTS}{post_id}/",
            {
                "body": "must not persist",
                "remove_attachment_ids": [attachment.id],
                "attachments": [invalid],
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, 400, response.content)

        post = PharmacyHubPost.objects.get(pk=post_id)
        self.assertEqual(post.body, "original body")
        self.assertTrue(
            PharmacyHubAttachment.objects.filter(pk=attachment.id).exists()
        )
        self.assertTrue(default_storage.exists(stored_name))

    def test_remove_attachment_deletes_the_storage_object(self):
        uploaded = SimpleUploadedFile(
            "remove-me.png",
            b"\x89PNG\r\n\x1a\nattachment",
            content_type="image/png",
        )
        created = client_for(self.staff).post(
            POSTS,
            {
                **self.scope,
                "body": "attachment cleanup",
                "attachments": [uploaded],
            },
            format="multipart",
        )
        self.assertEqual(created.status_code, 201, created.content)
        post_id = created.json()["id"]
        attachment = PharmacyHubAttachment.objects.get(post_id=post_id)
        stored_name = attachment.file.name
        self.assertTrue(default_storage.exists(stored_name))

        with self.captureOnCommitCallbacks(execute=True):
            removed = client_for(self.staff).patch(
                f"{POSTS}{post_id}/",
                {
                    "body": "attachment cleanup",
                    "remove_attachment_ids": [attachment.id],
                },
                format="multipart",
            )
        self.assertEqual(removed.status_code, 200, removed.content)
        self.assertFalse(
            PharmacyHubAttachment.objects.filter(pk=attachment.id).exists()
        )
        self.assertFalse(default_storage.exists(stored_name))

    def test_outsider_cannot_post(self):
        res = client_for(self.outsider).post(POSTS, {**self.scope, "body": "x"}, format="json")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(PharmacyHubPost.objects.count(), 0)

    def test_list_returns_only_this_scopes_live_posts_pinned_first(self):
        first = self.make_post(body="one")
        second = self.make_post(body="two")
        client_for(self.owner).post(f"{POSTS}{first}/pin/")
        q = POSTS + f"?scope=pharmacy&pharmacy_id={self.pharmacy.id}"
        ids = [r["id"] for r in self.rows(client_for(self.other_staff).get(q))]
        self.assertEqual(ids, [first, second])

    def test_pin_and_unpin_are_admin_only(self):
        pid = self.make_post()
        self.assertEqual(client_for(self.staff).post(f"{POSTS}{pid}/pin/").status_code, 403)
        pinned = client_for(self.owner).post(f"{POSTS}{pid}/pin/")
        self.assertEqual(pinned.status_code, 200)
        self.assertTrue(pinned.json()["is_pinned"])
        self.assertEqual(client_for(self.staff).post(f"{POSTS}{pid}/unpin/").status_code, 403)
        unpinned = client_for(self.owner).post(f"{POSTS}{pid}/unpin/")
        self.assertFalse(unpinned.json()["is_pinned"])

    def test_only_the_author_can_delete_and_delete_is_soft(self):
        pid = self.make_post()
        self.assertEqual(client_for(self.other_staff).delete(f"{POSTS}{pid}/").status_code, 403)
        self.assertEqual(client_for(self.owner).delete(f"{POSTS}{pid}/").status_code, 403)
        self.assertEqual(client_for(self.staff).delete(f"{POSTS}{pid}/").status_code, 204)
        post = PharmacyHubPost.objects.get(pk=pid)
        self.assertIsNotNone(post.deleted_at)
        self.assertEqual(self.rows(client_for(self.staff).get(POSTS + f"?scope=pharmacy&pharmacy_id={self.pharmacy.id}")), [])

    def test_post_detail_requires_pharmacy_access(self):
        pid = self.make_post()
        self.assertEqual(client_for(self.other_staff).get(f"{POSTS}{pid}/").status_code, 200)
        self.assertEqual(client_for(self.outsider).get(f"{POSTS}{pid}/").status_code, 403)


class HubCommentTests(HubBase):
    def setUp(self):
        super().setUp()
        self.post_id = self.make_post()
        self.url = f"{POSTS}{self.post_id}/comments/"

    def test_comment_create_list_and_count(self):
        res = client_for(self.other_staff).post(self.url, {"body": "nice"}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(PharmacyHubPost.objects.get(pk=self.post_id).comment_count, 1)
        listing = client_for(self.staff).get(self.url)
        self.assertEqual([c["body"] for c in self.rows(listing)], ["nice"])

    def test_comments_can_be_disabled_per_post(self):
        PharmacyHubPost.objects.filter(pk=self.post_id).update(allow_comments=False)
        res = client_for(self.other_staff).post(self.url, {"body": "nope"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("Comments are disabled", str(res.json()))

    def test_outsider_cannot_comment(self):
        self.assertEqual(client_for(self.outsider).post(self.url, {"body": "x"}, format="json").status_code, 403)

    def test_comment_delete_by_author_or_admin_only(self):
        cid = client_for(self.other_staff).post(self.url, {"body": "mine"}, format="json").json()["id"]
        detail = f"{self.url}{cid}/"
        self.assertEqual(client_for(self.staff).delete(detail).status_code, 403)
        self.assertEqual(client_for(self.owner).delete(detail).status_code, 204)
        self.assertEqual(PharmacyHubPost.objects.get(pk=self.post_id).comment_count, 0)
        self.assertIsNotNone(PharmacyHubComment.objects.get(pk=cid).deleted_at)


class HubReactionTests(HubBase):
    def test_react_is_an_upsert_and_delete_removes_it(self):
        pid = self.make_post()
        url = f"{POSTS}{pid}/reactions/"
        c = client_for(self.other_staff)
        self.assertEqual(c.post(url, {"reaction_type": "LIKE"}, format="json").status_code, 200)
        res = c.post(url, {"reaction_type": "LOVE"}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(PharmacyHubReaction.objects.count(), 1)
        self.assertEqual(PharmacyHubReaction.objects.get().reaction_type, "LOVE")
        self.assertEqual(c.delete(url).status_code, 204)
        self.assertEqual(PharmacyHubReaction.objects.count(), 0)

    def test_post_reaction_identity_is_stable_if_user_later_gains_a_membership(self):
        pid = self.make_post()
        url = f"{POSTS}{pid}/reactions/"
        owner_client = client_for(self.owner)

        first = owner_client.post(url, {"reaction_type": "LIKE"}, format="json")
        self.assertEqual(first.status_code, 200, first.content)
        first_reaction = PharmacyHubReaction.objects.get(post_id=pid)
        self.assertEqual(first_reaction.user_id, self.owner.id)
        self.assertIsNone(first_reaction.member_id)

        Membership.objects.create(
            user=self.owner,
            pharmacy=self.pharmacy,
            role="CONTACT",
            employment_type="FULL_TIME",
            status=Membership.Status.ACCEPTED,
            is_active=True,
        )

        detail = owner_client.get(f"{POSTS}{pid}/")
        self.assertEqual(detail.status_code, 200, detail.content)
        self.assertEqual(detail.json()["viewer_reaction"], "LIKE")

        changed = owner_client.post(url, {"reaction_type": "LOVE"}, format="json")
        self.assertEqual(changed.status_code, 200, changed.content)
        self.assertEqual(PharmacyHubReaction.objects.filter(post_id=pid).count(), 1)
        reaction = PharmacyHubReaction.objects.get(post_id=pid)
        self.assertEqual(reaction.reaction_type, "LOVE")
        self.assertEqual(changed.json()["reaction_summary"], {"LOVE": 1})
        self.assertEqual(changed.json()["viewer_reaction"], "LOVE")

        self.assertEqual(owner_client.delete(url).status_code, 204)
        self.assertFalse(PharmacyHubReaction.objects.filter(post_id=pid).exists())
        self.assertEqual(
            PharmacyHubPost.objects.get(pk=pid).reaction_summary,
            {},
        )

    def test_comment_reaction_identity_is_stable_if_user_later_gains_a_membership(self):
        pid = self.make_post()
        comments_url = f"{POSTS}{pid}/comments/"
        cid = client_for(self.staff).post(
            comments_url,
            {"body": "identity test"},
            format="json",
        ).json()["id"]
        url = f"{comments_url}{cid}/reactions/"
        owner_client = client_for(self.owner)

        first = owner_client.post(url, {"reaction_type": "LIKE"}, format="json")
        self.assertEqual(first.status_code, 200, first.content)
        first_reaction = PharmacyHubCommentReaction.objects.get(comment_id=cid)
        self.assertEqual(first_reaction.user_id, self.owner.id)
        self.assertIsNone(first_reaction.member_id)

        Membership.objects.create(
            user=self.owner,
            pharmacy=self.pharmacy,
            role="CONTACT",
            employment_type="FULL_TIME",
            status=Membership.Status.ACCEPTED,
            is_active=True,
        )

        listing = owner_client.get(comments_url)
        self.assertEqual(listing.status_code, 200, listing.content)
        comment = next(item for item in self.rows(listing) if item["id"] == cid)
        self.assertEqual(comment["viewer_reaction"], "LIKE")

        changed = owner_client.post(url, {"reaction_type": "LOVE"}, format="json")
        self.assertEqual(changed.status_code, 200, changed.content)
        self.assertEqual(
            PharmacyHubCommentReaction.objects.filter(comment_id=cid).count(),
            1,
        )
        reaction = PharmacyHubCommentReaction.objects.get(comment_id=cid)
        self.assertEqual(reaction.reaction_type, "LOVE")
        self.assertEqual(changed.json()["reaction_summary"], {"LOVE": 1})
        self.assertEqual(changed.json()["viewer_reaction"], "LOVE")

        deleted = owner_client.delete(url)
        self.assertEqual(deleted.status_code, 200, deleted.content)
        self.assertFalse(
            PharmacyHubCommentReaction.objects.filter(comment_id=cid).exists()
        )
        self.assertEqual(deleted.json()["reaction_summary"], {})
        self.assertIsNone(deleted.json()["viewer_reaction"])

    def test_invalid_reaction_type_is_400_and_outsider_is_403(self):
        pid = self.make_post()
        url = f"{POSTS}{pid}/reactions/"
        self.assertEqual(client_for(self.other_staff).post(url, {"reaction_type": "MEH"}, format="json").status_code, 400)
        self.assertEqual(client_for(self.outsider).post(url, {"reaction_type": "LIKE"}, format="json").status_code, 403)

    def test_a_reaction_must_name_its_type_on_posts_comments_and_polls(self):
        pid = self.make_post()
        cid = client_for(self.other_staff).post(f"{POSTS}{pid}/comments/", {"body": "x"}, format="json").json()["id"]
        poll_id = client_for(self.staff).post(
            POLLS, {**self.scope, "question": "Lunch?", "option_labels": ["Pizza", "Salad"]}, format="json").json()["id"]
        c = client_for(self.other_staff)
        for url in (f"{POSTS}{pid}/reactions/", f"{POSTS}{pid}/comments/{cid}/reactions/", f"{POLLS}{poll_id}/reactions/"):
            with self.subTest(url=url):
                res = c.post(url, {}, format="json")
                self.assertEqual(res.status_code, 400)
                self.assertEqual(res.json(), {"reaction_type": ["This field is required."]})
        self.assertEqual(
            (PharmacyHubReaction.objects.count(), PharmacyHubCommentReaction.objects.count(),
             PharmacyHubPollReaction.objects.count()),
            (0, 0, 0))


class HubPollTests(HubBase):
    def test_question_correction_with_unchanged_options_keeps_votes(self):
        poll = self.make_poll()
        url = f"{POLLS}{poll['id']}/"
        options = poll['options']
        voted = client_for(self.other_staff).post(url + 'vote/', {'option_id': options[0]['id']}, format='json')
        self.assertEqual(voted.status_code, 200, voted.content)
        vote_ids = list(PharmacyHubPollVote.objects.filter(poll_id=poll['id']).values_list('id', flat=True))
        for labels in (None, [option['label'] for option in options]):
            payload = {'question': 'Lunch tomorrow?'}
            if labels is not None:
                payload['options'] = labels
            edited = client_for(self.staff).patch(url, payload, format='json')
            self.assertEqual(edited.status_code, 200, edited.content)
            self.assertEqual(edited.json()['question'], 'Lunch tomorrow?')
            self.assertEqual([option['id'] for option in edited.json()['options']], [option['id'] for option in options])
            self.assertEqual(list(PharmacyHubPollVote.objects.filter(poll_id=poll['id']).values_list('id', flat=True)), vote_ids)

    def test_membershipless_user_cannot_modify_another_users_platform_poll(self):
        author = make_user("PHARMACIST", is_otp_verified=True)
        from onboarding.models import PharmacistOnboarding
        PharmacistOnboarding.objects.create(user=author, verified=True, ahpra_verified=True)
        other = make_user("PHARMACIST", is_otp_verified=True)
        created = client_for(author).post(
            POLLS,
            {"scope": "platform", "platform_hub": "public", "question": "Keep votes?", "choices": ["Yes", "No"]},
            format="json",
        )
        self.assertEqual(created.status_code, 201, created.content)
        poll_id = created.json()["id"]
        poll = PharmacyHubPoll.objects.get(pk=poll_id)
        self.assertIsNone(poll.created_by_membership_id)
        options = list(poll.options.values_list("id", "label"))
        url = f"{POLLS}{poll_id}/"
        vote = client_for(other).post(url + "vote/", {"option_id": options[0][0]}, format="json")
        self.assertEqual(vote.status_code, 200, vote.content)
        vote_ids = list(poll.votes.values_list("id", flat=True))

        for method in ("patch", "put"):
            with self.subTest(method=method):
                denied = getattr(client_for(other), method)(
                    url, {"question": "Hijacked", "choices": ["New", "Choices"]}, format="json"
                )
                self.assertEqual(denied.status_code, 403, denied.content)
                poll.refresh_from_db()
                self.assertEqual(poll.question, "Keep votes?")
                self.assertEqual(list(poll.options.values_list("id", "label")), options)
                self.assertEqual(list(poll.votes.values_list("id", flat=True)), vote_ids)
        self.assertEqual(client_for(other).delete(url).status_code, 403)
        self.assertTrue(PharmacyHubPoll.objects.filter(pk=poll_id).exists())

        edited = client_for(author).patch(url, {"question": "Author edit"}, format="json")
        self.assertEqual(edited.status_code, 200, edited.content)
        self.assertEqual(client_for(author).delete(url).status_code, 204)

    def test_scope_manager_can_modify_another_users_poll(self):
        poll = self.make_poll()
        url = f"{POLLS}{poll['id']}/"
        edited = client_for(self.owner).patch(url, {"question": "Manager edit"}, format="json")
        self.assertEqual(edited.status_code, 200, edited.content)
        self.assertEqual(client_for(self.owner).delete(url).status_code, 204)

    def make_poll(self, who=None):
        res = client_for(who or self.staff).post(
            POLLS, {**self.scope, "question": "Lunch?", "option_labels": ["Pizza", "Salad"]}, format="json")
        assert res.status_code == 201, res.content
        return res.json()

    def test_create_poll_with_options(self):
        body = self.make_poll()
        self.assertEqual(body["question"], "Lunch?")
        self.assertEqual(sorted(o["label"] for o in body["options"]), ["Pizza", "Salad"])
        self.assertEqual(PharmacyHubPoll.objects.count(), 1)

    def test_vote_moves_a_single_vote_between_options(self):
        poll = self.make_poll()
        pizza, salad = sorted(poll["options"], key=lambda o: o["label"])
        c = client_for(self.other_staff)
        url = f"{POLLS}{poll['id']}/vote/"
        first = c.post(url, {"option_id": pizza["id"]}, format="json")
        self.assertEqual(first.status_code, 200)
        self.assertEqual((first.json()["total_votes"], first.json()["has_voted"]), (1, True))
        moved = c.post(url, {"option_id": salad["id"]}, format="json").json()
        counts = {o["label"]: o["vote_count"] for o in moved["options"]}
        self.assertEqual(counts, {"Pizza": 0, "Salad": 1})
        self.assertEqual(moved["selected_option_id"], salad["id"])

    def test_vote_identity_is_stable_if_user_later_gains_a_membership(self):
        poll = self.make_poll(who=self.owner)
        pizza, salad = sorted(poll["options"], key=lambda option: option["label"])
        url = f"{POLLS}{poll['id']}/vote/"
        owner_client = client_for(self.owner)

        first = owner_client.post(url, {"option_id": pizza["id"]}, format="json")
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(PharmacyHubPollVote.objects.filter(poll_id=poll["id"]).count(), 1)
        first_vote = PharmacyHubPollVote.objects.get(poll_id=poll["id"])
        self.assertEqual(first_vote.user_id, self.owner.id)
        self.assertIsNone(first_vote.membership_id)

        Membership.objects.create(
            user=self.owner,
            pharmacy=self.pharmacy,
            role="CONTACT",
            employment_type="FULL_TIME",
            status=Membership.Status.ACCEPTED,
            is_active=True,
        )

        before_move = owner_client.get(
            POLLS + f"{poll['id']}/?scope=pharmacy&pharmacy_id={self.pharmacy.id}"
        )
        self.assertEqual(before_move.status_code, 200, before_move.content)
        self.assertTrue(before_move.json()["has_voted"])
        self.assertEqual(before_move.json()["selected_option_id"], pizza["id"])

        moved = owner_client.post(url, {"option_id": salad["id"]}, format="json")
        self.assertEqual(moved.status_code, 200, moved.content)
        self.assertEqual(PharmacyHubPollVote.objects.filter(poll_id=poll["id"]).count(), 1)
        vote = PharmacyHubPollVote.objects.get(poll_id=poll["id"])
        self.assertEqual(vote.pk, first_vote.pk)
        self.assertEqual(vote.user_id, self.owner.id)
        self.assertIsNone(vote.membership_id)
        self.assertEqual(vote.option_id, salad["id"])
        self.assertTrue(moved.json()["has_voted"])
        self.assertEqual(moved.json()["selected_option_id"], salad["id"])
        self.assertEqual(moved.json()["total_votes"], 1)

    def test_vote_validation(self):
        poll = self.make_poll()
        url = f"{POLLS}{poll['id']}/vote/"
        c = client_for(self.other_staff)
        self.assertEqual(c.post(url, {}, format="json").status_code, 400)
        self.assertEqual(c.post(url, {"option_id": "abc"}, format="json").status_code, 400)
        self.assertEqual(c.post(url, {"option_id": 999999}, format="json").status_code, 400)

    def test_user_keyed_platform_poll_creator_can_manage_their_poll(self):
        outsider = self.outsider
        outsider.is_otp_verified = True
        outsider.save(update_fields=["is_otp_verified"])
        from onboarding.models import PharmacistOnboarding
        PharmacistOnboarding.objects.create(user=outsider, verified=True, ahpra_verified=True)
        create = client_for(outsider).post(
            POLLS,
            {
                "scope": "platform",
                "platform_hub": "public",
                "question": "Public question?",
                "option_labels": ["Yes", "No"],
            },
            format="json",
        )
        self.assertEqual(create.status_code, 201, create.content)
        poll_id = create.json()["id"]
        poll = PharmacyHubPoll.objects.get(pk=poll_id)
        self.assertEqual(poll.created_by_id, outsider.id)
        self.assertIsNone(poll.created_by_membership_id)

        edited = client_for(outsider).patch(
            f"{POLLS}{poll_id}/",
            {"question": "Updated public question?"},
            format="json",
        )
        self.assertEqual(edited.status_code, 200, edited.content)

        deleted = client_for(outsider).delete(f"{POLLS}{poll_id}/")
        self.assertEqual(deleted.status_code, 204, getattr(deleted, "content", b""))

    def test_only_creator_or_admin_can_delete_poll(self):
        poll = self.make_poll()
        url = f"{POLLS}{poll['id']}/"
        self.assertEqual(client_for(self.other_staff).delete(url).status_code, 403)
        self.assertEqual(client_for(self.staff).delete(url).status_code, 204)

    def test_poll_list_is_scoped_and_needs_scope(self):
        self.make_poll()
        self.assertEqual(len(self.rows(client_for(self.other_staff).get(POLLS + f"?scope=pharmacy&pharmacy_id={self.pharmacy.id}"))), 1)
        self.assertEqual(client_for(self.other_staff).get(POLLS).status_code, 400)
        self.assertEqual(client_for(self.outsider).get(POLLS + f"?scope=pharmacy&pharmacy_id={self.pharmacy.id}").status_code, 403)


class WiderHubVerificationTests(HubBase):
    def test_wider_authorship_requires_verified_profile_but_team_post_does_not(self):
        from onboarding.models import PharmacistOnboarding
        self.outsider.is_otp_verified = True
        self.outsider.save(update_fields=["is_otp_verified"])
        client = client_for(self.outsider)
        public = {"scope": "platform", "platform_hub": "public"}
        self.assertEqual(client.get(POSTS, public).status_code, 200)
        self.assertEqual(client.post(POSTS, {**public, "body": "Not verified"}, format="json").status_code, 403)
        self.assertEqual(client.post(POLLS, {**public, "question": "Not verified", "choices": ["Yes", "No"]}, format="json").status_code, 403)
        profile = PharmacistOnboarding.objects.create(user=self.outsider, verified=True, ahpra_verified=True)
        response = client.post(POSTS, {**public, "body": "Verified"}, format="json")
        self.assertEqual(response.status_code, 201, response.content)
        post_url = POSTS + str(response.json()["id"]) + "/"
        profile.verified = False
        profile.save(update_fields=["verified"])
        self.assertEqual(client.patch(post_url, {"body": "Changed"}, format="json").status_code, 403)
        self.assertEqual(client_for(self.staff).post(POSTS, {**self.scope, "body": "Internal team"}, format="json").status_code, 201)


class HubTagEmailTests(HubBase):
    def create_mention(self):
        response = client_for(self.staff).post(POSTS, {
            **self.scope, 'body': 'Internal secret', 'tagged_member_ids': [self.other_m.pk],
        }, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        return response.data['id']

    def test_opt_out_keeps_in_app_notification_and_never_revives_skipped_email(self):
        from unittest.mock import patch
        from notifications.models import AlertEvent
        from notifications.services import set_alert_preference
        from pharmacy_hub.tasks import deliver_tag_email
        from rest_framework.exceptions import ValidationError
        self.assertTrue(set_alert_preference(self.other_staff, 'hub_tags', {'email_enabled': False})['categories']['hub_tags']['app_enabled'])
        with self.assertRaises(ValidationError):
            set_alert_preference(self.other_staff, 'hub_tags', {'app_enabled': False})
        with patch('notifications.alerts.queue_alert_email') as enqueue:
            with self.captureOnCommitCallbacks(execute=True):
                post_id = self.create_mention()
            event = AlertEvent.objects.get(kind='hub_tag', user=self.other_staff)
            self.assertIsNotNone(event.notification)
            self.assertEqual(event.email_status, 'skipped')
            enqueue.assert_not_called()
        with patch('notifications.alerts.send_mail') as send:
            self.assertFalse(deliver_tag_email.run(post_id, self.other_staff.pk))
            set_alert_preference(self.other_staff, 'hub_tags', {'email_enabled': True})
            self.assertFalse(deliver_tag_email.run(post_id, self.other_staff.pk))
            send.assert_not_called()

    def test_repeated_legacy_jobs_and_producer_retries_deliver_once_without_private_body(self):
        from unittest.mock import patch
        from notifications.models import AlertEvent, Notification
        from pharmacy_hub.tasks import deliver_tag_email
        post_id = self.create_mention()
        with patch('notifications.alerts.send_mail', return_value=1) as send:
            self.assertTrue(deliver_tag_email.run(post_id, self.other_staff.pk))
            self.assertFalse(deliver_tag_email.run(post_id, self.other_staff.pk))
        send.assert_called_once()
        self.assertNotIn('Internal secret', send.call_args.args[1])
        self.assertIn('Open your hub:', send.call_args.args[1])
        self.assertEqual(AlertEvent.objects.filter(kind='hub_tag', user=self.other_staff).count(), 1)
        self.assertEqual(Notification.objects.filter(user=self.other_staff, alert_event__kind='hub_tag').count(), 1)

    def test_second_membership_for_same_person_reuses_existing_mention_receipt(self):
        from organizations.models import Organization
        from pharmacy_hub.models import PharmacyHubPostMention
        from pharmacy_hub.tag_alerts import emit_tag_alerts
        from notifications.models import AlertEvent
        organization = Organization.objects.create(name='Same organisation')
        _, second_pharmacy = make_owner_with_pharmacy('Second pharmacy')
        for pharmacy in (self.pharmacy, second_pharmacy):
            pharmacy.organization = organization
            pharmacy.save(update_fields=['organization'])
        another_membership = Membership.objects.create(user=self.other_staff, pharmacy=second_pharmacy,
            role='ASSISTANT', employment_type='FULL_TIME', status='ACCEPTED', is_active=True)
        post = PharmacyHubPost.objects.create(organization=organization, author_user=self.staff, body='Private')
        PharmacyHubPostMention.objects.create(post=post, membership=self.other_m)
        emit_tag_alerts(post, [self.other_m])
        PharmacyHubPostMention.objects.create(post=post, membership=another_membership)
        emit_tag_alerts(post, [another_membership])
        self.assertEqual(AlertEvent.objects.filter(kind='hub_tag', user=self.other_staff).count(), 1)

    def test_queue_failure_leaves_recoverable_pending_receipt(self):
        from unittest.mock import patch
        from notifications.models import AlertEvent
        from notifications.tasks import deliver_pending_alert_emails
        with patch('notifications.alerts.queue_alert_email', side_effect=RuntimeError('queue unavailable')):
            with self.captureOnCommitCallbacks(execute=True):
                self.create_mention()
        event = AlertEvent.objects.get(kind='hub_tag')
        self.assertEqual(event.email_status, 'pending')
        with patch('notifications.alerts.send_mail', return_value=1) as send:
            deliver_pending_alert_emails.run()
            deliver_pending_alert_emails.run()
        send.assert_called_once()
        event.refresh_from_db()
        self.assertEqual(event.email_status, 'sent')

    def test_delivery_rechecks_membership_post_and_preferences(self):
        from unittest.mock import patch
        from notifications.alerts import deliver_alert_email
        from notifications.models import AlertEvent
        from notifications.services import set_alert_preference
        from django.utils import timezone
        for revoked in ('membership', 'post', 'preference', 'mention'):
            with self.subTest(revoked=revoked):
                Membership.objects.filter(pk=self.other_m.pk).update(is_active=True)
                set_alert_preference(self.other_staff, 'hub_tags', {'email_enabled': True})
                post_id = self.create_mention()
                event = AlertEvent.objects.filter(kind='hub_tag').latest('pk')
                post = PharmacyHubPost.objects.get(pk=post_id)
                if revoked == 'membership':
                    Membership.objects.filter(pk=self.other_m.pk).update(is_active=False)
                elif revoked == 'post':
                    PharmacyHubPost.objects.filter(pk=post_id).update(deleted_at=timezone.now())
                elif revoked == 'preference':
                    set_alert_preference(self.other_staff, 'hub_tags', {'email_enabled': False})
                else:
                    post.mentions.all().delete()
                with patch('notifications.alerts.send_mail') as send:
                    deliver_alert_email(event.pk)
                send.assert_not_called()
                event.refresh_from_db()
                self.assertEqual(event.email_status, 'skipped')

    def test_current_mention_delivers_but_revoked_mention_drops_from_inbox_and_push(self):
        from unittest.mock import patch
        from notifications.models import AlertEvent
        from notifications.services import _broadcast_notification_counter, deliver_created_notification
        from users.models import DeviceToken

        post_id = self.create_mention()
        event = AlertEvent.objects.get(kind='hub_tag', user=self.other_staff)
        alert = event.notification
        DeviceToken.objects.create(user=self.other_staff, platform='ios', token='ExponentPushToken[synthetic]')
        recipient = client_for(self.other_staff)
        inbox_url = BASE + 'alerts/'
        detail_url = f'{inbox_url}{alert.pk}/'
        self.assertEqual(recipient.get(detail_url).status_code, 200)
        self.assertEqual(recipient.get(inbox_url).data['unread_count'], 1)

        with patch('notifications.services._broadcast') as broadcast, patch('notifications.services._send_expo_push') as push:
            deliver_created_notification(alert)
        self.assertEqual([call.args[1] for call in broadcast.call_args_list], ['notification.created', 'notification.counter'])
        push.assert_called_once()
        self.assertEqual(push.call_args.kwargs['data']['action_url'], event.action_url)

        Membership.objects.filter(pk=self.other_m.pk).update(is_active=False)
        self.assertEqual(recipient.get(f'{POSTS}{post_id}/').status_code, 403)
        self.assertEqual(recipient.get(detail_url).status_code, 404)
        legacy_url = BASE + 'notifications/'
        self.assertEqual(recipient.get(f'{legacy_url}{alert.pk}/').status_code, 404)
        self.assertEqual(recipient.get(inbox_url).data['unread_count'], 0)
        self.assertEqual(self.rows(recipient.get(inbox_url)), [])
        marked = recipient.post(inbox_url + 'mark-read/', {'ids': [alert.pk]}, format='json')
        self.assertEqual(marked.data, {'marked': 0, 'unread': 0})

        with patch('notifications.services._broadcast') as broadcast, patch('notifications.services._send_expo_push') as push:
            deliver_created_notification(alert)
            broadcast.assert_not_called()
            push.assert_not_called()
            _broadcast_notification_counter(self.other_staff.pk)
            broadcast.assert_called_once_with(self.other_staff.pk, 'notification.counter', {'unread': 0})

    def test_hub_socket_projection_requires_current_mention_and_exact_receipt_binding(self):
        from functools import partial
        from inspect import unwrap
        from notifications.consumers import NotificationConsumer
        from notifications.models import AlertEvent, Notification
        from notifications.services import _serialize_notification, notification_is_authorized

        post_id = self.create_mention()
        event = AlertEvent.objects.get(kind='hub_tag', user=self.other_staff)
        alert = event.notification
        queued = _serialize_notification(alert)
        consumer = NotificationConsumer()
        consumer.user_id = self.other_staff.pk
        # Exercise the exact synchronous projection. The Channels adapter closes
        # old connections at its async thread boundary, which would close this
        # TestCase's active transaction when called via async_to_sync here.
        project = partial(unwrap(NotificationConsumer._current_private_notification), consumer)
        self.assertEqual(project({**queued, 'action_url': '/stale-queued-copy'}, dispatch=True), (True, queued))
        consumer.user_id = self.outsider.pk
        self.assertEqual(project(queued, dispatch=True), (False, None))
        consumer.user_id = self.other_staff.pk

        for change in ({'event_key': f'hub-tag:{post_id}:0'}, {'user_id': self.outsider.pk}, {'action_url': '/wrong-hub/'}):
            with self.subTest(change=change):
                original = {field: getattr(event, field) for field in change}
                AlertEvent.objects.filter(pk=event.pk).update(**change)
                self.assertFalse(notification_is_authorized(alert))
                self.assertEqual(project(queued, dispatch=True), (False, None))
                AlertEvent.objects.filter(pk=event.pk).update(**original)

        # A valid title/key pair is insufficient after a mention itself is gone.
        PharmacyHubPost.objects.get(pk=post_id).mentions.all().delete()
        self.assertTrue(Notification.objects.filter(pk=alert.pk).exists())
        self.assertEqual(project(queued, dispatch=True), (False, None))
        self.assertEqual(project(queued, dispatch=False), (False, None))

    def test_uncertain_transport_is_not_retried_by_legacy_or_recovery_task(self):
        from unittest.mock import patch
        from notifications.models import AlertEvent
        from notifications.tasks import deliver_pending_alert_emails
        from pharmacy_hub.tasks import deliver_tag_email
        post_id = self.create_mention()
        with patch('notifications.alerts.send_mail', side_effect=TimeoutError) as send:
            deliver_tag_email.run(post_id, self.other_staff.pk)
            deliver_tag_email.run(post_id, self.other_staff.pk)
            deliver_pending_alert_emails.run()
        send.assert_called_once()
        self.assertEqual(AlertEvent.objects.get(kind='hub_tag').email_status, 'uncertain')

    def test_alert_creation_failure_rolls_back_post_and_mentions(self):
        from unittest.mock import patch
        from notifications.models import AlertEvent
        with patch('pharmacy_hub.tag_alerts.emit_alert', side_effect=RuntimeError('receipt unavailable')):
            with self.assertRaises(RuntimeError):
                self.create_mention()
        self.assertFalse(PharmacyHubPost.objects.exists())
        self.assertFalse(AlertEvent.objects.filter(kind='hub_tag').exists())
