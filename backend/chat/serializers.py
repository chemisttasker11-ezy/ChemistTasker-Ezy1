"""Serializers for the chat API."""
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from django.urls import reverse

User = get_user_model()


from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from memberships.models import Membership
from memberships.selectors import visible_memberships
from chat.models import Conversation, Message, MessageReaction, Participant
from chat.realtime import authorized_participant, writable_participant
from chat.policy import communication_admin_pharmacy_ids, group_admin_membership
from users.presentation import _chat_member_identity
from chat.text import chat_display_name, mask_chat_email


def _private_chat_identity(user, request=None, membership=None):
    data = _chat_member_identity(user, request, membership)
    # Keep the compatible field shape without disclosing login/contact details.
    data['email'] = ''
    for field in ('first_name', 'last_name', 'profile_photo_url'):
        value = data[field]
        data[field] = (None if field == 'profile_photo_url' else mask_chat_email(value)) if value and mask_chat_email(value) != value else value
    return data


# --- Chat Serializers --------------------------------------------------------
class ChatMemberSerializer(serializers.ModelSerializer):
    profile_photo_url = serializers.SerializerMethodField()
    email = serializers.SerializerMethodField()
    first_name = serializers.SerializerMethodField()
    last_name = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "first_name", "last_name", "email", "profile_photo_url"]

    def _identity(self, obj):
        return _private_chat_identity(obj, self.context.get("request"), self.context.get("membership"))

    def get_email(self, obj):
        return ''

    def get_first_name(self, obj):
        return self._identity(obj)["first_name"]

    def get_last_name(self, obj):
        return self._identity(obj)["last_name"]

    def get_profile_photo_url(self, obj):
        return self._identity(obj)["profile_photo_url"]


class ChatMembershipSerializer(serializers.ModelSerializer):
    user_details = serializers.SerializerMethodField()

    class Meta:
        model = Membership
        fields = ["id", "user_details"]

    def get_user_details(self, obj):
        return _private_chat_identity(
            getattr(obj, "user", None),
            self.context.get("request"),
            obj,
        )


class ReactionSerializer(serializers.ModelSerializer):
    user_id = serializers.IntegerField(source='user.id')
    class Meta:
        model = MessageReaction
        fields = ['reaction', 'user_id']


class MessageSerializer(serializers.ModelSerializer):
    sender = ChatMembershipSerializer(read_only=True)
    # Do not expose FileField.url (possibly an Azure SAS or publicly served
    # MEDIA_URL). Both legacy attachment and attachment_url are protected links.
    attachment = serializers.SerializerMethodField()
    attachment_url = serializers.SerializerMethodField()
    reactions = ReactionSerializer(many=True, read_only=True)
    attachment_filename = serializers.SerializerMethodField()
    is_pinned = serializers.SerializerMethodField()
    class Meta:
        model = Message
        fields = [
            "id", "conversation", "sender", "body", "attachment", "attachment_url",
            "attachment_filename", "created_at", "is_deleted", "is_edited",
            "original_body", "reactions",  "is_pinned",
        ]
        read_only_fields = fields
    def to_representation(self, instance):
        data = super().to_representation(instance)
        if instance.is_deleted:
            data["body"] = ""
            data["original_body"] = None
            data["attachment"] = None
            data["attachment_url"] = None
            data["attachment_filename"] = None
        else:
            data['body'] = mask_chat_email(data['body'])
            data['original_body'] = mask_chat_email(data['original_body'])
            data['attachment_filename'] = mask_chat_email(data['attachment_filename'])
        return data
    def get_attachment_url(self, obj):
        if obj.is_deleted or not obj.attachment:
            return None
        return reverse('api_v1:message-attachment', kwargs={'pk': obj.pk})

    def get_attachment(self, obj):
        return self.get_attachment_url(obj)
 
    def get_attachment_filename(self, obj):
        if obj.attachment and hasattr(obj.attachment, 'name'):
            import os
            return os.path.basename(obj.attachment.name)
        return None
 
    def get_is_pinned(self, obj):
        request = self.context.get("request")
        if request and hasattr(request, 'user') and request.user.is_authenticated:
            part = authorized_participant(obj.conversation_id, request.user.pk)
            if part and part.pinned_message_id:
                return part.pinned_message_id == obj.id
        # Fallback to legacy conversation-level pin if present
        return obj.conversation.pinned_message_id == obj.id


class ConversationListSerializer(serializers.ModelSerializer):
    last_message = serializers.SerializerMethodField()
    unread_count = serializers.SerializerMethodField()
    participant_ids = serializers.SerializerMethodField()
    my_last_read_at = serializers.SerializerMethodField()
    title = serializers.SerializerMethodField()
    my_membership_id = serializers.SerializerMethodField()
    is_pinned = serializers.SerializerMethodField()
    pinned_message = serializers.SerializerMethodField()
    created_by_user_id = serializers.IntegerField(source='created_by_id', read_only=True)
    my_is_admin = serializers.SerializerMethodField()
    can_manage = serializers.SerializerMethodField()
    can_delete = serializers.SerializerMethodField()
    can_write = serializers.SerializerMethodField()

    class Meta:
        model = Conversation
        fields = [
            "id", "created_by", "type", "title","pharmacy","updated_at", "last_message",
            "unread_count", "participant_ids", "my_last_read_at", "my_membership_id",
            "is_pinned", "pinned_message", "created_by_user_id",
            "my_is_admin", "can_manage", "can_delete", "can_write",

        ]

    def get_can_write(self, obj):
        user = getattr(self.context.get('request'), 'user', None)
        return bool(user and user.is_authenticated and writable_participant(obj.pk, user.pk))

    def get_title(self, obj: Conversation) -> str:
            # --- START OF FIX ---
            # Prioritize the pharmacy link to guarantee the correct name for community chats.
        if hasattr(obj, 'pharmacy') and obj.pharmacy:
            return mask_chat_email(obj.pharmacy.name)
        
        # Fallback for DMs and custom groups that use the title field.
        if obj.type == Conversation.Type.DM:
            request = self.context.get("request")
            if request and hasattr(request, 'user'):
                # This correctly finds the other user's name for DMs
                other_participant = obj.participants.exclude(membership__user=request.user).first()
                if other_participant and getattr(other_participant, "membership", None):
                    partner_user = getattr(other_participant.membership, "user", None)
                    if partner_user:
                        return chat_display_name(partner_user)
        
        # If it's a custom group or a DM where the partner can't be found, use the stored title.
        if obj.title:
            return mask_chat_email(obj.title)
            
            # Final fallback.
            return "Group Chat"

    def _get_my_participant(self, obj):
        request = self.context.get("request")
        if not request or not hasattr(request, 'user') or not request.user.is_authenticated:
            return None
        if not hasattr(self, '_participant_cache'):
            self._participant_cache = {}
        cache_key = (request.user.id, obj.id)
        if cache_key not in self._participant_cache:
            self._participant_cache[cache_key] = authorized_participant(obj.pk, request.user.pk)
        return self._participant_cache[cache_key]
    
    def get_is_pinned(self, obj):
        my_part = self._get_my_participant(obj)
        return my_part.is_pinned if my_part else False

    def get_my_membership_id(self, obj):
        my_part = self._get_my_participant(obj)
        return my_part.membership_id if my_part else None

    def get_my_last_read_at(self, obj):
        my_part = self._get_my_participant(obj)
        return my_part.last_read_at.isoformat() if my_part and my_part.last_read_at else None

    def get_last_message(self, obj):
        msg = obj.messages.order_by("-created_at").first()
        if not msg: return None
        return {"id": msg.id, "body": "" if msg.is_deleted else mask_chat_email(msg.body or '')[:200], "is_deleted": msg.is_deleted, "created_at": msg.created_at.isoformat(), "sender": msg.sender_id}

    def get_pinned_message(self, obj):
        request = self.context.get("request")
        if not request or not getattr(request, "user", None) or not request.user.is_authenticated:
            # fallback to legacy conversation-level pinned message
            pm = obj.pinned_message
            return MessageSerializer(pm, context=self.context).data if pm else None
        part = self._get_my_participant(obj)
        if part and part.pinned_message:
            return MessageSerializer(part.pinned_message, context=self.context).data
        # legacy fallback
        pm = obj.pinned_message
        return MessageSerializer(pm, context=self.context).data if pm else None

    def get_unread_count(self, obj):
        my_part = self._get_my_participant(obj)
        if not my_part: return 0
        since = my_part.last_read_at
        qs = obj.messages
        # Never count my own messages as unread
        qs = qs.exclude(sender_id=my_part.membership_id)
        if not since:
            return qs.count()
        return qs.filter(created_at__gt=since).count()

    def get_participant_ids(self, obj):
        return list(obj.participants.values_list("membership_id", flat=True))

    def get_my_is_admin(self, obj):
        my_part = self._get_my_participant(obj)
        return bool(getattr(my_part, "is_admin", False)) if my_part else False

    def get_can_manage(self, obj):
        """
        Match ConversationViewSet logic:
        - Pharmacy chat: require comms admin capability.
        - Custom group: creator or participant admin.
        """
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if not user or not getattr(user, "is_authenticated", False):
            return False
        my_part = self._get_my_participant(obj)
        if obj.pharmacy_id:
            try:
                from organizations.access import has_admin_capability, CAPABILITY_MANAGE_COMMS
                return has_admin_capability(user, obj.pharmacy, CAPABILITY_MANAGE_COMMS)
            except Exception:
                return False
        if obj.created_by_id == user.id:
            return True
        return bool(getattr(my_part, "is_admin", False))

    def get_can_delete(self, obj):
        """
        Align with perform_destroy:
        - Pharmacy chat: comms admin only.
        - Custom group: creator or admin (or self-only group).
        - DM: participants can delete-for-me (handled server-side); expose true so client can show delete-for-me.
        """
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if not user or not getattr(user, "is_authenticated", False):
            return False
        my_part = self._get_my_participant(obj)
        if obj.type == Conversation.Type.DM:
            return True
        if obj.pharmacy_id:
            try:
                from organizations.access import has_admin_capability, CAPABILITY_MANAGE_COMMS
                return has_admin_capability(user, obj.pharmacy, CAPABILITY_MANAGE_COMMS)
            except Exception:
                return False
        if obj.created_by_id == user.id:
            return True
        if my_part and getattr(my_part, "is_admin", False):
            return True
        try:
            if obj.participants.count() == 1 and my_part:
                return True
        except Exception:
            pass
        return False


class ConversationCreateSerializer(serializers.ModelSerializer):
    participants = serializers.PrimaryKeyRelatedField(
        queryset=Membership.objects.filter(is_active=True), 
        many=True, 
        write_only=True,
        required=False
    )

    class Meta:
        model = Conversation
        fields = ["id", "type", "title", "participants", "created_by"]
        read_only_fields = ["id", "created_by", "type"]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        allowed = Q(id__in=visible_memberships(self.context['request'].user, {}).filter(is_active=True).values('id'))
        if isinstance(self.instance, Conversation):
            # Web/mobile edits resend every current member, including ones the editor can no longer see.
            allowed |= Q(chat_participations__conversation=self.instance)
        self.fields['participants'].child_relation.queryset = Membership.objects.filter(allowed).distinct()

    def validate(self, attrs):
        if 'title' in attrs:
            attrs['title'] = mask_chat_email(attrs['title'])
        user = self.context['request'].user
        if self.instance:
            if (
                self.instance.type != Conversation.Type.GROUP
                or self.instance.pharmacy_id
                or not (
                    self.instance.created_by_id == user.id
                    or self.instance.participants.filter(
                        membership__user=user, membership__is_active=True,
                        membership__status=Membership.Status.ACCEPTED, is_admin=True,
                    ).exists()
                )
            ):
                raise PermissionDenied("Not authorized to modify this group.")
        else:
            allowed_ids = communication_admin_pharmacy_ids(user)
            if not allowed_ids:
                raise PermissionDenied("Only owners and communications admins can start a group.")
            if any(
                member.pharmacy_id not in allowed_ids or
                member.status != Membership.Status.ACCEPTED or not member.is_active or
                member.employment_type == 'CONTACT' or not member.user_id or not member.user.is_active
                for member in attrs.get('participants', [])
            ):
                raise PermissionDenied("Group participants must be active members of pharmacies you administer.")
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        participants_data = validated_data.pop("participants", [])
        actor = self.context['request'].user
        # Recheck the scope at the write boundary, not just serializer validation.
        allowed_ids = communication_admin_pharmacy_ids(actor)
        selected_ids = {member.pharmacy_id for member in participants_data}
        if not allowed_ids or not selected_ids.issubset(allowed_ids):
            raise PermissionDenied("Group administration permission has changed.")
        creator = group_admin_membership(actor, selected_ids or allowed_ids)
        if not creator:
            raise PermissionDenied("No current group administrator identity.")
        validated_data['created_by'] = actor
        conv = Conversation.objects.create(**validated_data)
        participants = {member.pk: member for member in participants_data if member.user_id != actor.pk}
        participants[creator.pk] = creator
        Participant.objects.bulk_create([
            Participant(conversation=conv, membership=member, is_admin=member.pk == creator.pk)
            for member in participants.values()
        ])
        return conv


    def update(self, instance, validated_data):
        if 'participants' in validated_data:
            # Incoming can be a queryset or list of Membership objects
            new_participants_qs = validated_data.pop('participants')
            new_participant_ids = {p.id for p in new_participants_qs}

            # Current links
            current_participant_ids = set(
                instance.participants.values_list('membership_id', flat=True)
            )

            # Ensure creator is always included
            creator_user = instance.created_by
            creator_participant = instance.participants.filter(
                membership__user=creator_user, is_admin=True,
            ).select_related('membership').first()
            creator_mem = creator_participant.membership if creator_participant else (
                Membership.objects.filter(user=creator_user, is_active=True).first()
                or Membership.objects.filter(user=creator_user).first()
            )
            if creator_mem:
                new_participant_ids.add(creator_mem.id)

            # Add missing memberships (keep creator admin)
            ids_to_add = new_participant_ids - current_participant_ids
            if ids_to_add:
                memberships_to_add = list(Membership.objects.filter(id__in=ids_to_add))
                Participant.objects.bulk_create(
                    [
                        Participant(
                            conversation=instance,
                            membership=m,
                            is_admin=(creator_mem and m.id == creator_mem.id)
                        )
                        for m in memberships_to_add
                    ],
                    ignore_conflicts=True,
                )

            # Remove those no longer present (but never remove creator)
            if creator_mem:
                current_participant_ids.discard(creator_mem.id)
            ids_to_remove = current_participant_ids - new_participant_ids
            if ids_to_remove:
                instance.participants.filter(membership_id__in=ids_to_remove).delete()

        return super().update(instance, validated_data)


class ConversationDetailSerializer(ConversationListSerializer):
    class Meta(ConversationListSerializer.Meta):
        fields = ConversationListSerializer.Meta.fields


class ChatParticipantSerializer(serializers.ModelSerializer):
    """
    A specific serializer to provide user details for all participants
    in a user's conversations, regardless of their active status.
    """
    user_details = serializers.SerializerMethodField()
    is_admin = serializers.SerializerMethodField()
    invited_name = serializers.SerializerMethodField()

    def get_invited_name(self, obj):
        return mask_chat_email(obj.invited_name)

    def get_user_details(self, obj):
        return _private_chat_identity(
            getattr(obj, "user", None),
            self.context.get("request"),
            obj,
        )

    def get_is_admin(self, obj):
        # A membership can have multiple participant rows; return True if any mark this membership as admin.
        from chat.models import Participant
        return Participant.objects.filter(membership=obj, is_admin=True).exists()

    class Meta:
        model = Membership
        fields = [
            "id",
            "user_details",
            "role",
            "employment_type",
            "invited_name",
            "is_admin",
        ]


class ShiftContactSerializer(serializers.Serializer):
    """
    Lightweight serializer for shift-related chat contacts.
    Includes aggregated pharmacy info for users with multiple shifts.
    """
    pharmacy_id = serializers.IntegerField(required=False, allow_null=True)
    pharmacy_name = serializers.CharField(required=False, allow_blank=True)
    pharmacies = serializers.ListField(child=serializers.DictField(), required=False)
    shift_id = serializers.IntegerField(required=False, allow_null=True)
    shift_date = serializers.DateField(required=False, allow_null=True)
    role = serializers.CharField()
    user = ChatMemberSerializer()
