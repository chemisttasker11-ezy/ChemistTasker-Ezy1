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
from chat.realtime import authorized_participant, writable_participant, calculate_unread_messages
from chat.policy import (
    communication_admin_pharmacy_ids, group_admin_membership,
    custom_group_management_scope, can_manage_group, can_delete_group, can_moderate_group_messages,
)
from users.presentation import _chat_member_identity
from chat.text import chat_display_name, mask_chat_email
from chat.attachment_storage import PRIVATE_PREFIX
from notifications.chat_preferences import active_chat_mutes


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
    attachment_status = serializers.SerializerMethodField()
    is_pinned = serializers.SerializerMethodField()
    class Meta:
        model = Message
        fields = [
            "id", "conversation", "sender", "body", "attachment", "attachment_url",
            "attachment_filename", "attachment_status", "created_at", "is_deleted", "is_edited",
            "original_body", "reactions", "reaction_revision", "is_pinned",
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
            data["reactions"] = []
        else:
            data['body'] = mask_chat_email(data['body'])
            data['original_body'] = mask_chat_email(data['original_body'])
            data['attachment_filename'] = mask_chat_email(data['attachment_filename'])
        return data
    def get_attachment_url(self, obj):
        if self.get_attachment_status(obj) != "clean":
            return None
        return reverse('api_v1:message-attachment', kwargs={'pk': obj.pk})

    def get_attachment_status(self, obj):
        if obj.is_deleted or not obj.attachment:
            return None
        if obj.attachment_scan_state == "rejected":
            return "rejected"
        if obj.attachment_scan_state == "clean" and obj.attachment.name.startswith(PRIVATE_PREFIX):
            return "clean"
        return "pending_review"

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
    can_moderate = serializers.SerializerMethodField()
    my_mute = serializers.SerializerMethodField()

    class Meta:
        model = Conversation
        fields = [
            "id", "created_by", "type", "title","pharmacy","updated_at", "last_message",
            "unread_count", "participant_ids", "my_last_read_at", "my_membership_id",
            "is_pinned", "pinned_message", "created_by_user_id",
            "my_is_admin", "can_manage", "can_delete", "can_write", "can_moderate", "my_mute",

        ]

    def get_my_mute(self, obj):
        user = getattr(self.context.get('request'), 'user', None)
        if not user or not user.is_authenticated:
            return {'muted': False, 'muted_until': None}
        if not hasattr(self, '_active_mutes'):
            self._active_mutes = dict(active_chat_mutes(user.pk).values_list('conversation_id', 'muted_until'))
        return {'muted': obj.pk in self._active_mutes, 'muted_until': self._active_mutes.get(obj.pk)}

    def get_can_moderate(self, obj):
        user = getattr(self.context.get('request'), 'user', None)
        return bool(user and user.is_authenticated and self._get_my_participant(obj)
                    and can_moderate_group_messages(obj, user))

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
        counts = self.context.get('unread_counts', {})
        if obj.pk in counts:
            return counts[obj.pk]
        my_part = self._get_my_participant(obj)
        return calculate_unread_messages(my_part) if my_part else 0

    def get_participant_ids(self, obj):
        return list(obj.participants.values_list("membership_id", flat=True))

    def get_my_is_admin(self, obj):
        return self.get_can_manage(obj)

    def get_can_manage(self, obj):
        user = getattr(self.context.get('request'), 'user', None)
        return bool(user and user.is_authenticated and can_manage_group(obj, user))

    def get_can_delete(self, obj):
        user = getattr(self.context.get('request'), 'user', None)
        if not user or not user.is_authenticated:
            return False
        if obj.type == Conversation.Type.DM:
            return self._get_my_participant(obj) is not None
        return can_delete_group(obj, user)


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

    def to_representation(self, instance):
        # Mutations return exactly the current list/detail capability contract.
        return ConversationListSerializer(instance, context=self.context).data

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
            if not custom_group_management_scope(self.instance, user):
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


    @transaction.atomic
    def update(self, instance, validated_data):
        # Both editing routes share this locked, current-scope write path.
        instance = Conversation.objects.select_for_update().get(pk=instance.pk)
        user = self.context['request'].user
        allowed_ids = custom_group_management_scope(instance, user)
        if not allowed_ids:
            raise PermissionDenied("Group administration permission has changed.")
        if 'participants' in validated_data:
            requested = validated_data.pop('participants')
            current = list(instance.participants.select_related('membership'))
            current_ids = {p.membership_id for p in current if p.membership_id}
            # Keep actual creator identities; never recreate an unrelated one.
            creator_ids = {
                p.membership_id for p in current if p.membership_id
                and p.membership.user_id == instance.created_by_id
            }
            requested_ids = {m.pk for m in requested} | creator_ids
            add_ids = requested_ids - current_ids
            remove_ids = current_ids - requested_ids
            if add_ids or remove_ids:
                # An unchanged legacy audience can be retained, but changing
                # it could expose history or alter access outside this scope.
                if any(
                    not p.membership_id or p.membership.pharmacy_id not in allowed_ids
                    for p in current
                ):
                    raise PermissionDenied("Cannot change a group outside your current pharmacy scope.")
                additions = list(Membership.objects.select_related('user').filter(pk__in=add_ids))
                if len(additions) != len(add_ids) or any(
                    m.pharmacy_id not in allowed_ids
                    or not m.is_active or m.status != Membership.Status.ACCEPTED
                    or m.employment_type == 'CONTACT' or not m.user_id or not m.user.is_active
                    for m in additions
                ):
                    raise PermissionDenied("New group participants must be active members of pharmacies you administer.")
                Participant.objects.bulk_create([
                    Participant(conversation=instance, membership=m, is_admin=False)
                    for m in additions
                ], ignore_conflicts=True)
                instance.participants.filter(membership_id__in=remove_ids).delete()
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
