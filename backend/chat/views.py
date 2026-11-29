"""Chat API: conversations, messages, reactions, participants and shift contacts."""
import mimetypes
import os

from django.http import FileResponse, Http404

from rest_framework import generics, mixins, permissions, status, viewsets
from rest_framework.pagination import PageNumberPagination
from memberships.models import Membership, PHARMACY_STAFF_EMPLOYMENT_TYPES
from organizations.models import Pharmacy
from shifts.models import ShiftSlotAssignment
from chat.models import Conversation, make_dm_key, Message, Participant
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.decorators import action
from organizations.access import CAPABILITY_MANAGE_COMMS, has_admin_capability
from django.shortcuts import get_object_or_404
from django.db.models import Count, Exists, OuterRef, Q
from django.utils import timezone
from chat.text import sanitize_chat_text, mask_chat_email
from chat.realtime import (
    broadcast_message_read, broadcast_room_event,
    accessible_conversations_queryset, authorized_participant, writable_participant,
    calculate_unread_messages,
)
from chat.message_actions import delete_chat_message
from chat.reactions import mutate_reaction
from chat.moderation import ChatReportThrottle, submit_chat_report
from chat.private_blocks import (block_chat_contact, blocked_contacts, unblock_chat_contact,
                                 lock_chat_pair, lock_dm_write_scope)
from notifications.chat_preferences import chat_mute_state, set_chat_mute
from chat.policy import (
    dm_chat_pharmacy, communication_admin_pharmacy_ids, group_admin_membership, can_delete_group,
    discover_dm_contacts,
)
from chat.attachment_security import validate_chat_attachments
from chat.attachment_storage import PRIVATE_PREFIX
from datetime import date
from django.db import transaction
from users.models import OrganizationMembership, User
from users.org_roles import ORG_WIDE_ADMIN_ROLES
from chat.serializers import (
    ChatParticipantSerializer,
    ConversationCreateSerializer,
    ConversationDetailSerializer,
    ConversationListSerializer,
    MessageSerializer,
    ShiftContactSerializer,
)
from organizations.access import managed_pharmacies as managed_pharmacies_for


class ChatMessagePagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = 'page_size'
    max_page_size = 100


class ConversationViewSet(mixins.ListModelMixin,
                          mixins.RetrieveModelMixin,
                          mixins.CreateModelMixin,
                          mixins.UpdateModelMixin,
                          mixins.DestroyModelMixin,
                          viewsets.GenericViewSet):
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = ChatMessagePagination 
    
    def get_queryset(self):
        user = self.request.user

        # One permission boundary for DMs, custom groups and pharmacy rooms.
        # Revoked memberships are not visible even if legacy Participant rows
        # or a cached WebSocket membership still exist.
        visible = accessible_conversations_queryset(user)
        others_exist = Exists(
            Participant.objects.filter(
                conversation_id=OuterRef("pk"),
            ).exclude(membership__user=user)
        )
        return visible.exclude(
            Q(type="GROUP") & Q(pharmacy__isnull=True)
            & (~others_exist | Q(title__iexact="me"))
        ).order_by("-updated_at")

    def list(self, request, *args, **kwargs):
        # Preserve the normal room collection; the badge contract needs the
        # total across ALL authorized rooms, not merely the first page.
        if request.query_params.get('unread') != '1':
            return super().list(request, *args, **kwargs)
        counts = {}
        unread_rooms = []
        for room in self.filter_queryset(self.get_queryset()).iterator():
            participant = authorized_participant(room.pk, request.user.pk)
            if participant is None:
                continue
            count = calculate_unread_messages(participant)
            if count:
                counts[room.pk] = count
                unread_rooms.append(room)
        page = self.paginate_queryset(unread_rooms)
        context = {**self.get_serializer_context(), 'unread_counts': counts}
        serializer = self.get_serializer(
            page if page is not None else unread_rooms, many=True, context=context,
        )
        if page is None:
            return Response({'results': serializer.data, 'unread_total': sum(counts.values())})
        response = self.get_paginated_response(serializer.data)
        response.data['unread_total'] = sum(counts.values())
        return response

    def get_serializer_class(self):
        # All "create DM" actions will serialize the final conversation object
        if self.action in ['create', 'update', 'partial_update', 'get_or_create_dm', 'get_or_create_dm_by_user', 'get_or_create_group', 'toggle_pin']:
            return ConversationCreateSerializer
        if self.action in ['retrieve']:
            return ConversationDetailSerializer
        return ConversationListSerializer

    @action(detail=False, methods=['get', 'put'], url_path='notification-preference')
    def notification_preference(self, request):
        if request.method == 'PUT':
            return Response(set_chat_mute(request.user.pk, None, request.data.get('duration')))
        return Response(chat_mute_state(request.user.pk))

    @action(detail=True, methods=['get', 'put'], url_path='mute')
    def mute(self, request, pk=None):
        conversation = self.get_object()
        if not authorized_participant(conversation.pk, request.user.pk):
            raise PermissionDenied('Not a participant of this conversation.')
        if request.method == 'PUT':
            return Response(set_chat_mute(request.user.pk, conversation.pk, request.data.get('duration')))
        return Response(chat_mute_state(request.user.pk, conversation.pk))

    @action(detail=False, methods=['get'], url_path='blocked-contacts')
    def blocked_contacts(self, request):
        return Response({'results': blocked_contacts(request.user.pk)})

    @action(detail=False, methods=['delete'], url_path=r'blocked-contacts/(?P<user_id>[0-9]+)')
    def unblock_contact(self, request, user_id=None):
        unblock_chat_contact(request.user.pk, int(user_id))
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'], url_path='block-user', throttle_classes=[ChatReportThrottle])
    def block_user(self, request, pk=None):
        try:
            room_id = int(pk)
        except (TypeError, ValueError):
            raise ValidationError({'detail': 'This conversation is unavailable.'})
        block_chat_contact(actor_id=request.user.pk, room_id=room_id, target_id=request.data.get('user_id'))
        return Response({'detail': 'Direct messages blocked.'})

    @action(detail=True, methods=['post'], url_path='report-user', throttle_classes=[ChatReportThrottle])
    def report_user(self, request, pk=None):
        conversation = self.get_object()
        created = submit_chat_report(reporter=request.user, room_id=conversation.pk, data=request.data)
        return Response({'detail': 'Report received.'}, status=201 if created else 200)

    @action(detail=False, methods=['get'], url_path='dm-contacts')
    def dm_contacts(self, request):
        return Response({'results': discover_dm_contacts(request.user, request.query_params.get('q', ''))})

    @action(detail=False, methods=['get'], url_path='shift-contacts')
    def shift_contacts(self, request):
        """
        Returns shift-related chat contacts for the current user.
        - If user manages a pharmacy (owner/org-admin/pharmacy-admin/roster admin): returns workers assigned to shifts at those pharmacies.
        - If user is a worker on shifts: returns owners/admins for those pharmacies.
        """
        user = request.user
        today = date.today()
        contacts = []
        seen = set()

        managed_pharmacies = managed_pharmacies_for(user)
        managed_ids = list(managed_pharmacies.values_list('id', flat=True))

        if managed_ids:
            assignments = (
                ShiftSlotAssignment.objects.filter(
                    shift__pharmacy_id__in=managed_ids,
                    slot_date__gte=today,
                )
                .select_related('user', 'shift__pharmacy', 'shift')
            )
            for assn in assignments:
                contact_user = assn.user
                if not contact_user or contact_user.id == user.id:
                    continue
                key = (assn.shift.pharmacy_id, contact_user.id)
                if key in seen:
                    continue
                seen.add(key)
                contacts.append({
                    "pharmacy_id": assn.shift.pharmacy_id,
                    "pharmacy_name": getattr(assn.shift.pharmacy, "name", ""),
                    "shift_id": assn.shift_id,
                    "shift_date": assn.slot_date,
                    "role": "WORKER",
                    "user": contact_user,
                })
        else:
            # Worker view: show owners/admins of pharmacies where this user has upcoming assignments
            assignments = (
                ShiftSlotAssignment.objects.filter(
                    user=user,
                    slot_date__gte=today,
                )
                .select_related('shift__pharmacy', 'shift__pharmacy__owner__user')
            )
            for assn in assignments:
                pharmacy = assn.shift.pharmacy
                if not pharmacy:
                    continue
                # Owner
                owner_user = getattr(getattr(pharmacy, "owner", None), "user", None)
                if owner_user and owner_user.id != user.id:
                    key = (pharmacy.id, owner_user.id)
                    if key not in seen:
                        seen.add(key)
                        contacts.append({
                            "pharmacy_id": pharmacy.id,
                            "pharmacy_name": getattr(pharmacy, "name", ""),
                            "shift_id": assn.shift_id,
                            "shift_date": assn.slot_date,
                            "role": "OWNER",
                            "user": owner_user,
                        })
                # Org admins
                org_id = getattr(pharmacy, "organization_id", None)
                if org_id:
                    org_admins = OrganizationMembership.objects.filter(
                        organization_id=org_id,
                        role__in=ORG_WIDE_ADMIN_ROLES,
                    ).select_related('user')
                    for adm in org_admins:
                        if adm.user and adm.user.id != user.id:
                            key = (pharmacy.id, adm.user.id)
                            if key not in seen:
                                seen.add(key)
                                contacts.append({
                                    "pharmacy_id": pharmacy.id,
                                    "pharmacy_name": getattr(pharmacy, "name", ""),
                                    "shift_id": assn.shift_id,
                                    "shift_date": assn.slot_date,
                                    "role": "ADMIN",
                                    "user": adm.user,
                                })
                # Pharmacy admins
                if hasattr(pharmacy, "admin_assignments"):
                    pharm_admins = pharmacy.admin_assignments.filter(is_active=True).select_related('user')
                    for adm in pharm_admins:
                        if adm.user and adm.user.id != user.id:
                            key = (pharmacy.id, adm.user.id)
                            if key not in seen:
                                seen.add(key)
                                contacts.append({
                                    "pharmacy_id": pharmacy.id,
                                    "pharmacy_name": getattr(pharmacy, "name", ""),
                                    "shift_id": assn.shift_id,
                                    "shift_date": assn.slot_date,
                                    "role": "ADMIN",
                                    "user": adm.user,
                                })

        # Deduplicate by user (or email) and aggregate pharmacies
        aggregated = {}
        for c in contacts:
            user_obj = c.get("user")
            if not user_obj or not dm_chat_pharmacy(user, user_obj, pharmacy_id=c.get('pharmacy_id')):
                continue
            user_id = getattr(user_obj, "id", None)
            email = (getattr(user_obj, "email", "") or "").lower()
            key = f"id:{user_id}" if user_id else (f"email:{email}" if email else None)
            if not key:
                continue
            entry = aggregated.get(key)
            if not entry:
                entry = {
                    "user": user_obj,
                    "pharmacies": {},
                    "shift_ids": set(),
                    "shift_dates": set(),
                    "role": c.get("role") or "",
                }
                aggregated[key] = entry
            pname = c.get("pharmacy_name") or ""
            pid = c.get("pharmacy_id")
            if pid:
                entry["pharmacies"][pid] = pname
            entry["shift_ids"].add(c.get("shift_id"))
            if c.get("shift_date"):
                entry["shift_dates"].add(c.get("shift_date"))

        normalized_contacts = []
        for entry in aggregated.values():
            user_obj = entry["user"]
            user_id = getattr(user_obj, "id", None)
            # If any contact had a photo, prefer that user object
            for other in contacts:
                ou = other.get("user")
                if ou and getattr(ou, "id", None) == user_id and getattr(ou, "profile_photo_url", None):
                    user_obj = ou
                    break
            pharmacy_items = list(entry["pharmacies"].items())
            primary_pid, primary_pname = (pharmacy_items[0] if pharmacy_items else (None, ""))
            pharmacy_names = [p for _, p in pharmacy_items if p]
            normalized_contacts.append({
                "pharmacy_id": primary_pid,
                "pharmacy_name": ", ".join(sorted(set(pharmacy_names))) if pharmacy_names else primary_pname,
                "pharmacies": [{"id": pid, "name": pname} for pid, pname in pharmacy_items],
                "shift_id": None,
                "shift_date": None,
                "role": entry["role"],
                "user": user_obj,
            })

        ser = ShiftContactSerializer(normalized_contacts, many=True, context={'request': request})
        return Response(ser.data)

    # --- NEW: Centralized DM Creation Logic ---
    @transaction.atomic
    def _get_or_create_dm_conversation(self, user_a, user_b):
        """
        Universal helper to create a DM between any two users.
        Only an authorised pair may receive a scoped CONTACT identity.
        Returns (conversation, created, error_response).
        """
        if user_a.id == user_b.id:
            return None, False, Response({"detail": "Cannot create a DM with yourself."}, status=status.HTTP_400_BAD_REQUEST)

        users = {user.pk: user for user in lock_chat_pair(user_a.pk, user_b.pk)}
        if len(users) != 2:
            return None, False, Response({'detail': 'Chat requires an active relationship.'}, status=403)
        user_a, user_b = users[user_a.pk], users[user_b.pk]
        pharmacy_id = dm_chat_pharmacy(user_a, user_b)
        if pharmacy_id is None:
            return None, False, Response({"detail": "Chat requires an active team, favourite or confirmed booking relationship."}, status=status.HTTP_403_FORBIDDEN)

        def participant_membership(user):
            active = Membership.objects.filter(
                user=user, is_active=True, status=Membership.Status.ACCEPTED,
            ).exclude(employment_type="CONTACT")
            membership = active.filter(pharmacy_id=pharmacy_id).first() or active.first()
            if membership:
                return membership
            # A CONTACT row is a representation of an already authorised pair,
            # never the source of entitlement. Never reactivate revoked staff.
            membership, _ = Membership.objects.get_or_create(
                user=user, pharmacy_id=pharmacy_id,
                defaults={'role': 'CONTACT', 'employment_type': 'CONTACT',
                          'is_active': False, 'invited_by': user_a},
            )
            if membership.employment_type == "CONTACT" and membership.status == Membership.Status.ACCEPTED:
                return membership
            return None

        membership_a = participant_membership(user_a)
        membership_b = participant_membership(user_b)
        if not membership_a or not membership_b:
            transaction.set_rollback(True)
            return None, False, Response({"detail": "No authorised chat participant identity."}, status=status.HTTP_403_FORBIDDEN)

        def _ensure_participants(conv, memberships):
            existing_ids = set(
                Participant.objects.filter(
                    conversation=conv,
                    membership__in=memberships
                ).values_list('membership_id', flat=True)
            )
            to_add = [
                Participant(conversation=conv, membership=m)
                for m in memberships
                if m and m.id not in existing_ids
            ]
            if to_add:
                Participant.objects.bulk_create(to_add, ignore_conflicts=True)

        # ---- LEGACY DM RESOLUTION (prevents duplicates) ----
        # There may be an older DM without a dm_key. Find any DM that has *both* users as participants.
        # If found, backfill dm_key and return it instead of creating a new conversation.
        legacy_dm = (
            Conversation.objects
            .filter(type=Conversation.Type.DM)
            .filter(participants__membership__user__in=[user_a, user_b])
            .annotate(
                user_count=Count('participants__membership__user', distinct=True)
            )
            .filter(user_count=2)
            .order_by('-updated_at')
            .first()
        )
        if legacy_dm:
            # Backfill dm_key if missing (or empty)
            if not getattr(legacy_dm, 'dm_key', None):
                legacy_dm.dm_key = make_dm_key(user_a.id, user_b.id)
                legacy_dm.save(update_fields=['dm_key'])
            # Safety: reattach requester/partner if their participant rows were deleted (delete-for-me case)
            _ensure_participants(legacy_dm, [membership_a, membership_b])
            return legacy_dm, False, None

        # The DM key is based on user IDs.
        dm_key = make_dm_key(user_a.id, user_b.id)

        with transaction.atomic():
            conversation, created = Conversation.objects.get_or_create(
                dm_key=dm_key,
                defaults={'type': Conversation.Type.DM, 'created_by': user_a}
            )
            if created:
                Participant.objects.bulk_create([
                    Participant(conversation=conversation, membership=membership_a),
                    Participant(conversation=conversation, membership=membership_b)
                ])
            else:
                # Safety: reattach missing participant rows if this DM already existed
                _ensure_participants(conversation, [membership_a, membership_b])
        
        return conversation, created, None

    # --- ACTION 1: Create DM by User ID (Primary Method) ---
    @action(detail=False, methods=['post'], url_path='get-or-create-dm-by-user')
    def get_or_create_dm_by_user(self, request):
        """
        Handles all new DM scenarios (Owner to Candidate, Anyone to Explorer).
        Takes a `partner_user_id`.
        """
        partner_user_id = request.data.get('partner_user_id')
        if not partner_user_id:
            return Response({"detail": "partner_user_id is required."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            partner_user = User.objects.get(pk=partner_user_id)
        except User.DoesNotExist:
            return Response({"detail": "Partner user not found."}, status=status.HTTP_404_NOT_FOUND)

        conversation, created, error = self._get_or_create_dm_conversation(request.user, partner_user)
        
        if error:
            return error

        serializer = self.get_serializer(conversation)
        return Response(serializer.data, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    # --- ACTION 2: Create DM by Membership ID (Legacy/Internal Method) ---
    @action(detail=False, methods=['post'], url_path='get-or-create-dm')
    def get_or_create_dm(self, request):
        """
        Handles creating a DM with a user via one of their memberships.
        Takes a `partner_membership_id`.
        """
        partner_membership_id = request.data.get('partner_membership_id')
        if not partner_membership_id:
            return Response({"detail": "partner_membership_id is required."}, status=status.HTTP_400_BAD_REQUEST)
        
        try:
            # We only need the membership to find the target user.
            partner_membership = Membership.objects.select_related('user').get(pk=partner_membership_id)
        except Membership.DoesNotExist:
            return Response({"detail": "Partner membership not found."}, status=status.HTTP_404_NOT_FOUND)

        conversation, created, error = self._get_or_create_dm_conversation(request.user, partner_membership.user)

        if error:
            return error
        
        serializer = self.get_serializer(conversation)
        return Response(serializer.data, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    # --- ACTION 3: Create/Update Group or Community Chat ---
    @action(detail=False, methods=['post'], url_path='get-or-create-group')
    @transaction.atomic
    def get_or_create_group(self, request):
        """
        Supports:
          - Creating a new custom group (title + participant_ids)
          - Updating an existing custom group (room_id + title/participant_ids)
          - Getting/creating a pharmacy community chat (pharmacy_id)
        """
        user = request.user
        data = request.data or {}
        pharmacy_id = data.get('pharmacy_id')
        room_id = data.get('room_id')
        participant_ids = data.get('participant_ids') or []
        title = mask_chat_email(data.get('title', '').strip())

        # Case A: Pharmacy community chat (one per pharmacy)
        if pharmacy_id:
            pharmacy = get_object_or_404(Pharmacy, pk=pharmacy_id)
            
            requester_membership = Membership.objects.filter(
                user=user,
                pharmacy=pharmacy,
                is_active=True,
                status=Membership.Status.ACCEPTED,
                employment_type__in=PHARMACY_STAFF_EMPLOYMENT_TYPES,
            ).first()
            is_admin = pharmacy.pk in communication_admin_pharmacy_ids(user)
            if not requester_membership and is_admin:
                requester_membership = group_admin_membership(user, {pharmacy.pk})
            if not requester_membership:
                raise PermissionDenied("Not authorized to access this pharmacy's community chat.")

            conv, created = Conversation.objects.get_or_create(
                pharmacy=pharmacy,
                type=Conversation.Type.GROUP,
                defaults={
                    'title': pharmacy.name,
                    'created_by': user,
                },
            )
            participant, _ = Participant.objects.get_or_create(
                conversation=conv, membership=requester_membership,
                defaults={'is_admin': is_admin},
            )
            if participant.is_admin != is_admin:
                participant.is_admin = is_admin
                participant.save(update_fields=['is_admin'])

            ser = ConversationListSerializer(conv, context={'request': request})
            return Response(ser.data, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

        # Case B: Update existing custom group
        if room_id:
            # A revoked creator or admin no longer sees the room, so cannot rename it or remove members.
            conv = get_object_or_404(accessible_conversations_queryset(user), pk=room_id, type=Conversation.Type.GROUP)
            # Only allow updates on non-pharmacy groups here
            if conv.pharmacy_id:
                return Response({"detail": "Use pharmacy_id to manage community chats."}, status=status.HTTP_400_BAD_REQUEST)

            serializer = ConversationCreateSerializer(
                conv,
                data={
                    'title': title or conv.title,
                    **({'participants': participant_ids} if 'participant_ids' in data else {}),
                },
                partial=True,
                context={'request': request},
            )
            serializer.is_valid(raise_exception=True)
            serializer.save()
            return Response(serializer.data, status=status.HTTP_200_OK)

        # Case C: Create new custom group
        serializer = ConversationCreateSerializer(
            data={'title': title, 'participants': participant_ids},
            context={'request': request},
        )
        serializer.is_valid(raise_exception=True)
        conv = serializer.save()
        return Response(ConversationCreateSerializer(conv, context={'request': request}).data, status=status.HTTP_201_CREATED)

    def perform_create(self, serializer):
        # The shared serializer enforces scope and creates the single scoped
        # administrator identity on both custom-group creation routes.
        serializer.save()


    @action(detail=True, methods=['post'], url_path='toggle-pin')
    def toggle_pin(self, request, pk=None):
        """
        Handles pinning/unpinning EITHER a conversation or a message within it.
        Payload: { "target": "conversation" }
        Payload: { "target": "message", "message_id": 123 }
        """
        conv = self.get_object()
        my_part = authorized_participant(conv.pk, request.user.pk)
        if not my_part:
            return Response({"detail": "Not a participant of this conversation."}, status=status.HTTP_403_FORBIDDEN)
        
        target = request.data.get('target')
        
        if target == 'conversation':
            my_part.is_pinned = not my_part.is_pinned
            my_part.save(update_fields=['is_pinned'])
            # Return the updated room so frontend state is consistent
            return Response(ConversationListSerializer(conv, context={'request': request}).data)

        elif target == 'message':
            message_id = request.data.get('message_id')
            if not message_id:
                # Unpin for current user only
                my_part.pinned_message = None
                my_part.save(update_fields=['pinned_message'])
            else:
                message_to_pin = get_object_or_404(Message, pk=message_id, conversation=conv)
                # Toggle per-user pin
                if my_part.pinned_message_id == message_to_pin.id:
                    my_part.pinned_message = None
                else:
                    my_part.pinned_message = message_to_pin
                my_part.save(update_fields=['pinned_message'])

            return Response(ConversationListSerializer(conv, context={'request': request}).data)

        return Response({'detail': 'Invalid target specified.'}, status=status.HTTP_400_BAD_REQUEST)

    @transaction.atomic
    def perform_destroy(self, instance):
        instance = Conversation.objects.select_for_update().get(pk=instance.pk)
        user = self.request.user
        if instance.type == Conversation.Type.DM:
            if not authorized_participant(instance.pk, user.pk):
                raise PermissionDenied("You are not a member of this conversation.")
            # Delete-for-me only; preserve the other participant's history.
            instance.participants.filter(membership__user=user).delete()
            if not instance.participants.exists():
                instance.delete()
            return
        if not can_delete_group(instance, user):
            raise PermissionDenied("You are not authorized to delete this group.")
        instance.delete()

    @action(detail=True, methods=['get', 'post'])
    @transaction.atomic
    def messages(self, request, pk=None):
        conv = self.get_object()
        my_part = authorized_participant(conv.pk, request.user.pk)
        if not my_part:
            return Response({"detail": "Not a participant of this conversation."}, status=status.HTTP_403_FORBIDDEN)
        
        if request.method.lower() == 'get':
            qs = conv.messages.select_related('sender__user').order_by('-created_at')
            page = self.paginate_queryset(qs)
            ser = MessageSerializer(page if page is not None else qs, many=True, context={'request': request})
            return self.get_paginated_response(ser.data) if page is not None else Response(ser.data)

        if not lock_dm_write_scope(conv, request.user.pk):
            return Response({'detail': 'This chat is read-only.'}, status=status.HTTP_403_FORBIDDEN)
        my_part = writable_participant(conv.pk, request.user.pk)
        if not my_part:
            return Response({"detail": "This chat is read-only."}, status=status.HTTP_403_FORBIDDEN)
        data = request.data or {}
        body = sanitize_chat_text(data.get('body') or '')
        attachments = request.FILES.getlist('attachment')
        if not body and not attachments:
            return Response({"detail": "Message body or attachment is required."}, status=status.HTTP_400_BAD_REQUEST)
        
        created_messages = []
        sender_membership = my_part.membership
        if attachments:
            # Reject an invalid batch before saving any message, file or callback.
            validate_chat_attachments(attachments)
            try:
                for attachment_file in attachments:
                    msg = Message(conversation=conv, sender=sender_membership, body=body if not created_messages else "",
                                  attachment_filename=attachment_file.name, attachment_scan_state='clean')
                    msg.attachment.save(attachment_file.name, attachment_file, save=False)
                    created_messages.append(msg)
                    msg.save()
            except Exception:
                # File storage isn't part of the database transaction. Remove any
                # clean but unpublished objects if the batch cannot be saved.
                for msg in created_messages:
                    try:
                        msg.attachment.delete(save=False)
                    except Exception:
                        pass  # Private orphan remains inaccessible; reconcile via inventory.
                raise
        elif body:
            msg = Message.objects.create(conversation=conv, sender=sender_membership, body=body)
            created_messages.append(msg)
        
        if created_messages:
            Conversation.objects.filter(pk=conv.pk).update(updated_at=created_messages[-1].created_at)
            # Mark my read position up to my latest message so I don't badge myself
            my_part.last_read_at = created_messages[-1].created_at
            my_part.save(update_fields=["last_read_at"])

        http_payload = MessageSerializer(created_messages, many=True, context={'request': request}).data
        if len(created_messages) == 1:
            return Response(http_payload[0], status=status.HTTP_201_CREATED)
        return Response(http_payload, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'])
    def read(self, request, pk=None):
        conv = self.get_object()
        part = authorized_participant(conv.pk, request.user.pk)
        if not part:
            return Response({"detail": "Not a participant."}, status=status.HTTP_404_NOT_FOUND)
        part.last_read_at = timezone.now()
        part.save(update_fields=['last_read_at'])
        broadcast_message_read(part)
        return Response({"detail": "Read position updated.", "last_read_at": part.last_read_at})


class MessageViewSet(viewsets.ModelViewSet):
    serializer_class = MessageSerializer
    permission_classes = [permissions.IsAuthenticated]

    @action(detail=True, methods=['post'], url_path='report', throttle_classes=[ChatReportThrottle])
    def report(self, request, pk=None):
        message = self.get_object()
        created = submit_chat_report(reporter=request.user, room_id=message.conversation_id,
                                     message_id=message.pk, data=request.data)
        return Response({'detail': 'Report received.'}, status=201 if created else 200)

    @action(detail=True, methods=['get'], url_path='attachment')
    def attachment(self, request, pk=None):
        """Stream a file only to a currently authorized room participant.

        Never redirect to the storage URL: Azure SAS links, public blob paths
        and Django /media/ URLs must not bypass a revoked membership.
        """
        message = self.get_object()  # get_queryset enforces active room access.
        if message.is_deleted or not message.attachment:
            raise Http404
        if message.attachment_scan_state != 'clean' or not message.attachment.name.startswith(PRIVATE_PREFIX):
            raise Http404
        filename = os.path.basename(message.attachment_filename or message.attachment.name)
        media_type = mimetypes.guess_type(filename)[0] or 'application/octet-stream'
        inline = media_type in {'image/png', 'image/jpeg', 'image/gif', 'image/webp'}
        try:
            file = message.attachment.open('rb')
            response = FileResponse(
                file, as_attachment=not inline, filename=mask_chat_email(filename), content_type=media_type,
            )
        except (OSError, ValueError):
            raise Http404
        response['Cache-Control'] = 'private, no-store'
        response['X-Content-Type-Options'] = 'nosniff'
        response['Content-Security-Policy'] = "default-src 'none'; sandbox"
        return response

    def get_queryset(self):
        user = self.request.user
        return (
            Message.objects
            .filter(conversation__in=accessible_conversations_queryset(user))
            .select_related("sender__user", "conversation")
            .distinct()
        )

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        user = request.user
        body = sanitize_chat_text(request.data.get("body") or "")
        if not body and not request.FILES.get("attachment"):
            return Response({"detail": "Message body or attachment is required."}, status=status.HTTP_400_BAD_REQUEST)

        conversation_id = self.kwargs.get("conversation_pk") or request.data.get("conversation") or request.data.get("conversation_id")
        try:
            conversation = Conversation.objects.get(pk=conversation_id)
        except Conversation.DoesNotExist:
            return Response({"detail": "Conversation not found."}, status=status.HTTP_404_NOT_FOUND)

        if not lock_dm_write_scope(conversation, user.pk):
            return Response({'detail': 'You are not an active participant in this conversation.'}, status=403)
        participant = writable_participant(conversation.pk, user.pk)
        if not participant:
            return Response({"detail": "You are not an active participant in this conversation."}, status=status.HTTP_403_FORBIDDEN)

        attachment_file = request.FILES.get("attachment") if request.FILES else None
        if attachment_file:
            validate_chat_attachments([attachment_file])

        msg = Message(conversation=conversation, sender=participant.membership, body=body,
                      attachment_filename=attachment_file.name if attachment_file else None,
                      attachment_scan_state='clean' if attachment_file else 'unverified')
        if attachment_file:
            msg.attachment.save(attachment_file.name, attachment_file, save=False)
        try:
            msg.save()
        except Exception:
            if msg.attachment:
                try:
                    msg.attachment.delete(save=False)
                except Exception:
                    pass  # No public object; storage reconciliation is required.
            raise
        Conversation.objects.filter(pk=conversation.id).update(updated_at=msg.created_at)
        serializer = self.get_serializer(msg)

        # The committed Message signal is the single delivery owner for both writers.
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        """Serialize edits against deletion; never resurrect a tombstone."""
        visible = self.get_object()
        if not lock_dm_write_scope(visible.conversation, request.user.pk):
            raise PermissionDenied('This chat is read-only.')
        message = get_object_or_404(Message.objects.select_for_update(), pk=visible.pk)
        
        my_participant = writable_participant(message.conversation_id, request.user.pk)
        if not my_participant or message.sender != my_participant.membership:
            raise PermissionDenied("You can only edit your own messages.")

        if message.is_deleted:
            raise ValidationError({"detail": "This message was deleted."})
        new_body = sanitize_chat_text(request.data.get("body", ""))
        if not new_body:
            raise ValidationError({"body": "Message body cannot be empty."})

        if not message.is_edited:
            message.original_body = message.body
        
        message.body = new_body
        message.is_edited = True
        message.save()
        
        event = {"type": "message.updated", "message": self.get_serializer(message).data}
        transaction.on_commit(lambda: broadcast_room_event(message.conversation_id, event))
        
        return Response(self.get_serializer(message).data)

    def destroy(self, request, *args, **kwargs):
        message = self.get_object()
        delete_chat_message(message.pk, request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MessageReactionView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, message_id):
        # Preserve the historical toggle and empty 201/204 contract.
        _, active = mutate_reaction(message_id, request.user.pk, request.data.get('reaction'), toggle=True)
        return Response(status=status.HTTP_201_CREATED if active else status.HTTP_204_NO_CONTENT)

    def put(self, request, message_id):
        # Explicit desired state is retry-safe; null removes one's own reaction.
        if 'reaction' not in request.data:
            raise ValidationError({'detail': 'Provide a reaction or null to remove it.'})
        snapshot, _ = mutate_reaction(message_id, request.user.pk, request.data['reaction'], toggle=False)
        return Response(snapshot)


class ChatParticipantView(generics.ListAPIView):
    """
    Returns a flat list of all unique membership profiles that are participants
    in any of the requesting user's conversations. This includes inactive members
    to ensure their names are preserved in the chat history.
    """
    serializer_class = ChatParticipantSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        # Get all conversations the user is in
        user_conversations = accessible_conversations_queryset(user)
        # Get all memberships participating in those conversations
        participant_memberships = Membership.objects.filter(
            chat_participations__conversation__in=user_conversations
        ).distinct()
        return participant_memberships.select_related('user')
